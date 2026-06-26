import crypto from "crypto";
import { db } from "./connection.js";

function nowIso() {
  return new Date().toISOString();
}

export function createPdfDocument({
  attachmentId,
  chatId,
  segmentId,
  originMessageId = null,
  fileName,
  summary,
  keywords = [],
  summaryStatus = "ready",
  summaryError = null
}) {
  const id = `doc-${crypto.randomUUID()}`;
  const row = db
    .prepare(
      `
        SELECT COALESCE(MAX(doc_index_in_chat), 0) AS maxIndex
        FROM pdf_documents
        WHERE chat_id = ?
      `
    )
    .get(chatId);
  const nextIndex = Number(row?.maxIndex || 0) + 1;
  const now = nowIso();

  db.prepare(
    `
      INSERT INTO pdf_documents (
        id,
        attachment_id,
        chat_id,
        segment_id,
        origin_message_id,
        file_name,
        doc_index_in_chat,
        summary,
        keywords_json,
        summary_status,
        summary_error,
        created_at,
        updated_at
      ) VALUES (
        @id,
        @attachmentId,
        @chatId,
        @segmentId,
        @originMessageId,
        @fileName,
        @docIndexInChat,
        @summary,
        @keywordsJson,
        @summaryStatus,
        @summaryError,
        @createdAt,
        @updatedAt
      )
    `
  ).run({
    id,
    attachmentId,
    chatId,
    segmentId,
    originMessageId,
    fileName,
    docIndexInChat: nextIndex,
    summary,
    keywordsJson: JSON.stringify(Array.isArray(keywords) ? keywords : []),
    summaryStatus,
    summaryError,
    createdAt: now,
    updatedAt: now
  });

  return getPdfDocumentByAttachmentId(attachmentId);
}

export function getPdfDocumentByAttachmentId(attachmentId) {
  return (
    db
      .prepare(
        `
        SELECT
          id,
          attachment_id AS attachmentId,
          chat_id AS chatId,
          segment_id AS segmentId,
          origin_message_id AS originMessageId,
          file_name AS fileName,
          doc_index_in_chat AS docIndexInChat,
          summary,
          keywords_json AS keywordsJson,
          summary_status AS summaryStatus,
          summary_error AS summaryError,
          created_at AS createdAt,
          updated_at AS updatedAt
        FROM pdf_documents
        WHERE attachment_id = ?
        LIMIT 1
      `
      )
      .get(attachmentId) || null
  );
}

export function listPdfDocumentsByChat(chatId) {
  return db
    .prepare(
      `
        SELECT
          id,
          attachment_id AS attachmentId,
          chat_id AS chatId,
          segment_id AS segmentId,
          origin_message_id AS originMessageId,
          file_name AS fileName,
          doc_index_in_chat AS docIndexInChat,
          summary,
          keywords_json AS keywordsJson,
          summary_status AS summaryStatus,
          summary_error AS summaryError,
          created_at AS createdAt,
          updated_at AS updatedAt
        FROM pdf_documents
        WHERE chat_id = ?
        ORDER BY doc_index_in_chat ASC
      `
    )
    .all(chatId);
}

export function setOriginMessageForPdfDocument({ attachmentId, messageId }) {
  db.prepare(
    `
      UPDATE pdf_documents
      SET origin_message_id = ?, updated_at = ?
      WHERE attachment_id = ?
    `
  ).run(messageId, nowIso(), attachmentId);
}

export function listDocumentEmbeddingsByDocIds({ documentIds, model }) {
  if (!Array.isArray(documentIds) || documentIds.length === 0) {
    return [];
  }

  const placeholders = documentIds.map(() => "?").join(", ");
  return db
    .prepare(
      `
        SELECT
          document_id AS documentId,
          embedding_json AS embeddingJson
        FROM pdf_document_embeddings
        WHERE model = ?
          AND document_id IN (${placeholders})
      `
    )
    .all(model, ...documentIds);
}

export function upsertDocumentEmbeddings({ model, rows }) {
  if (!Array.isArray(rows) || rows.length === 0) {
    return;
  }

  const statement = db.prepare(
    `
      INSERT INTO pdf_document_embeddings (
        id,
        document_id,
        model,
        embedding_json,
        created_at,
        updated_at
      ) VALUES (
        @id,
        @documentId,
        @model,
        @embeddingJson,
        @createdAt,
        @updatedAt
      )
      ON CONFLICT(document_id, model)
      DO UPDATE SET
        embedding_json = excluded.embedding_json,
        updated_at = excluded.updated_at
    `
  );

  const writeMany = db.transaction((items) => {
    const now = nowIso();
    for (const item of items) {
      statement.run({
        id: `docemb-${crypto.randomUUID()}`,
        documentId: item.documentId,
        model,
        embeddingJson: JSON.stringify(item.embedding),
        createdAt: now,
        updatedAt: now
      });
    }
  });

  writeMany(rows);
}
