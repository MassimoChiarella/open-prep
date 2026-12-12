import type { RoundingRule, UnitType } from "@/lib/domain";

const roundingRuleLabels: Record<RoundingRule, string> = {
  exact: "Exact",
  nearest_0_1: "Nearest 0.1",
  nearest_1k: "Nearest 1K",
  nearest_1m: "Nearest 1M",
  nearest_whole: "Nearest whole number"
};

export function formatRoundingRule(rule: RoundingRule, unit: UnitType | undefined): string {
  return rule === "nearest_0_1" && (unit === "percentage" || unit === "percentage_points")
    ? "Nearest 0.1 percentage point"
    : roundingRuleLabels[rule];
}
