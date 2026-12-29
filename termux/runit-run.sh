#!/data/data/com.termux/files/usr/bin/sh
exec 2>&1

# Invariant: Battery & lifecycle survivability on Snapdragon 8 Gen 2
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

# Clean POSIX signal trapping
trap 'echo "[runit] SIGTERM received. Checkpointing SQLite..."; termux-wake-unlock 2>/dev/null; exit 0' TERM INT

exec node --experimental-sqlite /data/data/com.termux/files/home/.local/share/meshbrowser/dist/server.cjs
