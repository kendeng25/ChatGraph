import { Handle, Position } from "reactflow";
import NodeTags from "./NodeTags.jsx";

export default function InteractiveNode({ data }) {
  const selectedClass = data.isSelected ? "is-selected" : "";

  return (
    <div className="interactive-node-wrapper">
      <div
        className={`interactive-node ${selectedClass}`.trim()}
        style={{
          borderColor: data.color,
          background: data.isSelected ? data.color : "transparent",
          boxShadow: data.isSelected ? "0 0 0 4px rgba(15, 23, 42, 0.18)" : undefined
        }}
      >
        <Handle id="top" type="target" position={Position.Top} className="interactive-handle" />
        <Handle id="bottom" type="source" position={Position.Bottom} className="interactive-handle" />
      </div>
      <NodeTags
        hasImage={data.hasImage}
        hasPdf={data.hasPdf}
        hasSearch={data.hasSearch}
        attachments={data.attachments}
        searchItems={data.searchItems}
      />
    </div>
  );
}
