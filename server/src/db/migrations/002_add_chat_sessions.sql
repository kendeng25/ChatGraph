CREATE TABLE IF NOT EXISTS chats (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  root_segment_id TEXT NOT NULL,
  active_segment_id TEXT NOT NULL,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

ALTER TABLE segments ADD COLUMN chat_id TEXT;

UPDATE segments
SET chat_id = 'chat-legacy'
WHERE chat_id IS NULL;

INSERT OR IGNORE INTO chats (id, name, root_segment_id, active_segment_id, created_at, updated_at)
VALUES (
  'chat-legacy',
  'chat-legacy',
  COALESCE((SELECT id FROM segments ORDER BY created_at ASC LIMIT 1), 'seg-root'),
  COALESCE((SELECT active_segment_id FROM session_state WHERE session_id = 'default'), (SELECT id FROM segments ORDER BY created_at ASC LIMIT 1), 'seg-root'),
  COALESCE((SELECT created_at FROM session_state WHERE session_id = 'default'), CURRENT_TIMESTAMP),
  COALESCE((SELECT updated_at FROM session_state WHERE session_id = 'default'), CURRENT_TIMESTAMP)
);

ALTER TABLE session_state ADD COLUMN active_chat_id TEXT;

UPDATE session_state
SET active_chat_id = 'chat-legacy'
WHERE active_chat_id IS NULL;

CREATE INDEX IF NOT EXISTS idx_segments_chat_id ON segments(chat_id);
