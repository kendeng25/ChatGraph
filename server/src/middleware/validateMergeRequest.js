export function validateMergeRequest(req, _res, next) {
  const { parentSegmentIds, label, parentAnchors } = req.body || {};

  if (!Array.isArray(parentSegmentIds) || parentSegmentIds.length < 2) {
    const error = new Error("'parentSegmentIds' must include at least two segment ids");
    error.statusCode = 400;
    error.code = "INVALID_MERGE_PARENT_IDS";
    return next(error);
  }

  const allValid = parentSegmentIds.every((id) => typeof id === "string" && id.trim().length > 0);
  if (!allValid) {
    const error = new Error("Each parent segment id must be a non-empty string");
    error.statusCode = 400;
    error.code = "INVALID_MERGE_PARENT_ID_ITEM";
    return next(error);
  }

  if (typeof label !== "string" || label.trim().length === 0) {
    const error = new Error("'label' is required for merge branch");
    error.statusCode = 400;
    error.code = "INVALID_MERGE_LABEL";
    return next(error);
  }

  if (parentAnchors !== undefined) {
    if (!Array.isArray(parentAnchors)) {
      const error = new Error("'parentAnchors' must be an array when provided");
      error.statusCode = 400;
      error.code = "INVALID_MERGE_PARENT_ANCHORS";
      return next(error);
    }

    for (const item of parentAnchors) {
      const segmentIdValid = typeof item?.segmentId === "string" && item.segmentId.trim().length > 0;
      const anchorValid =
        item?.forkFromMessageId === null ||
        (Number.isInteger(item?.forkFromMessageId) && item.forkFromMessageId > 0);

      if (!segmentIdValid || !anchorValid) {
        const error = new Error(
          "Each parent anchor must include 'segmentId' and 'forkFromMessageId' (positive integer or null)"
        );
        error.statusCode = 400;
        error.code = "INVALID_MERGE_PARENT_ANCHOR_ITEM";
        return next(error);
      }
    }
  }

  return next();
}
