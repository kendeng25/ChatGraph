import { Router } from "express";
import { createNewChat, deleteChat, listChatsForSession, switchActiveChat } from "../services/segmentService.js";

const chatsRouter = Router();

chatsRouter.get("/chats", (_req, res) => {
  const data = listChatsForSession();
  res.json(data);
});

chatsRouter.post("/chats", (req, res, next) => {
  try {
    const { name } = req.body || {};

    if (name !== undefined && (typeof name !== "string" || name.trim().length === 0)) {
      const error = new Error("'name' must be a non-empty string when provided");
      error.statusCode = 400;
      error.code = "INVALID_CHAT_NAME";
      throw error;
    }

    const result = createNewChat({ name });
    res.status(201).json(result);
  } catch (error) {
    next(error);
  }
});

chatsRouter.post("/chats/switch", (req, res, next) => {
  try {
    const { chatId } = req.body || {};

    if (typeof chatId !== "string" || chatId.trim().length === 0) {
      const error = new Error("'chatId' must be a non-empty string");
      error.statusCode = 400;
      error.code = "INVALID_CHAT_ID";
      throw error;
    }

    const result = switchActiveChat({ chatId });
    res.json(result);
  } catch (error) {
    next(error);
  }
});

chatsRouter.delete("/chats/:chatId", (req, res, next) => {
  try {
    const { chatId } = req.params;

    if (typeof chatId !== "string" || chatId.trim().length === 0) {
      const error = new Error("'chatId' must be a non-empty string");
      error.statusCode = 400;
      error.code = "INVALID_CHAT_ID";
      throw error;
    }

    const result = deleteChat({ chatId });
    res.json(result);
  } catch (error) {
    next(error);
  }
});

export default chatsRouter;
