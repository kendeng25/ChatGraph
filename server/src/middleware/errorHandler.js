export function errorHandler(err, _req, res, _next) {
  const statusCode = Number(err?.statusCode) || 500;
  const code = err?.code || "INTERNAL_SERVER_ERROR";
  const message = err?.message || "Unexpected server error";

  const payload = {
    error: {
      code,
      message
    }
  };

  if (err?.details) {
    payload.error.details = err.details;
  }

  res.status(statusCode).json(payload);
}
