const baseUrl = import.meta.env.VITE_API_BASE_URL || "";
import { fetchWithTimeout, readJsonResponse } from "./httpClient.js";

const REQUEST_TIMEOUT_MS = 200000;

function buildRequestBody({ messages, provider, model, temperature, stream, attachmentIds, reasoning, webSearch }) {
  const body = {
    messages,
    provider,
    model,
    temperature,
    stream,
    attachmentIds,
    reasoning
  };
  if (webSearch !== undefined) {
    body.webSearch = webSearch;
  }
  return body;
}

function isAbortError(error) {
  return error?.name === "AbortError";
}

function createAbortError() {
  const error = new Error("Request aborted");
  error.name = "AbortError";
  return error;
}

async function sendChatNonStream(params, signal) {
  const response = await fetchWithTimeout(
    `${baseUrl}/api/chat`,
    {
      method: "POST",
      headers: {
        "Content-Type": "application/json"
      },
      signal,
      body: JSON.stringify(buildRequestBody({ ...params, stream: false }))
    },
    REQUEST_TIMEOUT_MS
  );

  return readJsonResponse(response, "Chat request failed");
}

async function sendChatStream(params, onDelta, onReasoningDelta, onReasoningNotice, onStatus, onSearchResults, signal) {
  const response = await fetchWithTimeout(
    `${baseUrl}/api/chat`,
    {
      method: "POST",
      headers: {
        "Content-Type": "application/json"
      },
      signal,
      body: JSON.stringify(buildRequestBody({ ...params, stream: true }))
    },
    REQUEST_TIMEOUT_MS
  );

  const contentType = response.headers.get("content-type") || "";

  if (!contentType.includes("text/event-stream")) {
    return readJsonResponse(response);
  }

  if (!response.body) {
    throw new Error("Stream body is unavailable");
  }

  const reader = response.body.getReader();
  let aborted = Boolean(signal?.aborted);
  const onAbort = () => {
    aborted = true;
    reader.cancel().catch(() => {});
  };

  if (signal) {
    signal.addEventListener("abort", onAbort, { once: true });
  }

  const decoder = new TextDecoder("utf-8");
  let buffer = "";
  let completedPayload = null;

  try {
    while (true) {
      if (aborted) {
        throw createAbortError();
      }

      const { done, value } = await reader.read();
      if (done) {
        break;
      }

      buffer += decoder.decode(value, { stream: true });

      let boundaryIndex = buffer.indexOf("\n\n");
      while (boundaryIndex >= 0) {
        const rawEvent = buffer.slice(0, boundaryIndex);
        buffer = buffer.slice(boundaryIndex + 2);

        const dataPayload = rawEvent
          .split("\n")
          .filter((line) => line.startsWith("data:"))
          .map((line) => line.slice(5).trim())
          .join("\n");

        if (!dataPayload) {
          boundaryIndex = buffer.indexOf("\n\n");
          continue;
        }

        const parsed = JSON.parse(dataPayload);

        if (parsed.type === "delta") {
          if (typeof onDelta === "function") {
            onDelta(parsed.content || "");
          }
        } else if (parsed.type === "reasoning_delta") {
          if (typeof onReasoningDelta === "function") {
            onReasoningDelta(parsed.content || "");
          }
        } else if (parsed.type === "reasoning_notice") {
          if (typeof onReasoningNotice === "function") {
            onReasoningNotice(parsed.code || "");
          }
        } else if (parsed.type === "done") {
          completedPayload = parsed.payload;
        } else if (parsed.type === "status") {
          if (typeof onStatus === "function") {
            onStatus(parsed.phase || "");
          }
        } else if (parsed.type === "search_results") {
          if (typeof onSearchResults === "function" && parsed.items) {
            onSearchResults(parsed.items);
          }
        } else if (parsed.type === "error") {
          throw new Error(parsed.message || "Streaming request failed");
        }

        boundaryIndex = buffer.indexOf("\n\n");
      }
    }
  } finally {
    if (signal) {
      signal.removeEventListener("abort", onAbort);
    }
  }

  if (aborted) {
    throw createAbortError();
  }

  if (!completedPayload) {
    throw new Error("Streaming response ended without completion payload");
  }

  return completedPayload;
}

export async function sendChat({
  messages,
  provider,
  model,
  temperature,
  attachmentIds,
  reasoning,
  webSearch,
  stream = true,
  onDelta,
  onReasoningDelta,
  onReasoningNotice,
  onStatus,
  onSearchResults,
  signal
}) {
  const params = { messages, provider, model, temperature, attachmentIds, reasoning, webSearch };

  if (!stream) {
    return sendChatNonStream(params, signal);
  }

  try {
    return await sendChatStream(params, onDelta, onReasoningDelta, onReasoningNotice, onStatus, onSearchResults, signal);
  } catch (streamError) {
    if (isAbortError(streamError)) {
      throw streamError;
    }
    return sendChatNonStream(params, signal);
  }
}
