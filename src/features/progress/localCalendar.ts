const formatters = new Map<string, Intl.DateTimeFormat>();

export function localDateKey(value: string, timeZone?: string): string | undefined {
  const date = new Date(value);

  if (Number.isNaN(date.getTime())) {
    return undefined;
  }

  try {
    const formatter = getFormatter(timeZone);
    const parts = new Map(formatter.formatToParts(date).map((part) => [part.type, part.value]));
    const year = parts.get("year");
    const month = parts.get("month");
    const day = parts.get("day");

    return year === undefined || month === undefined || day === undefined
      ? undefined
      : `${formatYear(parts.get("era") === "BC" ? 1 - Number(year) : Number(year))}-${month}-${day}`;
  } catch {
    return undefined;
  }
}

export function shiftLocalDateKey(value: string, days: number): string | undefined {
  const match = /^(\d{4}|[+-]\d{6})-(\d{2})-(\d{2})$/.exec(value);

  if (match === null || !Number.isInteger(days)) {
    return undefined;
  }

  const year = Number(match[1]);
  if (formatYear(year) !== match[1]) return undefined;
  const month = Number(match[2]) - 1;
  const day = Number(match[3]);
  const date = new Date(0);
  date.setUTCFullYear(year, month, day);

  if (Number.isNaN(date.getTime()) || date.getUTCFullYear() !== year ||
      date.getUTCMonth() !== month || date.getUTCDate() !== day) {
    return undefined;
  }

  date.setUTCDate(date.getUTCDate() + days);
  if (Number.isNaN(date.getTime())) return undefined;

  return [
    formatYear(date.getUTCFullYear()),
    String(date.getUTCMonth() + 1).padStart(2, "0"),
    String(date.getUTCDate()).padStart(2, "0")
  ].join("-");
}

function formatYear(year: number): string {
  return year >= 0 && year <= 9999
    ? String(year).padStart(4, "0")
    : `${year < 0 ? "-" : "+"}${String(Math.abs(year)).padStart(6, "0")}`;
}

function getFormatter(timeZone: string | undefined): Intl.DateTimeFormat {
  const key = timeZone === undefined ? "default" : `zone:${timeZone}`;
  const cached = formatters.get(key);

  if (cached !== undefined) {
    return cached;
  }

  const formatter = new Intl.DateTimeFormat("en-CA", {
    calendar: "gregory",
    day: "2-digit",
    era: "short",
    month: "2-digit",
    ...(timeZone === undefined ? {} : { timeZone }),
    year: "numeric"
  });
  formatters.set(key, formatter);
  return formatter;
}
