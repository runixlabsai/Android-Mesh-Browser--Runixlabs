-- ==============================================================================
-- Android-Mesh-Browser--Runixlabs Pure Idempotent SQLite Migration Schema
-- Target: Samsung Galaxy Tab S9 (Snapdragon 8 Gen 2, ARM64, Samsung DeX)
-- Tuning: WAL Mode + 256MB Memory-Mapped I/O (PRAGMA mmap_size = 268435456)
-- ==============================================================================

PRAGMA journal_mode = WAL;
PRAGMA mmap_size = 268435456;
PRAGMA synchronous = NORMAL;
PRAGMA foreign_keys = ON;
PRAGMA temp_store = MEMORY;

-- Georelays Discovery Pool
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

CREATE INDEX IF NOT EXISTS idx_georelays_rtt ON georelays(rtt_ms);
CREATE INDEX IF NOT EXISTS idx_georelays_pinned ON georelays(is_pinned);

-- BitChat Message Queue with Deterministic SHA-256 Deduplication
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

CREATE INDEX IF NOT EXISTS idx_messages_channel ON bitchat_messages(channel);
CREATE INDEX IF NOT EXISTS idx_messages_idempotency ON bitchat_messages(idempotency_key);

-- Mesh & Subnet Peers
CREATE TABLE IF NOT EXISTS mesh_peers (
  id TEXT PRIMARY KEY,
  alias TEXT NOT NULL,
  transport TEXT NOT NULL,
  rssi INTEGER NOT NULL,
  hops INTEGER NOT NULL,
  last_seen TEXT NOT NULL,
  active_channels TEXT NOT NULL,
  battery_percent INTEGER NOT NULL
);

-- Standalone SCION Path Cache
CREATE TABLE IF NOT EXISTS scion_paths (
  id TEXT PRIMARY KEY,
  isd_as TEXT NOT NULL,
  hops_json TEXT NOT NULL,
  latency_ms INTEGER NOT NULL,
  bandwidth_mbps INTEGER NOT NULL,
  mtu INTEGER NOT NULL,
  crypto_valid INTEGER NOT NULL DEFAULT 1,
  score REAL NOT NULL,
  selected INTEGER NOT NULL DEFAULT 0,
  last_probed TEXT NOT NULL
);

-- Idempotent Configuration Metadata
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
ON CONFLICT(key) DO UPDATE SET 
  value = excluded.value, 
  updated_at = datetime('now');
