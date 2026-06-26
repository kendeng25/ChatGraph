import { useEffect, useState } from "react";

export default function ForkDialog({ isOpen, onCancel, onConfirm, disabled }) {
  const [label, setLabel] = useState("");

  useEffect(() => {
    if (!isOpen) {
      setLabel("");
    }
  }, [isOpen]);

  if (!isOpen) {
    return null;
  }

  function handleSubmit(event) {
    event.preventDefault();
    onConfirm(label.trim() || undefined);
  }

  return (
    <div className="fork-dialog-backdrop" role="presentation">
      <form className="fork-dialog" onSubmit={handleSubmit}>
        <h2>Create Fork</h2>
        <p>Create a new branch from the active segment.</p>

        <label htmlFor="fork-label">Branch label (optional)</label>
        <input
          id="fork-label"
          type="text"
          value={label}
          onChange={(event) => setLabel(event.target.value)}
          placeholder="My branch"
          disabled={disabled}
        />

        <div className="fork-dialog-actions">
          <button type="button" onClick={onCancel} disabled={disabled}>
            Cancel
          </button>
          <button type="submit" disabled={disabled}>
            Create
          </button>
        </div>
      </form>
    </div>
  );
}
