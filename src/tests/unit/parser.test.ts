import { describe, expect, it } from "vitest";

import { parseAnswer } from "@/lib/parser/parseAnswer";
import { locales } from "@/features/i18n/i18n";

describe("parseAnswer", () => {
  it("keeps legacy comma parsing separate from explicit locales across repeated lookups", () => {
    for (let pass = 0; pass < 3; pass += 1) {
      expect(parseAnswer("3,25").value).toBe(3.25);
      expect(parseAnswer("3,25", { locale: "en-US" }).value).toBeNull();
      expect(parseAnswer("3,25", { locale: "fr" }).value).toBe(3.25);
      expect(parseAnswer("12,34,567.89", { locale: "hi" }).value).toBe(1234567.89);
    }
  });

  it("rejects overflow after scales and fractions while retaining finite large values", () => {
    const large = "9".repeat(308);
    for (const raw of [`${large}b`, `-${large}b`, `$${large} million`, `${large}/0.1`, `1/-0.${"0".repeat(308)}1`]) {
      expect(parseAnswer(raw, { locale: "en" }), raw).toMatchObject({
        raw, value: null, parseError: "Enter a valid number."
      });
    }
    expect(parseAnswer(`${large}b`)).toMatchObject({ scaleHint: "b", isPercentageInput: false });
    expect(parseAnswer(large).value).toBe(Number(large));
    expect(parseAnswer(`1${"0".repeat(299)}b`).value).toBe(1e308);
    expect(parseAnswer(`${large}/10`).value).toBe(Number(large) / 10);
    expect(parseAnswer(`${large}%`).value).toBe(Number(large) / 100);
  });

  it("preserves signs exactly once in legacy mixed-separator currency and fractions", () => {
    for (const options of [{}, { locale: "de" }]) {
      expect(parseAnswer("$-1.234,56", options).value).toBe(-1234.56);
      expect(parseAnswer("1/-1.234,56", options).value).toBe(-1 / 1234.56);
      expect(parseAnswer("$+1.234,56", options).value).toBe(1234.56);
      expect(parseAnswer("($1.234,56)", options).value).toBe(-1234.56);
      expect(parseAnswer("-1/-1.234,56", options).value).toBe(1 / 1234.56);
    }
    expect(parseAnswer("$-1,234.56", { locale: "en" }).value).toBe(-1234.56);
    expect(parseAnswer("$-1.234,56", { locale: "en" }).parseError).toBeDefined();
    expect(parseAnswer("(-1.234,56)").parseError).toBeDefined();
  });

  it("parses plain numbers and comma-separated numbers", () => {
    expect(parseAnswer("1000000")).toMatchObject({
      value: 1_000_000,
      isPercentageInput: false
    });
    expect(parseAnswer("1,000,000")).toMatchObject({
      value: 1_000_000,
      isPercentageInput: false
    });
  });

  it("parses K/M/B suffixes", () => {
    expect(parseAnswer("1M")).toMatchObject({
      value: 1_000_000,
      scaleHint: "m"
    });
    expect(parseAnswer("1.0M")).toMatchObject({
      value: 1_000_000,
      scaleHint: "m"
    });
    expect(parseAnswer("1000K")).toMatchObject({
      value: 1_000_000,
      scaleHint: "k"
    });
  });

  it("parses currency symbols and scale words", () => {
    expect(parseAnswer("$1M")).toMatchObject({
      value: 1_000_000,
      unitHint: "currency",
      scaleHint: "m"
    });
    expect(parseAnswer("$1.25 million")).toMatchObject({
      value: 1_250_000,
      unitHint: "currency",
      scaleHint: "m"
    });
    expect(parseAnswer("1.5 billion dollars")).toMatchObject({
      value: 1_500_000_000,
      unitHint: "currency",
      scaleHint: "b"
    });
  });

  it("parses percentages as decimal ratios", () => {
    expect(parseAnswer("15%")).toMatchObject({
      value: 0.15,
      unitHint: "percentage",
      isPercentageInput: true
    });
    expect(parseAnswer("15 percent")).toMatchObject({
      value: 0.15,
      unitHint: "percentage",
      isPercentageInput: true
    });
  });

  it("parses decimals and simple fractions", () => {
    expect(parseAnswer("0.15")).toMatchObject({
      value: 0.15,
      isPercentageInput: false
    });
    expect(parseAnswer("1/4")).toMatchObject({
      value: 0.25,
      isPercentageInput: false
    });
    expect(parseAnswer("(1,000)")).toMatchObject({ value: -1_000 });
  });

  it("parses count and percentage-point unit suffixes without accepting mixed units", () => {
    expect(parseAnswer("6,800 units")).toMatchObject({ value: 6800, unitHint: "units" });
    expect(parseAnswer("4 percentage points")).toMatchObject({ value: 4, unitHint: "percentage_points" });
    expect(parseAnswer("4 pp")).toMatchObject({ value: 4, unitHint: "percentage_points", isPercentageInput: false });
    for (const unit of ["customer", "user", "unit", "year", "month", "day", "store"]) {
      expect(parseAnswer(`1 ${unit}`)).toMatchObject({ value: 1, unitHint: `${unit}s` });
    }
    for (const malformed of ["4% pp", "$4 units", "1 year 2 years", "1 2 units", "4 pp pp"]) {
      expect(parseAnswer(malformed).parseError, malformed).toBeDefined();
    }
  });

  it("accepts common international number and unit conventions", () => {
    expect(parseAnswer("12,5%")).toMatchObject({ value: 0.125, unitHint: "percentage" });
    expect(parseAnswer("1.234,56 €")).toMatchObject({ value: 1_234.56, unitHint: "currency" });
    expect(parseAnswer("₹ 2 500")).toMatchObject({ value: 2_500, unitHint: "currency" });
    expect(parseAnswer("15 porcentaje")).toMatchObject({ value: 0.15, unitHint: "percentage" });
    expect(parseAnswer("15 pour cent")).toMatchObject({ value: 0.15, unitHint: "percentage" });
    expect(parseAnswer("15 por ciento")).toMatchObject({ value: 0.15, unitHint: "percentage" });
    expect(parseAnswer("15 por cento")).toMatchObject({ value: 0.15, unitHint: "percentage" });
    expect(parseAnswer("百分之１５")).toMatchObject({ value: 0.15, unitHint: "percentage" });
    expect(parseAnswer("١٢٫٥٪")).toMatchObject({ value: 0.125, unitHint: "percentage" });
    expect(parseAnswer("۱۲٬۵۰۰")).toMatchObject({ value: 12_500 });
    expect(parseAnswer("१२,५")).toMatchObject({ value: 12.5 });
    expect(parseAnswer("1,5/3")).toMatchObject({ value: 0.5 });
  });

  it("uses the active locale for ambiguous decimal and grouping separators", () => {
    expect(parseAnswer("1,234", { locale: "en" })).toMatchObject({ value: 1_234 });
    expect(parseAnswer("1.234", { locale: "en" })).toMatchObject({ value: 1.234 });
    expect(parseAnswer("1.234", { locale: "de" })).toMatchObject({ value: 1_234 });
    expect(parseAnswer("1,234", { locale: "de" })).toMatchObject({ value: 1.234 });
    expect(parseAnswer("1 234,56 €", { locale: "fr" })).toMatchObject({ value: 1_234.56 });
    expect(parseAnswer("١٢٬٥٠٠٫٥", { locale: "ar" })).toMatchObject({ value: 12_500.5 });
    expect(parseAnswer("12,5", { locale: "en" }).parseError).toBe("Enter a valid number.");
  });

  it("rejects separated, repeated, and interleaved numeric tokens", () => {
    for (const input of ["1 2", "1 usd 2", "$1$2", "1%2", "15%%", "1M%", "1m2", "1//2"]) {
      expect(parseAnswer(input).parseError, input).toBeDefined();
      expect(parseAnswer(input).value, input).toBeNull();
    }
  });

  it.each(locales)(
    "round-trips supported locale %s number formatting", (locale) => {
      for (const value of [123456, -1234, 1234567.89, -1234567.89]) {
        expect(parseAnswer(new Intl.NumberFormat(locale).format(value), { locale }).value).toBe(value);
      }
    }
  );

  it("accepts numeric bidi affixes without joining separate numeric runs", () => {
    for (const marker of ["\u061c", "\u200e", "\u200f"]) {
      expect(parseAnswer(`${marker}-١٬٢٣٤${marker}`, { locale: "ar" }).value).toBe(-1234);
      expect(parseAnswer(`1${marker}2`, { locale: "ar" }).parseError).toBeDefined();
    }
    expect(parseAnswer("1,234,56", { locale: "hi" }).parseError).toBeDefined();
    expect(parseAnswer("1,234,567", { locale: "hi" }).parseError).toBeDefined();
  });

  it("never joins two numeric runs while normalizing supported affixes", () => {
    const affixes = ["", "$", "usd ", " percent", "%", "M"];
    for (const affix of affixes) {
      const input = affix === "M" ? `1 2${affix}` : `${affix.startsWith("$") || affix.endsWith(" ") ? affix : ""}1 2${affix.startsWith("$") || affix.endsWith(" ") ? "" : affix}`;
      expect(parseAnswer(input).parseError, input).toBeDefined();
    }
  });

  it("returns parse errors for malformed inputs", () => {
    expect(parseAnswer("").parseError).toBe("Enter a number.");
    expect(parseAnswer("abc").parseError).toBe("Enter a valid number.");
    expect(parseAnswer("1/0").parseError).toBe("Fraction denominator cannot be zero.");
    expect(parseAnswer("$15%").parseError).toBe("Use either a currency or percentage unit, not both.");
    expect(parseAnswer("1M million").parseError).toBe("Use only one scale suffix or word.");
    for (const repeatedSign of ["(-1)", "+-1", "++1", "--1", "-+1"]) {
      expect(parseAnswer(repeatedSign).parseError, repeatedSign).toBe("Enter a valid number.");
    }
  });
});
