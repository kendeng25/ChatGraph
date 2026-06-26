import { EnvHttpProxyAgent, fetch } from "undici";
import { appConfig } from "../config/appConfig.js";
import { env } from "../config/env.js";

const dispatcher = new EnvHttpProxyAgent();

const PROVIDER_CONFIG = {
  openrouter: {
    chatCompletionsUrl: "https://openrouter.ai/api/v1/chat/completions",
    apiKeyEnvName: "OPENROUTER_API_KEY",
    readApiKey: () => env.openRouterApiKey
  },
  lingya: {
    chatCompletionsUrl: "https://api.lingyaai.cn/v1/chat/completions",
    apiKeyEnvName: "LINGYA_API_KEY",
    readApiKey: () => env.lingyaApiKey
  }
};

function resolveProviderAndModel(provider, model) {
  const resolvedProvider = provider || appConfig.llm.defaultProvider;

  if (!PROVIDER_CONFIG[resolvedProvider]) {
    const error = new Error(`Unsupported provider: ${resolvedProvider}`);
    error.statusCode = 400;
    error.code = "UNSUPPORTED_PROVIDER";
    throw error;
  }

  return {
    resolvedProvider,
    resolvedModel: model || appConfig.llm.defaultModel
  };
}

function resolveModelForReasoning(model, reasoning) {
  if (typeof model !== "string") {
    return model;
  }

  if (!reasoning || typeof reasoning !== "object") {
    return model;
  }

  const thinkingDisabled = reasoning.effort === "none" || reasoning.enabled === false;
  if (thinkingDisabled && model.endsWith(":thinking")) {
    return model.slice(0, -9);
  }

  return model;
}

function resolveProviderApiKey(resolvedProvider) {
  const provider = PROVIDER_CONFIG[resolvedProvider];
  const apiKey = provider.readApiKey();

  if (!apiKey || String(apiKey).trim() === "") {
    const error = new Error(
      `Missing API key for provider '${resolvedProvider}'. Please set ${provider.apiKeyEnvName} in .env`
    );
    error.statusCode = 500;
    error.code = "PROVIDER_API_KEY_MISSING";
    throw error;
  }

  return apiKey;
}

function createPayload({ messages, model, temperature, stream, reasoning, tools, tool_choice }) {
  const payload = {
    model,
    messages
  };

  if (temperature !== undefined) {
    payload.temperature = temperature;
  }

  if (stream) {
    payload.stream = true;
  }

  if (reasoning && typeof reasoning === "object") {
    payload.reasoning = reasoning;
  }

  if (tools && Array.isArray(tools) && tools.length > 0) {
    payload.tools = tools;
    if (tool_choice) {
      payload.tool_choice = tool_choice;
    }
  }

  return payload;
}

function extractReasoningInfoFromDetails(reasoningDetails) {
  if (!Array.isArray(reasoningDetails)) {
    return {
      text: "",
      hasEncrypted: false
    };
  }

  const parts = [];
  let hasEncrypted = false;
  for (const detail of reasoningDetails) {
    if (detail?.type === "reasoning.encrypted") {
      hasEncrypted = true;
      continue;
    }

    if (detail?.type === "reasoning.text" && typeof detail.text === "string" && detail.text.length > 0) {
      parts.push(detail.text);
      continue;
    }

    if (detail?.type === "reasoning.summary" && typeof detail.summary === "string" && detail.summary.length > 0) {
      parts.push(detail.summary);
    }
  }

  return {
    text: parts.join("\n").trim(),
    hasEncrypted
  };
}

function extractReasoningFromMessage(message) {
  if (typeof message?.reasoning === "string" && message.reasoning.trim().length > 0) {
    return {
      text: message.reasoning,
      hasEncrypted: false
    };
  }

  return extractReasoningInfoFromDetails(message?.reasoning_details);
}

function extractReasoningDelta(eventJson) {
  const delta = eventJson?.choices?.[0]?.delta;
  if (!delta || typeof delta !== "object") {
    return {
      text: "",
      hasEncrypted: false
    };
  }

  if (typeof delta.reasoning === "string" && delta.reasoning.length > 0) {
    return {
      text: delta.reasoning,
      hasEncrypted: false
    };
  }

  return extractReasoningInfoFromDetails(delta.reasoning_details);
}

async function parseProviderError(response) {
  const responseBody = await response
    .json()
    .catch(async () => ({ message: await response.text().catch(() => "Provider request failed") }));

  const providerError = responseBody?.error?.message || responseBody?.message || "Provider request failed";
  const error = new Error(providerError);
  error.statusCode = response.status;
  error.code = "PROVIDER_ERROR";
  error.details = responseBody;
  throw error;
}

async function requestOpenRouter({ messages, provider, model, temperature, stream, reasoning, tools, tool_choice, signal }) {
  const { resolvedProvider, resolvedModel } = resolveProviderAndModel(provider, model);
  const effectiveModel = resolveModelForReasoning(resolvedModel, reasoning);
  const providerSettings = PROVIDER_CONFIG[resolvedProvider];
  const apiKey = resolveProviderApiKey(resolvedProvider);

  const response = await fetch(providerSettings.chatCompletionsUrl, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${apiKey}`
    },
    signal,
    dispatcher,
    body: JSON.stringify(
      createPayload({
        messages,
        model: effectiveModel,
        temperature,
        stream,
        reasoning,
        tools,
        tool_choice
      })
    )
  });

  if (!response.ok) {
    await parseProviderError(response);
  }

  return {
    response,
    provider: resolvedProvider,
    model: effectiveModel
  };
}

async function* iterateSseJson(response) {
  if (!response.body) {
    const error = new Error("Provider stream body is not available");
    error.statusCode = 502;
    error.code = "PROVIDER_STREAM_MISSING_BODY";
    throw error;
  }

  const reader = response.body.getReader();
  const decoder = new TextDecoder("utf-8");
  let buffer = "";

  while (true) {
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

      if (dataPayload === "[DONE]") {
        return;
      }

      const parsed = JSON.parse(dataPayload);
      yield parsed;

      boundaryIndex = buffer.indexOf("\n\n");
    }
  }
}

export async function createChatCompletion({ messages, provider, model, temperature, reasoning, tools, signal }) {
  const { response, provider: resolvedProvider, model: resolvedModel } = await requestOpenRouter({
    messages,
    provider,
    model,
    temperature,
    reasoning,
    stream: false,
    signal
  });

  const responseBody = await response.json().catch(() => ({}));

  const firstChoice = responseBody?.choices?.[0]?.message;

  // If the model returned tool_calls, return them alongside any content
  if (firstChoice?.tool_calls && firstChoice.tool_calls.length > 0) {
    return {
      message: {
        role: firstChoice.role || "assistant",
        content: typeof firstChoice.content === "string" ? firstChoice.content : "",
        tool_calls: firstChoice.tool_calls
      },
      reasoning: null,
      reasoningEncrypted: false,
      usage: responseBody?.usage || null,
      provider: resolvedProvider,
      model: responseBody?.model || resolvedModel
    };
  }

  if (!firstChoice?.content) {
    const error = new Error("Provider response does not include assistant content");
    error.statusCode = 502;
    error.code = "PROVIDER_INVALID_RESPONSE";
    error.details = responseBody;
    throw error;
  }

  const reasoningInfo = extractReasoningFromMessage(firstChoice);

  return {
    message: {
      role: "assistant",
      content: String(firstChoice.content)
    },
    reasoning: reasoningInfo.text || null,
    reasoningEncrypted: reasoningInfo.hasEncrypted,
    usage: responseBody?.usage || null,
    provider: resolvedProvider,
    model: responseBody?.model || resolvedModel
  };
}

export async function createChatCompletionStream({ messages, provider, model, temperature, reasoning, tools, signal }) {
  const { response, provider: resolvedProvider, model: resolvedModel } = await requestOpenRouter({
    messages,
    provider,
    model,
    temperature,
    reasoning,
    tools,
    stream: true,
    signal
  });

  return {
    provider: resolvedProvider,
    model: resolvedModel,
    async *events() {
      const toolCallsAccumulator = new Map();

      for await (const eventJson of iterateSseJson(response)) {
        const delta = eventJson?.choices?.[0]?.delta;

        // Content delta
        if (typeof delta?.content === "string" && delta.content.length > 0) {
          yield { type: "delta", content: delta.content };
        }

        // Reasoning delta
        const reasoningDelta = extractReasoningDelta(eventJson);
        if (reasoningDelta.text) {
          yield { type: "reasoning_delta", content: reasoningDelta.text };
        }

        if (reasoningDelta.hasEncrypted) {
          yield { type: "reasoning_meta", hasEncrypted: true };
        }

        // Tool call delta accumulation
        if (delta?.tool_calls) {
          for (const tc of delta.tool_calls) {
            const idx = tc.index ?? 0;
            if (!toolCallsAccumulator.has(idx)) {
              toolCallsAccumulator.set(idx, {
                id: tc.id || "",
                type: "function",
                function: { name: "", arguments: "" }
              });
            }
            const acc = toolCallsAccumulator.get(idx);
            if (tc.id) { acc.id = tc.id; }
            if (tc.function?.name) { acc.function.name = tc.function.name; }
            if (tc.function?.arguments) { acc.function.arguments += tc.function.arguments; }
          }
        }

        // Usage
        if (eventJson?.usage) {
          yield { type: "usage", usage: eventJson.usage };
        }

        // Model
        if (eventJson?.model) {
          yield { type: "model", model: eventJson.model };
        }

        // Finish reason - emit accumulated tool_calls
        const finishReason = eventJson?.choices?.[0]?.finish_reason;
        if (finishReason === "tool_calls" || finishReason === "stop") {
          yield {
            type: "finish",
            finishReason,
            toolCalls: toolCallsAccumulator.size > 0
              ? Array.from(toolCallsAccumulator.values())
              : []
          };
        }
      }
    }
  };
}
