"use client";

import { maxNumericInputLength } from "@/lib/validation/inputLimits";

import Link from "next/link";
import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";

import { useUnsavedNavigationGuard } from "@/components/useUnsavedChangesGuard";
import { ExhibitAnswerInput } from "@/features/exhibits/ExhibitAnswerInput";
import { LazyExhibitChart, prepareExhibitChart } from "@/features/exhibits/LazyExhibitChart";
import { isExhibitChartDataset } from "@/features/exhibits/exhibitChartData";
import {
  isExhibitMultipleChoiceQuestion,
  validateExhibitResponse
} from "@/features/exhibits/exhibitDataset";
import { formatExhibitAnswerValue } from "@/features/exhibits/exhibitFormatting";
import { persistExhibitAttempt } from "@/features/exhibits/exhibitPersistence";
import {
  buildExhibitSprintItems,
  exhibitSprintQuestionCounts,
  type ExhibitSprintItem
} from "@/features/exhibits/exhibitSprintSelection";
import { ExhibitTableRenderer } from "@/features/exhibits/ExhibitTableRenderer";
import type { ExhibitDataset, ExhibitQuestionSpec } from "@/features/exhibits/exhibitTypes";
import { useI18n } from "@/features/i18n/I18nProvider";
import { TimingAccommodationControl } from "@/features/timing/TimingAccommodationControl";
import {
  getEffectiveDurationSeconds,
  type TimingAccommodation
} from "@/features/timing/timingAccommodation";
import {
  readTimingAccommodationPreference,
  timingAccommodationPreferenceKey,
  writeTimingAccommodationPreference
} from "@/features/timing/timingAccommodationPreference";
import { formatLabel } from "@/lib/format";
import { createIndexedDbAppStorage } from "@/lib/storage/indexedDbAppStorage";
import type { AppStorage } from "@/lib/storage/appStorageTypes";
import { nextLocalPracticeNonce } from "@/lib/localPracticeNonce";
import type { ValidationResult } from "@/lib/validation/validateAnswer";

interface ExhibitSprintProps {
  backHref?: string;
  datasets: readonly ExhibitDataset[];
  seed?: string | number;
  storageFactory?: () => AppStorage;
}

interface SprintFeedback {
  message: string;
  saveStatus: "error" | "saved" | "saving";
  timedOut: boolean;
  validation: ValidationResult;
}

interface SprintResult {
  datasetTitle: string;
  effectiveDurationSeconds: number | null;
  isCorrect: boolean;
  prompt: string;
  standardDurationSeconds: number;
  timedOut: boolean;
}

type SprintPhase = "active" | "setup" | "summary";

const timingAccommodationLabels: Record<TimingAccommodation, string> = {
  double_time: "Double time",
  standard: "Standard time",
  time_and_a_half: "Time and a half",
  untimed: "Untimed practice"
};

export function ExhibitSprint({
  backHref = "/exhibits",
  datasets,
  seed,
  storageFactory = createIndexedDbAppStorage
}: ExhibitSprintProps) {
  const { formatNumber, formatPercent, locale, t } = useI18n();
  const [questionCount, setQuestionCount] = useState<(typeof exhibitSprintQuestionCounts)[number]>(5);
  const [sprintSeed, setSprintSeed] = useState<string | number | undefined>(seed);
  const items = useMemo(
    () => buildExhibitSprintItems(datasets, questionCount, sprintSeed),
    [datasets, questionCount, sprintSeed]
  );
  const [phase, setPhase] = useState<SprintPhase>("setup");
  const [startStatus, setStartStatus] = useState<"loading" | "error">();
  const [questionIndex, setQuestionIndex] = useState(0);
  const [answerDraft, setAnswerDraft] = useState("");
  const [answerLocale, setAnswerLocale] = useState<string>(locale);
  const [feedback, setFeedback] = useState<SprintFeedback>();
  const [discardedSave, setDiscardedSave] = useState(false);
  const [results, setResults] = useState<SprintResult[]>([]);
  const [secondsRemaining, setSecondsRemaining] = useState<number | null>(0);
  const [rememberTiming, setRememberTiming] = useState(false);
  const [selectedTimingAccommodation, setSelectedTimingAccommodation] = useState<TimingAccommodation>();
  const [activeTimingAccommodation, setActiveTimingAccommodation] = useState<TimingAccommodation>("standard");
  const [timerAnnouncement, setTimerAnnouncement] = useState("");
  const rememberedTimingAccommodation = useSyncExternalStore<TimingAccommodation>(
    subscribeToTimingPreference,
    readRememberedTimingPreference,
    () => "standard"
  );
  const timingAccommodation = selectedTimingAccommodation ?? rememberedTimingAccommodation;
  const startedAtRef = useRef(new Date().toISOString());
  const pendingSprintSeedRef = useRef<string | number>();
  const questionStartedAtMsRef = useRef(0);
  const submissionLockRef = useRef(false);
  const saveLockRef = useRef(false);
  const retrySaveRef = useRef<() => Promise<void>>();
  const warningAnnouncedRef = useRef(false);
  const item = items[questionIndex];
  const promptRef = useRef<HTMLHeadingElement>(null);
  const exitMessage = feedback?.saveStatus === "saving"
    ? t("Leave this active session? A local save is still pending.")
    : feedback?.saveStatus === "error" || discardedSave
      ? t("Leave this active session? Some recent progress could not be saved on this device.")
      : t("Leave this active session? Submitted progress is saved on this device.");
  useUnsavedNavigationGuard({
    interceptLinks: false,
    isDirty: phase === "active" && (feedback?.saveStatus === "saving" || feedback?.saveStatus === "error"),
    message: exitMessage
  });

  useEffect(() => {
    if (phase === "setup") return;
    promptRef.current?.focus({ preventScroll: true });
    promptRef.current?.scrollIntoView?.({ block: "start" });
  }, [phase, questionIndex]);

  const submitCurrent = useCallback(
    async (requestedTimeout = false) => {
      if (item === undefined || feedback !== undefined || submissionLockRef.current) {
        return;
      }

      const standardDurationSeconds = standardQuestionSeconds(item);
      const effectiveDurationSeconds = getEffectiveDurationSeconds(
        standardDurationSeconds,
        activeTimingAccommodation
      );
      const timedOut = requestedTimeout || (
        effectiveDurationSeconds !== null &&
        Date.now() - questionStartedAtMsRef.current >= effectiveDurationSeconds * 1_000
      );

      if (!timedOut && (answerDraft.trim().length === 0 || answerDraft.length > maxNumericInputLength)) {
        setFeedback(undefined);
        return;
      }

      submissionLockRef.current = true;
      const submittedAnswer = timedOut ? "" : answerDraft;
      const validation = validateExhibitResponse(submittedAnswer, item.question, { locale: answerLocale, timedOut });
      const initialFeedback: SprintFeedback = {
        message: timedOut ? t("Time expired. Review the answer, then continue.") : t(validation.feedbackMessage),
        saveStatus: "saving",
        timedOut,
        validation
      };

      setFeedback(initialFeedback);
      setResults((current) => [
        ...current,
        {
          datasetTitle: item.dataset.title,
          effectiveDurationSeconds,
          isCorrect: validation.isCorrect,
          prompt: item.question.prompt,
          standardDurationSeconds,
          timedOut
        }
      ]);

      const completedAt = new Date().toISOString();
      const startedAt = startedAtRef.current;
      const saveAttempt = async () => {
        if (saveLockRef.current) return;
        saveLockRef.current = true;
        setFeedback(initialFeedback);
        let storage: AppStorage | undefined;
        try {
          storage = storageFactory();
          await persistExhibitAttempt({
            completedAt,
            dataset: item.dataset,
            question: item.question,
            rawInput: submittedAnswer,
            startedAt,
            storage,
            timingAccommodation: activeTimingAccommodation,
            validation
          });
          setFeedback({ ...initialFeedback, saveStatus: "saved" });
        } catch {
          setFeedback({
            ...initialFeedback,
            message: t("{feedback} The attempt could not be saved on this device.", { feedback: initialFeedback.message }),
            saveStatus: "error"
          });
        } finally {
          storage?.close();
          saveLockRef.current = false;
        }
      };
      retrySaveRef.current = saveAttempt;
      await saveAttempt();
    },
    [activeTimingAccommodation, answerDraft, answerLocale, feedback, item, storageFactory, t]
  );

  useEffect(() => {
    if (phase !== "active" || feedback !== undefined || item === undefined) {
      return;
    }

    const effectiveDurationSeconds = getEffectiveDurationSeconds(
      standardQuestionSeconds(item),
      activeTimingAccommodation
    );

    if (effectiveDurationSeconds === null) {
      return;
    }

    const updateTimer = () => {
      const nextRemaining = Math.max(
        0,
        Math.ceil(
          (questionStartedAtMsRef.current + effectiveDurationSeconds * 1_000 - Date.now()) / 1_000
        )
      );

      setSecondsRemaining(nextRemaining);
      if (nextRemaining > 0 && nextRemaining <= 10 && !warningAnnouncedRef.current) {
        warningAnnouncedRef.current = true;
        setTimerAnnouncement(t("{seconds} seconds remaining", { seconds: formatNumber(nextRemaining) }));
      }

      if (nextRemaining === 0) {
        void submitCurrent(true);
      }
    };

    const timer = window.setInterval(updateTimer, 250);
    updateTimer();

    return () => window.clearInterval(timer);
  }, [activeTimingAccommodation, feedback, formatNumber, item, phase, submitCurrent, t]);

  if (items.length < 3) {
    return (
      <section className="border border-ink/15 border-t-2 border-t-coral bg-white p-6">
        <h2 className="text-xl font-semibold text-ink">{t("Exhibit Sprint is unavailable")}</h2>
        <p className="mt-2 text-sm leading-6 text-ink/70">{t("At least three local exhibit questions are required.")}</p>
      </section>
    );
  }

  if (phase === "setup") {
    return (
      <section className="grid gap-6 border border-ink/15 border-t-2 border-t-coral bg-white p-5 sm:p-6" data-testid="exhibit-sprint-setup">
        <div className="grid gap-2">
          <h2 className="text-xl font-semibold text-ink">{t("Choose sprint length")}</h2>
          <p className="text-sm leading-6 text-ink/70">
            {t("Each question keeps its authored Standard limit and saves locally.")}
          </p>
        </div>
        <fieldset className="grid gap-2" disabled={startStatus === "loading"}>
          <legend className="text-sm font-semibold text-ink">{t("Questions")}</legend>
          <div className="flex flex-wrap gap-2">
            {exhibitSprintQuestionCounts.map((count) => (
              <label
                className="inline-flex min-h-11 cursor-pointer items-center gap-2 rounded-md border border-ink/20 px-4 text-sm font-semibold text-ink transition-colors hover:border-teal hover:bg-paper focus-within:outline focus-within:outline-2 focus-within:outline-offset-2 focus-within:outline-teal has-[:checked]:border-teal has-[:checked]:bg-mint"
                key={count}
              >
                <input
                  checked={questionCount === count}
                  className="accent-teal"
                  name="sprint-question-count"
                  onChange={() => setQuestionCount(count)}
                  type="radio"
                />
                {formatNumber(count)}
              </label>
            ))}
          </div>
        </fieldset>
        <TimingAccommodationControl
          disabled={startStatus === "loading"}
          onChange={setSelectedTimingAccommodation}
          onRememberChange={setRememberTiming}
          remember={rememberTiming}
          value={timingAccommodation}
        />
        <button
          className="inline-flex min-h-11 w-fit items-center justify-center rounded-md bg-ink px-5 text-sm font-semibold text-white transition hover:bg-teal motion-reduce:transform-none active:scale-[0.98] disabled:opacity-60"
          disabled={startStatus === "loading"}
          onClick={async () => {
            const nextSeed = seed ?? (pendingSprintSeedRef.current ??= nextLocalPracticeNonce("exhibit-sprint"));
            const nextItems = buildExhibitSprintItems(datasets, questionCount, nextSeed);

            if (nextItems.some(({ dataset }) => isExhibitChartDataset(dataset))) {
              setStartStatus("loading");
              try {
                await prepareExhibitChart();
              } catch {
                setStartStatus("error");
                return;
              }
            }

            const startedAtMs = Date.now();

            if (rememberTiming) {
              try {
                writeTimingAccommodationPreference(timingAccommodation);
              } catch {
                // A blocked preference write must not block the sprint.
              }
            }

            setSprintSeed(nextSeed);
            setQuestionIndex(0);
            setAnswerDraft("");
            setFeedback(undefined);
            setDiscardedSave(false);
            setResults([]);
            setActiveTimingAccommodation(timingAccommodation);
            setSecondsRemaining(effectiveQuestionSeconds(nextItems[0], timingAccommodation));
            setTimerAnnouncement("");
            submissionLockRef.current = false;
            warningAnnouncedRef.current = false;
            questionStartedAtMsRef.current = startedAtMs;
            startedAtRef.current = new Date(startedAtMs).toISOString();
            pendingSprintSeedRef.current = undefined;
            setStartStatus(undefined);
            setPhase("active");
          }}
          type="button"
        >
          {t("Start Exhibit Sprint")}
        </button>
        {startStatus === "loading" ? <p role="status">{t("Loading exhibit practice...")}</p> : null}
        {startStatus === "error" ? <p role="alert">{t("The chart could not load. Retry to start the sprint.")}</p> : null}
      </section>
    );
  }

  if (phase === "summary") {
    const correctCount = results.filter((result) => result.isCorrect).length;

    return (
      <section className="grid min-w-0 grid-cols-[minmax(0,1fr)] gap-6" data-testid="exhibit-sprint-summary">
        <div className="grid min-w-0 grid-cols-[minmax(0,1fr)] gap-3 border border-ink/15 border-t-2 border-t-teal bg-white p-5 sm:p-6">
          <p className="text-sm font-semibold uppercase tracking-wide text-teal">{t("Sprint complete")}</p>
          <h2 className="scroll-mt-4 text-2xl font-semibold text-ink" ref={promptRef} tabIndex={-1}>
            {t("{correct} of {total} correct", {
              correct: formatNumber(correctCount),
              total: formatNumber(results.length)
            })}
          </h2>
          <p className="text-sm text-ink/70">
            {t("Accuracy {percent}", {
              percent: formatPercent(results.length === 0 ? 0 : correctCount / results.length)
            })}
          </p>
          <p className="text-sm font-semibold text-ink/70" data-testid="exhibit-sprint-summary-timing">
            {t("Timing accommodation")}: {t(timingAccommodationLabels[activeTimingAccommodation])}
          </p>
          {discardedSave ? <p role="status">{t("Local save unavailable")}</p> : null}
        </div>
        <ol className="grid min-w-0 grid-cols-[minmax(0,1fr)] gap-3">
          {results.map((result, index) => (
            <li className="min-w-0 border border-ink/15 border-s-2 border-s-teal bg-white p-4 [overflow-wrap:anywhere]" key={`${result.prompt}-${index}`}>
              <p className="text-xs font-semibold uppercase tracking-wide text-ink/65">{result.datasetTitle}</p>
              <p className="mt-1 text-sm font-semibold leading-6 text-ink">{result.prompt}</p>
              <p className={`mt-2 text-sm font-semibold ${result.isCorrect ? "text-teal" : "text-coral"}`}>
              {result.isCorrect ? t("Correct") : result.timedOut ? t("Timed out") : t("Incorrect")}
              </p>
              <SprintTimingDetails
                accommodation={activeTimingAccommodation}
                effectiveDurationSeconds={result.effectiveDurationSeconds}
                standardDurationSeconds={result.standardDurationSeconds}
              />
            </li>
          ))}
        </ol>
        <div className="flex flex-wrap gap-3">
          <button
            className="inline-flex min-h-11 items-center justify-center rounded-md bg-ink px-5 text-sm font-semibold text-white transition hover:bg-teal motion-reduce:transform-none active:scale-[0.98]"
            onClick={() => setPhase("setup")}
            type="button"
          >
            {t("Start Another Sprint")}
          </button>
          <Link
            className="inline-flex min-h-11 items-center justify-center rounded-md border border-ink/30 px-5 text-sm font-semibold text-ink transition hover:border-teal hover:bg-paper motion-reduce:transform-none active:scale-[0.98]"
            href={backHref}
          >
            {t("Return to Exhibit Practice")}
          </Link>
        </div>
      </section>
    );
  }

  const timerText = secondsRemaining === null
    ? t("No automatic expiry")
    : t("{duration} remaining", { duration: formatTime(secondsRemaining, formatNumber) });
  const timerColor = secondsRemaining !== null && secondsRemaining <= 10 ? "bg-coral/10 text-coral" : "bg-paper text-ink";
  return item === undefined ? null : (
    <section className="grid min-w-0 grid-cols-[minmax(0,1fr)] gap-5" data-focused-task-exit-message={exitMessage} data-testid="exhibit-sprint-active">
      <header className="grid min-w-0 gap-4 border border-ink/15 border-t-2 border-t-coral bg-white p-4 sm:grid-cols-[minmax(0,1fr)_auto] sm:items-start">
        <div className="grid min-w-0 grid-cols-[minmax(0,1fr)] gap-2" data-testid="exhibit-sprint-prompt">
          <p className="text-xs font-semibold uppercase tracking-wide text-coral">
            {t(timingAccommodationLabels[activeTimingAccommodation])}
          </p>
          <h2 className="min-w-0 scroll-mt-12 text-xl font-semibold text-ink [overflow-wrap:anywhere]" ref={promptRef} tabIndex={-1}>{item.question.prompt}</h2>
        </div>
        <div className="flex flex-wrap items-center justify-between gap-3 sm:grid sm:justify-items-end">
          <div className="text-start sm:text-end">
            <p className="text-sm font-semibold text-ink">
              {t("Question {current} of {total}", {
                current: formatNumber(questionIndex + 1),
                total: formatNumber(items.length)
              })}
            </p>
            <p className="mt-1 text-xs text-ink/65">{t(formatLabel(item.dataset.visualization.type))}</p>
          </div>
          <p
            aria-live="off"
            className={`rounded-md px-3 py-2 font-semibold tabular-nums ${timerColor}`}
            data-testid="exhibit-sprint-timer"
            role="timer"
          >
            {timerText}
          </p>
        </div>
      </header>
      <p aria-live="polite" className="sr-only">{timerAnnouncement}</p>

      <SprintTimingDetails
        accommodation={activeTimingAccommodation}
        effectiveDurationSeconds={effectiveQuestionSeconds(item, activeTimingAccommodation)}
        standardDurationSeconds={standardQuestionSeconds(item)}
        testId="exhibit-sprint-active-timing"
      />

      <div className="grid min-w-0 gap-6 lg:grid-cols-[minmax(0,1fr)_22rem]">
        <div className="min-w-0" data-testid="exhibit-sprint-exhibit">
          {isExhibitChartDataset(item.dataset) ? (
            <LazyExhibitChart dataset={item.dataset} />
          ) : (
            <ExhibitTableRenderer dataset={item.dataset} />
          )}
        </div>

        <form
          aria-label={t("Answer controls")}
          onSubmit={(event) => {
            event.preventDefault();
            void submitCurrent(false);
          }}
          className="grid h-fit min-w-0 grid-cols-[minmax(0,1fr)] gap-5 border border-ink/15 border-t-2 border-t-teal bg-white p-5 lg:sticky lg:top-6"
          data-testid="exhibit-sprint-response"
        >
          {feedback === undefined && secondsRemaining !== null ? (
            <p aria-hidden="true" className={`w-fit rounded-md px-2 py-1 text-sm font-semibold tabular-nums lg:hidden ${timerColor}`} data-testid="response-time-left">
              {timerText}
            </p>
          ) : null}
          <ExhibitAnswerInput
            disabled={feedback !== undefined}
            name={`sprint-answer-${questionIndex}`}
            onChange={(value) => { setAnswerDraft(value); setAnswerLocale(locale); }}
            question={item.question}
            value={answerDraft}
          />

          {feedback === undefined ? (
            <button
              className="inline-flex min-h-11 items-center justify-center rounded-md bg-ink px-4 text-sm font-semibold text-white transition hover:bg-teal motion-reduce:transform-none active:scale-[0.98]"
              disabled={answerDraft.trim().length === 0}
              type="submit"
            >
              {t("Submit Answer")}
            </button>
          ) : (
            <SprintFeedbackPanel feedback={feedback} question={item.question} />
          )}

          {feedback !== undefined ? (
            <>
              {feedback.saveStatus === "error" ? (
                <button
                  className="inline-flex min-h-11 items-center justify-center rounded-md bg-ink px-4 text-sm font-semibold text-white transition hover:bg-teal"
                  onClick={() => void retrySaveRef.current?.()}
                  type="button"
                >{t("Retry Save")}</button>
              ) : null}
              <button
                className="inline-flex min-h-11 items-center justify-center rounded-md bg-ink px-4 text-sm font-semibold text-white transition hover:bg-teal motion-reduce:transform-none active:scale-[0.98] disabled:opacity-60"
                disabled={feedback.saveStatus === "saving"}
                onClick={() => {
                  if (feedback.saveStatus === "error") {
                    if (!window.confirm(t("Continue without saving this answer? You will lose the option to retry saving it."))) return;
                    setDiscardedSave(true);
                  }
                  retrySaveRef.current = undefined;
                  const nextIndex = questionIndex + 1;

                  if (nextIndex >= items.length) {
                    setPhase("summary");
                    return;
                  }

                  setQuestionIndex(nextIndex);
                  setAnswerDraft("");
                  setFeedback(undefined);
                  setSecondsRemaining(effectiveQuestionSeconds(items[nextIndex], activeTimingAccommodation));
                  setTimerAnnouncement("");
                  submissionLockRef.current = false;
                  warningAnnouncedRef.current = false;
                  questionStartedAtMsRef.current = Date.now();
                  startedAtRef.current = new Date(questionStartedAtMsRef.current).toISOString();
                }}
                type="button"
              >
                {questionIndex + 1 === items.length ? t("View Summary") : t("Next Question")}
              </button>
            </>
          ) : null}
        </form>
      </div>
    </section>
  );
}

function SprintTimingDetails({
  accommodation,
  effectiveDurationSeconds,
  standardDurationSeconds,
  testId
}: {
  accommodation: TimingAccommodation;
  effectiveDurationSeconds: number | null;
  standardDurationSeconds: number;
  testId?: string;
}) {
  const { formatDuration, t } = useI18n();
  const accommodationLabel = t(timingAccommodationLabels[accommodation]);
  const message = effectiveDurationSeconds === null
    ? t("{accommodation}. No automatic timeout; the standard limit is {standard}.", {
        accommodation: accommodationLabel,
        standard: formatDuration(standardDurationSeconds)
      })
    : accommodation === "standard"
      ? t("{accommodation}. The active limit is {effective}.", {
          accommodation: accommodationLabel,
          effective: formatDuration(effectiveDurationSeconds)
        })
      : t("{accommodation}. Your limit is {effective}; the standard limit is {standard}.", {
          accommodation: accommodationLabel,
          effective: formatDuration(effectiveDurationSeconds),
          standard: formatDuration(standardDurationSeconds)
        });

  return <p className="text-xs font-semibold text-ink/65" data-testid={testId}>{message}</p>;
}

function SprintFeedbackPanel({
  feedback,
  question
}: {
  feedback: SprintFeedback;
  question: ExhibitQuestionSpec;
}) {
  const { locale, t } = useI18n();
  const status = useRef<HTMLElement>(null);
  useEffect(() => {
    status.current?.focus();
  }, []);

  return (
    <section
      className={`grid min-w-0 grid-cols-[minmax(0,1fr)] gap-3 border-s-2 px-3 py-3 [overflow-wrap:anywhere] ${feedback.validation.isCorrect ? "border-teal bg-mint" : "border-coral bg-coral/10"}`}
      data-testid="exhibit-sprint-feedback"
      ref={status}
      role="status"
      tabIndex={-1}
    >
      <p className="text-sm font-semibold text-ink">{feedback.message}</p>
      <p className="text-sm text-ink/75">{t("Correct answer: {answer}", { answer: formatQuestionAnswer(question, locale) })}</p>
      <ol className="grid gap-1 text-sm leading-6 text-ink/70">
        {question.explanation.steps.map((step) => <li key={step}>{step}</li>)}
      </ol>
      <p className="text-xs font-semibold text-ink/65">
        {feedback.saveStatus === "saving"
          ? t("Saving locally...")
          : feedback.saveStatus === "saved"
            ? t("Saved on this device")
            : t("Local save unavailable")}
      </p>
    </section>
  );
}

function formatQuestionAnswer(question: ExhibitQuestionSpec, locale: string): string {
  if (isExhibitMultipleChoiceQuestion(question)) {
    return question.choices.find((choice) => choice.id === question.correctChoiceId)?.label ?? "Unavailable";
  }

  return formatExhibitAnswerValue(question.answer.value, question.answer.unit, locale);
}

function formatTime(
  seconds: number,
  formatNumber: ReturnType<typeof useI18n>["formatNumber"]
): string {
  return `${formatNumber(Math.floor(seconds / 60), { useGrouping: false })}:${formatNumber(seconds % 60, {
    minimumIntegerDigits: 2,
    useGrouping: false
  })}`;
}

function standardQuestionSeconds(item: ExhibitSprintItem | undefined): number {
  return item?.question.expectedTimeSeconds ?? 60;
}

function effectiveQuestionSeconds(
  item: ExhibitSprintItem | undefined,
  accommodation: TimingAccommodation
): number | null {
  return getEffectiveDurationSeconds(standardQuestionSeconds(item), accommodation);
}

function subscribeToTimingPreference(onStoreChange: () => void): () => void {
  const handleStorage = (event: StorageEvent) => {
    if (event.key === null || event.key === timingAccommodationPreferenceKey) onStoreChange();
  };

  window.addEventListener("storage", handleStorage);
  return () => window.removeEventListener("storage", handleStorage);
}

function readRememberedTimingPreference(): TimingAccommodation {
  try {
    return readTimingAccommodationPreference();
  } catch {
    return "standard";
  }
}
