import crypto from "node:crypto";
import path from "node:path";
import { fileURLToPath } from "node:url";
import dotenv from "dotenv";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const serverRoot = path.resolve(__dirname, "../..");
const repoRoot = path.resolve(serverRoot, "..");

dotenv.config({ path: path.join(serverRoot, ".env") });
dotenv.config({ path: path.join(repoRoot, ".env") });

const DURATION_UNITS_SECONDS = {
  s: 1,
  m: 60,
  h: 60 * 60,
  d: 24 * 60 * 60,
};

export function parseDurationToSeconds(rawValue) {
  if (typeof rawValue === "number" && Number.isInteger(rawValue) && rawValue > 0) {
    return rawValue;
  }

  if (typeof rawValue !== "string") {
    throw new Error(`Invalid JWT_EXPIRES_IN value: ${String(rawValue)}`);
  }

  const trimmed = rawValue.trim();
  const match = trimmed.match(/^(\d+)([smhd])?$/i);
  if (!match) {
    throw new Error(
      `Invalid JWT_EXPIRES_IN format "${trimmed}". Use a positive integer optionally followed by s, m, h, or d (e.g. "15m").`
    );
  }

  const amount = Number(match[1]);
  if (!Number.isSafeInteger(amount) || amount <= 0) {
    throw new Error(`JWT_EXPIRES_IN must be a positive duration, got "${trimmed}".`);
  }

  const unit = (match[2] || "s").toLowerCase();
  return amount * DURATION_UNITS_SECONDS[unit];
}

function shannonEntropyBitsPerChar(value) {
  const counts = new Map();
  for (const ch of value) {
    counts.set(ch, (counts.get(ch) || 0) + 1);
  }
  let entropy = 0;
  for (const count of counts.values()) {
    const p = count / value.length;
    entropy -= p * Math.log2(p);
  }
  return entropy;
}

export function validateProductionJwtSecret(secret) {
  if (typeof secret !== "string" || secret.trim().length === 0) {
    throw new Error("JWT_SECRET environment variable is required in production.");
  }

  if (Buffer.byteLength(secret, "utf8") < 32) {
    throw new Error(
      "JWT_SECRET must be at least 32 bytes in production."
    );
  }

  const distinctChars = new Set(secret).size;
  const entropy = shannonEntropyBitsPerChar(secret);
  if (distinctChars < 16 || entropy < 3.5) {
    throw new Error(
      "JWT_SECRET does not have sufficient entropy for production. Generate a random secret (e.g. crypto.randomBytes(48).toString('hex'))."
    );
  }
}

export function parseTrustProxy(rawValue) {
  if (rawValue === undefined || rawValue === null || rawValue === "" || rawValue === false) {
    return false;
  }
  if (rawValue === true) {
    return true;
  }
  if (typeof rawValue === "number" && Number.isInteger(rawValue) && rawValue >= 0) {
    return rawValue === 0 ? false : rawValue;
  }

  const normalized = String(rawValue).trim().toLowerCase();
  if (normalized === "false" || normalized === "0" || normalized === "") {
    return false;
  }
  if (normalized === "true") {
    return true;
  }
  if (/^\d+$/.test(normalized)) {
    return Number(normalized);
  }
  throw new Error(
    `Invalid TRUST_PROXY value "${rawValue}". Use "false", "true", or a hop count integer like "1".`
  );
}

export function loadEnv(overrides = {}) {
  const nodeEnv = overrides.nodeEnv ?? process.env.NODE_ENV ?? "development";
  const isProd = nodeEnv === "production";

  let jwtSecret = overrides.jwtSecret ?? process.env.JWT_SECRET;
  if (isProd) {
    validateProductionJwtSecret(jwtSecret);
  } else if (!jwtSecret) {
    jwtSecret = crypto.randomBytes(48).toString("hex");
    console.warn(
      "[auth] JWT_SECRET not set; using an ephemeral development secret. Sessions will reset on restart."
    );
  }

  const rawExpiresIn = overrides.jwtExpiresIn ?? process.env.JWT_EXPIRES_IN ?? "15m";
  const jwtExpiresInSeconds = parseDurationToSeconds(rawExpiresIn);

  const rawOrigins =
    overrides.clientOrigin ?? process.env.CLIENT_ORIGIN ?? "http://localhost:5173";
  const allowedOrigins = rawOrigins
    .split(",")
    .map((origin) => origin.trim())
    .filter(Boolean);

  const port = Number(overrides.port ?? process.env.PORT ?? 5000);
  const rawDbPath = overrides.dbPath ?? process.env.DB_PATH ?? "./data/blogcraft.db";
  const dbPath =
    rawDbPath === ":memory:"
      ? ":memory:"
      : path.isAbsolute(rawDbPath)
        ? rawDbPath
        : path.resolve(serverRoot, rawDbPath);

  const trustProxy = parseTrustProxy(overrides.trustProxy ?? process.env.TRUST_PROXY);

  return {
    nodeEnv,
    isProd,
    port,
    dbPath,
    jwtSecret,
    jwtExpiresIn: jwtExpiresInSeconds,
    jwtMaxAgeMs: jwtExpiresInSeconds * 1000,
    allowedOrigins,
    cookieSecure: overrides.cookieSecure ?? isProd,
    trustProxy,
    authCookieName: "blogcraft_token",
    csrfCookieName: "blogcraft_csrf",
  };
}
