import type { ToleranceSpec, UnitType } from "@/lib/domain";
import { numberFormatter } from "@/lib/numberFormatter";

/** Only shorten a fractional display when the authored tolerance permits that exact candidate. */
export function displayAnswerValue(value: number, tolerance?: ToleranceSpec): number {
  if (Number.isInteger(value) || !tolerance || tolerance.type === "range" || !tolerance.value) return value;
  const rounded = Number(value.toPrecision(12));
  const allowed = tolerance.type === "absolute" ? tolerance.value : Math.abs(value) * tolerance.value;
  // Subtracting close rates amplifies floating-point error. A broad grading
  // tolerance alone should never truncate meaningful digits of a quotient.
  const noise = 128 * Number.EPSILON * Math.abs(value);
  return Math.abs(rounded - value) <= Math.min(allowed, noise) ? rounded : value;
}

/** Keep displayed answers precise and copyable with the locale-aware numeric parser. */
export function formatAnswerValue(value: number, unit: UnitType = "none", locale = "en-US", tolerance?: ToleranceSpec): string {
  const format = numberFormatter(locale, {
    maximumSignificantDigits: 21,
    ...(unit === "currency"
      ? { style: "currency", currency: "USD", currencyDisplay: "narrowSymbol", minimumFractionDigits: 0 }
      : unit === "percentage" ? { style: "percent" } : {})
  });
  const numeric = format.formatToParts(displayAnswerValue(value, tolerance))
    .map((part) => part.type === "currency" ? "$" : part.value.replace(/[\u061c\u200e\u200f]/gu, ""))
    .join("");
  if (unit === "none" || unit === "currency" || unit === "percentage") return numeric;
  const label = unit === "percentage_points" ? "pp"
    : unit === "k" || unit === "m" || unit === "b" ? unit.toUpperCase() : unit;
  return `${numeric} ${label}`;
}
