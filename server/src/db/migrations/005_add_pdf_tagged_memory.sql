PRAGMA foreign_keys = OFF;

CREATE TABLE IF NOT EXISTS attachments_v2 (
  id TEXT PRIMARY KEY,
  chat_id TEXT NOT NULL,
  segment_id TEXT NOT NULL,
  message_id INTEGER,
  type TEXT NOT NULL CHECK(type IN ('image', 'pdf')),
  mime_type TEXT NOT NULL,
  original_name TEXT NOT NULL,
  storage_path TEXT NOT NULL,
  size_bytes INTEGER NOT NULL,
  sha256 TEXT NOT NULL,
  status TEXT NOT NULL CHECK(status IN ('uploaded', 'linked', 'processed', 'failed')),
  processing_error TEXT,
  processed_at TEXT,
  created_at TEXT NOT NULL,
  FOREIGN KEY(chat_id) REFERENCES chats(id) ON DELETE CASCADE,
  FOREIGN KEY(segment_id) REFERENCES segments(id) ON DELETE CASCADE,
  FOREIGN KEY(message_id) REFERENCES messages(id) ON DELETE SET NULL
);

INSERT INTO attachments_v2 (
  id,
  chat_id,
  segment_id,
  message_id,
  type,
  mime_type,
  original_name,
  storage_path,
  size_bytes,
  sha256,
  status,
  processing_error,
  processed_at,
  created_at
)
SELECT
  id,
  chat_id,
  segment_id,
  message_id,
  type,
  mime_type,
  original_name,
  storage_path,
  size_bytes,
  sha256,
  status,
  NULL,
  NULL,
  created_at
FROM attachments;

DROP TABLE attachments;
ALTER TABLE attachments_v2 RENAME TO attachments;

CREATE INDEX IF NOT EXISTS idx_attachments_segment ON attachments(segment_id);
CREATE INDEX IF NOT EXISTS idx_attachments_message ON attachments(message_id);
CREATE INDEX IF NOT EXISTS idx_attachments_chat ON attachments(chat_id);
CREATE INDEX IF NOT EXISTS idx_attachments_type_status ON attachments(type, status);

CREATE TABLE IF NOT EXISTS attachment_chunks (
  id TEXT PRIMARY KEY,
  attachment_id TEXT NOT NULL,
  page_number INTEGER NOT NULL,
  chunk_index INTEGER NOT NULL,
  content TEXT NOT NULL,
  token_estimate INTEGER NOT NULL,
  created_at TEXT NOT NULL,
  FOREIGN KEY(attachment_id) REFERENCES attachments(id) ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS idx_attachment_chunks_attachment ON attachment_chunks(attachment_id);
CREATE INDEX IF NOT EXISTS idx_attachment_chunks_page ON attachment_chunks(attachment_id, page_number, chunk_index);

CREATE TABLE IF NOT EXISTS memory_records (
  id TEXT PRIMARY KEY,
  chat_id TEXT NOT NULL,
  segment_id TEXT NOT NULL,
  source_type TEXT NOT NULL CHECK(source_type IN ('conversation', 'external_pdf')),
  source_ref_id TEXT,
  origin_message_id INTEGER,
  label TEXT NOT NULL,
  content TEXT NOT NULL,
  token_estimate INTEGER NOT NULL,
  meta_json TEXT,
  created_at TEXT NOT NULL,
  FOREIGN KEY(chat_id) REFERENCES chats(id) ON DELETE CASCADE,
  FOREIGN KEY(segment_id) REFERENCES segments(id) ON DELETE CASCADE,
  FOREIGN KEY(source_ref_id) REFERENCES attachments(id) ON DELETE CASCADE,
  FOREIGN KEY(origin_message_id) REFERENCES messages(id) ON DELETE SET NULL
);

CREATE INDEX IF NOT EXISTS idx_memory_records_chat_source ON memory_records(chat_id, source_type, created_at);
CREATE INDEX IF NOT EXISTS idx_memory_records_source_ref ON memory_records(source_ref_id);
CREATE INDEX IF NOT EXISTS idx_memory_records_origin_message ON memory_records(origin_message_id);
CREATE INDEX IF NOT EXISTS idx_memory_records_segment ON memory_records(segment_id);

CREATE TABLE IF NOT EXISTS memory_record_embeddings (
  id TEXT PRIMARY KEY,
  memory_record_id TEXT NOT NULL,
  model TEXT NOT NULL,
  embedding_json TEXT NOT NULL,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  UNIQUE(memory_record_id, model),
  FOREIGN KEY(memory_record_id) REFERENCES memory_records(id) ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS idx_memory_embeddings_model ON memory_record_embeddings(model);

PRAGMA foreign_keys = ON;
