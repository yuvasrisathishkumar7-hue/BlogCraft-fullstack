export function normalizeDisplayTagName(rawValue) {
  return rawValue.normalize("NFC").trim().replace(/\s+/g, " ");
}

export function normalizeTagKey(rawValue) {
  return normalizeDisplayTagName(rawValue).toLowerCase();
}
