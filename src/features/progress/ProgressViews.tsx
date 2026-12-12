"use client";

import Link from "next/link";
import { useEffect, useMemo, useState } from "react";

import { EmptyState } from "@/components/EmptyState";
import { LoadingState } from "@/components/LoadingState";
import { PageHeader } from "@/components/PageHeader";
import { badgeClass, buttonClass, cx, panelClass, uiText, type StatusTone } from "@/components/uiStyles";
import { buildDailyWorkoutHref } from "@/features/drills/dailyWorkout";
import { createDrillSummaryLink } from "@/features/drills/drillSummaryLink";
import { buildRetryMissedDrillHref, buildReviewDrillHref } from "@/features/drills/mistakeRetry";
import { buildWeaknessModeDrillHref } from "@/features/drills/weaknessMode";
import { timeModeOptions } from "@/features/drills/drillSettingsOptions";
import { FirstRunChoices } from "@/features/progress/FirstRunChoices";
import type { PersonalBestRecord } from "@/features/progress/personalBests";
import { formatPersonalBestLabel, formatPersonalBestScopeLabel } from "@/features/progress/personalBestFormatting";
import type { ProgressSummary } from "@/features/progress/progressAggregation";
import { createNotebookPage, notebookPageSize, type NotebookFilters, type NotebookPage } from "@/features/progress/notebookPage";
import { clearProgressReader, isProgressCurrent, loadBrowserNotebookPage, loadBrowserProgressSummary, type ProgressReader } from "@/features/progress/browserProgress";
import { subscribeToLocalDataInvalidation } from "@/features/settings/localDataInvalidation";
import type {
  WholeProductActivitySummary,
  WholeProductRecentActivity
} from "@/features/progress/wholeProductActivity";
import { RecommendationCards } from "@/features/recommendations/RecommendationCards";
import {
  createDeterministicRecommendations,
  minimumRecommendationQuestionCount
} from "@/features/recommendations/recommendationRules";
import { useI18n } from "@/features/i18n/I18nProvider";
import { translate } from "@/features/i18n/i18n";
import type { ErrorType, SkillCategory } from "@/lib/domain";
import { formatLabel as formatTag } from "@/lib/format";
import type { MistakeNotebookRecord } from "@/lib/storage/appStorageTypes";

type LoadState =
  | { status: "error" }
  | { status: "loaded"; summary: ProgressSummary }
  | { status: "loading" };

type HeaderAction = { href: string; label: string };

const categoryLabels: Record<SkillCategory, string> = {
  arithmetic: "Arithmetic",
  business_math: "Business Math",
  case_math: "Case Math",
  exhibit_math: "Exhibit Math",
  fractions_decimals_ratios: "Fractions And Decimals",
  growth_compounding: "Growth And Compounding",
  market_sizing: "Market Sizing",
  percentages: "Percentages",
  weighted_averages: "Weighted Averages"
};

const errorTypeCopy: Record<ErrorType, { action: string; description: string; label: string }> = {
  arithmetic_error: {
    action: "Slow down the intermediate calculation and write one clean operation at a time.",
    description: "The setup looked usable, but the numeric calculation landed on the wrong value.",
    label: "Calculation mistake"
  },
  formula_error: {
    action: "Review the formula shape before solving and name each input before substituting values.",
    description: "The selected relationship or equation did not match the question.",
    label: "Formula mismatch"
  },
  interpretation_error: {
    action: "Restate what the final number means before submitting the answer.",
    description: "The math may be present, but the business meaning or conclusion needs work.",
    label: "Interpretation issue"
  },
  magnitude_error: {
    action: "Practice K/M/B conversions and estimate the expected order of magnitude before calculating.",
    description: "The answer was in the wrong size range, often from place value or unit scale drift.",
    label: "Magnitude issue"
  },
  none: {
    action: "Keep the current rhythm.",
    description: "No error was recorded for the response.",
    label: "No error"
  },
  percentage_point_error: {
    action: "Separate percent change from percentage-point change before doing the calculation.",
    description: "The answer mixed up percentage change wording with percentage-point movement.",
    label: "Percentage-point mixup"
  },
  rounding_error: {
    action: "Carry one extra digit through the calculation, then round only at the end.",
    description: "The answer was close, but rounding happened too early or outside the allowed tolerance.",
    label: "Rounding issue"
  },
  setup_error: {
    action: "Translate the prompt into givens, missing value, and equation before calculating.",
    description: "The problem structure was set up incorrectly before the arithmetic began.",
    label: "Setup issue"
  },
  timeout: {
    action: "Use a shorter untimed set to rebuild speed without pressure, then return to timing.",
    description: "The question ran out of time before a recorded answer was completed.",
    label: "Timed out"
  },
  unit_error: {
    action: "Say the unit aloud and include it in the final answer check.",
    description: "The number was close, but the submitted unit did not match the expected unit.",
    label: "Unit mismatch"
  }
};

interface TodaysPracticeSuggestion {
  description: string;
  details: { label: string; value: string }[];
  href: string;
  title: string;
}

const categoryAccuracyTarget = 0.8;
const categoryPaceTargetSeconds = 25;
const categoryMinimumQuestionCount = minimumRecommendationQuestionCount;

export function DashboardProgressView() {
  const { t } = useI18n();
  return (
    <ProgressDataLoader
      render={(summary) => <DashboardContent summary={summary} />}
      action={{ href: "/drills", label: t("Start Practice") }}
      description={t("Review local practice progress and choose the next useful drill.")}
      eyebrow={t("Practice Home")}
      title={t("Dashboard")}
    />
  );
}

export function ProgressPageView() {
  const { t } = useI18n();
  return (
    <ProgressDataLoader
      includeNotebook
      render={(summary, reader) => <ProgressContent summary={summary} reader={reader} />}
      action={(summary) =>
        summary?.categoryPerformance.some(
          (category) => category.questionCount >= minimumRecommendationQuestionCount
        )
          ? { href: buildWeaknessModeDrillHref(), label: t("Start Weakness Mode") }
          : { href: "/drills", label: t("Start Baseline Drill") }
      }
      description={t("Compare categories, skills, errors, and recent sessions stored on this device.")}
      eyebrow={t("Review")}
      title={t("Progress Dashboard")}
    />
  );
}

function ProgressDataLoader({
  includeNotebook = false,
  action,
  description,
  eyebrow,
  render,
  title
}: {
  includeNotebook?: boolean;
  action?: HeaderAction | ((summary?: ProgressSummary) => HeaderAction | undefined);
  description: string;
  eyebrow: string;
  render: (summary: ProgressSummary, reader: ProgressReader) => React.ReactNode;
  title: string;
}) {
  const { t } = useI18n();
  const [state, setState] = useState<LoadState>({ status: "loading" });
  const [reader] = useState<ProgressReader>(() => ({}));
  const resolvedAction =
    typeof action === "function" ? action(state.status === "loaded" ? state.summary : undefined) : action;

  useEffect(() => {
    let active: AbortController | undefined;
    const load = () => {
      active?.abort();
      const controller = new AbortController();
      active = controller;
      void loadBrowserProgressSummary({ notebook: includeNotebook ? "preview" : "omit" }, controller.signal, reader)
        .then((summary) => {
          if (!controller.signal.aborted) {
            setState({ status: "loaded", summary });
          }
        })
        .catch(() => {
          if (!controller.signal.aborted) {
            setState({ status: "error" });
          }
        });
    };
    const unsubscribe = subscribeToLocalDataInvalidation(() => {
      clearProgressReader(reader);
      setState({ status: "loading" });
      load();
    });
    // A tab can finish a drill without triggering destructive-data invalidation.
    const onFocus = () => {
      const current = active;
      const stamp = reader.freshness;
      if (!stamp) return load();
      void isProgressCurrent(stamp).catch(() => false).then((unchanged) => {
        if (!unchanged && current === active && !current?.signal.aborted) load();
      });
    };
    window.addEventListener("focus", onFocus);
    load();

    return () => {
      window.removeEventListener("focus", onFocus);
      unsubscribe();
      active?.abort();
      clearProgressReader(reader);
    };
  }, [includeNotebook, reader]);

  return (
    <main className="mx-auto flex w-full max-w-6xl flex-1 flex-col gap-10 px-4 py-8 sm:px-6 lg:px-8 lg:py-12">
      <PageHeader action={resolvedAction} description={description} eyebrow={eyebrow} title={title} />

      {state.status === "loading" ? (
        <LoadingState
          detail={t("Reading saved drill sessions and preparing dashboard panels.")}
          label={t("Loading saved progress...")}
          testId="progress-loading-state"
        />
      ) : null}
      {state.status === "error" ? (
        <StatusPanel tone="error" text={t("Local progress is unavailable.")} />
      ) : null}
      {state.status === "loaded" ? render(state.summary, reader) : null}
    </main>
  );
}

export function DashboardContent({ summary }: { summary: ProgressSummary }) {
  const i18n = useI18n();
  const recommendations = useMemo(() => createDeterministicRecommendations(summary, undefined, i18n), [summary, i18n]);
  const recentSessions = useMemo(() => summary.recentSessions.slice(0, 3), [summary.recentSessions]);

  if (summary.isEmpty) {
    return <FirstRunDashboardState />;
  }

  return (
    <>
      <WholeProductActivityPanel activity={summary.wholeProductActivity} />

      <ContentPacksDashboardLink />

      <section className="grid gap-4 lg:grid-cols-[minmax(0,2fr)_minmax(18rem,1fr)]" data-testid="dashboard-priority-panel">
        <RecommendationCards limit={1} recommendations={recommendations} />
        {summary.dashboard.lastSession === undefined ? (
          <LatestActivityPanel activity={summary.wholeProductActivity.recentActivities[0]} />
        ) : (
          <LastSessionPanel summary={summary} />
        )}
      </section>

      <DueReviewPanel summary={summary} />

      <WholeProductRecentActivityList activities={summary.wholeProductActivity.recentActivities} />

      {recentSessions.length === 0 ? null : <RecentSessionsList sessions={recentSessions} />}
    </>
  );
}

function ContentPacksDashboardLink() {
  const { t } = useI18n();

  return (
    <section
      className="flex min-w-0 flex-col items-start justify-between gap-4 border-y border-ink/15 py-4 sm:flex-row sm:items-center"
      data-testid="dashboard-content-packs"
    >
      <div className="min-w-0">
        <h2 className={cx(uiText.subsectionTitle, "break-words [overflow-wrap:anywhere]")}>{t("Content Packs")}</h2>
        <p className={cx(uiText.body, "mt-1 max-w-2xl")}>{t("Find focused practice from the community or create and import your own local pack.")}</p>
      </div>
      <Link className={buttonClass("secondary", "shrink-0")} href="/content-packs/?view=discover">
        {t("Browse Content Packs")}
      </Link>
    </section>
  );
}

export function ProgressContent({ summary, reader }: { summary: ProgressSummary; reader?: ProgressReader }) {
  const i18n = useI18n();
  const { t } = i18n;
  const recommendations = useMemo(() => createDeterministicRecommendations(summary, undefined, i18n), [summary, i18n]);

  if (summary.isEmpty) {
    return <EmptyProgressState />;
  }

  return (
    <>
      <section className="grid gap-4" data-testid="progress-what-changed">
        <SectionIntro
          description={t("Review activity across interview skills. Scores stay within each practice area and are never combined.")}
          eyebrow={t("Local History")}
          title={t("Whole-product progress")}
        />
        <WholeProductActivityPanel activity={summary.wholeProductActivity} />
        <section className="grid gap-4" data-testid="math-progress-detail">
          <div className="grid gap-1">
            <h2 className={cx(uiText.sectionTitle, "min-w-0 break-words [overflow-wrap:anywhere]")}>{t("Math drill detail")}</h2>
            <p className={uiText.body}>{t("Accuracy and pace below use numeric drill questions only.")}</p>
          </div>
          <MetricGrid summary={summary} />
        </section>
        <PersonalBestsPanel bests={summary.personalBests ?? []} />
      </section>

      <section className="grid gap-4" data-testid="progress-next-practice">
        <SectionIntro
          description={t("Suggested drills based on saved progress.")}
          eyebrow={t("Next Action")}
          title={t("What to practice next?")}
        />
        <div className="grid gap-4 lg:grid-cols-[minmax(0,2fr)_minmax(18rem,1fr)]">
          <RecommendationCards limit={1} recommendations={recommendations} />
          <TodaysPracticePanel summary={summary} />
        </div>
      </section>

      <section className="grid gap-4" data-testid="progress-details">
        <SectionIntro
          description={t("Categories, skills, errors, and recent sessions.")}
          eyebrow={t("Details")}
          title={t("Detailed progress")}
        />

        <section className="grid gap-4 lg:grid-cols-2">
          <CategoryPerformancePanel items={summary.categoryPerformance} />
          <PerformanceList
            emptyLabel={t("No skill results.")}
            items={summary.skillPerformance.slice(0, 8).map((item) => ({
              label: formatPersonalBestScopeLabel(formatTag(item.tag), i18n),
              meta: formatQuestionCount(item.questionCount, i18n),
              value: `${formatCorrectRate(item.accuracy, i18n)} - ${formatSecondsPerQuestion(item.averageTimeSeconds, i18n)}`
            }))}
            title={t("Skills")}
          />
        </section>

        <section className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_20rem]">
          <ErrorBreakdownPanel items={summary.errorBreakdown} />
          <TrackedErrorSignals summary={summary} />
        </section>

        <AdditionalPracticePanel summary={summary.additionalPractice} />

        <MistakeNotebookPanel mistakes={summary.mistakeNotebook} preview={summary.notebookPage} reader={reader} />

        <WholeProductRecentActivityList activities={summary.wholeProductActivity.recentActivities} />

        <RecentSessionsList sessions={summary.recentSessions} />
      </section>
    </>
  );
}

function AdditionalPracticePanel({
  summary
}: {
  summary: ProgressSummary["additionalPractice"];
}) {
  const { formatNumber, formatPercent, t } = useI18n();

  if (
    summary === undefined ||
    (summary.exhibits.attemptCount === 0 && summary.marketSizing.attemptCount === 0)
  ) {
    return null;
  }

  const items = [
    { label: t("Exhibit practice"), summary: summary.exhibits },
    { label: t("Market sizing"), summary: summary.marketSizing }
  ];

  return (
    <section
      className={panelClass("default", "grid gap-4")}
      data-testid="additional-practice"
    >
      <div className="grid gap-1">
        <h2 className={cx(uiText.sectionTitle, "min-w-0 break-words [overflow-wrap:anywhere]")}>
          {t("Additional Practice")}
        </h2>
        <p className="text-sm leading-6 text-ink/65">
          {t("Saved exhibit and market-sizing activity on this device.")}
        </p>
      </div>
      <ul className="grid gap-3 sm:grid-cols-2">
        {items.map((item) => (
          <li className="min-w-0 border border-ink/15 border-t-2 border-t-teal bg-paper/70 px-4 py-4" key={item.label}>
            <h3 className="break-words font-semibold text-ink [overflow-wrap:anywhere]">{item.label}</h3>
            <dl className="mt-3 grid grid-cols-3 gap-2 text-sm">
              <MiniStat label={t("Started")} value={formatNumber(item.summary.attemptCount)} />
              <MiniStat label={t("Completed")} value={formatNumber(item.summary.completedCount)} />
              <MiniStat
                label={t("Avg Score")}
                value={
                  item.summary.averageScorePercent === undefined
                    ? t("Not scored")
                    : formatPercent(item.summary.averageScorePercent / 100)
                }
              />
            </dl>
          </li>
        ))}
      </ul>
    </section>
  );
}

function WholeProductActivityPanel({ activity }: { activity: WholeProductActivitySummary }) {
  const { formatNumber, formatPercent, t } = useI18n();
  const activeCaseSkills = activity.casePractice.modules.filter(
    (module) => module.completedAttemptCount > 0
  ).length;
  const items = [
    {
      count: activity.math.completedSessionCount,
      detail: activity.math.accuracy === undefined
        ? t("Insufficient evidence")
        : t("{value} correct", { value: formatPercent(activity.math.accuracy) }),
      label: t("Math drills")
    },
    {
      count: activity.benchmarks.completedResultCount,
      detail: activity.benchmarks.accuracy === undefined
        ? t("Insufficient evidence")
        : t("{value} correct", { value: formatPercent(activity.benchmarks.accuracy) }),
      label: t("Benchmarks")
    },
    {
      count: activity.exhibits.completedAttemptCount,
      detail: activity.exhibits.accuracy === undefined
        ? t("Insufficient evidence")
        : t("{value} correct", { value: formatPercent(activity.exhibits.accuracy) }),
      label: t("Exhibits")
    },
    {
      count: activity.marketSizing.completedAttemptCount,
      detail: activity.marketSizing.averageScorePercent === undefined
        ? t("Insufficient evidence")
        : t("{value} average score", {
            value: formatPercent(activity.marketSizing.averageScorePercent / 100)
          }),
      label: t("Market sizing")
    },
    {
      count: activity.casePractice.completedAttemptCount,
      detail: activeCaseSkills === 0
        ? t("Insufficient evidence")
        : activeCaseSkills === 1
          ? t("1 skill practiced")
          : t("{count} skills practiced", { count: formatNumber(activeCaseSkills) }),
      label: t("Case practice")
    },
    {
      count: activity.prepPlan.saved ? 1 : 0,
      detail: activity.prepPlan.saved ? t("Saved locally") : t("Not started"),
      label: t("Prep plan")
    }
  ];

  return (
    <section className="grid gap-4" data-testid="whole-product-activity">
      <div className="grid gap-1">
        <h2 className={cx(uiText.sectionTitle, "min-w-0 break-words [overflow-wrap:anywhere]")}>{t("Practice coverage")}</h2>
        <p className={uiText.body}>{t("Completed local activity by practice area. Domain scores are shown separately.")}</p>
      </div>
      <dl className="grid gap-px border-y border-ink/20 bg-ink/15 sm:grid-cols-2 lg:grid-cols-3">
        {items.map((item) => (
          <div
            className="grid min-w-0 gap-1 bg-paper px-3 py-4 sm:px-4"
            key={item.label}
          >
            <dt className={cx(uiText.eyebrow, "min-w-0 break-words text-ink/65 [overflow-wrap:anywhere]")}>{item.label}</dt>
            <dd className="text-xl font-semibold text-ink">{formatNumber(item.count)}</dd>
            <dd className={cx(uiText.dense, "min-w-0 break-words [overflow-wrap:anywhere]")}>{item.detail}</dd>
          </div>
        ))}
      </dl>
    </section>
  );
}

function WholeProductRecentActivityList({
  activities
}: {
  activities: readonly WholeProductRecentActivity[];
}) {
  const { formatDate, t } = useI18n();

  return (
    <section className={panelClass("default", "grid gap-4")} data-testid="whole-product-recent-activity">
      <div className="grid gap-1">
        <h2 className={cx(uiText.sectionTitle, "min-w-0 break-words [overflow-wrap:anywhere]")}>{t("Recent practice")}</h2>
        <p className={uiText.body}>{t("Latest completed activity across every interview practice area.")}</p>
      </div>
      {activities.length === 0 ? (
        <p className={cx(uiText.body, "rounded-md bg-paper px-3 py-2")}>
          {t("Saved history is available; complete a new activity to add it here.")}
        </p>
      ) : (
        <ul className="divide-y divide-ink/10 border-y border-ink/15">
          {activities.map((item) => (
            <li key={item.id}>
              <Link
                className="flex min-w-0 flex-wrap items-center justify-between gap-4 px-3 py-3 text-start hover:bg-mint/45 focus-visible:bg-mint/45"
                href={item.href}
              >
                <span className="min-w-0">
                  <span className="block min-w-0 break-words font-semibold text-ink [overflow-wrap:anywhere]">
                    {translatedActivityLabel(item, t)}
                  </span>
                  <span className="mt-1 block text-xs text-ink/65">{translatedActivityKind(item, t)}</span>
                </span>
                <span className="shrink-0 text-sm text-ink/65">{formatDate(item.timestamp)}</span>
              </Link>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

function LatestActivityPanel({ activity }: { activity?: WholeProductRecentActivity }) {
  const { formatDate, t } = useI18n();

  return (
    <section className={panelClass("default", "grid content-start gap-3")} data-testid="latest-whole-product-activity">
      <p className={cx(uiText.eyebrow, "text-ink/60")}>{t("Latest activity")}</p>
      {activity === undefined ? (
        <p className={uiText.body}>{t("Saved history is available; complete a new activity to add it here.")}</p>
      ) : (
        <>
          <h2 className={cx(uiText.subsectionTitle, "min-w-0 break-words [overflow-wrap:anywhere]")}>
            {translatedActivityLabel(activity, t)}
          </h2>
          <p className={uiText.body}>{formatDate(activity.timestamp)}</p>
          <Link className={buttonClass("secondary")} href={activity.href}>{t("Open activity")}</Link>
        </>
      )}
    </section>
  );
}

function translatedActivityLabel(
  activity: WholeProductRecentActivity,
  t: ReturnType<typeof useI18n>["t"]
): string {
  switch (activity.label) {
    case "Brainstorming": return t("Brainstorming");
    case "Concept lessons": return t("Concept lessons");
    case "Fit practice": return t("Fit practice");
    case "Full case": return t("Full case");
    case "Questioning": return t("Questioning");
    case "Structuring": return t("Structuring");
    case "Synthesis": return t("Synthesis");
    case "Benchmark": return t("Benchmark");
    case "Exhibit practice": return t("Exhibit practice");
    case "Market sizing": return t("Market sizing");
    case "Math drill": return t("Math drill");
    case "Prep plan": return t("Prep plan");
  }

  return t("Practice activity");
}

function translatedActivityKind(
  activity: WholeProductRecentActivity,
  t: ReturnType<typeof useI18n>["t"]
): string {
  switch (activity.kind) {
    case "benchmark": return t("Benchmark");
    case "case_practice": return t("Case practice");
    case "drill": return t("Math drill");
    case "exhibit": return t("Exhibit");
    case "market_sizing": return t("Market sizing");
    case "prep_plan": return t("Prep plan");
  }
}

function SectionIntro({ description, eyebrow, title }: { description: string; eyebrow: string; title: string }) {
  return (
    <div className="grid max-w-4xl gap-2">
      <p className={cx(uiText.eyebrow, "text-coral")}>{eyebrow}</p>
      <h2 className="min-w-0 break-words text-3xl font-semibold leading-tight tracking-[-0.03em] text-ink [overflow-wrap:anywhere]">
        {title}
      </h2>
      <p className="max-w-3xl text-sm leading-6 text-ink/70">{description}</p>
    </div>
  );
}

function MetricGrid({ summary }: { summary: ProgressSummary }) {
  const { formatNumber, formatPercent, t } = useI18n();
  return (
    <dl className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4" data-testid="dashboard-metrics">
      <MetricCard
        description={t("Completed local drill questions")}
        label={t("Questions Practiced")}
        value={t("{count} answered", { count: formatNumber(summary.dashboard.totalQuestionsAnswered) })}
      />
      <MetricCard
        description={t("{correct} correct / {total} attempted", { correct: formatNumber(summary.dashboard.totalCorrect), total: formatNumber(summary.dashboard.totalQuestionsAnswered) })}
        label={t("Correct Answer Rate")}
        value={formatPercent(summary.dashboard.overallAccuracy)}
      />
      <MetricCard
        description={t("Average solve time across answered drill questions")}
        label={t("Avg Time Per Question")}
        value={t("{seconds}s/question", {
          seconds: formatNumber(summary.dashboard.averageTimeSeconds, {
            maximumFractionDigits: 1,
            minimumFractionDigits: 1
          })
        })}
      />
      <MetricCard
        description={t("Consecutive calendar days with saved drill activity")}
        label={t("Practice Streak")}
        value={t(summary.dashboard.currentStreakDays === 1 ? "1 day" : "{count} days", {
          count: formatNumber(summary.dashboard.currentStreakDays)
        })}
      />
    </dl>
  );
}

function LastSessionPanel({ summary }: { summary: ProgressSummary }) {
  const { formatNumber, formatPercent, t } = useI18n();
  const lastSession = summary.dashboard.lastSession;
  const summaryLink = lastSession === undefined ? undefined : createDrillSummaryLink(lastSession.id, "Summary");

  return (
    <section className="grid content-start gap-5 border border-ink/15 border-t-2 border-t-coral bg-white p-5 sm:p-6">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <p className="text-xs font-semibold uppercase tracking-wide text-coral">{t("Recent Performance")}</p>
          <h2 className="mt-2 min-w-0 break-words text-2xl font-semibold tracking-[-0.025em] text-ink [overflow-wrap:anywhere]">
            {t("Last Session")}
          </h2>
        </div>
        {summaryLink !== undefined ? (
          <Link
            className={buttonClass("secondary", "min-h-10 px-3")}
            href={summaryLink.href}
          >
            {t(summaryLink.label)}
          </Link>
        ) : null}
      </div>

      {lastSession !== undefined ? (
        <>
          <p className="font-mono text-3xl font-semibold text-ink">{t("{score} pts", { score: formatNumber(lastSession.totalScore) })}</p>
          <dl className="grid gap-3">
            <MiniStat label={t("Correct Rate")} value={formatPercent(lastSession.accuracy)} />
            <MiniStat
              label={t("Avg Time Per Question")}
              value={t("{seconds}s/question", {
                seconds: formatNumber(lastSession.averageTimeSeconds, {
                  maximumFractionDigits: 1,
                  minimumFractionDigits: 1
                })
              })}
            />
            <MiniStat label={t("Questions")} value={formatNumber(lastSession.questionCount)} />
          </dl>
        </>
      ) : (
        <p className="rounded-md bg-paper px-3 py-2 text-sm leading-6 text-ink/70">
          {t("No completed drill yet.")}
        </p>
      )}
    </section>
  );
}

function TodaysPracticePanel({ summary }: { summary: ProgressSummary }) {
  const i18n = useI18n();
  const { t } = i18n;
  const practice = createTodaysPractice(summary, i18n);

  return (
    <section
      className={panelClass(
        "highlight",
        "flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between sm:p-5"
      )}
      data-testid="todays-practice-panel"
    >
      <div className="grid gap-2">
        <p className="text-sm font-semibold uppercase tracking-wide text-teal">{t("Today's Practice")}</p>
        <h2 className="min-w-0 break-words text-xl font-semibold text-ink [overflow-wrap:anywhere]">
          {t(practice.title)}
        </h2>
        <p className="max-w-2xl text-sm leading-6 text-ink/70">{practice.description}</p>
        <dl className="flex flex-wrap gap-2 text-xs font-semibold uppercase tracking-wide text-ink/65">
          {practice.details.map((detail) => (
            <div className="rounded-md bg-white px-2.5 py-1" key={detail.label}>
              <dt className="sr-only">{t(detail.label)}</dt>
              <dd>{t(detail.value)}</dd>
            </div>
          ))}
        </dl>
      </div>
      <Link
        className={buttonClass("primary", "shrink-0")}
        href={practice.href}
      >
        {t("Start Daily Workout")}
      </Link>
    </section>
  );
}

function DueReviewPanel({ summary }: { summary: ProgressSummary }) {
  const { formatDate, formatNumber, t } = useI18n();
  const reviewQueue = summary.reviewQueue ?? { dueCount: 0, scheduledCount: 0 };
  const hasDueReviews = reviewQueue.dueCount > 0;
  const reviewDetail = hasDueReviews
    ? t("Review scheduled misses now, then continue normal practice.")
    : reviewQueue.nextDueAt !== undefined
      ? t("Next review: {date}.", { date: formatDate(new Date(reviewQueue.nextDueAt)) })
      : t("No scheduled reviews yet.");

  return (
    <section
      className="grid gap-5 border-y border-ink/20 bg-transparent py-6 md:grid-cols-12 md:items-end"
      data-testid="due-review-card"
    >
      <div className="grid gap-1 md:col-span-3">
        <p className="text-xs font-semibold uppercase tracking-wide text-coral">{t("Spaced Review")}</p>
        <h2 className="min-w-0 break-words text-xl font-semibold text-ink [overflow-wrap:anywhere]">
          {t("Due for review")}
        </h2>
      </div>
      <p className="font-mono text-3xl font-semibold text-ink md:col-span-3">
        {t(reviewQueue.dueCount === 1 ? "1 question" : "{count} questions", {
          count: formatNumber(reviewQueue.dueCount)
        })}
      </p>
      <p className="text-sm leading-6 text-ink/70 md:col-span-4">{reviewDetail}</p>
      {hasDueReviews ? (
        <Link
          className={buttonClass("primary", "md:col-span-2 md:justify-self-end")}
          href={buildReviewDrillHref(Math.max(5, reviewQueue.dueCount))}
        >
          {t("Review Due Items")}
        </Link>
      ) : null}
    </section>
  );
}

type CountFormat = Pick<ReturnType<typeof useI18n>, "t" | "formatNumber">;

export function createTodaysPractice(
  summary: ProgressSummary,
  i18n: CountFormat = { formatNumber: String, t: (key, values) => translate({}, "en", key, values) }
): TodaysPracticeSuggestion {
  const dueCount = summary.reviewQueue?.dueCount ?? 0;
  const { t } = i18n;

  return {
    description:
      dueCount > 0
        ? t("Starts with {questions} due for review, then targets weak skills and balanced practice.", {
            questions: formatQuestionCount(Math.min(10, dueCount), i18n)
          })
        : t("Targets weak skills first, then rounds out the set with balanced local practice."),
    details: [
      { label: "Order", value: "Due - weak - balanced" },
      { label: "Length", value: formatQuestionCount(10, i18n) },
      { label: "Timing", value: "Untimed" },
      { label: "Feedback", value: "Instant feedback" }
    ],
    href: buildDailyWorkoutHref(),
    title: "Daily Workout"
  };
}

function CategoryPerformancePanel({ items }: { items: readonly ProgressSummary["categoryPerformance"][number][] }) {
  const i18n = useI18n();
  const { t } = i18n;
  return (
    <section className={panelClass("default", "grid gap-4")}>
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 className={cx(uiText.sectionTitle, "min-w-0 break-words [overflow-wrap:anywhere]")}>
            {t("Categories")}
          </h2>
          <p className="mt-1 text-sm leading-6 text-ink/65">
            {t("Compared against {accuracy} and {pace}.", { accuracy: formatCorrectRate(categoryAccuracyTarget, i18n), pace: formatSecondsPerQuestion(categoryPaceTargetSeconds, i18n) })}
          </p>
        </div>
        <span className="rounded-md bg-paper px-2.5 py-1 text-xs font-semibold uppercase tracking-wide text-ink/65">
          {t("Target Comparisons")}
        </span>
      </div>

      {items.length > 0 ? (
        <ul className="grid gap-3">
          {items.map((item) => (
            <CategoryPerformanceCard item={item} key={item.category} />
          ))}
        </ul>
      ) : (
        <p className="rounded-md bg-paper px-3 py-2 text-sm text-ink/70">
          {t("Answer a drill question to create category results.")}
        </p>
      )}
    </section>
  );
}

function CategoryPerformanceCard({ item }: { item: ProgressSummary["categoryPerformance"][number] }) {
  const i18n = useI18n();
  const { t } = i18n;
  const status = categoryStatus(item);

  return (
    <li
      className="grid gap-3 rounded-md border border-ink/10 bg-paper px-3 py-3 text-sm"
      data-testid={`category-card-${item.category}`}
    >
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div>
          <h3 className="font-semibold text-ink">{t(categoryLabels[item.category])}</h3>
          <p className="mt-1 text-xs font-semibold uppercase tracking-wide text-ink/65">{formatQuestionCount(item.questionCount, i18n)}</p>
        </div>
        <span className={categoryStatusClass(status.tone)}>{t(status.label)}</span>
      </div>

      <dl className="grid gap-2 sm:grid-cols-3">
        <CategoryComparisonStat
          comparison={formatAccuracyTargetComparison(item.accuracy, i18n)}
          label={t("Accuracy")}
          value={formatCorrectRate(item.accuracy, i18n)}
        />
        <CategoryComparisonStat
          comparison={formatPaceTargetComparison(item.averageTimeSeconds, i18n)}
          label={t("Pace")}
          value={formatSecondsPerQuestion(item.averageTimeSeconds, i18n)}
        />
        <CategoryComparisonStat
          comparison={formatVolumeTargetComparison(item.questionCount, i18n)}
          label={t("Volume")}
          value={formatQuestionCount(item.questionCount, i18n)}
        />
      </dl>
    </li>
  );
}

function CategoryComparisonStat({ comparison, label, value }: { comparison: string; label: string; value: string }) {
  return (
    <div className="min-w-0 rounded-md bg-white px-3 py-2 [overflow-wrap:anywhere]">
      <dt className="text-xs font-semibold uppercase tracking-wide text-ink/65">{label}</dt>
      <dd className="mt-1 font-semibold text-ink">{value}</dd>
      <dd className="mt-1 text-xs leading-5 text-ink/65">{comparison}</dd>
    </div>
  );
}

function ErrorBreakdownPanel({ items }: { items: readonly ProgressSummary["errorBreakdown"][number][] }) {
  const { t } = useI18n();
  return (
    <section className={panelClass("default", "grid gap-4")}>
      <div className="grid gap-1">
        <h2 className={cx(uiText.sectionTitle, "min-w-0 break-words [overflow-wrap:anywhere]")}>
          {t("Errors")}
        </h2>
        <p className="text-sm leading-6 text-ink/65">{t("Each saved error includes what it usually means and how to practice it next.")}</p>
      </div>

      {items.length > 0 ? (
        <ul className="grid gap-3">
          {items.map((item) => (
            <ErrorBreakdownCard item={item} key={item.errorType} />
          ))}
        </ul>
      ) : (
        <p className="rounded-md bg-paper px-3 py-2 text-sm text-ink/70">
          {t("No saved mistakes yet. Missed answers will appear here with practice guidance.")}
        </p>
      )}
    </section>
  );
}

function ErrorBreakdownCard({ item }: { item: ProgressSummary["errorBreakdown"][number] }) {
  const i18n = useI18n();
  const { t } = i18n;
  const copy = errorTypeCopy[item.errorType];

  return (
    <li
      className="grid gap-3 rounded-md border border-ink/10 bg-paper px-3 py-3 text-sm"
      data-testid={`error-card-${item.errorType}`}
    >
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div>
          <h3 className="font-semibold text-ink">{t(copy.label)}</h3>
          <p className="mt-1 text-xs font-semibold uppercase tracking-wide text-ink/65">{formatErrorCount(item.count, i18n)}</p>
        </div>
        <span className={errorFrequencyClass(item.count)}>{t(errorFrequencyLabel(item.count))}</span>
      </div>
      <p className="text-sm leading-6 text-ink/70">{t(copy.description)}</p>
      <div className="rounded-md bg-white px-3 py-2">
        <p className="text-xs font-semibold uppercase tracking-wide text-ink/65">{t("Practice next")}</p>
        <p className="mt-1 text-sm leading-6 text-ink/75">{t(copy.action)}</p>
      </div>
    </li>
  );
}

function TrackedErrorSignals({ summary }: { summary: ProgressSummary }) {
  const i18n = useI18n();
  const { t } = i18n;
  return (
    <section className={panelClass("default", "grid content-start gap-4")}>
      <div className="grid gap-1">
        <h2 className={cx(uiText.sectionTitle, "min-w-0 break-words [overflow-wrap:anywhere]")}>
          {t("Tracked Signals")}
        </h2>
        <p className="text-sm leading-6 text-ink/65">{t("These two patterns most often point to unit discipline and order-of-magnitude checks.")}</p>
      </div>
      <dl className="grid gap-3">
        <MiniStat label={t("Magnitude Issues")} value={formatErrorCount(summary.magnitudeErrorCount, i18n)} />
        <MiniStat label={t("Unit Mismatches")} value={formatErrorCount(summary.unitErrorCount, i18n)} />
      </dl>
    </section>
  );
}

function PersonalBestsPanel({ bests, limit = 8 }: { bests: readonly PersonalBestRecord[]; limit?: number }) {
  const i18n = useI18n();
  const { formatDate, t } = i18n;
  const visibleBests = bests.slice(0, limit);

  return (
    <section className={panelClass("default", "grid gap-4")} data-testid="personal-bests">
      <div className="grid gap-1">
        <h2 className={cx(uiText.sectionTitle, "min-w-0 break-words [overflow-wrap:anywhere]")}>
          {t("Personal Bests")}
        </h2>
        <p className="text-sm leading-6 text-ink/65">{t("Local milestones from completed drills and benchmarks.")}</p>
      </div>
      {visibleBests.length > 0 ? (
        <ul className="grid gap-2 sm:grid-cols-2">
          {visibleBests.map((best) => (
            <li className="rounded-md bg-paper px-3 py-3 text-sm" key={best.id}>
              <p className="text-xs font-semibold uppercase tracking-wide text-ink/65">{personalBestMeta(best, i18n)}</p>
              <p className="mt-1 break-words font-semibold text-ink [overflow-wrap:anywhere]">{formatPersonalBestLabel(best.label, i18n)}</p>
              <p className="mt-2 text-xl font-semibold text-teal">{formatPersonalBestValue(best, i18n)}</p>
              <p className="mt-1 text-xs text-ink/65">{formatDate(new Date(best.achievedAt))}</p>
            </li>
          ))}
        </ul>
      ) : (
        <p className="rounded-md bg-paper px-3 py-2 text-sm text-ink/70">
          {t("Complete drills or benchmarks to create local personal bests.")}
        </p>
      )}
    </section>
  );
}

function MistakeNotebookPanel({ mistakes, preview, reader }: { mistakes: readonly MistakeNotebookRecord[]; preview?: NotebookPage; reader?: ProgressReader }) {
  const i18n = useI18n();
  const { formatDate, formatNumber, t } = i18n;
  const [query, setQuery] = useState<{ filters: NotebookFilters; offset: number }>({ filters: {}, offset: 0 });
  const { filters, offset } = query;
  const { category = "", tag = "", errorType = "", missedDate = "" } = filters;
  const filtered = Boolean(category || tag || errorType || missedDate);
  const [response, setResponse] = useState<{ preview: NotebookPage; query: typeof query; page?: NotebookPage }>();
  const needsPage = preview !== undefined && (filtered || offset !== 0);
  const current = response?.query === query && response.preview === preview ? response : undefined;
  const page = preview === undefined ? createNotebookPage(mistakes, filters, offset)
    : needsPage ? current?.page : preview;
  const options = page ?? preview!;
  const change = (key: keyof NotebookFilters) => (value: string) =>
    setQuery({ filters: { ...filters, [key]: value }, offset: 0 });

  useEffect(() => {
    if (!needsPage || preview === undefined) return;
    const controller = new AbortController();
    void loadBrowserNotebookPage(query.filters, query.offset, controller.signal, reader)
      .then((page) => {
        if (!controller.signal.aborted) setResponse({ preview, query, page });
      })
      .catch(() => {
        if (!controller.signal.aborted) setResponse({ preview, query });
      });
    return () => controller.abort();
  }, [needsPage, preview, query, reader]);

  return (
    <section className={panelClass("default", "grid gap-4")} data-testid="mistake-notebook">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="grid gap-1">
          <h2 className={cx(uiText.sectionTitle, "min-w-0 break-words [overflow-wrap:anywhere]")}>
            {t("Mistake Notebook")}
          </h2>
          <p className="text-sm leading-6 text-ink/65">{t("{count} saved for review.", { count: formatQuestionCount(options.total, i18n) })}</p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {page !== undefined ? (
            <span className={badgeClass(page.matched > 0 ? "warning" : "success")} aria-live="polite">
              {formatQuestionCount(page.matched, i18n)}
            </span>
          ) : null}
          {filtered && page && page.retryable > 0 ? (
            <Link className={buttonClass("primary", "min-h-10 px-3")} href={buildRetryMissedDrillHref(page.retryable, filters)}>
              {t("Retry filtered ({count})", { count: formatNumber(Math.min(10, page.retryable)) })}
            </Link>
          ) : null}
          {options.unresolved > 0 ? (
            <Link className={buttonClass(filtered ? "secondary" : "primary", "min-h-10 px-3")} href={buildRetryMissedDrillHref(options.unresolved)}>
              {filtered ? t("Retry all ({count})", { count: formatNumber(Math.min(10, options.unresolved)) }) : t("Retry Missed")}
            </Link>
          ) : null}
        </div>
      </div>

      {options.total > 0 ? (
        <>
          <div className="grid gap-3 md:grid-cols-4">
            <NotebookSelect label={t("Category")} onChange={change("category")} options={options.categories.map((value) => [value, t(categoryLabels[value])])} value={category} />
            <NotebookSelect label={t("Skill")} onChange={change("tag")} options={options.tags.map((value) => [value, formatPersonalBestScopeLabel(formatTag(value), i18n)])} value={tag} />
            <NotebookSelect
              label={t("Error")}
              onChange={change("errorType")}
              options={options.errors.map((value) => [value, t(errorTypeCopy[value].label)])}
              value={errorType}
            />
            <label className="grid gap-1 text-sm font-semibold text-ink/75">
              {t("Date")}
              <input
                className="h-11 rounded-md border border-ink/15 bg-white px-3 text-sm font-semibold text-ink outline-none focus:border-teal focus:ring-2 focus:ring-mint"
                onChange={(event) => change("missedDate")(event.currentTarget.value)}
                type="date"
                value={missedDate}
              />
            </label>
          </div>

          {page === undefined ? current === undefined ? (
            <p role="status">{t("Loading saved progress...")}</p>
          ) : (
            <button type="button" className={buttonClass("secondary")} onClick={() => setQuery({ ...query })}>{t("Retry")}</button>
          ) : page.matched > 0 ? (
            <ul className="grid gap-3">
              {page.rows.map((mistake) => (
                <li className="grid min-w-0 gap-2 rounded-md border border-ink/10 bg-paper px-3 py-3 text-sm [overflow-wrap:anywhere]" key={mistake.id}>
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <p className="min-w-0 break-words font-semibold leading-6 text-ink [overflow-wrap:anywhere]">
                      {mistake.prompt}
                    </p>
                    <span className={badgeClass(mistake.status === "resolved" ? "success" : "warning")}>{t(mistake.status)}</span>
                  </div>
                  <ul className="flex flex-wrap gap-2 text-xs font-semibold uppercase tracking-wide text-ink/65">
                    <li className="rounded bg-white px-2 py-1">{t(categoryLabels[mistake.category])}</li>
                    <li className="rounded bg-white px-2 py-1">{mistake.tags.map((item) => formatPersonalBestScopeLabel(formatTag(item), i18n)).join(", ")}</li>
                    <li className="rounded bg-white px-2 py-1">{mistake.errorTypes.map((item) => t(errorTypeCopy[item].label)).join(", ")}</li>
                    <li className="rounded bg-white px-2 py-1">{formatDate(new Date(mistake.missedAt))}</li>
                  </ul>
                  <p className="text-sm leading-6 text-ink/70">
                    {t("Your answer:")} <span className="font-semibold text-ink">{mistake.rawInput || t("blank")}</span>
                  </p>
                </li>
              ))}
            </ul>
          ) : (
            <p className="rounded-md bg-paper px-3 py-2 text-sm text-ink/70">{t("No saved mistakes match these filters.")}</p>
          )}
          {page && page.matched > notebookPageSize ? (
            <div className="flex flex-wrap items-center gap-3">
              <button type="button" className={buttonClass("secondary")} disabled={page.offset === 0}
                onClick={() => setQuery({ filters, offset: page.offset - notebookPageSize })}>{t("Previous")}</button>
              <span aria-live="polite">{formatNumber(page.offset + 1)}–{formatNumber(page.offset + page.rows.length)} / {formatNumber(page.matched)}</span>
              <button type="button" className={buttonClass("secondary")} disabled={page.offset + notebookPageSize >= page.matched}
                onClick={() => setQuery({ filters, offset: page.offset + notebookPageSize })}>{t("Next")}</button>
            </div>
          ) : null}
        </>
      ) : (
        <p className="rounded-md bg-paper px-3 py-2 text-sm text-ink/70">
          {t("Missed numeric drill questions will appear here after a completed session.")}
        </p>
      )}
    </section>
  );
}

function NotebookSelect({
  label,
  onChange,
  options,
  value
}: {
  label: string;
  onChange: (value: string) => void;
  options: [string, string][];
  value: string;
}) {
  const { t } = useI18n();
  return (
    <label className="grid gap-1 text-sm font-semibold text-ink/75">
      {label}
      <select
        className="h-11 rounded-md border border-ink/15 bg-white px-3 text-sm font-semibold text-ink outline-none focus:border-teal focus:ring-2 focus:ring-mint"
        onChange={(event) => onChange(event.currentTarget.value)}
        value={value}
      >
        <option value="">{t("All")}</option>
        {options.map(([optionValue, optionLabel]) => (
          <option key={optionValue} value={optionValue}>
            {optionLabel}
          </option>
        ))}
      </select>
    </label>
  );
}

function RecentSessionsList({ sessions }: { sessions: readonly ProgressSummary["recentSessions"][number][] }) {
  const { formatDate, formatNumber, formatPercent, t } = useI18n();
  return (
    <section className={panelClass("default", "grid gap-4")}>
      <div className="grid gap-1">
        <h2 className={cx(uiText.sectionTitle, "min-w-0 break-words [overflow-wrap:anywhere]")}>
          {t("Recent Sessions")}
        </h2>
        <p className="text-sm leading-6 text-ink/65">{t("Recent saved drills with focus area, volume, result, pace, and score.")}</p>
      </div>
      {sessions.length > 0 ? (
        <div className="max-h-[28rem] overflow-auto overscroll-contain rounded-md border border-ink/10" data-testid="recent-sessions-table">
          <table className="min-w-[48rem] w-full border-collapse text-left text-sm">
            <thead className="bg-paper text-xs font-semibold uppercase tracking-wide text-ink/65">
              <tr>
                <th className="sticky top-0 bg-paper px-3 py-2" scope="col">{t("Date")}</th>
                <th className="sticky top-0 bg-paper px-3 py-2" scope="col">{t("Focus")}</th>
                <th className="sticky top-0 bg-paper px-3 py-2" scope="col">{t("Questions")}</th>
                <th className="sticky top-0 bg-paper px-3 py-2" scope="col">{t("Result")}</th>
                <th className="sticky top-0 bg-paper px-3 py-2" scope="col">{t("Pace")}</th>
                <th className="sticky top-0 bg-paper px-3 py-2" scope="col">{t("Score")}</th>
                <th className="sticky top-0 bg-paper px-3 py-2" scope="col">{t("Action")}</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-ink/10 bg-white">
              {sessions.map((session) => {
                const summaryLink = createDrillSummaryLink(session.id, "View Summary");
                return (
                <tr className="align-top text-ink/75" key={session.id}>
                  <th className="px-3 py-3 font-semibold text-ink" scope="row">
                    {formatDate(new Date(session.endedAt ?? session.startedAt))}
                  </th>
                  <td className="px-3 py-3">
                    {session.categories.length === 0
                      ? t("Mixed focus")
                      : session.categories.map((category) => t(categoryLabels[category])).join(", ")}
                  </td>
                  <td className="px-3 py-3">{formatNumber(session.questionCount)}</td>
                  <td className="px-3 py-3">
                    <span className="block font-semibold text-ink">{formatPercent(session.accuracy)}</span>
                    <span className="mt-1 block text-xs text-ink/65">
                      {t("{correct} correct / {total} attempted", {
                        correct: formatNumber(session.correctCount),
                        total: formatNumber(session.questionCount)
                      })}
                    </span>
                  </td>
                  <td className="px-3 py-3">
                    {t("{seconds}s/question", {
                      seconds: formatNumber(session.averageTimeSeconds, {
                        maximumFractionDigits: 1,
                        minimumFractionDigits: 1
                      })
                    })}
                  </td>
                  <td className="px-3 py-3 font-semibold text-ink">{t("{score} pts", { score: formatNumber(session.totalScore) })}</td>
                  <td className="px-3 py-3">
                    <Link
                      className="font-semibold text-teal underline-offset-4 hover:underline"
                      href={summaryLink.href}
                    >
                      {t(summaryLink.label)}
                    </Link>
                  </td>
                </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      ) : (
        <p className="rounded-md bg-paper px-3 py-2 text-sm text-ink/70">
          {t("Complete a drill to add your first recent session.")}
        </p>
      )}
    </section>
  );
}

function PerformanceList({
  emptyLabel,
  items,
  title
}: {
  emptyLabel: string;
  items: { label: string; meta: string; value: string }[];
  title: string;
}) {
  const { t } = useI18n();
  return (
    <section className={panelClass("default", "grid gap-4")}>
      <h2 className={cx(uiText.sectionTitle, "min-w-0 break-words [overflow-wrap:anywhere]")}>{t(title)}</h2>
      {items.length > 0 ? (
        <ul className="grid gap-2">
          {items.map((item) => (
            <li className="flex min-w-0 flex-wrap items-center justify-between gap-3 rounded-md bg-paper px-3 py-2 text-sm [overflow-wrap:anywhere]" key={item.label}>
              <span>
                <span className="font-semibold text-ink">{item.label}</span>
                {item.meta !== "" ? <span className="ml-2 text-ink/65">{item.meta}</span> : null}
              </span>
              <span className="font-semibold text-ink">{item.value}</span>
            </li>
          ))}
        </ul>
      ) : (
        <p className={cx(uiText.body, "rounded-md bg-paper px-3 py-2")}>{t(emptyLabel)}</p>
      )}
    </section>
  );
}

function EmptyProgressState() {
  const { t } = useI18n();
  return (
    <EmptyState
      action={{ href: "/drills", label: t("Start Drill") }}
      description={t("Complete one short drill to unlock accuracy, timing, recent sessions, and recommended next practice.")}
      secondaryAction={{ href: "/formulas", label: t("Review Formulas") }}
      title={t("No drill history yet.")}
    />
  );
}

function FirstRunDashboardState() {
  return <FirstRunChoices showContentPacksAction />;
}

function StatusPanel({ text, tone = "neutral" }: { text: string; tone?: "error" | "neutral" }) {
  const { t } = useI18n();
  return (
    <section
      aria-atomic="true"
      aria-live="polite"
      className={panelClass(tone === "error" ? "danger" : "default")}
      role="status"
    >
      <span className={uiText.bodyStrong}>{t(text)}</span>
    </section>
  );
}

function MetricCard({ description, label, value }: { description: string; label: string; value: string }) {
  const { t } = useI18n();
  return (
    <div
      className={panelClass("default", "p-4 sm:p-5")}
      data-testid={metricTestId(label)}
    >
      <dt className={cx(uiText.eyebrow, "text-xs text-ink/65")}>{t(label)}</dt>
      <dd className={cx(uiText.metric, "mt-2")}>{value}</dd>
      <dd className={cx(uiText.dense, "mt-2")}>{t(description)}</dd>
    </div>
  );
}

function MiniStat({ label, value }: { label: string; value: string }) {
  const { t } = useI18n();
  return (
    <div className="rounded-md bg-paper px-3 py-2">
      <dt className={cx(uiText.eyebrow, "text-xs text-ink/65")}>{t(label)}</dt>
      <dd className="mt-1 font-semibold text-ink">{value}</dd>
    </div>
  );
}

function formatCorrectRate(value: number, { formatPercent, t }: ReturnType<typeof useI18n>): string {
  return t("{value} correct", { value: formatPercent(Math.round(value * 100) / 100) });
}

function formatSecondsPerQuestion(value: number, { formatNumber, t }: CountFormat): string {
  return t("{seconds}s/question", { seconds: formatNumber(Number(value.toFixed(1)), { minimumFractionDigits: 1, maximumFractionDigits: 1 }) });
}

function formatQuestionCount(value: number, { formatNumber, t }: CountFormat): string {
  return t(value === 1 ? "{count} question" : "{count} questions", { count: formatNumber(value) });
}

function formatErrorCount(value: number, { formatNumber, t }: CountFormat): string {
  return t(value === 1 ? "{count} error" : "{count} errors", { count: formatNumber(value) });
}

function errorFrequencyLabel(count: number): string {
  return count >= 3 ? "Frequent pattern" : "Observed";
}

function errorFrequencyClass(count: number): string {
  return badgeClass(count >= 3 ? "error" : "warning");
}

function formatAccuracyTargetComparison(value: number, { formatNumber, t }: CountFormat): string {
  const percentagePointDelta = Math.round((value - categoryAccuracyTarget) * 100);

  if (percentagePointDelta === 0) {
    return t("At accuracy target");
  }

  return t(percentagePointDelta > 0 ? "{points} pts above accuracy target" : "{points} pts below accuracy target", {
    points: formatNumber(Math.abs(percentagePointDelta))
  });
}

function formatPaceTargetComparison(value: number, { formatNumber, t }: CountFormat): string {
  const secondsDelta = value - categoryPaceTargetSeconds;

  if (Math.abs(secondsDelta) < 0.05) {
    return t("At pace target");
  }

  return t(secondsDelta < 0 ? "{seconds}s faster than pace target" : "{seconds}s slower than pace target", {
    seconds: formatNumber(Number(Math.abs(secondsDelta).toFixed(1)), { minimumFractionDigits: 1, maximumFractionDigits: 1 })
  });
}

function formatVolumeTargetComparison(value: number, { formatNumber, t }: CountFormat): string {
  const remaining = categoryMinimumQuestionCount - value;

  if (remaining <= 0) {
    return t("Enough data for a read");
  }

  return t(remaining === 1 ? "{count} more question for a read" : "{count} more questions for a read", {
    count: formatNumber(remaining)
  });
}

function categoryStatus(item: ProgressSummary["categoryPerformance"][number]): { label: string; tone: "good" | "mixed" | "review" } {
  if (item.questionCount < categoryMinimumQuestionCount) {
    return { label: "More data needed", tone: "mixed" };
  }

  const meetsAccuracy = item.accuracy >= categoryAccuracyTarget;
  const meetsPace = item.averageTimeSeconds <= categoryPaceTargetSeconds;

  if (meetsAccuracy && meetsPace) {
    return { label: "On target", tone: "good" };
  }

  if (!meetsAccuracy && !meetsPace) {
    return { label: "Accuracy and pace", tone: "review" };
  }

  if (!meetsAccuracy) {
    return { label: "Accuracy focus", tone: "review" };
  }

  return { label: "Pace focus", tone: "mixed" };
}

function categoryStatusClass(tone: "good" | "mixed" | "review"): string {
  const statusToneByCategoryStatus = {
    good: "success",
    mixed: "warning",
    review: "error"
  } satisfies Record<typeof tone, StatusTone>;

  return badgeClass(statusToneByCategoryStatus[tone]);
}

function formatPersonalBestValue(best: PersonalBestRecord, { formatNumber, formatPercent, t }: ReturnType<typeof useI18n>): string {
  if (best.metric === "accuracy") {
    return t("{value} correct", { value: formatPercent(Math.round(best.value * 100) / 100) });
  }

  if (best.metric === "average_time") {
    return t("{seconds}s/question", { seconds: formatNumber(Number(best.value.toFixed(1)), { minimumFractionDigits: 1, maximumFractionDigits: 1 }) });
  }

  if (best.metric === "streak") {
    return best.value === 1 ? t("1 day") : t("{count} days", { count: formatNumber(best.value) });
  }

  return t("{score} pts", { score: formatNumber(best.value, { maximumSignificantDigits: 21 }) });
}

function personalBestMeta(best: PersonalBestRecord, i18n: ReturnType<typeof useI18n>): string {
  const { locale, t } = i18n;
  if (best.scope === "benchmark") {
    return t("{name} benchmark", { name: t(formatTag(best.benchmarkId)) });
  }

  const timeMode = locale === "en" ? formatTag(best.timeMode) : t(timeModeOptions.find((option) => option.value === best.timeMode)?.label ?? formatTag(best.timeMode));

  if (best.scope === "drill_category") {
    const category = locale === "en" ? categoryLabels[best.category] : formatPersonalBestScopeLabel(formatTag(best.category), i18n);
    return `${category} - ${timeMode}`;
  }

  if (best.scope === "drill_skill") {
    return `${formatPersonalBestScopeLabel(formatTag(best.tag), i18n)} - ${timeMode}`;
  }

  return `${t(formatTag(best.difficulty))} - ${timeMode}`;
}

function metricTestId(label: string): string {
  return `metric-${label.toLowerCase().replaceAll(" ", "-")}`;
}
