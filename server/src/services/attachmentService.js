import crypto from "crypto";
import fs from "fs";
import path from "path";
import { fileURLToPath } from "url";
import {
  attachUploadedAttachmentsToMessage,
  createUploadedAttachment,
  getAttachmentById,
  listAttachmentsByIds,
  listAttachmentsByMessageIds,
  markAttachmentProcessed,
  markAttachmentProcessingFailed
} from "../db/attachmentRepository.js";
import { ingestPdfAttachment, linkPdfMemoryToMessage } from "./pdfIngestionService.js";
import { appConfig } from "../config/appConfig.js";
import { listChatsForSession, getActiveSegment } from "./segmentService.js";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const imageUploadsDir = path.resolve(__dirname, "../../uploads/images");
const pdfUploadsDir = path.resolve(__dirname, "../../uploads/pdfs");

const ALLOWED_IMAGE_MIME = new Set(["image/png", "image/jpeg", "image/webp"]);
const MAX_IMAGE_SIZE = 8 * 1024 * 1024;
const ALLOWED_PDF_MIME = new Set(["application/pdf"]);

function ensureUploadDir(targetDir) {
  if (!fs.existsSync(targetDir)) {
    fs.mkdirSync(targetDir, { recursive: true });
  }
}

function buildStoredFileName(originalName) {
  const ext = path.extname(originalName || "").toLowerCase();
  return `${Date.now()}-${crypto.randomUUID()}${ext}`;
}

function sha256(buffer) {
  return crypto.createHash("sha256").update(buffer).digest("hex");
}

export function validateImageUpload(file) {
  if (!file) {
    const error = new Error("Image file is required");
    error.statusCode = 400;
    error.code = "ATTACHMENT_FILE_REQUIRED";
    throw error;
  }

  if (!ALLOWED_IMAGE_MIME.has(file.mimetype)) {
    const error = new Error("Unsupported image type. Allowed: PNG, JPEG, WEBP");
    error.statusCode = 400;
    error.code = "ATTACHMENT_INVALID_MIME";
    throw error;
  }

  if (file.size > MAX_IMAGE_SIZE) {
    const error = new Error("Image exceeds 8MB limit");
    error.statusCode = 400;
    error.code = "ATTACHMENT_SIZE_EXCEEDED";
    throw error;
  }
}

export function validatePdfUpload(file) {
  if (!file) {
    const error = new Error("PDF file is required");
    error.statusCode = 400;
    error.code = "ATTACHMENT_FILE_REQUIRED";
    throw error;
  }

  if (!ALLOWED_PDF_MIME.has(file.mimetype)) {
    const error = new Error("Unsupported PDF type. Allowed: application/pdf");
    error.statusCode = 400;
    error.code = "ATTACHMENT_INVALID_MIME";
    throw error;
  }

  const maxPdfSize = appConfig.attachments.pdf.maxSizeMB * 1024 * 1024;
  if (file.size > maxPdfSize) {
    const error = new Error(`PDF exceeds ${appConfig.attachments.pdf.maxSizeMB}MB limit`);
    error.statusCode = 400;
    error.code = "ATTACHMENT_SIZE_EXCEEDED";
    throw error;
  }
}

export function createImageAttachmentFromUpload(file) {
  validateImageUpload(file);
  ensureUploadDir(imageUploadsDir);

  const activeSegment = getActiveSegment();
  const chatState = listChatsForSession();

  const fileName = buildStoredFileName(file.originalname);
  const absolutePath = path.join(imageUploadsDir, fileName);
  fs.renameSync(file.path, absolutePath);

  const raw = fs.readFileSync(absolutePath);

  const attachment = createUploadedAttachment({
    type: "image",
    chatId: chatState.activeChatId,
    segmentId: activeSegment.id,
    mimeType: file.mimetype,
    originalName: file.originalname || fileName,
    storagePath: absolutePath,
    sizeBytes: file.size,
    sha256: sha256(raw)
  });

  return attachment;
}

export async function createPdfAttachmentFromUpload(file) {
  if (!appConfig.attachments.pdf.enabled) {
    const error = new Error("PDF attachments are disabled by configuration");
    error.statusCode = 400;
    error.code = "PDF_ATTACHMENT_DISABLED";
    throw error;
  }

  validatePdfUpload(file);
  ensureUploadDir(pdfUploadsDir);

  const activeSegment = getActiveSegment();
  const chatState = listChatsForSession();

  const fileName = buildStoredFileName(file.originalname);
  const absolutePath = path.join(pdfUploadsDir, fileName);
  fs.renameSync(file.path, absolutePath);

  const raw = fs.readFileSync(absolutePath);

  const attachment = createUploadedAttachment({
    type: "pdf",
    chatId: chatState.activeChatId,
    segmentId: activeSegment.id,
    mimeType: file.mimetype,
    originalName: file.originalname || fileName,
    storagePath: absolutePath,
    sizeBytes: file.size,
    sha256: sha256(raw),
    status: "uploaded"
  });

  // Fire-and-forget: start PDF ingestion in background, return immediately
  ingestPdfAttachment({
    attachment,
    fileBuffer: raw,
    chatId: chatState.activeChatId,
    segmentId: activeSegment.id
  })
    .then(() => {
      markAttachmentProcessed({ attachmentId: attachment.id });
    })
    .catch((error) => {
      markAttachmentProcessingFailed({ attachmentId: attachment.id, processingError: error.message });
    });

  return getAttachmentById(attachment.id);
}

export async function createAttachmentFromUpload(file) {
  if (!file) {
    const error = new Error("Attachment file is required");
    error.statusCode = 400;
    error.code = "ATTACHMENT_FILE_REQUIRED";
    throw error;
  }

  // Fix multer/busboy Latin-1 filename encoding for non-ASCII characters (e.g. CJK)
  // multer's busboy parses Content-Disposition filename as Latin-1 by default,
  // so we re-interpret the bytes as UTF-8 to recover the original filename.
  file.originalname = Buffer.from(file.originalname, "latin1").toString("utf8");

  if (ALLOWED_IMAGE_MIME.has(file?.mimetype)) {
    return createImageAttachmentFromUpload(file);
  }

  if (ALLOWED_PDF_MIME.has(file?.mimetype)) {
    return createPdfAttachmentFromUpload(file);
  }

  const error = new Error("Unsupported attachment type. Allowed: PNG, JPEG, WEBP, PDF");
  error.statusCode = 400;
  error.code = "ATTACHMENT_INVALID_MIME";
  throw error;
}

export function listAttachmentRecordsByIds(ids) {
  return listAttachmentsByIds(ids);
}

export function assertAttachmentOwnership({ attachment, activeChatId }) {
  if (attachment.chatId !== activeChatId) {
    const error = new Error("Attachment does not belong to active chat");
    error.statusCode = 400;
    error.code = "ATTACHMENT_CHAT_MISMATCH";
    throw error;
  }
}

export function linkAttachmentsToMessage({ attachmentIds, messageId, activeChatId, activeSegmentId }) {
  if (!Array.isArray(attachmentIds) || attachmentIds.length === 0) {
    return;
  }

  const attachmentRecords = listAttachmentsByIds(attachmentIds);
  if (attachmentRecords.length !== attachmentIds.length) {
    const error = new Error("One or more attachments were not found");
    error.statusCode = 404;
    error.code = "ATTACHMENT_NOT_FOUND";
    throw error;
  }

  for (const attachment of attachmentRecords) {
    assertAttachmentOwnership({ attachment, activeChatId });
    if (attachment.messageId) {
      const error = new Error("Attachment already linked to another message");
      error.statusCode = 409;
      error.code = "ATTACHMENT_ALREADY_LINKED";
      throw error;
    }
  }

  attachUploadedAttachmentsToMessage({
    attachmentIds,
    messageId,
    chatId: activeChatId,
    segmentId: activeSegmentId
  });

  for (const attachment of attachmentRecords) {
    if (attachment.type === "pdf") {
      linkPdfMemoryToMessage({
        attachmentId: attachment.id,
        messageId
      });
    }
  }
}

export function listAttachmentsForMessages(messageIds) {
  return listAttachmentsByMessageIds(messageIds);
}

export function getAttachmentPublicView(attachment) {
  return {
    id: attachment.id,
    type: attachment.type,
    mimeType: attachment.mimeType,
    originalName: attachment.originalName,
    sizeBytes: attachment.sizeBytes,
    status: attachment.status,
    processingError: attachment.processingError,
    createdAt: attachment.createdAt
  };
}

export function getAttachmentByIdForApi(id) {
  return getAttachmentById(id);
}

export function attachmentToDataUrl(attachment) {
  if (attachment?.type !== "image") {
    return null;
  }

  if (!attachment?.storagePath || !fs.existsSync(attachment.storagePath)) {
    return null;
  }

  const raw = fs.readFileSync(attachment.storagePath);
  const encoded = raw.toString("base64");
  return `data:${attachment.mimeType};base64,${encoded}`;
}
