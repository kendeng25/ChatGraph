import crypto from "crypto";
import fs from "fs";
import path from "path";
import { fileURLToPath } from "url";
import { Router } from "express";
import multer from "multer";
import {
  createAttachmentFromUpload,
  getAttachmentByIdForApi,
  getAttachmentPublicView
} from "../services/attachmentService.js";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const tempDir = path.resolve(__dirname, "../../uploads/temp");
if (!fs.existsSync(tempDir)) {
  fs.mkdirSync(tempDir, { recursive: true });
}

const attachmentsRouter = Router();
const upload = multer({
  storage: multer.diskStorage({
    destination: (_req, _file, cb) => cb(null, tempDir),
    filename: (_req, file, cb) => {
      const ext = path.extname(file.originalname || "").toLowerCase();
      cb(null, `${Date.now()}-${crypto.randomUUID()}${ext}`);
    }
  }),
  limits: {
    fileSize: 100 * 1024 * 1024 // 100MB hard cap; business validation enforces lower limits
  }
});

attachmentsRouter.post("/attachments", upload.single("file"), async (req, res, next) => {
  try {
    const attachment = await createAttachmentFromUpload(req.file);
    res.status(201).json({
      attachment: getAttachmentPublicView(attachment)
    });
  } catch (error) {
    next(error);
  }
});

attachmentsRouter.get("/attachments/:id", (req, res, next) => {
  try {
    const attachment = getAttachmentByIdForApi(req.params.id);
    if (!attachment) {
      const error = new Error("Attachment not found");
      error.statusCode = 404;
      error.code = "ATTACHMENT_NOT_FOUND";
      throw error;
    }

    res.json({
      attachment: getAttachmentPublicView(attachment)
    });
  } catch (error) {
    next(error);
  }
});

export default attachmentsRouter;
