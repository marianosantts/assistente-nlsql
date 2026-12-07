const SAO_PAULO_TIME_ZONE = "America/Sao_Paulo";

const brazilDateTimeFormatter = new Intl.DateTimeFormat("pt-BR", {
  timeZone: SAO_PAULO_TIME_ZONE,
  day: "2-digit",
  month: "2-digit",
  year: "numeric",
  hour: "2-digit",
  minute: "2-digit",
  hourCycle: "h23",
});

const brazilMonthFormatter = new Intl.DateTimeFormat("en-CA", {
  timeZone: SAO_PAULO_TIME_ZONE,
  month: "2-digit",
  year: "numeric",
});

function parseApiTimestamp(value: string): Date | null {
  const trimmed = value.trim();
  if (!trimmed) return null;

  const isoValue = trimmed.includes("T") ? trimmed : trimmed.replace(" ", "T");
  const hasTimeZone = /(?:Z|[+-]\d{2}:?\d{2})$/i.test(isoValue);
  // SQLite CURRENT_TIMESTAMP is UTC even though it has no zone suffix.
  const parsed = new Date(hasTimeZone ? isoValue : `${isoValue}Z`);
  return Number.isNaN(parsed.getTime()) ? null : parsed;
}

function findPart(parts: Intl.DateTimeFormatPart[], type: string): string {
  return parts.find((part) => part.type === type)?.value ?? "";
}

export function formatDateTimeInSaoPaulo(value: string): string {
  const date = parseApiTimestamp(value);
  if (!date) return value;

  const parts = brazilDateTimeFormatter.formatToParts(date);
  return `${findPart(parts, "day")}/${findPart(parts, "month")}/${findPart(parts, "year")} ${findPart(parts, "hour")}:${findPart(parts, "minute")}`;
}

export function getSaoPauloMonthKey(value: string): string | null {
  const date = parseApiTimestamp(value);
  if (!date) return null;

  const parts = brazilMonthFormatter.formatToParts(date);
  return `${findPart(parts, "year")}-${findPart(parts, "month")}`;
}
