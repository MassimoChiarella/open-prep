import type { UnitType } from "@/lib/domain";
import { numberFormatter } from "@/lib/numberFormatter";

/** Keep displayed answers precise and copyable with the locale-aware numeric parser. */
export function formatAnswerValue(value: number, unit: UnitType = "none", locale = "en-US"): string {
  const format = numberFormatter(locale, {
    maximumSignificantDigits: 21,
    ...(unit === "currency"
      ? { style: "currency", currency: "USD", currencyDisplay: "narrowSymbol", minimumFractionDigits: 0 }
      : unit === "percentage" ? { style: "percent" } : {})
  });
  const numeric = format.formatToParts(value)
    .map((part) => part.type === "currency" ? "$" : part.value.replace(/[\u061c\u200e\u200f]/gu, ""))
    .join("");
  if (unit === "none" || unit === "currency" || unit === "percentage") return numeric;
  const label = unit === "percentage_points" ? "pp"
    : unit === "k" || unit === "m" || unit === "b" ? unit.toUpperCase() : unit;
  return `${numeric} ${label}`;
}
