import { useEffect, useRef, useState } from "react";
import { useChats } from "../../hooks/useChats.js";

function emitStateUpdated() {
  window.dispatchEvent(new CustomEvent("chattree:state-updated"));
}

export default function ChatSwitcherButton() {
  const {
    chats,
    activeChatId,
    isLoading,
    error,
    createNewChat,
    switchActiveChat,
    deleteActiveChat,
    refreshChats
  } = useChats();

  const [isOpen, setIsOpen] = useState(false);
  const [pendingDeleteId, setPendingDeleteId] = useState(null);
  const dropdownRef = useRef(null);

  useEffect(() => {
    function handleClickOutside(event) {
      if (dropdownRef.current && !dropdownRef.current.contains(event.target)) {
        setIsOpen(false);
        setPendingDeleteId(null);
      }
    }

    if (isOpen) {
      document.addEventListener("mousedown", handleClickOutside);
    }

    return () => {
      document.removeEventListener("mousedown", handleClickOutside);
    };
  }, [isOpen]);

  function handleSwitchChat(chatId) {
    if (chatId === activeChatId) {
      setIsOpen(false);
      return;
    }
    switchActiveChat(chatId).then(() => {
      emitStateUpdated();
    });
    setIsOpen(false);
  }

  async function handleCreateChat() {
    const rawName = window.prompt("Chat name (optional):", "");
    if (rawName === null) {
      return;
    }
    await createNewChat(rawName.trim() || undefined);
    emitStateUpdated();
    setIsOpen(false);
  }

  function handleDeleteClick(chatId, event) {
    event.stopPropagation();
    setPendingDeleteId(pendingDeleteId === chatId ? null : chatId);
  }

  async function confirmDelete(chatId) {
    await deleteActiveChat(chatId);
    setPendingDeleteId(null);
    emitStateUpdated();
    await refreshChats();
  }

  return (
    <div className="chat-switcher-wrapper" ref={dropdownRef}>
      <button
        type="button"
        className="chat-switcher-button"
        onClick={() => setIsOpen(!isOpen)}
        title="Current Chat"
        aria-label="Current Chat"
      >
        <span className="chat-switcher-icon">C</span>
      </button>

      {isOpen && (
        <div className="chat-switcher-dropdown">
          <h3 className="chat-switcher-title">Current Chat</h3>

          {error && <p className="chat-switcher-error">{error}</p>}

          {isLoading && chats.length === 0 ? (
            <p className="chat-switcher-empty">Loading...</p>
          ) : chats.length === 0 ? (
            <p className="chat-switcher-empty">No chats yet</p>
          ) : (
            <ul className="chat-switcher-list">
              {chats.map((chat) => (
                <li
                  key={chat.id}
                  className={`chat-switcher-item ${chat.id === activeChatId ? "chat-switcher-item--active" : ""}`}
                  onClick={() => handleSwitchChat(chat.id)}
                >
                  <span className="chat-switcher-item__name">{chat.name}</span>
                  <button
                    type="button"
                    className="chat-switcher-item__delete"
                    onClick={(e) => handleDeleteClick(chat.id, e)}
                    title={`Delete "${chat.name}"`}
                  >
                    ✕
                  </button>

                  {pendingDeleteId === chat.id && (
                    <div className="chat-switcher-confirm">
                      <p className="chat-switcher-confirm__text">
                        Delete &quot;{chat.name}&quot;? This cannot be undone.
                      </p>
                      <div className="chat-switcher-confirm__actions">
                        <button
                          type="button"
                          className="chat-switcher-confirm__delete"
                          onClick={(e) => {
                            e.stopPropagation();
                            confirmDelete(chat.id);
                          }}
                        >
                          Delete
                        </button>
                        <button
                          type="button"
                          className="chat-switcher-confirm__cancel"
                          onClick={(e) => {
                            e.stopPropagation();
                            setPendingDeleteId(null);
                          }}
                        >
                          Cancel
                        </button>
                      </div>
                    </div>
                  )}
                </li>
              ))}
            </ul>
          )}

          <button
            type="button"
            className="chat-switcher-new"
            onClick={handleCreateChat}
          >
            New Chat
          </button>
        </div>
      )}
    </div>
  );
}
