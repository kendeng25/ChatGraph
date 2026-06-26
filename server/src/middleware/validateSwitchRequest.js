export function validateSwitchRequest(req, _res, next) {
  const { segmentId } = req.body || {};

  if (typeof segmentId !== "string" || segmentId.trim().length === 0) {
    const error = new Error("'segmentId' must be a non-empty string");
    error.statusCode = 400;
    error.code = "INVALID_SWITCH_SEGMENT_ID";
    return next(error);
  }

  return next();
}
