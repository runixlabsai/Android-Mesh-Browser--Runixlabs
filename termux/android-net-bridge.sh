#!/data/data/com.termux/files/usr/bin/bash
# ==============================================================================
# Android-Mesh-Browser--Runixlabs: Native Android / Termux Network Bridge
# Reports real Wi-Fi / Cellular / VPN / Battery telemetry to local server :3000.
# Requires: pkg install termux-api jq curl
# ==============================================================================
set -euo pipefail

ENDPOINT="${MESH_BRIDGE_URL:-http://127.0.0.1:3000/api/network/state}"
INTERVAL="${MESH_BRIDGE_INTERVAL:-20}"

echo "[runixlabs-net-bridge] Starting Android network telemetry bridge -> ${ENDPOINT} (${INTERVAL}s)"

detect_connection_type() {
  if ip link show tun0 >/dev/null 2>&1 || ip link show wg0 >/dev/null 2>&1; then
    echo "vpn"
    return
  fi
  if command -v termux-wifi-connectioninfo >/dev/null 2>&1; then
    WIFI_IP="$(termux-wifi-connectioninfo 2>/dev/null | jq -r '.ip // empty' 2>/dev/null || true)"
    if [ -n "${WIFI_IP}" ] && [ "${WIFI_IP}" != "0.0.0.0" ]; then
      echo "wifi"
      return
    fi
  fi
  if ip route show default 2>/dev/null | grep -qE 'rmnet|ccmni|pdp'; then
    echo "cellular"
    return
  fi
  echo "unknown"
}

while true; do
  CONN_TYPE="$(detect_connection_type)"
  BATTERY="null"
  CHARGING="null"

  if command -v termux-battery-status >/dev/null 2>&1; then
    B_JSON="$(termux-battery-status 2>/dev/null || echo '{}')"
    BATTERY="$(echo "${B_JSON}" | jq -r '.percentage // "null"' 2>/dev/null || echo 'null')"
    STATUS="$(echo "${B_JSON}" | jq -r '.status // empty' 2>/dev/null || true)"
    if [ "${STATUS}" = "CHARGING" ] || [ "${STATUS}" = "FULL" ]; then
      CHARGING="true"
    elif [ -n "${STATUS}" ]; then
      CHARGING="false"
    fi
  fi

  METERED="false"
  if [ "${CONN_TYPE}" = "cellular" ]; then
    METERED="true"
  fi

  PAYLOAD=$(cat <<EOF
{
  "online": true,
  "connectionType": "${CONN_TYPE}",
  "metered": ${METERED},
  "batteryPercent": ${BATTERY},
  "charging": ${CHARGING},
  "source": "termux_bridge"
}
EOF
)

  curl -fsS -m 4 -X POST -H "Content-Type: application/json" -d "${PAYLOAD}" "${ENDPOINT}" >/dev/null 2>&1 || true

  # Adaptive sleep based on battery level (Power Governor)
  if [ "${BATTERY}" != "null" ] && [ "${CHARGING}" = "false" ] && [ "${BATTERY}" -le 20 ]; then
    sleep 90
  else
    sleep "${INTERVAL}"
  fi
done
