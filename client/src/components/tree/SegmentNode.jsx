import { Handle, Position } from "reactflow";

export default function SegmentNode({ data }) {
  const typeClass = `segment-node-${data.segmentType || data.type}`;
  const selectedClass = data.isSelected ? "is-selected" : "";

  return (
    <div
      className={`segment-node ${typeClass} ${selectedClass}`.trim()}
      style={{
        borderColor: data.color,
        boxShadow: data.isSelected ? "0 0 0 3px rgba(15, 23, 42, 0.16)" : undefined
      }}
    >
      <Handle id="top" type="target" position={Position.Top} className="segment-handle" />
      <Handle id="bottom" type="source" position={Position.Bottom} className="segment-handle" />
      <strong className="segment-node-label">{data.label}</strong>
    </div>
  );
}