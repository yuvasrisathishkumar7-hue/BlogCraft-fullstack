import bcrypt from "bcryptjs";

const SALT_ROUNDS = 12;
// Precomputed dummy hash used when a user email is not found so login timing stays consistent.
const DUMMY_PASSWORD_HASH = bcrypt.hashSync("blogcraft-dummy-timing-guard", SALT_ROUNDS);

export function hashPassword(plainPassword) {
  return bcrypt.hash(plainPassword, SALT_ROUNDS);
}

export function verifyPassword(plainPassword, storedHash) {
  return bcrypt.compare(plainPassword, storedHash || DUMMY_PASSWORD_HASH);
}
