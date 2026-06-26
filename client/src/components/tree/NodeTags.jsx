import { useState, useRef, useEffect, useCallback } from "react";

const TAG_CONFIG = {
  image: {
    label: "Image",
    className: "node-tag--image",
    popupClass: "node-tag-popup--image"
  },
  pdf: {
    label: "PDF",
    className: "node-tag--pdf",
    popupClass: "node-tag-popup--pdf"
  },
  search: {
    label: "Search",
    className: "node-tag--search",
    popupClass: "node-tag-popup--search"
  }
};

function TagPopup({ tagType, items, onClose, parentRef }) {
  const popupRef = useRef(null);

  useEffect(() => {
    function handleClickOutside(event) {
      if (popupRef.current && !popupRef.current.contains(event.target)) {
        onClose();
      }
    }

    document.addEventListener("mousedown", handleClickOutside);
    return () => document.removeEventListener("mousedown", handleClickOutside);
  }, [onClose]);

  const config = TAG_CONFIG[tagType];
  if (!config) return null;

  return (
    <div className={`node-tag-popup ${config.popupClass}`.trim()} ref={popupRef}>
      <div className="node-tag-popup__header">
        <span>{config.label}</span>
        <button type="button" className="node-tag-popup__close" onClick={onClose}>
          &times;
        </button>
      </div>
      <ul className="node-tag-popup__list">
        {items.map((item, index) => (
          <li key={index} className="node-tag-popup__item">
            {tagType === "search" ? (
              <a
                href={item.url}
                target="_blank"
                rel="noopener noreferrer"
                className="node-tag-popup__link"
              >
                {item.title || item.url}
              </a>
            ) : (
              <span>{item.originalName || item.title || item}</span>
            )}
          </li>
        ))}
      </ul>
    </div>
  );
}

export default function NodeTags({ hasImage, hasPdf, hasSearch, attachments = [], searchItems = [] }) {
  const [activePopup, setActivePopup] = useState(null);
  const tagContainerRef = useRef(null);

  const handleTagClick = useCallback((tagType) => {
    setActivePopup((prev) => (prev === tagType ? null : tagType));
  }, []);

  const handleClose = useCallback(() => {
    setActivePopup(null);
  }, []);

  const imageAttachments = attachments.filter((a) => a.type === "image");
  const pdfAttachments = attachments.filter((a) => a.type === "pdf");

  const tags = [];
  if (hasImage && imageAttachments.length > 0) {
    tags.push({ type: "image", items: imageAttachments });
  }
  if (hasPdf && pdfAttachments.length > 0) {
    tags.push({ type: "pdf", items: pdfAttachments });
  }
  if (hasSearch && searchItems.length > 0) {
    tags.push({ type: "search", items: searchItems });
  }

  if (tags.length === 0) return null;

  return (
    <div className="node-tags" ref={tagContainerRef}>
      {tags.map((tag) => {
        const config = TAG_CONFIG[tag.type];
        return (
          <button
            key={tag.type}
            type="button"
            className={`node-tag ${config.className}`.trim()}
            onClick={(e) => {
              e.stopPropagation();
              handleTagClick(tag.type);
            }}
            title={`${config.label}: ${tag.items[0]?.originalName || tag.items[0]?.title || ""}`}
          >
            {config.label}
          </button>
        );
      })}
      {activePopup && (
        <TagPopup
          tagType={activePopup}
          items={
            activePopup === "image"
              ? imageAttachments
              : activePopup === "pdf"
                ? pdfAttachments
                : searchItems
          }
          onClose={handleClose}
        />
      )}
    </div>
  );
}
