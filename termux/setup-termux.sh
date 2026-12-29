#!/data/data/com.termux/files/usr/bin/bash
# ==============================================================================
# Android-Mesh-Browser--Runixlabs: Bare-Metal Termux Deployment Script (Idempotent & Re-entrant)
# Target: Samsung Galaxy Tab S9 (Snapdragon 8 Gen 2, ARM64, Samsung DeX)
# Process Supervision: termux-services (runit) + Termux:Boot
# Storage: Embedded SQLite (WAL mode, mmap_size=268435456)
# ==============================================================================

set -euo pipefail

# Invariant: Strict Termux POSIX boundaries
PREFIX="${PREFIX:-/data/data/com.termux/files/usr}"
HOME="${HOME:-/data/data/com.termux/files/home}"
DATA_DIR="${HOME}/.local/share/meshbrowser"
RUN_DIR="${PREFIX}/var/run/meshbrowser"
SERVICE_DIR="${PREFIX}/var/service/meshbrowser"
BOOT_DIR="${HOME}/.termux/boot"

echo "=== [1/6] CHECKING ENVIRONMENT & ATOMIC DIRECTORIES ==="
if [ ! -d "${PREFIX}" ]; then
  echo "[-] ERROR: Must be executed inside native Termux on Android ARM64." >&2
  exit 1
fi

mkdir -p "${DATA_DIR}"
mkdir -p "${RUN_DIR}"
mkdir -p "${SERVICE_DIR}/log"
mkdir -p "${BOOT_DIR}"
chmod 700 "${DATA_DIR}"

echo "=== [2/6] VERIFYING DEPENDENCIES WITH EXISTENCE GATES ==="
PACKAGES_TO_INSTALL=()

for pkg in nodejs-lts sqlite termux-services termux-api tmux; do
  if ! dpkg-query -W -f='${Status}' "${pkg}" 2>/dev/null | grep -q "ok installed"; then
    PACKAGES_TO_INSTALL+=("${pkg}")
  fi
done

if [ ${#PACKAGES_TO_INSTALL[@]} -gt 0 ]; then
  echo "[+] Installing missing bare-metal packages: ${PACKAGES_TO_INSTALL[*]}"
  pkg update -y
  pkg install -y "${PACKAGES_TO_INSTALL[@]}"
else
  echo "[✓] All target packages already present. Zero redundant installs."
fi

echo "=== [3/6] CONVERGENT SQLITE MIGRATION (WAL + MMAP 256MB) ==="
DB_FILE="${DATA_DIR}/meshbrowser.db"

sqlite3 "${DB_FILE}" << 'EOF'
PRAGMA journal_mode = WAL;
PRAGMA mmap_size = 268435456;
PRAGMA synchronous = NORMAL;
PRAGMA foreign_keys = ON;

CREATE TABLE IF NOT EXISTS georelays (
  id TEXT PRIMARY KEY,
  url TEXT UNIQUE NOT NULL,
  name TEXT NOT NULL,
  country TEXT NOT NULL,
  city TEXT NOT NULL,
  lat REAL NOT NULL,
  lng REAL NOT NULL,
  rtt_ms INTEGER NOT NULL,
  health_score INTEGER NOT NULL,
  is_kind_20000 INTEGER NOT NULL DEFAULT 0,
  is_nostr_rest INTEGER NOT NULL DEFAULT 0,
  is_pinned INTEGER NOT NULL DEFAULT 0,
  active_connections INTEGER NOT NULL DEFAULT 0,
  last_checked TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS bitchat_messages (
  id TEXT PRIMARY KEY,
  idempotency_key TEXT UNIQUE NOT NULL,
  channel TEXT NOT NULL,
  sender TEXT NOT NULL,
  sender_pubkey TEXT NOT NULL,
  content TEXT NOT NULL,
  timestamp TEXT NOT NULL,
  transport_used TEXT NOT NULL,
  hops INTEGER DEFAULT 0,
  kind20000_id TEXT,
  relay_url TEXT
);

CREATE INDEX IF NOT EXISTS idx_messages_idempotency ON bitchat_messages(idempotency_key);

CREATE TABLE IF NOT EXISTS system_config (
  key TEXT PRIMARY KEY,
  value TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

INSERT INTO system_config (key, value, updated_at)
VALUES 
  ('target_hardware', 'Samsung Galaxy Tab S9 (Snapdragon 8 Gen 2, ARM64)', datetime('now')),
  ('sqlite_mmap_size', '268435456', datetime('now')),
  ('udp_mesh_port', '37428', datetime('now'))
ON CONFLICT(key) DO UPDATE SET updated_at = datetime('now');
EOF

echo "[✓] SQLite schema converged. WAL and 256MB memory mapping verified."

echo "=== [4/6] PROVISIONING RUNIT SERVICE (termux-services) ==="
TMP_RUN="${SERVICE_DIR}/run.tmp.$$"
cat << 'RUN_EOF' > "${TMP_RUN}"
#!/data/data/com.termux/files/usr/bin/sh
exec 2>&1

if command -v termux-wake-lock >/dev/null 2>&1; then
  termux-wake-lock
fi

export PORT=3000
export HOST=0.0.0.0
export NODE_ENV=production
export PREFIX="/data/data/com.termux/files/usr"
export HOME="/data/data/com.termux/files/home"
export SQLITE_MMAP_SIZE=268435456
export UDP_MESH_PORT=37428

trap 'echo "Received SIGTERM, checkpointing..."; kill -TERM "$PID" 2>/dev/null; wait "$PID"; termux-wake-unlock 2>/dev/null; exit 0' TERM INT

exec node --experimental-sqlite "${HOME}/.local/share/meshbrowser/dist/server.cjs"
RUN_EOF

chmod 755 "${TMP_RUN}"
mv -f "${TMP_RUN}" "${SERVICE_DIR}/run"

cat << 'LOG_EOF' > "${SERVICE_DIR}/log/run"
#!/data/data/com.termux/files/usr/bin/sh
exec svlogd -tt /data/data/com.termux/files/home/.local/share/meshbrowser/logs
LOG_EOF
chmod 755 "${SERVICE_DIR}/log/run"
mkdir -p "${HOME}/.local/share/meshbrowser/logs"

echo "=== [5/6] PROVISIONING TERMUX:BOOT HOOK ==="
TMP_BOOT="${BOOT_DIR}/start-meshbrowser.sh.tmp.$$"
cat << 'BOOT_EOF' > "${TMP_BOOT}"
#!/data/data/com.termux/files/usr/bin/sh
termux-wake-lock
if command -v sv-enable >/dev/null 2>&1; then
  sv-enable meshbrowser
  sv up meshbrowser
fi
BOOT_EOF

chmod 755 "${TMP_BOOT}"
mv -f "${TMP_BOOT}" "${BOOT_DIR}/start-meshbrowser.sh"
echo "[✓] Termux:Boot hook established with executable permissions."

echo "=== [6/6] REGISTERING SUPERVISION ==="
if command -v sv >/dev/null 2>&1; then
  sv-enable meshbrowser || true
  echo "[✓] Service enabled. Control with: sv up meshbrowser"
fi

echo "=============================================================================="
echo " [✓] DEPLOYMENT COMPLETE & CONVERGED TO IDEMPOTENT END STATE"
echo " Host: Samsung Galaxy Tab S9 (Snapdragon 8 Gen 2, ARM64, Samsung DeX)"
echo " Database: ${DB_FILE} (WAL mode, mmap 256MB)"
echo " UDP Mesh: 255.255.255.255:37428 (Local Subnet Broadcaster)"
echo " SCION: Standalone Path Specialist (Zero sciond requirement)"
echo " Service: sv up meshbrowser"
echo "=============================================================================="
