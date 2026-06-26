export default function TreeToolbar({ onFitView, onCenterActive, onToggleLabels, showLabels, isLoading }) {
  return (
    <div className="tree-toolbar" role="toolbar" aria-label="Tree controls">
      <button type="button" onClick={onFitView} disabled={isLoading}>
        Fit View
      </button>
      <button type="button" onClick={onCenterActive} disabled={isLoading}>
        Center Active
      </button>
      <button type="button" onClick={onToggleLabels} disabled={isLoading}>
        {showLabels ? "Hide Labels" : "Show Labels"}
      </button>
    </div>
  );
}
