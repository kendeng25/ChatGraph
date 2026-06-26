import { useCallback, useEffect, useState } from "react";
import { createChat, deleteChat, fetchChats, switchChat } from "../services/chatSessionApi.js";

export function useChats() {
  const [chats, setChats] = useState([]);
  const [activeChatId, setActiveChatId] = useState("");
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState("");

  const refreshChats = useCallback(async () => {
    const data = await fetchChats();
    setChats(data.chats || []);
    setActiveChatId(data.activeChatId || "");
    return data;
  }, []);

  useEffect(() => {
    let mounted = true;

    async function load() {
      setIsLoading(true);
      setError("");
      try {
        const data = await fetchChats();
        if (!mounted) {
          return;
        }
        setChats(data.chats || []);
        setActiveChatId(data.activeChatId || "");
      } catch (requestError) {
        if (!mounted) {
          return;
        }
        setError(requestError.message || "Failed to load chats");
      } finally {
        if (mounted) {
          setIsLoading(false);
        }
      }
    }

    load();

    return () => {
      mounted = false;
    };
  }, []);

  const createNewChat = useCallback(
    async (name) => {
      setError("");
      const result = await createChat(name);
      await refreshChats();
      return result;
    },
    [refreshChats]
  );

  const switchActiveChat = useCallback(
    async (chatId) => {
      setError("");
      const result = await switchChat(chatId);
      await refreshChats();
      return result;
    },
    [refreshChats]
  );

  const deleteActiveChat = useCallback(
    async (chatId) => {
      setError("");
      const result = await deleteChat(chatId);
      await refreshChats();
      return result;
    },
    [refreshChats]
  );

  return {
    chats,
    activeChatId,
    isLoading,
    error,
    refreshChats,
    createNewChat,
    switchActiveChat,
    deleteActiveChat
  };
}
