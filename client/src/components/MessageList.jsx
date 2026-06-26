import MarkdownRenderer from "./MarkdownRenderer.jsx";

function resolveRoleLabel(message, assistantModelLabel) {
  if (message.role === "assistant") {
    const modelLabel = typeof assistantModelLabel === "string" ? assistantModelLabel.trim() : "";
    return modelLabel ? `ASSISTANT: ${modelLabel}` : "ASSISTANT";
  }

  return String(message.role || "unknown").toUpperCase();
}

function appendMessageToComposer(content) {
  const text = String(content || "").trim();
  if (!text) {
    return;
  }

  window.dispatchEvent(
    new CustomEvent("chattree:append-to-composer", {
      detail: { text }
    })
  );
}

export default function MessageList({ messages, highlightedMessageId, assistantModelLabel }) {
  if (messages.length === 0) {
    return <p className="empty-state">Start by sending your first message.</p>;
  }

  return (
    <ul className="message-list" aria-live="polite">
      {messages.map((message, index) => {
        const resolvedId = message.id ?? `${message.role}-${index}`;
        const isHighlighted = message.id === highlightedMessageId;

        return (
          <li
            key={resolvedId}
            className={`message-item ${message.role} ${isHighlighted ? "message-highlight" : ""}`.trim()}
            data-assistant-message-id={message.role === "assistant" && message.id ? String(message.id) : undefined}
          >
            <span className="message-role">{resolveRoleLabel(message, assistantModelLabel)}</span>
            {message.role === "assistant" && message.id === "streaming-assistant" ? (
              <p className="message-content">{message.content}</p>
            ) : message.role === "assistant" ? (
              <MarkdownRenderer content={message.content} />
            ) : (
              <p className="message-content">{message.content}</p>
            )}
            {message.role === "user" ? (
              <button
                type="button"
                className="message-copy-to-input"
                onClick={() => appendMessageToComposer(message.content)}
                title="Append to input"
                aria-label="Append this message to input"
              >
                <svg viewBox="0 0 24 24" width="13" height="13" aria-hidden="true" focusable="false">
                  <path
                    d="M9 9h10v12H9zM5 3h10v2H7v10H5z"
                    fill="none"
                    stroke="currentColor"
                    strokeWidth="1.8"
                    strokeLinejoin="round"
                  />
                </svg>
              </button>
            ) : null}
            {message.role === "assistant" && typeof message.thinking === "string" && message.thinking.trim().length > 0 ? (
              <details className="message-thinking-block">
                <summary>
                  Thinking: {message.thinking.replace(/\s+/g, " ").trim().slice(0, 96)}
                  {message.thinking.trim().length > 96 ? "..." : ""}
                </summary>
                <p className="message-thinking-content">{message.thinking}</p>
              </details>
            ) : null}
            {Array.isArray(message.displayItems) && message.displayItems.length > 0 ? (
              <details className="message-search-block">
                <summary>Searched {message.displayItems.length} webpage{message.displayItems.length > 1 ? "s" : ""}</summary>
                <ul className="message-search-list">
                  {message.displayItems.map((item, i) => (
                    <li key={i} className="message-search-item">
                      {item.url ? (
                        <a href={item.url} target="_blank" rel="noopener noreferrer">{item.title}</a>
                      ) : (
                        <span>{item.title}</span>
                      )}
                    </li>
                  ))}
                </ul>
              </details>
            ) : null}
            {Array.isArray(message.attachments) && message.attachments.length > 0 ? (
              <ul className="message-attachment-list">
                {message.attachments.map((attachment) => (
                  <li key={attachment.id} className="message-attachment-item">
                    <span>{attachment.type === "pdf" ? "PDF:" : "Image:"}</span>
                    <strong>{attachment.originalName}</strong>
                  </li>
                ))}
              </ul>
            ) : null}
          </li>
        );
      })}
    </ul>
  );
}
