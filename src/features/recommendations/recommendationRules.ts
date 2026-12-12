import { createDrillSettings } from "@/features/drills/drillSettings";
import { categoryOptions } from "@/features/drills/drillSettingsOptions";
import { translate, type TranslationVariables } from "@/features/i18n/i18n";
import type { ProgressSummary } from "@/features/progress/progressAggregation";
import type { Recommendation, SkillCategory } from "@/lib/domain";
import { formatPercent } from "@/lib/format";
import { numberFormatter } from "@/lib/numberFormatter";

export const minimumRecommendationQuestionCount = 10;
const categoryLabels = new Map(categoryOptions.map((option) => [option.value, option.label]));

interface RecommendationLocalization {
  formatNumber: (value: number, options?: Intl.NumberFormatOptions) => string;
  formatPercent: (value: number) => string;
  t: (message: string, variables?: TranslationVariables) => string;
}

const english: RecommendationLocalization = {
  formatNumber: (value, options) => numberFormatter("en", options).format(value),
  formatPercent,
  t: (message, variables) => translate({}, "en", message, variables)
};

export function createDeterministicRecommendations(
  summary: ProgressSummary,
  generatedAt = new Date().toISOString(),
  { t, formatNumber, formatPercent }: RecommendationLocalization = english
): Recommendation[] {
  const recommendations: Recommendation[] = [];

  for (const category of summary.categoryPerformance) {
    const label = categoryLabels.get(category.category);
    if (category.questionCount < minimumRecommendationQuestionCount || label === undefined) continue;

    if (category.accuracy < 0.75) {
      const stats = { category: t(label), accuracy: formatPercent(category.accuracy), count: formatNumber(category.questionCount) };
      recommendations.push({
        id: `weak-category-${category.category}`,
        priority: "high",
        reason: t("{category} accuracy is {accuracy} over {count} questions.", stats),
        signal: {
          label: t("Accuracy signal"),
          value: t("{accuracy} over {count} questions", stats)
        },
        suggestedSettings: createDrillSettings({
          categories: [category.category],
          difficulty: recommendationDifficulty(category.category),
          feedbackMode: "retry_first",
          questionCount: 5,
          timeMode: "untimed"
        }),
        title: t("Rebuild {category} accuracy", stats)
      });
    } else if (category.accuracy >= 0.85 && category.averageTimeSeconds >= 30) {
      const stats = {
        category: t(label),
        seconds: formatNumber(category.averageTimeSeconds, { minimumFractionDigits: 1, maximumFractionDigits: 1 })
      };
      recommendations.push({
        id: `slow-category-${category.category}`,
        priority: "medium",
        reason: t("{category} accuracy is strong, but average time is {seconds}s.", stats),
        signal: {
          label: t("Pace signal"),
          value: t("{seconds}s average solve time", stats)
        },
        suggestedSettings: createDrillSettings({
          categories: [category.category],
          difficulty: recommendationDifficulty(category.category),
          feedbackMode: "instant",
          questionCount: 5,
          secondsPerQuestion: 20,
          timeMode: "per_question"
        }),
        title: t("Speed up {category}", stats)
      });
    }
  }

  if (summary.magnitudeErrorCount > 3) {
    const count = formatNumber(summary.magnitudeErrorCount);
    recommendations.push({
      id: "magnitude-error-business-math",
      priority: "high",
      reason: t("{count} magnitude errors suggest place-value or K/M/B conversion risk.", { count }),
      signal: { label: t("Error signal"), value: t("{count} magnitude errors", { count }) },
      suggestedSettings: createDrillSettings({
        categories: ["business_math"],
        feedbackMode: "retry_first",
        questionCount: 5,
        tags: ["revenue", "market_share"],
        timeMode: "untimed"
      }),
      title: t("Practice magnitude control")
    });
  }

  const percentagePointErrors =
    summary.errorBreakdown.find((item) => item.errorType === "percentage_point_error")?.count ?? 0;

  if (percentagePointErrors > 2) {
    const count = formatNumber(percentagePointErrors);
    recommendations.push({
      id: "percentage-point-errors",
      priority: "high",
      reason: t("{count} percentage-point errors indicate percent change wording needs reinforcement.", { count }),
      signal: { label: t("Error signal"), value: t("{count} percentage-point errors", { count }) },
      suggestedSettings: createDrillSettings({
        categories: ["percentages"],
        feedbackMode: "retry_first",
        questionCount: 5,
        tags: ["percentage_points"],
        timeMode: "untimed"
      }),
      title: t("Review percentage points")
    });
  }

  const reversePercentage = summary.skillPerformance.find((skill) => skill.tag === "reverse_percentage");

  if (
    reversePercentage !== undefined &&
    reversePercentage.questionCount >= minimumRecommendationQuestionCount &&
    reversePercentage.accuracy < 0.75
  ) {
    const stats = { category: t("Reverse percent"), accuracy: formatPercent(reversePercentage.accuracy), count: formatNumber(reversePercentage.questionCount) };
    recommendations.push({
      id: "reverse-percentage-weakness",
      priority: "high",
      reason: t("{category} accuracy is {accuracy} over {count} questions.", stats),
      signal: {
        label: t("Skill signal"),
        value: t("{accuracy} reverse percentage accuracy", stats)
      },
      suggestedSettings: createDrillSettings({
        categories: ["percentages"],
        feedbackMode: "retry_first",
        questionCount: 5,
        tags: ["reverse_percentage"],
        timeMode: "untimed"
      }),
      title: t("Strengthen reverse percentages")
    });
  }

  const daysSinceLastSession = daysBetween(
    summary.recentSessions[0]?.endedAt ?? summary.recentSessions[0]?.startedAt,
    generatedAt
  );

  if (daysSinceLastSession !== undefined && daysSinceLastSession >= 7) {
    const count = formatNumber(daysSinceLastSession);
    recommendations.push({
      id: "inactivity-warm-up",
      priority: "low",
      reason: t("Last completed session was {count} days ago.", { count }),
      signal: { label: t("Activity signal"), value: t("{count} days since last session", { count }) },
      suggestedSettings: createDrillSettings({
        categories: ["arithmetic"],
        feedbackMode: "instant",
        questionCount: 3,
        tags: ["addition", "subtraction"],
        timeMode: "untimed"
      }),
      title: t("Restart with a short warm-up")
    });
  }

  const priority = { high: 3, low: 1, medium: 2 } satisfies Record<Recommendation["priority"], number>;
  return recommendations.sort((first, second) => priority[second.priority] - priority[first.priority]);
}

function recommendationDifficulty(category: SkillCategory): "beginner" | "intermediate" {
  return category === "case_math" ? "intermediate" : "beginner";
}

function daysBetween(start: string | undefined, end: string): number | undefined {
  const startTime = dateOnlyTime(start);
  const endTime = dateOnlyTime(end);

  return startTime === undefined || endTime === undefined
    ? undefined
    : Math.max(0, Math.floor((endTime - startTime) / 86_400_000));
}

function dateOnlyTime(value: string | undefined): number | undefined {
  if (value === undefined) return undefined;

  const date = new Date(value);
  return Number.isNaN(date.getTime())
    ? undefined
    : Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate());
}
