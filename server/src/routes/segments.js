import { Router } from "express";
import { getAttachmentPublicView, listAttachmentsForMessages } from "../services/attachmentService.js";
import { listSearchItemsByMessageIds } from "../db/messageRepository.js";
import { validateForkRequest } from "../middleware/validateForkRequest.js";
import { validateMergeRequest } from "../middleware/validateMergeRequest.js";
import { validateSwitchRequest } from "../middleware/validateSwitchRequest.js";
import {
  createForkSegment,
  createMergeSegment,
  deleteSegmentSubtree,
  listMessagesForSegment,
  listSegmentSummaries,
  renameSegment,
  switchActiveSegment
} from "../services/segmentService.js";

const segmentsRouter = Router();

segmentsRouter.get("/segments", (_req, res) => {
  const data = listSegmentSummaries();
  res.json(data);
});

segmentsRouter.get("/segments/:id/messages", (req, res, next) => {
  try {
    const messages = listMessagesForSegment(req.params.id);
    const messageIds = messages.map((message) => message.id);
    const attachments = listAttachmentsForMessages(messageIds);
    const searchItemRows = listSearchItemsByMessageIds(messageIds);

    const byMessageId = new Map();
    for (const attachment of attachments) {
      if (!byMessageId.has(attachment.messageId)) {
        byMessageId.set(attachment.messageId, []);
      }
      byMessageId.get(attachment.messageId).push(getAttachmentPublicView(attachment));
    }

    const searchMap = new Map();
    for (const row of searchItemRows) {
      try {
        const parsed = typeof row.searchItems === "string" ? JSON.parse(row.searchItems) : row.searchItems;
        if (Array.isArray(parsed) && parsed.length > 0) {
          searchMap.set(row.messageId, parsed);
        }
      } catch {
        // ignore malformed JSON
      }
    }

    res.json({
      segmentId: req.params.id,
      messages: messages.map((message) => ({
        id: message.id,
        segmentId: message.segmentId,
        role: message.role,
        content: message.content,
        thinking: message.thinking || undefined,
        displayItems: searchMap.get(message.id) || undefined,
        created_at: message.createdAt,
        attachments: byMessageId.get(message.id) || []
      }))
    });
  } catch (error) {
    next(error);
  }
});

segmentsRouter.post("/segments/:id/fork", validateForkRequest, (req, res, next) => {
  try {
    const result = createForkSegment({
      parentSegmentId: req.params.id,
      label: req.body?.label,
      forkFromMessageId: req.body?.forkFromMessageId,
      createdBy: "user"
    });

    res.status(201).json(result);
  } catch (error) {
    next(error);
  }
});

segmentsRouter.post("/segments/switch", validateSwitchRequest, (req, res, next) => {
  try {
    const result = switchActiveSegment({ segmentId: req.body.segmentId });
    res.json(result);
  } catch (error) {
    next(error);
  }
});

segmentsRouter.post("/segments/merge", validateMergeRequest, (req, res, next) => {
  try {
    const result = createMergeSegment({
      parentSegmentIds: req.body.parentSegmentIds,
      label: req.body.label,
      parentAnchors: req.body.parentAnchors,
      createdBy: "user"
    });

    res.status(201).json(result);
  } catch (error) {
    next(error);
  }
});

segmentsRouter.patch("/segments/:id", (req, res, next) => {
  try {
    const { label } = req.body || {};

    if (typeof label !== "string" || label.trim().length === 0) {
      const error = new Error("'label' must be a non-empty string");
      error.statusCode = 400;
      error.code = "INVALID_SEGMENT_LABEL";
      throw error;
    }

    const result = renameSegment({
      segmentId: req.params.id,
      label
    });

    res.json(result);
  } catch (error) {
    next(error);
  }
});

segmentsRouter.delete("/segments/:id", (req, res, next) => {
  try {
    const result = deleteSegmentSubtree({ segmentId: req.params.id });
    res.json(result);
  } catch (error) {
    next(error);
  }
});

export default segmentsRouter;
