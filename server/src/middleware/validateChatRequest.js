const ALLOWED_ROLES = new Set(["system", "user", "assistant"]);
const ALLOWED_PROVIDERS = new Set(["openrouter", "lingya"]);
const ALLOWED_REASONING_EFFORTS = new Set(["xhigh", "high", "medium", "low", "minimal", "none"]);

export function validateChatRequest(req, _res, next) {
  const { messages, provider, model, temperature, stream, attachmentIds, reasoning, webSearch } = req.body || {};

  if (!Array.isArray(messages) || messages.length === 0) {
    const error = new Error("'messages' must be a non-empty array");
    error.statusCode = 400;
    error.code = "INVALID_CHAT_MESSAGES";
    return next(error);
  }

  for (const message of messages) {
    const roleValid = typeof message?.role === "string" && ALLOWED_ROLES.has(message.role);
    const contentValid = typeof message?.content === "string" && message.content.trim().length > 0;

    if (!roleValid || !contentValid) {
      const error = new Error("Each message must include valid 'role' and non-empty 'content'");
      error.statusCode = 400;
      error.code = "INVALID_CHAT_MESSAGE_ITEM";
      return next(error);
    }
  }

  if (provider !== undefined && (typeof provider !== "string" || !ALLOWED_PROVIDERS.has(provider))) {
    const error = new Error("'provider' must be one of: openrouter, lingya");
    error.statusCode = 400;
    error.code = "INVALID_CHAT_PROVIDER";
    return next(error);
  }

  if (model !== undefined && (typeof model !== "string" || model.trim().length === 0)) {
    const error = new Error("'model' must be a non-empty string when provided");
    error.statusCode = 400;
    error.code = "INVALID_CHAT_MODEL";
    return next(error);
  }

  if (temperature !== undefined && (typeof temperature !== "number" || temperature < 0 || temperature > 2)) {
    const error = new Error("'temperature' must be a number between 0 and 2");
    error.statusCode = 400;
    error.code = "INVALID_CHAT_TEMPERATURE";
    return next(error);
  }

  if (stream !== undefined && typeof stream !== "boolean") {
    const error = new Error("'stream' must be a boolean when provided");
    error.statusCode = 400;
    error.code = "INVALID_CHAT_STREAM";
    return next(error);
  }

  if (attachmentIds !== undefined) {
    if (!Array.isArray(attachmentIds)) {
      const error = new Error("'attachmentIds' must be an array when provided");
      error.statusCode = 400;
      error.code = "INVALID_CHAT_ATTACHMENT_IDS";
      return next(error);
    }

    if (attachmentIds.length > 4) {
      const error = new Error("A maximum of 4 attachments can be attached per message");
      error.statusCode = 400;
      error.code = "ATTACHMENT_LIMIT_EXCEEDED";
      return next(error);
    }

    const allValid = attachmentIds.every((id) => typeof id === "string" && id.trim().length > 0);
    if (!allValid) {
      const error = new Error("Each attachment id must be a non-empty string");
      error.statusCode = 400;
      error.code = "INVALID_CHAT_ATTACHMENT_ID_ITEM";
      return next(error);
    }
  }

  if (reasoning !== undefined) {
    const validReasoningObject = reasoning && typeof reasoning === "object" && !Array.isArray(reasoning);
    if (!validReasoningObject) {
      const error = new Error("'reasoning' must be an object when provided");
      error.statusCode = 400;
      error.code = "INVALID_CHAT_REASONING";
      return next(error);
    }

    const hasEffort = reasoning.effort !== undefined;
    const hasMaxTokens = reasoning.max_tokens !== undefined;

    if (hasEffort && (typeof reasoning.effort !== "string" || !ALLOWED_REASONING_EFFORTS.has(reasoning.effort))) {
      const error = new Error("'reasoning.effort' must be one of: xhigh, high, medium, low, minimal, none");
      error.statusCode = 400;
      error.code = "INVALID_CHAT_REASONING_EFFORT";
      return next(error);
    }

    if (
      hasMaxTokens &&
      (!Number.isInteger(reasoning.max_tokens) || reasoning.max_tokens <= 0 || !Number.isFinite(reasoning.max_tokens))
    ) {
      const error = new Error("'reasoning.max_tokens' must be a positive integer");
      error.statusCode = 400;
      error.code = "INVALID_CHAT_REASONING_MAX_TOKENS";
      return next(error);
    }

    if (hasEffort && hasMaxTokens) {
      const error = new Error("Provide either 'reasoning.effort' or 'reasoning.max_tokens', not both");
      error.statusCode = 400;
      error.code = "INVALID_CHAT_REASONING_CONFLICT";
      return next(error);
    }

    if (reasoning.exclude !== undefined && typeof reasoning.exclude !== "boolean") {
      const error = new Error("'reasoning.exclude' must be a boolean when provided");
      error.statusCode = 400;
      error.code = "INVALID_CHAT_REASONING_EXCLUDE";
      return next(error);
    }

    if (reasoning.enabled !== undefined && typeof reasoning.enabled !== "boolean") {
      const error = new Error("'reasoning.enabled' must be a boolean when provided");
      error.statusCode = 400;
      error.code = "INVALID_CHAT_REASONING_ENABLED";
      return next(error);
    }
  }

  if (webSearch !== undefined && typeof webSearch !== "boolean") {
    const error = new Error("'webSearch' must be a boolean when provided");
    error.statusCode = 400;
    error.code = "INVALID_CHAT_WEB_SEARCH";
    return next(error);
  }

  return next();
}
