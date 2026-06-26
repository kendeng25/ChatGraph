import { useRef, useState } from "react";
import { useEffect } from "react";

export default function MessageInput({
  disabled,
  isStreaming,
  onSubmit,
  onStop,
  onSelectImages,
  pendingAttachments,
  onRemoveAttachment,
  thinkingEnabled,
  onToggleThinking,
  webSearchEnabled,
  onToggleWebSearch
}) {
  const [value, setValue] = useState("");
  const fileInputRef = useRef(null);
  const textareaRef = useRef(null);

  useEffect(() => {
    function appendToComposer(event) {
      const text = String(event?.detail?.text || "");
      if (!text) {
        return;
      }

      setValue((previous) => {
        if (!previous) {
          return text;
        }
        const glue = /\s$/.test(previous) ? "" : "\n";
        return `${previous}${glue}${text}`;
      });

      window.requestAnimationFrame(() => {
        const element = textareaRef.current;
        if (!element) {
          return;
        }
        element.focus();
        const end = element.value.length;
        element.setSelectionRange(end, end);
      });
    }

    window.addEventListener("chattree:append-to-composer", appendToComposer);
    return () => {
      window.removeEventListener("chattree:append-to-composer", appendToComposer);
    };
  }, []);

  function submitCurrentInput() {
    const nextValue = value.trim();
    const hasActiveAttachment = (pendingAttachments || []).some(
      (item) => item.status === "uploading" || item.status === "uploaded" || item.status === "processed"
    );
    if ((!nextValue && !hasActiveAttachment) || disabled) {
      return;
    }
    onSubmit(nextValue);
    setValue("");
  }

  function handleSubmit(event) {
    event.preventDefault();
    submitCurrentInput();
  }

  function handleInputKeyDown(event) {
    if (event.key !== "Enter") {
      return;
    }

    if (event.shiftKey || event.nativeEvent?.isComposing) {
      return;
    }

    event.preventDefault();
    submitCurrentInput();
  }

  function handleChooseImages() {
    fileInputRef.current?.click();
  }

  function handleFileChange(event) {
    if (typeof onSelectImages === "function") {
      onSelectImages(event.target.files);
    }
    event.target.value = "";
  }

  const canSend =
    value.trim().length > 0 ||
    (pendingAttachments || []).some(
      (item) => item.status === "uploading" || item.status === "uploaded" || item.status === "processed"
    );

  return (
    <form className="message-input" onSubmit={handleSubmit}>
      <label htmlFor="chat-input" className="visually-hidden">
        Message
      </label>
      <textarea
        ref={textareaRef}
        id="chat-input"
        value={value}
        onChange={(event) => setValue(event.target.value)}
        placeholder="Type your message"
        rows={3}
        disabled={disabled}
        onKeyDown={handleInputKeyDown}
      />

      {(pendingAttachments || []).length > 0 ? (
        <ul className="attachment-chip-list">
          {pendingAttachments.map((item) => (
            <li key={item.localId} className={`attachment-chip ${item.status}`.trim()}>
              {item.previewUrl ? <img src={item.previewUrl} alt={item.originalName} /> : null}
              <span>{item.originalName}</span>
              <small>{(item.type || item.mimeType || "attachment").toUpperCase()}</small>
              <small>{item.status}</small>
              {item.status === "failed" && item.error ? <small>{item.error}</small> : null}
              <button
                type="button"
                onClick={() => onRemoveAttachment?.(item.localId)}
                disabled={disabled || item.status === "uploading"}
              >
                x
              </button>
            </li>
          ))}
        </ul>
      ) : null}

      <div className="message-input-actions">
        <div className="message-actions-left">
          <input
            ref={fileInputRef}
            type="file"
            accept="image/png,image/jpeg,image/webp,application/pdf"
            multiple
            onChange={handleFileChange}
            className="visually-hidden"
          />
          <button type="button" className="message-action-secondary" onClick={handleChooseImages} disabled={disabled}>
            Add attachment
          </button>
          <button
            type="button"
            className={`message-action-toggle ${thinkingEnabled ? "message-action-toggle--active" : ""}`}
            onClick={() => onToggleThinking?.()}
            disabled={disabled}
            title="Toggle Thinking mode"
          >
            Thinking
          </button>
          <button
            type="button"
            className={`message-action-toggle ${webSearchEnabled ? "message-action-toggle--active" : ""}`}
            onClick={() => onToggleWebSearch?.()}
            disabled={disabled}
            title="Toggle Web Search"
          >
            Web Search
          </button>
        </div>

        <div className="message-actions-right">
          <button
            type="button"
            className="message-action-danger"
            onClick={() => onStop?.()}
            disabled={!isStreaming}
          >
            Stop
          </button>
          <button type="submit" className="message-action-primary" disabled={disabled || !canSend}>
            {disabled ? "Sending..." : "Send"}
          </button>
        </div>
      </div>
    </form>
  );
}
