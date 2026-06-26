export function validateForkRequest(req, _res, next) {
  const parentSegmentId = req.params?.id;
  const { label, forkFromMessageId } = req.body || {};

  if (typeof parentSegmentId !== "string" || parentSegmentId.trim().length === 0) {
    const error = new Error("Fork endpoint requires a valid parent segment id");
    error.statusCode = 400;
    error.code = "INVALID_PARENT_SEGMENT_ID";
    return next(error);
  }

  if (label !== undefined && (typeof label !== "string" || label.trim().length === 0)) {
    const error = new Error("'label' must be a non-empty string when provided");
    error.statusCode = 400;
    error.code = "INVALID_FORK_LABEL";
    return next(error);
  }

  if (
    forkFromMessageId !== undefined &&
    (!Number.isInteger(forkFromMessageId) || forkFromMessageId <= 0)
  ) {
    const error = new Error("'forkFromMessageId' must be a positive integer when provided");
    error.statusCode = 400;
    error.code = "INVALID_FORK_MESSAGE_ID";
    return next(error);
  }

  return next();
}
