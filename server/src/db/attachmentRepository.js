import crypto from "crypto";
import { db } from "./connection.js";

function nowIso() {
  return new Date().toISOString();
}

export function createUploadedAttachment({
  type,
  chatId,
  segmentId,
  mimeType,
  originalName,
  storagePath,
  sizeBytes,
  sha256,
  status = "uploaded",
  processingError = null,
  processedAt = null
}) {
  const id = `att-${crypto.randomUUID()}`;

  db.prepare(
    `
      INSERT INTO attachments (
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
      VALUES (
        @id,
        @chatId,
        @segmentId,
        NULL,
        @type,
        @mimeType,
        @originalName,
        @storagePath,
        @sizeBytes,
        @sha256,
        @status,
        @processingError,
        @processedAt,
        @createdAt
      )
    `
  ).run({
    id,
    type,
    chatId,
    segmentId,
    mimeType,
    originalName,
    storagePath,
    sizeBytes,
    sha256,
    status,
    processingError,
    processedAt,
    createdAt: nowIso()
  });

  return getAttachmentById(id);
}

export function getAttachmentById(id) {
  return (
    db
      .prepare(
        `
      SELECT
        id,
        chat_id AS chatId,
        segment_id AS segmentId,
        message_id AS messageId,
        type,
        mime_type AS mimeType,
        original_name AS originalName,
        storage_path AS storagePath,
        size_bytes AS sizeBytes,
        sha256,
        status,
        processing_error AS processingError,
        processed_at AS processedAt,
        created_at AS createdAt
      FROM attachments
      WHERE id = ?
      LIMIT 1
    `
      )
      .get(id) || null
  );
}

export function listAttachmentsByIds(ids) {
  if (!Array.isArray(ids) || ids.length === 0) {
    return [];
  }

  const placeholders = ids.map(() => "?").join(", ");
  const rows = db
    .prepare(
      `
      SELECT
        id,
        chat_id AS chatId,
        segment_id AS segmentId,
        message_id AS messageId,
        type,
        mime_type AS mimeType,
        original_name AS originalName,
        storage_path AS storagePath,
        size_bytes AS sizeBytes,
        sha256,
        status,
        processing_error AS processingError,
        processed_at AS processedAt,
        created_at AS createdAt
      FROM attachments
      WHERE id IN (${placeholders})
      ORDER BY created_at ASC
    `
    )
    .all(...ids);

  const byId = new Map(rows.map((row) => [row.id, row]));
  return ids.map((id) => byId.get(id)).filter(Boolean);
}

export function attachUploadedAttachmentsToMessage({ attachmentIds, messageId, chatId, segmentId }) {
  if (!Array.isArray(attachmentIds) || attachmentIds.length === 0) {
    return;
  }

  const placeholders = attachmentIds.map(() => "?").join(", ");
  db.prepare(
    `
      UPDATE attachments
      SET
        message_id = ?,
        chat_id = ?,
        segment_id = ?,
        status = CASE
          WHEN type = 'pdf' THEN 'processed'
          ELSE 'linked'
        END,
        processing_error = NULL,
        processed_at = CASE
          WHEN type = 'pdf' THEN COALESCE(processed_at, ?)
          ELSE processed_at
        END
      WHERE id IN (${placeholders})
    `
  ).run(messageId, chatId, segmentId, nowIso(), ...attachmentIds);
}

export function markAttachmentProcessingFailed({ attachmentId, processingError }) {
  db.prepare(
    `
      UPDATE attachments
      SET status = 'failed', processing_error = ?, processed_at = NULL
      WHERE id = ?
    `
  ).run(processingError || "Attachment processing failed", attachmentId);
}

export function markAttachmentProcessed({ attachmentId }) {
  db.prepare(
    `
      UPDATE attachments
      SET status = 'processed', processing_error = NULL, processed_at = ?
      WHERE id = ?
    `
  ).run(nowIso(), attachmentId);
}

export function listAttachmentsByMessageIds(messageIds) {
  if (!Array.isArray(messageIds) || messageIds.length === 0) {
    return [];
  }

  const placeholders = messageIds.map(() => "?").join(", ");
  return db
    .prepare(
      `
      SELECT
        id,
        chat_id AS chatId,
        segment_id AS segmentId,
        message_id AS messageId,
        type,
        mime_type AS mimeType,
        original_name AS originalName,
        storage_path AS storagePath,
        size_bytes AS sizeBytes,
        sha256,
        status,
        processing_error AS processingError,
        processed_at AS processedAt,
        created_at AS createdAt
      FROM attachments
      WHERE message_id IN (${placeholders})
      ORDER BY created_at ASC
    `
    )
    .all(...messageIds);
}

export function listAttachmentStoragePathsByChatId(chatId) {
  const rows = db
    .prepare(
      `
      SELECT storage_path AS storagePath
      FROM attachments
      WHERE chat_id = ?
    `
    )
    .all(chatId);

  return rows.map((row) => row.storagePath);
}
