export const UNKNOWN_AUDIT_USER = "Não identificado";

export function normalizeAuditUser(value: unknown): string {
  if (typeof value !== "string") return UNKNOWN_AUDIT_USER;
  const normalized = value.replace(/[\u0000-\u001f\u007f]/g, " ").replace(/\s+/g, " ").trim();
  return normalized.slice(0, 100).trimEnd() || UNKNOWN_AUDIT_USER;
}
