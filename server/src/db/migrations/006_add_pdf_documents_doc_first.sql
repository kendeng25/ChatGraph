CREATE TABLE IF NOT EXISTS pdf_documents (
  id TEXT PRIMARY KEY,
  attachment_id TEXT NOT NULL UNIQUE,
  chat_id TEXT NOT NULL,
  segment_id TEXT NOT NULL,
  origin_message_id INTEGER,
  file_name TEXT NOT NULL,
  doc_index_in_chat INTEGER NOT NULL,
  summary TEXT NOT NULL,
  keywords_json TEXT,
  summary_status TEXT NOT NULL DEFAULT 'ready' CHECK(summary_status IN ('pending', 'ready', 'failed')),
  summary_error TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  FOREIGN KEY(attachment_id) REFERENCES attachments(id) ON DELETE CASCADE,
  FOREIGN KEY(chat_id) REFERENCES chats(id) ON DELETE CASCADE,
  FOREIGN KEY(segment_id) REFERENCES segments(id) ON DELETE CASCADE,
  FOREIGN KEY(origin_message_id) REFERENCES messages(id) ON DELETE SET NULL
);

CREATE INDEX IF NOT EXISTS idx_pdf_documents_chat ON pdf_documents(chat_id, created_at);
CREATE INDEX IF NOT EXISTS idx_pdf_documents_origin_message ON pdf_documents(origin_message_id);
CREATE INDEX IF NOT EXISTS idx_pdf_documents_segment ON pdf_documents(segment_id);

CREATE TABLE IF NOT EXISTS pdf_document_embeddings (
  id TEXT PRIMARY KEY,
  document_id TEXT NOT NULL,
  model TEXT NOT NULL,
  embedding_json TEXT NOT NULL,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  UNIQUE(document_id, model),
  FOREIGN KEY(document_id) REFERENCES pdf_documents(id) ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS idx_pdf_document_embeddings_model ON pdf_document_embeddings(model);
