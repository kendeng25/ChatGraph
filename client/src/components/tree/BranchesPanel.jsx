import { useEffect, useMemo, useState } from "react";
import {
  deleteSegment,
  fetchSegmentMessages,
  fetchSegments,
  forkSegment,
  mergeSegments,
  renameSegment,
  switchSegment
} from "../../services/segmentApi.js";

export default function BranchesPanel() {
  const [segments, setSegments] = useState([]);
  const [activeSegmentId, setActiveSegmentId] = useState("");
  const [forkLabel, setForkLabel] = useState("");
  const [mergeLabel, setMergeLabel] = useState("");
  const [mergeParentIds, setMergeParentIds] = useState([]);
  const [mergeAnchorBySegment, setMergeAnchorBySegment] = useState({});
  const [mergeAssistantOptionsBySegment, setMergeAssistantOptionsBySegment] = useState({});
  const [forkTarget, setForkTarget] = useState({
    segmentId: "",
    messageId: null
  });
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState("");

  const activeSegment = useMemo(
    () => segments.find((segment) => segment.id === activeSegmentId) || null,
    [segments, activeSegmentId]
  );

  async function loadSegments() {
    setError("");
    setIsLoading(true);
    try {
      const result = await fetchSegments();
      setSegments(result.segments || []);
      setActiveSegmentId(result.activeSegmentId || "");
      setMergeParentIds((previous) => {
        const validIds = new Set((result.segments || []).map((segment) => segment.id));
        return previous.filter((id) => validIds.has(id));
      });
    } catch (requestError) {
      setError(requestError.message || "Failed to load branches");
    } finally {
      setIsLoading(false);
    }
  }

  useEffect(() => {
    loadSegments();
  }, []);

  useEffect(() => {
    let cancelled = false;

    async function loadMergeAnchorOptions() {
      const nextOptionsBySegment = {};
      const nextAnchorBySegment = {};

      for (const segmentId of mergeParentIds) {
        try {
          const result = await fetchSegmentMessages(segmentId);
          const assistantMessages = (result.messages || []).filter((message) => message.role === "assistant");

          const options = assistantMessages.map((message) => {
            const preview = String(message.content || "").replace(/\s+/g, " ").trim();
            const short = preview.length > 60 ? `${preview.slice(0, 60)}...` : preview;
            return {
              id: message.id,
              label: `#${message.id} ${short || "(empty)"}`
            };
          });

          nextOptionsBySegment[segmentId] = options;

          const current = mergeAnchorBySegment[segmentId];
          if (current && options.some((item) => String(item.id) === String(current))) {
            nextAnchorBySegment[segmentId] = current;
          } else {
            const latest = options.length > 0 ? options[options.length - 1].id : null;
            nextAnchorBySegment[segmentId] = latest;
          }
        } catch (_error) {
          nextOptionsBySegment[segmentId] = [];
          nextAnchorBySegment[segmentId] = null;
        }
      }

      if (!cancelled) {
        setMergeAssistantOptionsBySegment(nextOptionsBySegment);
        setMergeAnchorBySegment(nextAnchorBySegment);
      }
    }

    if (mergeParentIds.length === 0) {
      setMergeAssistantOptionsBySegment({});
      setMergeAnchorBySegment({});
      return () => {
        cancelled = true;
      };
    }

    loadMergeAnchorOptions();

    return () => {
      cancelled = true;
    };
  }, [mergeParentIds]);

  useEffect(() => {
    const handler = () => {
      loadSegments();
    };
    window.addEventListener("chattree:state-updated", handler);
    return () => {
      window.removeEventListener("chattree:state-updated", handler);
    };
  }, []);

  useEffect(() => {
    const handler = (event) => {
      const nextSegmentId = event.detail?.segmentId;
      const nextMessageId = event.detail?.messageId ?? null;
      if (!nextSegmentId) {
        return;
      }

      setForkTarget({
        segmentId: nextSegmentId,
        messageId: Number.isInteger(nextMessageId) ? nextMessageId : null
      });
    };

    window.addEventListener("chattree:tree-node-selected", handler);
    return () => {
      window.removeEventListener("chattree:tree-node-selected", handler);
    };
  }, []);

  async function handleSwitchSegment(nextSegmentId) {
    if (!nextSegmentId || nextSegmentId === activeSegmentId) {
      return;
    }

    setError("");
    setIsLoading(true);
    try {
      await switchSegment(nextSegmentId);
      window.dispatchEvent(new CustomEvent("chattree:state-updated"));
    } catch (requestError) {
      setError(requestError.message || "Failed to switch branch");
      setIsLoading(false);
    }
  }

  async function handleFork() {
    const targetSegmentId = forkTarget.segmentId || activeSegmentId;
    if (!targetSegmentId) {
      return;
    }

    setError("");
    setIsLoading(true);
    try {
      await forkSegment(targetSegmentId, forkLabel.trim() || undefined, forkTarget.messageId || undefined);
      setForkLabel("");
      window.dispatchEvent(new CustomEvent("chattree:state-updated"));
    } catch (requestError) {
      setError(requestError.message || "Failed to fork branch");
      setIsLoading(false);
    }
  }

  async function handleMerge() {
    if (mergeParentIds.length < 2) {
      setError("Select at least two parent branches for merge");
      return;
    }

    const trimmedLabel = mergeLabel.trim();
    if (!trimmedLabel) {
      setError("Merge branch name is required");
      return;
    }

    setError("");
    setIsLoading(true);
    try {
      const parentAnchors = mergeParentIds.map((segmentId) => ({
        segmentId,
        forkFromMessageId:
          mergeAnchorBySegment[segmentId] === undefined ? null : Number(mergeAnchorBySegment[segmentId] || 0) || null
      }));

      await mergeSegments(mergeParentIds, trimmedLabel, parentAnchors);
      setMergeLabel("");
      setMergeParentIds([]);
      setMergeAnchorBySegment({});
      setMergeAssistantOptionsBySegment({});
      window.dispatchEvent(new CustomEvent("chattree:state-updated"));
    } catch (requestError) {
      setError(requestError.message || "Failed to merge branches");
      setIsLoading(false);
    }
  }

  async function handleRename() {
    if (!activeSegmentId) {
      return;
    }

    const nextLabel = window.prompt("Rename branch:", activeSegment?.label || "");
    if (nextLabel === null) {
      return;
    }

    const trimmed = nextLabel.trim();
    if (!trimmed) {
      setError("Branch name cannot be empty");
      return;
    }

    setError("");
    setIsLoading(true);
    try {
      await renameSegment(activeSegmentId, trimmed);
      window.dispatchEvent(new CustomEvent("chattree:state-updated"));
    } catch (requestError) {
      setError(requestError.message || "Failed to rename branch");
      setIsLoading(false);
    }
  }

  async function handleDelete() {
    if (!activeSegmentId) {
      return;
    }

    const accepted = window.confirm(
      "Delete this branch and all child branches? This will remove all related messages permanently."
    );
    if (!accepted) {
      return;
    }

    setError("");
    setIsLoading(true);
    try {
      await deleteSegment(activeSegmentId);
      setForkTarget({ segmentId: "", messageId: null });
      window.dispatchEvent(new CustomEvent("chattree:state-updated"));
    } catch (requestError) {
      setError(requestError.message || "Failed to delete branch");
      setIsLoading(false);
    }
  }

  const targetSegment =
    segments.find((segment) => segment.id === (forkTarget.segmentId || activeSegmentId)) || activeSegment;

  const selectedMergeSegments = mergeParentIds
    .map((id) => segments.find((segment) => segment.id === id))
    .filter(Boolean);

  return (
    <section className="branches-panel" aria-label="Branches">
      <h2 className="branches-title">Branches</h2>

      <div className="branches-section">
        <h3>Switch branch</h3>
        <div className="branches-inline-switch">
          <p className="branches-active">Active: {activeSegment?.label || activeSegmentId || "none"}</p>
          <select
            value={activeSegmentId}
            onChange={(event) => handleSwitchSegment(event.target.value)}
            disabled={isLoading || segments.length === 0}
          >
            {segments.map((segment) => (
              <option key={segment.id} value={segment.id}>
                {segment.label}
              </option>
            ))}
          </select>
        </div>
        <div className="branches-inline-actions">
          <button type="button" onClick={handleRename} disabled={isLoading || !activeSegmentId}>
            Rename
          </button>
          <button type="button" onClick={handleDelete} disabled={isLoading || !activeSegmentId}>
            Delete
          </button>
        </div>
      </div>

      <div className="branches-section">
        <h3>Fork branch</h3>
        <p className="branches-target">
          Target: {targetSegment?.label || "none"}
          {forkTarget.messageId ? ` @ node ${forkTarget.messageId}` : " @ latest node"}
        </p>
        <div className="branches-inline-fork">
          <input
            type="text"
            value={forkLabel}
            onChange={(event) => setForkLabel(event.target.value)}
            placeholder="Forked branch name"
            disabled={isLoading || !(forkTarget.segmentId || activeSegmentId)}
          />
          <button
            type="button"
            onClick={handleFork}
            disabled={isLoading || !(forkTarget.segmentId || activeSegmentId)}
          >
            Create fork
          </button>
        </div>
      </div>

      <div className="branches-section">
        <h3>Merge branch</h3>
        <p className="branches-target">Select parent branches (Ctrl/Cmd for multi-select)</p>
        <select
          className="branches-merge-select"
          multiple
          value={mergeParentIds}
          onChange={(event) => {
            const selected = Array.from(event.target.selectedOptions).map((option) => option.value);
            setMergeParentIds(selected);
          }}
          disabled={isLoading}
        >
          {segments.map((segment) => (
            <option key={segment.id} value={segment.id}>
              {segment.label}
            </option>
          ))}
        </select>
        {selectedMergeSegments.length > 0 ? (
          <div className="branches-merge-anchors">
            {selectedMergeSegments.map((segment) => {
              const options = mergeAssistantOptionsBySegment[segment.id] || [];
              const selectedAnchor = mergeAnchorBySegment[segment.id];

              return (
                <label key={segment.id} className="branches-merge-anchor-item">
                  <span>{segment.label} anchor</span>
                  <select
                    value={selectedAnchor === null || selectedAnchor === undefined ? "" : String(selectedAnchor)}
                    onChange={(event) => {
                      const raw = event.target.value;
                      setMergeAnchorBySegment((previous) => ({
                        ...previous,
                        [segment.id]: raw === "" ? null : Number(raw)
                      }));
                    }}
                    disabled={isLoading}
                  >
                    {options.length === 0 ? (
                      <option value="">No assistant nodes</option>
                    ) : null}
                    {options.map((item) => (
                      <option key={item.id} value={String(item.id)}>
                        {item.label}
                      </option>
                    ))}
                  </select>
                </label>
              );
            })}
          </div>
        ) : null}
        <div className="branches-inline-fork">
          <input
            type="text"
            value={mergeLabel}
            onChange={(event) => setMergeLabel(event.target.value)}
            placeholder="Merged branch name"
            disabled={isLoading}
          />
          <button type="button" onClick={handleMerge} disabled={isLoading || mergeParentIds.length < 2}>
            Create merge
          </button>
        </div>
      </div>

      {error ? <p className="branches-error">{error}</p> : null}
    </section>
  );
}
