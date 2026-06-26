import { useCallback, useEffect, useState } from "react";
import { fetchSegments, forkSegment, switchSegment } from "../services/segmentApi.js";

export function useSegments(scopeKey) {
  const [segments, setSegments] = useState([]);
  const [activeSegmentId, setActiveSegmentId] = useState("");
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState("");

  const refreshSegments = useCallback(async () => {
    const data = await fetchSegments();
    setSegments(data.segments || []);
    setActiveSegmentId(data.activeSegmentId || "");
    return data;
  }, []);

  useEffect(() => {
    let mounted = true;

    async function load() {
      setIsLoading(true);
      setError("");

      try {
        const data = await fetchSegments();
        if (!mounted) {
          return;
        }
        setSegments(data.segments || []);
        setActiveSegmentId(data.activeSegmentId || "");
      } catch (requestError) {
        if (!mounted) {
          return;
        }
        setError(requestError.message || "Failed to load segments");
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
  }, [scopeKey]);

  const createFork = useCallback(
    async (parentSegmentId, label) => {
      setError("");
      const forkResult = await forkSegment(parentSegmentId, label);
      await refreshSegments();
      return forkResult;
    },
    [refreshSegments]
  );

  const changeActiveSegment = useCallback(
    async (segmentId) => {
      setError("");
      const switchResult = await switchSegment(segmentId);
      await refreshSegments();
      return switchResult;
    },
    [refreshSegments]
  );

  return {
    segments,
    activeSegmentId,
    isLoading,
    error,
    refreshSegments,
    createFork,
    changeActiveSegment
  };
}
