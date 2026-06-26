CREATE TABLE IF NOT EXISTS migrations (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL UNIQUE,
  applied_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS segments (
  id TEXT PRIMARY KEY,
  type TEXT NOT NULL CHECK(type IN ('root', 'fork', 'merge', 'tip')),
  label TEXT NOT NULL,
  summary TEXT,
  created_at TEXT NOT NULL,
  created_by TEXT NOT NULL CHECK(created_by IN ('user', 'agent'))
);

CREATE TABLE IF NOT EXISTS segment_links (
  parent_segment_id TEXT NOT NULL,
  child_segment_id TEXT NOT NULL,
  created_at TEXT NOT NULL,
  PRIMARY KEY (parent_segment_id, child_segment_id),
  FOREIGN KEY(parent_segment_id) REFERENCES segments(id) ON DELETE CASCADE,
  FOREIGN KEY(child_segment_id) REFERENCES segments(id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS messages (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  segment_id TEXT NOT NULL,
  role TEXT NOT NULL CHECK(role IN ('system', 'user', 'assistant')),
  content TEXT NOT NULL,
  created_at TEXT NOT NULL,
  FOREIGN KEY(segment_id) REFERENCES segments(id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS session_state (
  session_id TEXT PRIMARY KEY,
  active_segment_id TEXT NOT NULL,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  FOREIGN KEY(active_segment_id) REFERENCES segments(id)
);

CREATE INDEX IF NOT EXISTS idx_messages_segment_created_at
  ON messages(segment_id, created_at);

CREATE INDEX IF NOT EXISTS idx_segment_links_parent
  ON segment_links(parent_segment_id);

CREATE INDEX IF NOT EXISTS idx_segment_links_child
  ON segment_links(child_segment_id);
