import { describe, expect, it } from "vitest";

import { formatAnswerValue } from "@/lib/answerFormatting";
import type { UnitType } from "@/lib/domain";
import { numberFormatter } from "@/lib/numberFormatter";
import { validateAnswer } from "@/lib/validation/validateAnswer";

describe("copyable answer formatting", () => {
  it("bounds reuse while respecting locale and formatting options", () => {
    const formatter = numberFormatter("de", { maximumFractionDigits: 2 });
    expect(numberFormatter("de", { maximumFractionDigits: 2 })).toBe(formatter);
    expect(numberFormatter("de", { maximumFractionDigits: 1 }).format(1.23)).toBe("1,2");
    expect(numberFormatter("en", { maximumFractionDigits: 2 }).format(1.23)).toBe("1.23");
    for (let index = 1; index <= 70; index += 1) {
      numberFormatter("fr", { maximumFractionDigits: index });
    }
    expect(numberFormatter("de", { maximumFractionDigits: 2 })).not.toBe(formatter);
    expect(numberFormatter("de", { maximumFractionDigits: 2 }).format(1.23)).toBe("1,23");
  });

  it.each(["en", "de", "es", "fr", "pt", "zh-Hans", "zh-Hant", "ja", "ar", "hi"])(
    "round trips exact tiny, precise, negative and scaled answers in %s", (locale) => {
      const units: UnitType[] = ["none", "currency", "percentage", "percentage_points", "k", "m", "b",
        "units", "customers", "users", "years", "months", "days", "stores"];
      for (const value of [1e-13, -1e-13, 1.234567891234567, -1234.56, 1e20, 1e100]) {
        for (const unit of units) {
          const displayed = formatAnswerValue(value, unit, locale);
          expect(validateAnswer(displayed, { value, unit, tolerance: { type: "absolute", value: 0 } }, { locale }).isCorrect,
            `${unit}: ${displayed}`).toBe(true);
        }
      }
    }
  );

  it("uses the current locale and retains canonical unit suffixes", () => {
    expect(formatAnswerValue(4.5, "none", "de")).toBe("4,5");
    expect(formatAnswerValue(0.145, "percentage", "de")).toContain("14,5");
    expect(formatAnswerValue(12.5, "m", "de")).toBe("12,5 M");
    expect(formatAnswerValue(1e-13)).not.toBe("0");
  });
});
