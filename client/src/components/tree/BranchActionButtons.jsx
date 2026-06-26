import { useEffect, useMemo, useRef, useState } from "react";
import {
  deleteSegment,
  fetchSegmentMessages,
  fetchSegments,
  forkSegment,
  mergeSegments,
  renameSegment,
  switchSegment
} from "../../services/segmentApi.js";

const S_COLOR = "#2563eb";
const F_COLOR = "#f59e0b";
const M_COLOR = "#6d28d9";

function DialogOverlay({ onClose, children }) {
  const overlayRef = useRef(null);

  useEffect(() => {
    function handleClickOutside(event) {
      if (overlayRef.current && overlayRef.current.firstChild && !overlayRef.current.firstChild.contains(event.target)) {
        onClose();
      }
    }
    document.addEventListener("mousedown", handleClickOutside);
    return () => document.removeEventListener("mousedown", handleClickOutside);
  }, [onClose]);

  return (
    <div className="branch-dialog-backdrop" ref={overlayRef}>
      {children}
    </div>
  );
}

function SwitchDialog({ segments, activeSegmentId, onClose }) {
  const [localActiveId, setLocalActiveId] = useState(activeSegmentId);
  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    setLocalActiveId(activeSegmentId);
  }, [activeSegmentId]);

  const activeSegment = useMemo(
    () => segments.find((s) => s.id === localActiveId) || null,
    [segments, localActiveId]
  );

  async function handleSwitch(nextId) {
    if (!nextId || nextId === localActiveId) return;
    setError("");
    setIsLoading(true);
    try {
      await switchSegment(nextId);
      window.dispatchEvent(new CustomEvent("chattree:state-updated"));
      onClose();
    } catch (e) {
      setError(e.message || "Failed to switch branch");
    } finally {
      setIsLoading(false);
    }
  }

  async function handleRename() {
    if (!localActiveId) return;
    const nextLabel = window.prompt("Rename branch:", activeSegment?.label || "");
    if (nextLabel === null) return;
    const trimmed = nextLabel.trim();
    if (!trimmed) { setError("Branch name cannot be empty"); return; }
    setError("");
    setIsLoading(true);
    try {
      await renameSegment(localActiveId, trimmed);
      window.dispatchEvent(new CustomEvent("chattree:state-updated"));
    } catch (e) {
      setError(e.message || "Failed to rename branch");
    } finally {
      setIsLoading(false);
    }
  }

  async function handleDelete() {
    if (!localActiveId) return;
    const accepted = window.confirm("Delete this branch and all child branches? This will remove all related messages permanently.");
    if (!accepted) return;
    setError("");
    setIsLoading(true);
    try {
      await deleteSegment(localActiveId);
      window.dispatchEvent(new CustomEvent("chattree:state-updated"));
      onClose();
    } catch (e) {
      setError(e.message || "Failed to delete branch");
    } finally {
      setIsLoading(false);
    }
  }

  return (
    <DialogOverlay onClose={onClose}>
      <div className="branch-dialog">
        <h2>Switch Branch</h2>
        <p className="branch-dialog-desc">Active: {activeSegment?.label || localActiveId || "none"}</p>
        <select
          value={localActiveId}
          onChange={(e) => setLocalActiveId(e.target.value)}
          disabled={isLoading || segments.length === 0}
        >
          {segments.map((s) => (
            <option key={s.id} value={s.id}>{s.label}</option>
          ))}
        </select>
        <button type="button" className="branch-dialog-action" onClick={() => handleSwitch(localActiveId)} disabled={isLoading || !localActiveId}>
          Switch
        </button>
        <div className="branch-dialog-row">
          <button type="button" className="branch-dialog-secondary" onClick={handleRename} disabled={isLoading || !localActiveId}>
            Rename
          </button>
          <button type="button" className="branch-dialog-danger" onClick={handleDelete} disabled={isLoading || !localActiveId}>
            Delete
          </button>
        </div>
        {error && <p className="branch-dialog-error">{error}</p>}
      </div>
    </DialogOverlay>
  );
}

function ForkDialog({ segments, forkTarget, onClose }) {
  const [forkLabel, setForkLabel] = useState("");
  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState("");

  const targetSegmentId = forkTarget.segmentId || "";
  const targetSegment = useMemo(
    () => segments.find((s) => s.id === targetSegmentId) || null,
    [segments, targetSegmentId]
  );

  async function handleFork() {
    if (!targetSegmentId) return;
    setError("");
    setIsLoading(true);
    try {
      await forkSegment(targetSegmentId, forkLabel.trim() || undefined, forkTarget.messageId || undefined);
      window.dispatchEvent(new CustomEvent("chattree:state-updated"));
      onClose();
    } catch (e) {
      setError(e.message || "Failed to fork branch");
    } finally {
      setIsLoading(false);
    }
  }

  return (
    <DialogOverlay onClose={onClose}>
      <div className="branch-dialog">
        <h2>Fork Branch</h2>
        <p className="branch-dialog-desc">
          Target: {targetSegment?.label || targetSegmentId || "none"}
          {forkTarget.messageId ? ` @ node ${forkTarget.messageId}` : " @ latest node"}
        </p>
        <input
          type="text"
          value={forkLabel}
          onChange={(e) => setForkLabel(e.target.value)}
          placeholder="Forked branch name"
          disabled={isLoading || !targetSegmentId}
        />
        <button type="button" className="branch-dialog-action" onClick={handleFork} disabled={isLoading || !targetSegmentId}>
          Create fork
        </button>
        {error && <p className="branch-dialog-error">{error}</p>}
      </div>
    </DialogOverlay>
  );
}

function MergeDialog({ segments, onClose }) {
  const [mergeParentIds, setMergeParentIds] = useState([]);
  const [mergeLabel, setMergeLabel] = useState("");
  const [mergeAnchorBySegment, setMergeAnchorBySegment] = useState({});
  const [mergeAssistantOptionsBySegment, setMergeAssistantOptionsBySegment] = useState({});
  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState("");

  const selectedMergeSegments = useMemo(
    () => mergeParentIds.map((id) => segments.find((s) => s.id === id)).filter(Boolean),
    [mergeParentIds, segments]
  );

  useEffect(() => {
    let cancelled = false;
    async function loadOptions() {
      const nextOpts = {};
      const nextAnchors = {};
      for (const sid of mergeParentIds) {
        try {
          const result = await fetchSegmentMessages(sid);
          const assistantMsgs = (result.messages || []).filter((m) => m.role === "assistant");
          const options = assistantMsgs.map((m) => {
            const preview = String(m.content || "").replace(/\s+/g, " ").trim();
            const short = preview.length > 60 ? `${preview.slice(0, 60)}...` : preview;
            return { id: m.id, label: `#${m.id} ${short || "(empty)"}` };
          });
          nextOpts[sid] = options;
          const current = mergeAnchorBySegment[sid];
          if (current && options.some((o) => String(o.id) === String(current))) {
            nextAnchors[sid] = current;
          } else {
            nextAnchors[sid] = options.length > 0 ? options[options.length - 1].id : null;
          }
        } catch {
          nextOpts[sid] = [];
          nextAnchors[sid] = null;
        }
      }
      if (!cancelled) {
        setMergeAssistantOptionsBySegment(nextOpts);
        setMergeAnchorBySegment(nextAnchors);
      }
    }
    if (mergeParentIds.length === 0) {
      setMergeAssistantOptionsBySegment({});
      setMergeAnchorBySegment({});
      return () => { cancelled = true; };
    }
    loadOptions();
    return () => { cancelled = true; };
  }, [mergeParentIds]);

  async function handleMerge() {
    if (mergeParentIds.length < 2) { setError("Select at least two parent branches"); return; }
    const trimmedLabel = mergeLabel.trim();
    if (!trimmedLabel) { setError("Merge branch name is required"); return; }
    setError("");
    setIsLoading(true);
    try {
      const parentAnchors = mergeParentIds.map((sid) => ({
        segmentId: sid,
        forkFromMessageId: mergeAnchorBySegment[sid] === undefined ? null : Number(mergeAnchorBySegment[sid] || 0) || null
      }));
      await mergeSegments(mergeParentIds, trimmedLabel, parentAnchors);
      window.dispatchEvent(new CustomEvent("chattree:state-updated"));
      onClose();
    } catch (e) {
      setError(e.message || "Failed to merge branches");
    } finally {
      setIsLoading(false);
    }
  }

  return (
    <DialogOverlay onClose={onClose}>
      <div className="branch-dialog branch-dialog--wide">
        <h2>Merge Branch</h2>
        <p className="branch-dialog-desc">Select parent branches (Ctrl/Cmd for multi-select)</p>
        <select
          className="branch-merge-select"
          multiple
          value={mergeParentIds}
          onChange={(e) => setMergeParentIds(Array.from(e.target.selectedOptions).map((o) => o.value))}
          disabled={isLoading}
        >
          {segments.map((s) => (
            <option key={s.id} value={s.id}>{s.label}</option>
          ))}
        </select>
        {selectedMergeSegments.length > 0 && (
          <div className="branch-merge-anchors">
            {selectedMergeSegments.map((s) => {
              const options = mergeAssistantOptionsBySegment[s.id] || [];
              const selectedAnchor = mergeAnchorBySegment[s.id];
              return (
                <label key={s.id} className="branch-merge-anchor-item">
                  <span>{s.label} anchor</span>
                  <select
                    value={selectedAnchor === null || selectedAnchor === undefined ? "" : String(selectedAnchor)}
                    onChange={(e) => {
                      const raw = e.target.value;
                      setMergeAnchorBySegment((prev) => ({ ...prev, [s.id]: raw === "" ? null : Number(raw) }));
                    }}
                    disabled={isLoading}
                  >
                    {options.length === 0 && <option value="">No assistant nodes</option>}
                    {options.map((o) => (
                      <option key={o.id} value={String(o.id)}>{o.label}</option>
                    ))}
                  </select>
                </label>
              );
            })}
          </div>
        )}
        <input
          type="text"
          value={mergeLabel}
          onChange={(e) => setMergeLabel(e.target.value)}
          placeholder="Merged branch name"
          disabled={isLoading}
        />
        <button type="button" className="branch-dialog-action" onClick={handleMerge} disabled={isLoading || mergeParentIds.length < 2}>
          Create merge
        </button>
        {error && <p className="branch-dialog-error">{error}</p>}
      </div>
    </DialogOverlay>
  );
}

export default function BranchActionButtons() {
  const [segments, setSegments] = useState([]);
  const [activeSegmentId, setActiveSegmentId] = useState("");
  const [openDialog, setOpenDialog] = useState(null); // "switch" | "fork" | "merge"
  const [forkTarget, setForkTarget] = useState({ segmentId: "", messageId: null });

  async function loadSegments() {
    try {
      const result = await fetchSegments();
      setSegments(result.segments || []);
      setActiveSegmentId(result.activeSegmentId || "");
    } catch {
      // ignore
    }
  }

  useEffect(() => {
    loadSegments();
  }, []);

  useEffect(() => {
    const handler = () => loadSegments();
    window.addEventListener("chattree:state-updated", handler);
    return () => window.removeEventListener("chattree:state-updated", handler);
  }, []);

  useEffect(() => {
    const handler = (event) => {
      const sid = event.detail?.segmentId;
      const mid = event.detail?.messageId ?? null;
      if (!sid) return;
      setForkTarget({ segmentId: sid, messageId: Number.isInteger(mid) ? mid : null });
    };
    window.addEventListener("chattree:tree-node-selected", handler);
    return () => window.removeEventListener("chattree:tree-node-selected", handler);
  }, []);

  function closeDialog() {
    setOpenDialog(null);
  }

  return (
    <>
      <div className="branch-action-buttons">
        <button
          type="button"
          className="branch-action-btn"
          style={{ background: S_COLOR }}
          onClick={() => setOpenDialog("switch")}
          title="Switch Branch"
        >
          S
        </button>
        <button
          type="button"
          className="branch-action-btn"
          style={{ background: F_COLOR }}
          onClick={() => setOpenDialog("fork")}
          title="Fork Branch"
        >
          F
        </button>
        <button
          type="button"
          className="branch-action-btn"
          style={{ background: M_COLOR }}
          onClick={() => setOpenDialog("merge")}
          title="Merge Branch"
        >
          M
        </button>
      </div>

      {openDialog === "switch" && (
        <SwitchDialog segments={segments} activeSegmentId={activeSegmentId} onClose={closeDialog} />
      )}
      {openDialog === "fork" && (
        <ForkDialog segments={segments} forkTarget={forkTarget} onClose={closeDialog} />
      )}
      {openDialog === "merge" && (
        <MergeDialog segments={segments} onClose={closeDialog} />
      )}
    </>
  );
}
