#!/data/data/com.termux/files/usr/bin/sh
# ==============================================================================
# Termux:Boot Hook for Android-Mesh-Browser--Runixlabs Autonomous Edge Node
# Place at: /data/data/com.termux/files/home/.termux/boot/start-meshbrowser.sh
# ==============================================================================

termux-wake-lock
if command -v sv-enable >/dev/null 2>&1; then
  sv-enable meshbrowser
  sv up meshbrowser
fi
