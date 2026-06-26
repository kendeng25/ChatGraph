export default function SegmentToolbar({
  segments,
  activeSegmentId,
  onSwitchSegment,
  onOpenFork,
  disabled
}) {
  const activeSegment = segments.find((segment) => segment.id === activeSegmentId);

  return (
    <section className="segment-toolbar" aria-label="Segment controls">
      <div className="segment-toolbar-head">
        <strong>Active Segment:</strong>
        <span>{activeSegment?.label || activeSegmentId || "None"}</span>
      </div>

      <div className="segment-toolbar-controls">
        <label htmlFor="segment-switcher" className="segment-label">
          Switch branch
        </label>
        <select
          id="segment-switcher"
          value={activeSegmentId}
          onChange={(event) => onSwitchSegment(event.target.value)}
          disabled={disabled || segments.length === 0}
        >
          {segments.map((segment) => (
            <option key={segment.id} value={segment.id}>
              {segment.label} ({segment.id})
            </option>
          ))}
        </select>

        <button type="button" onClick={onOpenFork} disabled={disabled || !activeSegmentId}>
          Fork from active
        </button>
      </div>
    </section>
  );
}
