import { useState } from "react";

export default function ChatSessionToolbar({
  chats,
  activeChatId,
  onSwitchChat,
  onCreateChat,
  onDeleteChat,
  disabled
}) {
  const [pendingDeleteId, setPendingDeleteId] = useState(null);
  const chatToDelete = chats.find((c) => c.id === pendingDeleteId);

  function handleDeleteClick(chatId, event) {
    event.stopPropagation();
    setPendingDeleteId(chatId);
  }

  function confirmDelete() {
    if (pendingDeleteId && onDeleteChat) {
      onDeleteChat(pendingDeleteId);
    }
    setPendingDeleteId(null);
  }

  function cancelDelete() {
    setPendingDeleteId(null);
  }

  return (
    <section className="chat-session-toolbar" aria-label="Chat controls">
      <div className="chat-session-head">
        <strong>Current Chat</strong>
      </div>

      <div className="chat-session-list">
        {chats.map((chat) => {
          const isActive = chat.id === activeChatId;
          return (
            <div
              key={chat.id}
              className={`chat-session-item ${isActive ? "chat-session-item--active" : ""}`}
              onClick={() => {
                if (!isActive && !disabled) {
                  onSwitchChat(chat.id);
                }
              }}
              role="button"
              tabIndex={0}
              aria-current={isActive ? "true" : undefined}
            >
              <span className={`chat-session-item__name ${isActive ? "chat-session-item__name--active" : ""}`}>
                {chat.name}
              </span>
              <button
                type="button"
                className="chat-session-item__delete"
                title={`Delete "${chat.name}"`}
                disabled={disabled}
                onClick={(e) => handleDeleteClick(chat.id, e)}
              >
                ✕
              </button>
            </div>
          );
        })}
      </div>

      <button type="button" onClick={onCreateChat} disabled={disabled}>
        New Chat
      </button>

      {pendingDeleteId && chatToDelete && (
        <div className="chat-session-confirm" role="alertdialog" aria-label="Confirm delete chat">
          <p className="chat-session-confirm__text">
            Delete chat "<strong>{chatToDelete.name}</strong>" and all its messages, branches, attachments, and memory?
            This cannot be undone.
          </p>
          <div className="chat-session-confirm__actions">
            <button type="button" className="chat-session-confirm__delete" onClick={confirmDelete}>
              Delete
            </button>
            <button type="button" className="chat-session-confirm__cancel" onClick={cancelDelete}>
              Cancel
            </button>
          </div>
        </div>
      )}
    </section>
  );
}
