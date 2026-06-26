import crypto from "crypto";
import { Router } from "express";
import { appConfig } from "../config/appConfig.js";
import { validateChatRequest } from "../middleware/validateChatRequest.js";
import { createChatCompletion, createChatCompletionStream } from "../services/openrouterClient.js";
import {
  attachmentToDataUrl,
  assertAttachmentOwnership,
  getAttachmentPublicView,
  linkAttachmentsToMessage,
  listAttachmentRecordsByIds,
  listAttachmentsForMessages
} from "../services/attachmentService.js";
import { buildExternalPdfContextMessages } from "../services/externalMemoryRetrievalService.js";
import { buildFirstTurnPdfFulltextContext } from "../services/pdfFulltextInjectionService.js";
import {
  addMessageToActiveSegment,
  buildContextForActiveSegment,
  getActiveSegment,
  listMessagesForSegment,
  listChatsForSession
} from "../services/segmentService.js";
import { searchWeb } from "../services/webSearchService.js";
import { setMessageSearchResults, listSearchItemsByMessageIds } from "../db/messageRepository.js";

const chatRouter = Router();
const chatDiagnosticsEnabled = process.env.CHATTREE_CHAT_DIAGNOSTICS !== "0";

function nowMs() {
  return Date.now();
}

function createRequestTracer({ requestId, provider, model, streamRequested, attachmentCount }) {
  const startedAt = nowMs();

  function trace(phase, details = {}) {
    if (!chatDiagnosticsEnabled) {
      return;
    }

    const elapsedMs = nowMs() - startedAt;
    const payload = {
      requestId,
      phase,
      elapsedMs,
      provider,
      model,
      streamRequested,
      attachmentCount,
      ...details
    };

    console.info(`[chat-diagnostics] ${JSON.stringify(payload)}`);
  }

  return {
    trace,
    startedAt
  };
}

function sseWrite(res, payload) {
  res.write(`data: ${JSON.stringify(payload)}\n\n`);
}

function setSseHeaders(res) {
  res.setHeader("Content-Type", "text/event-stream; charset=utf-8");
  res.setHeader("Cache-Control", "no-cache, no-transform");
  res.setHeader("Connection", "keep-alive");
  if (typeof res.flushHeaders === "function") {
    res.flushHeaders();
  }
}

function isAbortError(error) {
  return error?.name === "AbortError" || error?.code === "ABORT_ERR";
}

function normalizeReasoningConfig(reasoning) {
  if (!reasoning || typeof reasoning !== "object" || Array.isArray(reasoning)) {
    return undefined;
  }

  const normalized = {};

  if (typeof reasoning.effort === "string") {
    normalized.effort = reasoning.effort;
  }

  if (Number.isInteger(reasoning.max_tokens) && reasoning.max_tokens > 0) {
    normalized.max_tokens = reasoning.max_tokens;
  }

  if (typeof reasoning.exclude === "boolean") {
    normalized.exclude = reasoning.exclude;
  }

  if (typeof reasoning.enabled === "boolean") {
    normalized.enabled = reasoning.enabled;
  }

  return Object.keys(normalized).length > 0 ? normalized : undefined;
}

function isReasoningEnabled(reasoning) {
  if (!reasoning || typeof reasoning !== "object") {
    return false;
  }

  if (reasoning.enabled === false) {
    return false;
  }

  if (reasoning.effort === "none") {
    return false;
  }

  return reasoning.effort !== undefined || reasoning.max_tokens !== undefined || reasoning.enabled === true;
}

function getReasoningForProvider(reasoning) {
  if (!reasoning || typeof reasoning !== "object") {
    return undefined;
  }

  const providerReasoning = {
    ...reasoning
  };

  delete providerReasoning.enabled;
  return Object.keys(providerReasoning).length > 0 ? providerReasoning : undefined;
}

function shouldRetryWithoutReasoning(error) {
  if (error?.code === "PROVIDER_ERROR" && (error?.statusCode === 400 || error?.statusCode === 422)) {
    return true;
  }

  const message = String(error?.message || "").toLowerCase();
  const details = String(JSON.stringify(error?.details || "")).toLowerCase();
  const combined = `${message} ${details}`;

  if (!combined.trim()) {
    return false;
  }

  return (
    combined.includes("reasoning") ||
    combined.includes("thinking") ||
    combined.includes("budget_tokens") ||
    combined.includes("unsupported parameter") ||
    combined.includes("unknown parameter")
  );
}

function formatSearchResults(results, query) {
  return results.map((r, i) =>
    `[${i + 1}] ${r.title}\nURL: ${r.url}\n${r.content}`
  ).join("\n\n");
}

function buildWebSearchTools() {
  return [{
    type: "function",
    function: {
      name: "web_search",
      description: "Search the web for current information. Use this when the user asks about recent events, facts, news, or any topic that may require up-to-date information from the internet.",
      parameters: {
        type: "object",
        properties: {
          query: {
            type: "string",
            description: "The search query to look up on the web. Be specific and use keywords for best results."
          }
        },
        required: ["query"]
      }
    }
  }];
}

async function executeWebSearchCalls(toolCalls, signal) {
  const searchCalls = toolCalls.filter(tc => tc.function?.name === "web_search");
  const toolResults = [];
  const displayItems = [];

  for (const tc of searchCalls) {
    let args;
    try {
      args = JSON.parse(tc.function.arguments);
    } catch {
      args = { query: tc.function.arguments };
    }

    const results = await searchWeb({
      query: args.query || "",
      maxResults: appConfig.webSearch?.maxResults ?? 5,
      searchDepth: appConfig.webSearch?.searchDepth || "advanced",
      includeAnswer: appConfig.webSearch?.includeAnswer ?? true,
      includeRawContent: appConfig.webSearch?.includeRawContent ?? false,
      includeDomains: appConfig.webSearch?.includeDomains || [],
      excludeDomains: appConfig.webSearch?.excludeDomains || [],
      signal
    });

    const formatted = formatSearchResults(results, args.query || "");
    toolResults.push({
      toolCallId: tc.id,
      content: `Search results for "${args.query || ""}":\n\n${formatted}`
    });

    for (const r of results) {
      displayItems.push({
        title: r.title,
        url: r.url,
        content: r.content
      });
    }
  }

  return { toolResults, displayItems };
}

async function* streamWithWebSearch({
  messages,
  provider,
  model,
  temperature,
  reasoning,
  signal,
  tracer,
  maxRounds
}) {
  let currentMessages = [...messages];
  let collectedDisplayItems = [];

  for (let round = 0; round < maxRounds; round++) {
    const currentTools = round === 0 ? buildWebSearchTools() : undefined;
    let streamResult;
    let reasoningUsed = reasoning;
    let reasoningFallbackUsed = false;

    try {
      streamResult = await createChatCompletionStream({
        messages: currentMessages,
        provider,
        model,
        temperature,
        reasoning: reasoningUsed,
        tools: currentTools,
        signal
      });
    } catch (error) {
      if (reasoning && !isAbortError(error) && shouldRetryWithoutReasoning(error)) {
        tracer.trace("reasoning_retry_without_reasoning", {
          mode: "stream_websearch",
          round,
          reason: error.message || "unsupported_reasoning"
        });
        reasoningUsed = undefined;
        reasoningFallbackUsed = true;
        streamResult = await createChatCompletionStream({
          messages: currentMessages,
          provider,
          model,
          temperature,
          reasoning: undefined,
          tools: currentTools,
          signal
        });
      } else {
        throw error;
      }
    }

    let toolCalls = [];
    let hasContent = false;
    let hasToolCallDelta = false;
    let reasoningContentAccum = "";
    let reasoningEncrypted = false;
    let responseModel = streamResult.model;
    let responseUsage = null;

    for await (const event of streamResult.events()) {
      if (event.type === "delta") {
        hasContent = true;
        yield event;
      } else if (event.type === "reasoning_delta") {
        reasoningContentAccum += event.content;
        yield event;
      } else if (event.type === "reasoning_meta") {
        if (event.hasEncrypted) {
          reasoningEncrypted = true;
        }
        yield event;
      } else if (event.type === "usage") {
        responseUsage = event.usage;
      } else if (event.type === "model") {
        responseModel = event.model;
      } else if (event.type === "finish") {
        if (event.toolCalls && event.toolCalls.length > 0) {
          toolCalls = event.toolCalls;
          hasToolCallDelta = true;
        }
      }
    }

    // Model returned content directly → done
    if (hasContent || !hasToolCallDelta) {
      yield {
        type: "websearch_meta",
        reasoningContent: reasoningContentAccum,
        reasoningEncrypted,
        reasoningFallbackUsed,
        responseModel,
        responseUsage,
        provider: streamResult.provider,
        displayItems: collectedDisplayItems
      };
      return;
    }

    // Model requested tool calls → execute search
    tracer.trace("websearch_searching", { round: round + 1, toolCallCount: toolCalls.length });
    yield { type: "status", phase: "searching" };

    const { toolResults, displayItems } = await executeWebSearchCalls(toolCalls, signal);
    collectedDisplayItems = [...collectedDisplayItems, ...displayItems];
    yield { type: "search_results", items: displayItems };

    // Inject tool call and results into messages
    currentMessages.push({
      role: "assistant",
      content: null,
      tool_calls: toolCalls
    });

    for (const result of toolResults) {
      currentMessages.push({
        role: "tool",
        tool_call_id: result.toolCallId,
        content: result.content
      });
    }
  }

  // Max rounds reached — try one final call without tools
  tracer.trace("websearch_max_rounds", { maxRounds });
  const streamResult = await createChatCompletionStream({
    messages: currentMessages,
    provider,
    model,
    temperature,
    reasoning,
    tools: undefined,
    signal
  });

  let reasoningContentAccum = "";
  let reasoningEncrypted = false;
  let responseModel = streamResult.model;
  let responseUsage = null;

  for await (const event of streamResult.events()) {
    if (event.type === "delta") {
      yield event;
    } else if (event.type === "reasoning_delta") {
      reasoningContentAccum += event.content;
      yield event;
    } else if (event.type === "reasoning_meta") {
      if (event.hasEncrypted) reasoningEncrypted = true;
      yield event;
    } else if (event.type === "usage") {
      responseUsage = event.usage;
    } else if (event.type === "model") {
      responseModel = event.model;
    }
  }

  yield {
    type: "websearch_meta",
    reasoningContent: reasoningContentAccum,
    reasoningEncrypted,
    reasoningFallbackUsed: false,
    responseModel,
    responseUsage,
    provider: streamResult.provider,
    displayItems: collectedDisplayItems
  };
}

async function completionWithWebSearch({
  messages,
  provider,
  model,
  temperature,
  reasoning,
  signal,
  tracer,
  maxRounds
}) {
  let currentMessages = [...messages];
  let collectedDisplayItems = [];

  for (let round = 0; round < maxRounds; round++) {
    const currentTools = round === 0 ? buildWebSearchTools() : undefined;

    const { result, reasoningFallbackUsed } = await requestCompletionWithReasoningFallback({
      messages: currentMessages,
      provider,
      model,
      temperature,
      reasoning,
      tools: currentTools,
      signal,
      tracer
    });

    const toolCalls = result.message?.tool_calls;

    // No tool calls or model returned content → done
    if (!toolCalls || toolCalls.length === 0 || (result.message.content && result.message.content.trim().length > 0)) {
      return { result, reasoningFallbackUsed, displayItems: collectedDisplayItems };
    }

    // Execute search
    tracer.trace("websearch_searching_nonstream", { round: round + 1, toolCallCount: toolCalls.length });
    const { toolResults, displayItems } = await executeWebSearchCalls(toolCalls, signal);
    collectedDisplayItems = [...collectedDisplayItems, ...displayItems];

    currentMessages.push({
      role: "assistant",
      content: null,
      tool_calls: toolCalls
    });

    for (const r of toolResults) {
      currentMessages.push({
        role: "tool",
        tool_call_id: r.toolCallId,
        content: r.content
      });
    }
  }

  // Max rounds — final call without tools
  tracer.trace("websearch_max_rounds_nonstream", { maxRounds });
  const finalResult = await createChatCompletion({
    messages: currentMessages,
    provider,
    model,
    temperature,
    reasoning,
    signal
  });

  return {
    result: {
      ...finalResult,
      tool_calls: undefined
    },
    reasoningFallbackUsed: false,
    displayItems: collectedDisplayItems
  };
}

async function requestCompletionWithReasoningFallback({
  messages,
  provider,
  model,
  temperature,
  reasoning,
  tools,
  signal,
  tracer
}) {
  try {
    const result = await createChatCompletion({
      messages,
      provider,
      model,
      temperature,
      reasoning,
      tools,
      signal
    });

    return {
      result,
      reasoningFallbackUsed: false
    };
  } catch (error) {
    if (!reasoning || isAbortError(error) || !shouldRetryWithoutReasoning(error)) {
      throw error;
    }

    tracer.trace("reasoning_retry_without_reasoning", {
      mode: "non_stream",
      reason: error.message || "unsupported_reasoning"
    });

    const result = await createChatCompletion({
      messages,
      provider,
      model,
      temperature,
      reasoning: undefined,
      tools,
      signal
    });

    return {
      result,
      reasoningFallbackUsed: true
    };
  }
}

async function requestStreamWithReasoningFallback({
  messages,
  provider,
  model,
  temperature,
  reasoning,
  tools,
  signal,
  tracer
}) {
  try {
    const streamResult = await createChatCompletionStream({
      messages,
      provider,
      model,
      temperature,
      reasoning,
      tools,
      signal
    });

    return {
      streamResult,
      reasoningUsed: reasoning,
      reasoningFallbackUsed: false
    };
  } catch (error) {
    if (!reasoning || isAbortError(error) || !shouldRetryWithoutReasoning(error)) {
      throw error;
    }

    tracer.trace("reasoning_retry_without_reasoning", {
      mode: "stream",
      reason: error.message || "unsupported_reasoning"
    });

    const streamResult = await createChatCompletionStream({
      messages,
      provider,
      model,
      temperature,
      reasoning: undefined,
      tools,
      signal
    });

    return {
      streamResult,
      reasoningUsed: undefined,
      reasoningFallbackUsed: true
    };
  }
}

function buildAttachmentMap(attachments) {
  const map = new Map();
  for (const attachment of attachments) {
    if (!attachment.messageId) {
      continue;
    }
    if (!map.has(attachment.messageId)) {
      map.set(attachment.messageId, []);
    }
    map.get(attachment.messageId).push(attachment);
  }
  return map;
}

function toOpenRouterMessages(contextMessages, attachmentMap) {
  return contextMessages.map((message) => {
    const linked = message.messageId ? attachmentMap.get(message.messageId) || [] : [];
    if (!linked.length) {
      return {
        role: message.role,
        content: message.content
      };
    }

    const parts = [{ type: "text", text: message.content }];
    for (const attachment of linked) {
      const dataUrl = attachmentToDataUrl(attachment);
      if (!dataUrl) {
        continue;
      }
      parts.push({
        type: "image_url",
        image_url: {
          url: dataUrl
        }
      });
    }

    return {
      role: message.role,
      content: parts
    };
  });
}

function toProviderMessage(message, attachments = []) {
  if (!attachments.length) {
    return {
      role: message.role,
      content: message.content
    };
  }

  const parts = [{ type: "text", text: message.content }];
  for (const attachment of attachments) {
    const dataUrl = attachmentToDataUrl(attachment);
    if (!dataUrl) {
      continue;
    }

    parts.push({
      type: "image_url",
      image_url: {
        url: dataUrl
      }
    });
  }

  return {
    role: message.role,
    content: parts
  };
}

function resolvePendingAttachments({ attachmentIds, activeChatId }) {
  if (!Array.isArray(attachmentIds) || attachmentIds.length === 0) {
    return [];
  }

  const attachmentRecords = listAttachmentRecordsByIds(attachmentIds);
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

  return attachmentRecords;
}

function mergeAttachmentsIntoMessages(messages, attachments) {
  const map = buildAttachmentMap(attachments);
  return messages.map((message) => ({
    ...message,
    attachments: (map.get(message.id) || []).map(getAttachmentPublicView)
  }));
}

function mergeSearchItemsIntoMessages(messages, searchItemRows) {
  if (!searchItemRows || searchItemRows.length === 0) {
    return messages;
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

  if (searchMap.size === 0) {
    return messages;
  }

  return messages.map((message) => {
    const items = searchMap.get(message.id);
    return items ? { ...message, displayItems: items } : message;
  });
}

chatRouter.post("/chat", validateChatRequest, async (req, res, next) => {
  const providerAbortController = new AbortController();
  let clientDisconnected = false;
  let responseFinished = false;
  const requestId = `chat-${crypto.randomUUID()}`;
  res.setHeader("X-ChatTree-Request-Id", requestId);

  const { messages, provider, model, stream, attachmentIds, reasoning, webSearch } = req.body || {};
  const streamRequested = stream !== false;
  const requestedReasoning = normalizeReasoningConfig(reasoning);
  const thinkingEnabledForRequest = isReasoningEnabled(requestedReasoning);
  const providerReasoning = getReasoningForProvider(requestedReasoning);
  const webSearchEnabled = webSearch === true && appConfig.webSearch?.enabled !== false;
  const tracer = createRequestTracer({
    requestId,
    provider: provider || "(default)",
    model: model || "(default)",
    streamRequested,
    attachmentCount: Array.isArray(attachmentIds) ? attachmentIds.length : 0
  });

  tracer.trace("request_received", {
    messageCount: Array.isArray(messages) ? messages.length : 0
  });

  res.on("finish", () => {
    responseFinished = true;
  });

  req.on("aborted", () => {
    clientDisconnected = true;
    providerAbortController.abort();
    tracer.trace("client_disconnected", { source: "req_aborted" });
  });

  res.on("close", () => {
    if (responseFinished) {
      return;
    }

    clientDisconnected = true;
    providerAbortController.abort();
    tracer.trace("client_disconnected", { source: "res_closed_early" });
  });

  try {
    const { temperature } = req.body;
    const latestMessage = messages[messages.length - 1];

    if (latestMessage.role !== "user") {
      const error = new Error("Last message in request must be a user message");
      error.statusCode = 400;
      error.code = "INVALID_CHAT_LAST_ROLE";
      throw error;
    }

    const chatStateBeforeCall = listChatsForSession();
    const pendingAttachments = resolvePendingAttachments({
      attachmentIds,
      activeChatId: chatStateBeforeCall.activeChatId
    });
    tracer.trace("attachments_resolved", {
      pendingAttachmentCount: pendingAttachments.length
    });

    const activeSegmentBeforeCall = getActiveSegment();
    const { contextMessages, windowMessageIds, injectParents } = buildContextForActiveSegment();
    const pendingPdfAttachmentIds = pendingAttachments
      .filter((attachment) => attachment.type === "pdf")
      .map((attachment) => attachment.id);
    const fulltextConfig = appConfig.memory.externalPdf.firstTurnFulltext;
    const fulltextCandidateAttachments = pendingAttachments.filter(
      (attachment) => attachment.type === "pdf" && attachment.status === "processed"
    );
    const shouldPreferFulltext =
      fulltextConfig.enabled &&
      fulltextConfig.preferFulltextOverRetrieval &&
      fulltextCandidateAttachments.length > 0;
    const excludedAttachmentIds = shouldPreferFulltext ? pendingPdfAttachmentIds : [];

    const externalPdfContextMessages = await buildExternalPdfContextMessages({
      chatId: chatStateBeforeCall.activeChatId,
      activeSegmentId: activeSegmentBeforeCall.id,
      userQuery: latestMessage.content,
      pendingAttachmentIds: pendingPdfAttachmentIds,
      excludedAttachmentIds,
      windowMessageIds,
      injectParents
    });
    const firstTurnFulltext = buildFirstTurnPdfFulltextContext({
      pendingPdfAttachments: pendingAttachments,
      userQuery: latestMessage.content,
      contextMessages,
      historicalExternalMessages: externalPdfContextMessages
    });
    const contextMessageIds = contextMessages.map((message) => message.messageId).filter(Boolean);
    const contextAttachments = listAttachmentsForMessages(contextMessageIds);
    const contextAttachmentMap = buildAttachmentMap(contextAttachments);
    const modelMessages = [
      ...toOpenRouterMessages(contextMessages, contextAttachmentMap),
      ...externalPdfContextMessages,
      ...firstTurnFulltext.messages,
      toProviderMessage(
        {
          role: "user",
          content: latestMessage.content
        },
        pendingAttachments
      )
    ];
    tracer.trace("context_built", {
      contextMessageCount: contextMessages.length,
      externalPdfContextCount: externalPdfContextMessages.length,
      firstTurnFulltextCount: firstTurnFulltext.messages.length,
      modelMessageCount: modelMessages.length,
      reasoningEnabled: thinkingEnabledForRequest
    });

    const finalizeResponse = async (
      result,
      streamed = false,
      fallbackFromStream = false,
      reasoningFallbackUsed = false,
      reasoningEncrypted = false,
      displayItems = []
    ) => {
      tracer.trace("persisting_memory_start", {
        streamed,
        fallbackFromStream
      });

      const { activeSegment, messageId: userMessageId } = addMessageToActiveSegment({
        role: "user",
        content: latestMessage.content
      });

      if (Array.isArray(attachmentIds) && attachmentIds.length > 0) {
        linkAttachmentsToMessage({
          attachmentIds,
          messageId: userMessageId,
          activeChatId: chatStateBeforeCall.activeChatId,
          activeSegmentId: activeSegment.id
        });
      }

      for (const injectedContent of firstTurnFulltext.persistedRecords) {
        addMessageToActiveSegment({
          role: "system",
          content: injectedContent
        });
      }

      const assistantResult = addMessageToActiveSegment({
        role: "assistant",
        content: result.message.content,
        thinking: thinkingEnabledForRequest ? result.reasoning || null : null
      });

      if (displayItems.length > 0) {
        setMessageSearchResults({
          messageId: assistantResult.messageId,
          searchItems: displayItems
        });
      }

      const segmentMessages = listMessagesForSegment(activeSegment.id);
      const messageIds = segmentMessages.map((message) => message.id);
      const linkedAttachments = listAttachmentsForMessages(messageIds);
      const searchItemRows = listSearchItemsByMessageIds(messageIds);
      const chatState = listChatsForSession();

      tracer.trace("persisting_memory_done", {
        activeSegmentId: activeSegment.id,
        storedMessageCount: segmentMessages.length
      });

      return {
        ...result,
        reasoning:
          thinkingEnabledForRequest && typeof result.reasoning === "string" && result.reasoning.length > 0
            ? result.reasoning
            : null,
        reasoningFallbackUsed,
        reasoningEncrypted: thinkingEnabledForRequest && Boolean(reasoningEncrypted || result.reasoningEncrypted),
        streamed,
        fallbackFromStream,
        activeChatId: chatState.activeChatId,
        activeSegmentId: activeSegment.id,
        messages: mergeSearchItemsIntoMessages(
          mergeAttachmentsIntoMessages(segmentMessages, linkedAttachments),
          searchItemRows
        ),
        displayItems: displayItems.length > 0 ? displayItems : undefined
      };
    };

    if (streamRequested) {
      setSseHeaders(res);
      sseWrite(res, {
        type: "status",
        phase: "connecting"
      });
      tracer.trace("stream_connecting");

      try {
        const providerStreamStartedAt = nowMs();
        let streamGen;
        let initialProvider;
        let initialModel;
        let reasoningFallbackUsed = false;

        if (webSearchEnabled) {
          tracer.trace("websearch_stream_start");
          streamGen = streamWithWebSearch({
            messages: modelMessages,
            provider,
            model,
            temperature,
            reasoning: providerReasoning,
            signal: providerAbortController.signal,
            tracer,
            maxRounds: appConfig.webSearch?.maxRounds ?? 3
          });
          initialProvider = provider || appConfig.llm.defaultProvider;
          initialModel = model || appConfig.llm.defaultModel;
        } else {
          const { streamResult, reasoningUsed, reasoningFallbackUsed: rfb } = await requestStreamWithReasoningFallback({
            messages: modelMessages,
            provider,
            model,
            temperature,
            reasoning: providerReasoning,
            signal: providerAbortController.signal,
            tracer
          });
          reasoningFallbackUsed = rfb;
          initialProvider = streamResult.provider;
          initialModel = streamResult.model;
          streamGen = streamResult.events();
          tracer.trace("stream_connected", {
            upstreamConnectMs: nowMs() - providerStreamStartedAt,
            upstreamProvider: initialProvider,
            upstreamModel: initialModel,
            reasoningEnabled: thinkingEnabledForRequest && Boolean(reasoningUsed)
          });
        }

        let assistantContent = "";
        let reasoningContent = "";
        let reasoningEncrypted = false;
        let reasoningEncryptedNoticeSent = false;
        let responseModel = initialModel;
        let responseProvider = initialProvider;
        let responseUsage = null;
        let firstDeltaSeen = false;
        let displayItems = [];

        for await (const event of streamGen) {
          if (providerAbortController.signal.aborted || clientDisconnected) {
            return;
          }

          if (event.type === "delta") {
            if (!firstDeltaSeen) {
              firstDeltaSeen = true;
              tracer.trace("stream_first_delta", {
                timeToFirstDeltaMs: nowMs() - providerStreamStartedAt
              });
            }

            assistantContent += event.content;
            sseWrite(res, {
              type: "delta",
              content: event.content
            });
            continue;
          }

          if (event.type === "reasoning_delta") {
            if (!thinkingEnabledForRequest) {
              continue;
            }

            reasoningContent += event.content;
            sseWrite(res, {
              type: "reasoning_delta",
              content: event.content
            });
            continue;
          }

          if (event.type === "reasoning_meta") {
            if (!thinkingEnabledForRequest) {
              continue;
            }

            if (event.hasEncrypted) {
              reasoningEncrypted = true;
              if (!reasoningEncryptedNoticeSent) {
                reasoningEncryptedNoticeSent = true;
                sseWrite(res, {
                  type: "reasoning_notice",
                  code: "reasoning_encrypted"
                });
              }
            }
            continue;
          }

          if (event.type === "status") {
            sseWrite(res, {
              type: "status",
              phase: event.phase
            });
            continue;
          }

          if (event.type === "websearch_meta") {
            if (thinkingEnabledForRequest) {
              reasoningContent = event.reasoningContent || reasoningContent;
              reasoningEncrypted = event.reasoningEncrypted || reasoningEncrypted;
              reasoningFallbackUsed = event.reasoningFallbackUsed || reasoningFallbackUsed;
            }
            responseModel = event.responseModel || responseModel;
            responseUsage = event.responseUsage || responseUsage;
            responseProvider = event.provider || responseProvider;
            if (event.displayItems && event.displayItems.length > 0) {
              displayItems = event.displayItems;
            }
            continue;
          }

          if (event.type === "search_results") {
            // Forward search results to client for real-time display
            if (event.items && event.items.length > 0) {
              sseWrite(res, { type: "search_results", items: event.items });
            }
            continue;
          }

          if (event.type === "usage") {
            responseUsage = event.usage;
            continue;
          }

          if (event.type === "model") {
            responseModel = event.model;
          }
        }

        if (providerAbortController.signal.aborted || clientDisconnected) {
          return;
        }

        if (!assistantContent.trim()) {
          throw new Error("Provider stream returned empty assistant content");
        }

        const completedPayload = await finalizeResponse(
          {
            message: {
              role: "assistant",
              content: assistantContent
            },
            reasoning: reasoningContent || null,
            usage: responseUsage,
            provider: responseProvider,
            model: responseModel
          },
          true,
          false,
          thinkingEnabledForRequest && reasoningFallbackUsed,
          reasoningEncrypted,
          displayItems
        );

        sseWrite(res, {
          type: "done",
          payload: completedPayload
        });
        tracer.trace("stream_completed", {
          assistantChars: assistantContent.length
        });
        res.end();
        return;
      } catch (streamError) {
        if (isAbortError(streamError) || providerAbortController.signal.aborted || clientDisconnected) {
          tracer.trace("stream_aborted");
          return;
        }

        try {
          tracer.trace("stream_fallback_start", {
            reason: streamError.message || "stream_failed"
          });

          const fallbackStartedAt = nowMs();
          const { result: fallbackResult, reasoningFallbackUsed } = await requestCompletionWithReasoningFallback({
            messages: modelMessages,
            provider,
            model,
            temperature,
            reasoning: providerReasoning,
            signal: providerAbortController.signal,
            tracer
          });
          tracer.trace("stream_fallback_provider_done", {
            upstreamFallbackMs: nowMs() - fallbackStartedAt
          });

          if (providerAbortController.signal.aborted || clientDisconnected) {
            tracer.trace("stream_fallback_aborted");
            return;
          }

          const fallbackPayload = await finalizeResponse(
            fallbackResult,
            false,
            true,
            thinkingEnabledForRequest && reasoningFallbackUsed,
            fallbackResult.reasoningEncrypted
          );
          sseWrite(res, {
            type: "done",
            payload: fallbackPayload
          });
          tracer.trace("stream_fallback_completed");
          res.end();
          return;
        } catch (_fallbackError) {
          if (providerAbortController.signal.aborted || clientDisconnected) {
            tracer.trace("stream_fallback_aborted");
            return;
          }

          sseWrite(res, {
            type: "error",
            message: streamError.message || "Streaming failed"
          });
          tracer.trace("stream_error_sent", {
            error: streamError.message || "Streaming failed"
          });
          res.end();
          return;
        }
      }
    }

    tracer.trace("non_stream_start");
    const nonStreamStartedAt = nowMs();

    let result;
    let reasoningFallbackUsed;
    let nonStreamDisplayItems = [];

    if (webSearchEnabled) {
      const webResult = await completionWithWebSearch({
        messages: modelMessages,
        provider,
        model,
        temperature,
        reasoning: providerReasoning,
        signal: providerAbortController.signal,
        tracer,
        maxRounds: appConfig.webSearch?.maxRounds ?? 3
      });
      result = webResult.result;
      reasoningFallbackUsed = webResult.reasoningFallbackUsed;
      nonStreamDisplayItems = webResult.displayItems || [];
    } else {
      const completionResult = await requestCompletionWithReasoningFallback({
        messages: modelMessages,
        provider,
        model,
        temperature,
        reasoning: providerReasoning,
        signal: providerAbortController.signal,
        tracer
      });
      result = completionResult.result;
      reasoningFallbackUsed = completionResult.reasoningFallbackUsed;
    }

    tracer.trace("non_stream_provider_done", {
      upstreamMs: nowMs() - nonStreamStartedAt
    });

    if (providerAbortController.signal.aborted || clientDisconnected) {
      tracer.trace("non_stream_aborted");
      return;
    }

    const payload = await finalizeResponse(
      result,
      false,
      false,
      thinkingEnabledForRequest && reasoningFallbackUsed,
      result.reasoningEncrypted,
      nonStreamDisplayItems
    );
    tracer.trace("request_completed", {
      totalMs: nowMs() - tracer.startedAt,
      persisted: true
    });
    res.json(payload);
  } catch (error) {
    if (isAbortError(error) || providerAbortController.signal.aborted || clientDisconnected) {
      tracer.trace("request_aborted");
      return;
    }

    tracer.trace("request_failed", {
      error: error?.message || "Unknown error"
    });

    next(error);
  }
});

export default chatRouter;
