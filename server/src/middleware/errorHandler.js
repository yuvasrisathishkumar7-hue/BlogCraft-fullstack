import { ZodError } from "zod";
import { AppError } from "../utils/errors.js";

export function notFoundHandler(_req, res) {
  res.status(404).json({
    ok: false,
    error: {
      code: "NOT_FOUND",
      message: "Route not found.",
    },
  });
}

export function errorHandler(err, _req, res, _next) {
  if (err instanceof AppError) {
    const payload = {
      code: err.code,
      message: err.message,
    };
    if (err.details !== undefined) {
      payload.details = err.details;
    }
    return res.status(err.statusCode).json({
      ok: false,
      error: payload,
    });
  }

  if (err instanceof ZodError) {
    return res.status(400).json({
      ok: false,
      error: {
        code: "VALIDATION_ERROR",
        message: "Please check your input and try again.",
        details: err.issues.map((issue) => ({
          field: issue.path.join(".") || "body",
          message: issue.message,
        })),
      },
    });
  }

  if (err instanceof SyntaxError && "body" in err) {
    return res.status(400).json({
      ok: false,
      error: {
        code: "INVALID_JSON",
        message: "Invalid JSON request body.",
      },
    });
  }

  if (err?.errcode === 2067 || String(err?.message || "").includes("UNIQUE constraint failed")) {
    return res.status(409).json({
      ok: false,
      error: {
        code: "CONFLICT",
        message: "A record with that unique value already exists.",
      },
    });
  }

  console.error("[server error]", err);
  return res.status(500).json({
    ok: false,
    error: {
      code: "INTERNAL_ERROR",
      message: "An unexpected server error occurred.",
    },
  });
}
