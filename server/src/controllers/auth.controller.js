import crypto from "node:crypto";
import { z } from "zod";
import {
  clearCookieOptions,
  getAuthCookieOptions,
  issueCsrfCookie,
} from "../middleware/csrf.js";
import { AppError } from "../utils/errors.js";
import { signAccessToken } from "../utils/jwt.js";
import { hashPassword, verifyPassword } from "../utils/password.js";

const BCRYPT_MAX_BYTES = 72;

const registerSchema = z
  .object({
    name: z
      .string({ required_error: "Name is required." })
      .trim()
      .min(2, "Name must be at least 2 characters.")
      .max(80, "Name must be at most 80 characters."),
    email: z
      .string({ required_error: "Email is required." })
      .trim()
      .toLowerCase()
      .email("Please enter a valid email address.")
      .max(254, "Email is too long."),
    password: z
      .string({ required_error: "Password is required." })
      .min(8, "Password must be at least 8 characters.")
      .refine(
        (value) => Buffer.byteLength(value, "utf8") <= BCRYPT_MAX_BYTES,
        `Password must be at most ${BCRYPT_MAX_BYTES} UTF-8 bytes.`
      ),
    confirmPassword: z.string({
      required_error: "Please confirm your password.",
    }),
  })
  .strict()
  .refine((data) => data.password === data.confirmPassword, {
    path: ["confirmPassword"],
    message: "Passwords do not match.",
  });

const loginSchema = z
  .object({
    email: z
      .string({ required_error: "Email is required." })
      .trim()
      .toLowerCase()
      .email("Please enter a valid email address."),
    password: z
      .string({ required_error: "Password is required." })
      .min(1, "Password is required."),
  })
  .strict();

function toPublicUser(row) {
  return {
    id: row.id,
    name: row.name,
    email: row.email,
    role: row.role,
    created_at: row.created_at,
  };
}

export function createAuthController(db, env) {
  const findByEmailForLogin = db.prepare(
    "SELECT id, name, email, password_hash, role, created_at FROM users WHERE email = ?"
  );
  const findByEmailExists = db.prepare("SELECT id FROM users WHERE email = ?");
  const insertUser = db.prepare(
    "INSERT INTO users (id, name, email, password_hash, role, created_at) VALUES (?, ?, ?, ?, ?, ?)"
  );

  function setSessionCookies(res, user) {
    const token = signAccessToken(user, env);
    res.cookie(env.authCookieName, token, getAuthCookieOptions(env));
    return issueCsrfCookie(res, env);
  }

  function getCsrf(_req, res) {
    const csrfToken = issueCsrfCookie(res, env);
    res.set("Cache-Control", "private, no-store");
    res.json({
      ok: true,
      data: { csrfToken },
    });
  }

  async function register(req, res) {
    const parsed = registerSchema.parse(req.body ?? {});

    const existing = findByEmailExists.get(parsed.email);
    if (existing) {
      throw new AppError(
        409,
        "EMAIL_ALREADY_EXISTS",
        "An account with this email already exists."
      );
    }

    const passwordHash = await hashPassword(parsed.password);
    const newUser = {
      id: crypto.randomUUID(),
      name: parsed.name,
      email: parsed.email,
      role: "user",
      created_at: new Date().toISOString(),
    };

    try {
      insertUser.run(
        newUser.id,
        newUser.name,
        newUser.email,
        passwordHash,
        newUser.role,
        newUser.created_at
      );
    } catch (err) {
      if (
        err?.errcode === 2067 ||
        String(err?.message || "").includes("UNIQUE constraint failed")
      ) {
        throw new AppError(
          409,
          "EMAIL_ALREADY_EXISTS",
          "An account with this email already exists."
        );
      }
      throw err;
    }

    const csrfToken = setSessionCookies(res, newUser);
    res.set("Cache-Control", "private, no-store");
    res.status(201).json({
      ok: true,
      data: {
        user: toPublicUser(newUser),
        csrfToken,
      },
    });
  }

  async function login(req, res) {
    const parsed = loginSchema.parse(req.body ?? {});

    // Guard bcrypt's 72-byte UTF-8 truncation limit without leaking password constraints.
    if (Buffer.byteLength(parsed.password, "utf8") > BCRYPT_MAX_BYTES) {
      await verifyPassword("oversized-password-guard", undefined);
      throw new AppError(
        401,
        "INVALID_CREDENTIALS",
        "Invalid email or password."
      );
    }

    const userRow = findByEmailForLogin.get(parsed.email);

    const isPasswordValid = await verifyPassword(
      parsed.password,
      userRow?.password_hash
    );

    if (!userRow || !isPasswordValid) {
      throw new AppError(
        401,
        "INVALID_CREDENTIALS",
        "Invalid email or password."
      );
    }

    const csrfToken = setSessionCookies(res, userRow);
    res.set("Cache-Control", "private, no-store");
    res.json({
      ok: true,
      data: {
        user: toPublicUser(userRow),
        csrfToken,
      },
    });
  }

  function logout(_req, res) {
    res.clearCookie(env.authCookieName, clearCookieOptions(env, true));
    res.clearCookie(env.csrfCookieName, clearCookieOptions(env, false));
    res.set("Cache-Control", "private, no-store");
    res.json({
      ok: true,
      message: "Logged out successfully.",
    });
  }

  function me(req, res) {
    const csrfToken = req.cookies?.[env.csrfCookieName] || issueCsrfCookie(res, env);
    res.set("Cache-Control", "private, no-store");
    res.json({
      ok: true,
      data: {
        user: toPublicUser(req.user),
        csrfToken,
      },
    });
  }

  return {
    getCsrf,
    register,
    login,
    logout,
    me,
  };
}
