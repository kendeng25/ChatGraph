import { useState } from "react";
import { useEffect } from "react";
import { useRef } from "react";
import MessageInput from "./MessageInput.jsx";
import MessageList from "./MessageList.jsx";
import { useChats } from "../hooks/useChats.js";
import { useSegments } from "../hooks/useSegments.js";
import { uploadAttachment } from "../services/attachmentApi.js";
import { sendChat } from "../services/chatApi.js";
import { fetchSegmentMessages } from "../services/segmentApi.js";

function emitStateUpdated() {
  // Signal tree to forget manual node selection and follow the active node.
  // This ensures the tree highlights the latest node after a new message is created.
  window.dispatchEvent(new CustomEvent("chattree:follow-active"));
  window.dispatchEvent(new CustomEvent("chattree:state-updated"));
}

export default function ChatPage({ inWorkspace = false }) {
  const {
    chats,
    activeChatId,
    isLoading: isChatLoading,
    error: chatError,
    createNewChat,
    switchActiveChat,
    deleteActiveChat,
    refreshChats
  } = useChats();

  const {
    segments,
    activeSegmentId,
    isLoading: isSegmentLoading,
    error: segmentError,
    changeActiveSegment,
    refreshSegments
  } = useSegments(activeChatId);

  const [messages, setMessages] = useState([]);
  const [provider, setProvider] = useState("openrouter");
  const [model, setModel] = useState("");
  const [thinkingEnabled, setThinkingEnabled] = useState(false);
  const [webSearchEnabled, setWebSearchEnabled] = useState(false);
  const [isSearching, setIsSearching] = useState(false);
  const [error, setError] = useState("");
  const [infoNotice, setInfoNotice] = useState("");
  const [isLoading, setIsLoading] = useState(false);
  const [highlightedMessageId, setHighlightedMessageId] = useState(null);
  const [pendingAttachments, setPendingAttachments] = useState([]);
  const pendingAttachmentsRef = useRef([]);
  const uploadWaitersRef = useRef([]);
  const activeChatRequestRef = useRef(null);

  // Fetch default provider/model from backend config on mount
  useEffect(() => {
    fetch("/api/health")
      .then((res) => res.json())
      .then((data) => {
        if (data.defaultProvider) setProvider(data.defaultProvider);
        if (data.defaultModel) setModel(data.defaultModel);
      })
      .catch(() => {
        // fallback: keep current defaults
      });
  }, []);

  function isAbortError(error) {
    return error?.name === "AbortError";
  }

  useEffect(() => {
    pendingAttachmentsRef.current = pendingAttachments;

    const hasUploading = pendingAttachments.some((item) => item.status === "uploading");
    if (!hasUploading && uploadWaitersRef.current.length > 0) {
      const waiters = [...uploadWaitersRef.current];
      uploadWaitersRef.current = [];
      for (const resolve of waiters) {
        resolve();
      }
    }
  }, [pendingAttachments]);

  useEffect(() => {
    return () => {
      uploadWaitersRef.current = [];
      for (const item of pendingAttachmentsRef.current) {
        if (item.previewUrl) {
          URL.revokeObjectURL(item.previewUrl);
        }
      }
    };
  }, []);

  function waitForAttachmentUploads() {
    const hasUploading = pendingAttachmentsRef.current.some((item) => item.status === "uploading");
    if (!hasUploading) {
      return Promise.resolve();
    }

    return new Promise((resolve) => {
      uploadWaitersRef.current.push(resolve);
    });
  }

  function clearAllPendingAttachments() {
    for (const item of pendingAttachmentsRef.current) {
      if (item.previewUrl) {
        URL.revokeObjectURL(item.previewUrl);
      }
    }
    setPendingAttachments([]);
  }

  const activeSegmentLabel = segments.find((segment) => segment.id === activeSegmentId)?.label || activeSegmentId;

  function attachThinkingToLatestAssistant(nextMessages, thinkingText) {
    if (!Array.isArray(nextMessages) || !thinkingText) {
      return nextMessages;
    }

    const latestAssistantIndex = [...nextMessages]
      .reverse()
      .findIndex((message) => message.role === "assistant" && message.id !== "streaming-assistant");

    if (latestAssistantIndex < 0) {
      return nextMessages;
    }

    const resolvedIndex = nextMessages.length - 1 - latestAssistantIndex;
    return nextMessages.map((message, index) =>
      index === resolvedIndex
        ? {
            ...message,
            thinking: thinkingText
          }
        : message
    );
  }

  function scrollToAssistantMessage(messageId) {
    if (!messageId) {
      return;
    }

    const selector = `[data-assistant-message-id="${messageId}"]`;
    requestAnimationFrame(() => {
      const element = document.querySelector(selector);
      if (!element) {
        return;
      }
      element.scrollIntoView({ behavior: "smooth", block: "center" });
    });
  }

  useEffect(() => {
    const syncState = async () => {
      try {
        await refreshChats();
        await refreshSegments();
      } catch (requestError) {
        setError(requestError.message || "Failed to sync latest state");
      }
    };

    window.addEventListener("chattree:state-updated", syncState);
    return () => {
      window.removeEventListener("chattree:state-updated", syncState);
    };
  }, [refreshChats, refreshSegments]);

  useEffect(() => {
    let mounted = true;

    async function loadMessagesForActiveSegment() {
      if (!activeSegmentId) {
        if (mounted) {
          setMessages([]);
        }
        return;
      }

      try {
        const result = await fetchSegmentMessages(activeSegmentId);
        if (mounted) {
          setMessages(result.messages || []);
        }
      } catch (requestError) {
        if (mounted) {
          setError(requestError.message || "Failed to load branch messages");
        }
      }
    }

    loadMessagesForActiveSegment();

    return () => {
      mounted = false;
    };
  }, [activeSegmentId]);

  useEffect(() => {
    const handleFocusMessage = async (event) => {
      const targetSegmentId = event.detail?.segmentId;
      const targetMessageId = event.detail?.messageId;
      if (!targetSegmentId || !targetMessageId) {
        return;
      }

      setHighlightedMessageId(targetMessageId);

      try {
        if (targetSegmentId !== activeSegmentId) {
          await changeActiveSegment(targetSegmentId);
          const result = await fetchSegmentMessages(targetSegmentId);
          setMessages(result.messages || []);
        }
        scrollToAssistantMessage(targetMessageId);
      } catch (requestError) {
        setError(requestError.message || "Failed to focus selected message");
      }
    };

    window.addEventListener("chattree:focus-message", handleFocusMessage);
    return () => {
      window.removeEventListener("chattree:focus-message", handleFocusMessage);
    };
  }, [activeSegmentId, changeActiveSegment]);

  async function handleSubmit(content) {
    if (isLoading) {
      return;
    }

    const hasUploadingBeforeSend = pendingAttachmentsRef.current.some((item) => item.status === "uploading");
    if (hasUploadingBeforeSend) {
      setInfoNotice("Waiting for attachment uploads to finish...");
      await waitForAttachmentUploads();
      setInfoNotice("");
    }

    const failedAttachments = pendingAttachmentsRef.current.filter((item) => item.status === "failed");
    if (failedAttachments.length > 0) {
      setError("Some attachments failed to upload. Remove them and send again.");
      return;
    }

    const requestThinkingEnabled = thinkingEnabled;
    const requestWebSearch = webSearchEnabled;
    const normalizedContent = content.trim().length > 0 ? content : "[Attachment]";
    const historyMessages = messages.filter((message) => message.id !== "streaming-assistant");
    const readyAttachments = pendingAttachmentsRef.current.filter(
      (item) => item.status === "uploaded" || item.status === "processed"
    );
    const nextMessages = [
      ...historyMessages,
      {
        role: "user",
        content: normalizedContent,
        attachments: readyAttachments.map((item) => ({
          id: item.attachmentId,
          type: item.type || (item.mimeType === "application/pdf" ? "pdf" : "image"),
          originalName: item.originalName,
          mimeType: item.mimeType,
          status: "linked"
        }))
      }
    ];
    const streamingAssistant = {
      id: "streaming-assistant",
      role: "assistant",
      content: "",
      thinking: ""
    };

    setMessages([...nextMessages, streamingAssistant]);
    setError("");
    setInfoNotice("");
    setIsLoading(true);

    const requestController = new AbortController();
    activeChatRequestRef.current = requestController;
    let streamedThinking = "";

    try {
      const response = await sendChat({
        messages: [{ role: "user", content: normalizedContent }],
        provider,
        model: model.trim() || undefined,
        attachmentIds: readyAttachments.map((item) => item.attachmentId),
        reasoning: requestThinkingEnabled
          ? { enabled: true, effort: "medium", exclude: false }
          : { enabled: false, effort: "none", exclude: true },
        webSearch: requestWebSearch,
        stream: true,
        signal: requestController.signal,
        onDelta: (delta) => {
          if (requestController.signal.aborted) {
            return;
          }

          if (!delta) {
            return;
          }

          setMessages((currentMessages) => {
            const nextState = currentMessages.map((message) => ({ ...message }));
            const streamingIndex = nextState.findIndex((message) => message.id === "streaming-assistant");

            if (streamingIndex === -1) {
              nextState.push({
                id: "streaming-assistant",
                role: "assistant",
                content: delta
              });
              return nextState;
            }

            nextState[streamingIndex].content = `${nextState[streamingIndex].content || ""}${delta}`;
            return nextState;
          });
        },
        onReasoningDelta: (delta) => {
          if (!requestThinkingEnabled || requestController.signal.aborted || !delta) {
            return;
          }

          streamedThinking += delta;
          setMessages((currentMessages) => {
            const nextState = currentMessages.map((message) => ({ ...message }));
            const streamingIndex = nextState.findIndex((message) => message.id === "streaming-assistant");

            if (streamingIndex === -1) {
              return nextState;
            }

            nextState[streamingIndex].thinking = `${nextState[streamingIndex].thinking || ""}${delta}`;
            return nextState;
          });
        },
        onReasoningNotice: (code) => {
          if (!requestThinkingEnabled) {
            return;
          }

          if (code === "reasoning_encrypted") {
            setInfoNotice("Thinking is enabled, but the provider returned encrypted thinking blocks, so plaintext thinking cannot be displayed.");
          }
        },
        onStatus: (phase) => {
          if (phase === "searching") {
            setIsSearching(true);
          }
        },
        onSearchResults: (items) => {
          if (requestController.signal.aborted || !items.length) return;
          setIsSearching(false);
          setMessages((currentMessages) => {
            const nextState = currentMessages.map((m) => ({ ...m }));
            const streamingIndex = nextState.findIndex((m) => m.id === "streaming-assistant");
            if (streamingIndex === -1) return nextState;
            const existing = nextState[streamingIndex].displayItems || [];
            nextState[streamingIndex].displayItems = [...existing, ...items];
            return nextState;
          });
        }
      });

      if (requestController.signal.aborted) {
        return;
      }

      if (Array.isArray(response.messages)) {
        const serverThinking = typeof response.reasoning === "string" ? response.reasoning : "";
        const finalThinking = serverThinking || streamedThinking;
        let finalMessages = requestThinkingEnabled
          ? attachThinkingToLatestAssistant(response.messages, finalThinking)
          : response.messages;
        // Attach displayItems to the last assistant message
        if (response.displayItems && response.displayItems.length > 0) {
          finalMessages = finalMessages.map((m, i, arr) =>
            i === arr.length - 1 ? { ...m, displayItems: response.displayItems } : m
          );
        }
        setMessages(finalMessages);
      } else {
        const serverThinking = typeof response.reasoning === "string" ? response.reasoning : "";
        setMessages((prev) => [
          ...prev,
          {
            ...response.message,
            thinking: requestThinkingEnabled ? serverThinking || streamedThinking || "" : "",
            displayItems: response.displayItems || undefined
          }
        ]);
      }

      if (response?.fallbackFromStream) {
        console.warn("[chat] stream fallback was used for this reply");
      }

      const noticeMessages = [];
      if (requestThinkingEnabled && response?.reasoningFallbackUsed) {
        noticeMessages.push("Thinking is not supported by the selected provider/model for this request, so the system automatically retried without thinking.");
      }
      if (requestThinkingEnabled && response?.reasoningEncrypted) {
        noticeMessages.push("Thinking is enabled, but the provider returned encrypted thinking blocks, so plaintext thinking cannot be displayed.");
      }
      if (noticeMessages.length > 0) {
        setInfoNotice(noticeMessages.join(" "));
      }

      clearAllPendingAttachments();
      setIsSearching(false);
      emitStateUpdated();
    } catch (requestError) {
      if (isAbortError(requestError)) {
        return;
      }

      setMessages(nextMessages);
      setError(requestError.message || "Failed to send message");
    } finally {
      if (activeChatRequestRef.current === requestController) {
        activeChatRequestRef.current = null;
      }
      setIsLoading(false);
    }
  }

  function handleStopStreaming() {
    activeChatRequestRef.current?.abort();
    setIsLoading(false);
  }

  async function handleSelectAttachments(fileList) {
    const files = Array.from(fileList || []);
    if (!files.length) {
      return;
    }

    const uploads = files.map((file) => ({
      localId: `${Date.now()}-${Math.random()}`,
      originalName: file.name,
      mimeType: file.type,
      type: file.type === "application/pdf" ? "pdf" : "image",
      status: "uploading",
      previewUrl: file.type.startsWith("image/") ? URL.createObjectURL(file) : ""
    }));

    setPendingAttachments((previous) => [...previous, ...uploads]);

    for (const [index, file] of files.entries()) {
      const localId = uploads[index].localId;
      try {
        const attachment = await uploadAttachment(file);
        setPendingAttachments((previous) =>
          previous.map((item) =>
            item.localId === localId
              ? {
                  ...item,
                  status: "uploaded",
                  attachmentId: attachment.id,
                  originalName: attachment.originalName,
                  mimeType: attachment.mimeType,
                  type: attachment.type,
                  processingError: attachment.processingError || ""
                }
              : item
          )
        );
      } catch (uploadError) {
        setPendingAttachments((previous) =>
          previous.map((item) =>
            item.localId === localId
              ? {
                  ...item,
                  status: "failed",
                  error: uploadError.message || "Upload failed"
                }
              : item
          )
        );
      }
    }
  }

  function handleRemoveAttachment(localId) {
    setPendingAttachments((previous) => {
      const target = previous.find((item) => item.localId === localId);
      if (target?.previewUrl) {
        URL.revokeObjectURL(target.previewUrl);
      }
      return previous.filter((item) => item.localId !== localId);
    });
  }

  const resolvedError = error || chatError || segmentError;
  const isBusy = isLoading || isSegmentLoading || isChatLoading;

  return (
    <main className={`chat-page ${inWorkspace ? "workspace-embedded" : ""}`.trim()}>
      <section className="chat-panel">
        <header className="chat-header">
          <div className="chat-header-left">
            <h1>ChatGraph</h1>
            <p>Discuss with your LLM in a GRAPH</p>
          </div>
          <div className="chat-header-right">
            <div className="field-group-inline">
              <label htmlFor="provider-select">Provider</label>
              <select
                id="provider-select"
                value={provider}
                onChange={(event) => setProvider(event.target.value)}
                disabled={isLoading}
              >
                <option value="openrouter">openrouter</option>
                <option value="lingya">lingya</option>
              </select>
            </div>
            <div className="field-group-inline">
              <label htmlFor="model-input">Model</label>
              <input
                id="model-input"
                type="text"
                value={model}
                onChange={(event) => setModel(event.target.value)}
                placeholder="e.g. z-ai/glm-5.1"
                disabled={isLoading}
                style={{ width: 330 }}
              />
            </div>
          </div>
        </header>

        <section className="messages-shell">
          <div className="messages-active-pill">Active: {activeSegmentLabel || "none"}</div>
          <MessageList
            messages={messages}
            highlightedMessageId={highlightedMessageId}
            assistantModelLabel={model.trim() || "(default)"}
          />
        </section>

        {resolvedError ? <p className="error-banner">{resolvedError}</p> : null}
        {!resolvedError && infoNotice ? <p className="info-banner">{infoNotice}</p> : null}
        {isSearching ? <p className="info-banner">Searching the web...</p> : null}

        <MessageInput
          disabled={isBusy || !activeSegmentId}
          isStreaming={isLoading}
          onSubmit={handleSubmit}
          onStop={handleStopStreaming}
          onSelectImages={handleSelectAttachments}
          pendingAttachments={pendingAttachments}
          onRemoveAttachment={handleRemoveAttachment}
          thinkingEnabled={thinkingEnabled}
          onToggleThinking={() => setThinkingEnabled((v) => !v)}
          webSearchEnabled={webSearchEnabled}
          onToggleWebSearch={() => setWebSearchEnabled((v) => !v)}
        />
      </section>
    </main>
  );
}
