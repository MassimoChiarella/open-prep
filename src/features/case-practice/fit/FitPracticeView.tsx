"use client";

import Link from "next/link";
import { useEffect, useRef, useState, type FormEvent, type ReactNode } from "react";

import { badgeClass, buttonClass, cx, statusMessageClass, uiInputs, uiText } from "@/components/uiStyles";
import { useUnsavedNavigationGuard } from "@/components/useUnsavedChangesGuard";
import { fitPracticePrompts } from "@/data/casePractice/fitPrompts";
import {
  createFitStoryRecord,
  fitCompetencyLabels,
  fitReviewCriteria,
  scoreFitReview,
  validateFitStoryDraft,
  type FitPracticePrompt,
  type FitReviewCriterionId,
  type FitStoryDraft,
  type FitStoryValidationErrors
} from "@/features/case-practice/fit/fitPractice";
import {
  deleteFitStory,
  loadFitStoryBank,
  saveFitStory
} from "@/features/case-practice/practiceRecords";
import { usePracticeAttemptSave } from "@/features/case-practice/usePracticeAttemptSave";
import { useI18n } from "@/features/i18n/I18nProvider";
import { TimingAccommodationControl } from "@/features/timing/TimingAccommodationControl";
import {
  getEffectiveDurationSeconds,
  type TimingAccommodation
} from "@/features/timing/timingAccommodation";
import {
  readTimingAccommodationPreference,
  writeTimingAccommodationPreference
} from "@/features/timing/timingAccommodationPreference";
import type { FitCompetency, FitStoryRecord } from "@/features/case-practice/practiceTypes";
import { AppStorageConflictError, type AppStorage, type DrillSessionWriteToken } from "@/lib/storage/appStorageTypes";
import { createIndexedDbAppStorage } from "@/lib/storage/indexedDbAppStorage";
import { compareAbsoluteTimestamps } from "@/lib/storage/storedTimestamps";

type RehearsalPhase = "idle" | "review" | "running" | "saved";
type SaveStatus = "error" | "idle" | "saved" | "saving";
type StoryStatus = "conflict" | "error" | "idle" | "loading" | "saved" | "saving";

const rehearsalDurations = [90, 120] as const;
const unsavedStoryId = "fit-story-unsaved-rehearsal";
const timingAccommodationLabels: Record<TimingAccommodation, string> = {
  double_time: "Double time",
  standard: "Standard time",
  time_and_a_half: "Time and a half",
  untimed: "Untimed practice"
};

export function FitPracticeView({
  prompts = fitPracticePrompts,
  storageFactory = createIndexedDbAppStorage
}: {
  prompts?: readonly FitPracticePrompt[];
  storageFactory?: () => AppStorage;
} = {}) {
  const { formatNumber, t } = useI18n();
  const [stories, setStories] = useState<FitStoryRecord[]>([]);
  const [storyStatus, setStoryStatus] = useState<StoryStatus>("loading");
  const [editingStoryId, setEditingStoryId] = useState<string>();
  const [draft, setDraft] = useState<FitStoryDraft>(createEmptyDraft);
  const [unsavedStory, setUnsavedStory] = useState<FitStoryDraft>();
  const [validationErrors, setValidationErrors] = useState<FitStoryValidationErrors>({});
  const [requestedStoryId, setSelectedStoryId] = useState("");
  const [selectedPromptId, setSelectedPromptId] = useState("");
  const [durationSeconds, setDurationSeconds] = useState<(typeof rehearsalDurations)[number]>(120);
  const [elapsedSeconds, setElapsedSeconds] = useState(0);
  const [timingAccommodation, setTimingAccommodation] = useState<TimingAccommodation>("standard");
  const [rememberTimingAccommodation, setRememberTimingAccommodation] = useState(false);
  const [activeTimingAccommodation, setActiveTimingAccommodation] = useState<TimingAccommodation>();
  const [activeDurationSeconds, setActiveDurationSeconds] = useState<number | null>();
  const [activePrompt, setActivePrompt] = useState<FitPracticePrompt>();
  const [phase, setPhase] = useState<RehearsalPhase>("idle");
  const [completedCriteria, setCompletedCriteria] = useState<FitReviewCriterionId[]>([]);
  const { saveState: reviewStatus, saveAttempt, retrySave, resetSave } = usePracticeAttemptSave(storageFactory);
  const saving = storyStatus === "saving" || reviewStatus === "saving";
  const storyLocked = phase === "running" || saving;
  const original = stories.find((record) => record.id === editingStoryId) ?? createEmptyDraft();
  const storyChanged = unsavedStory !== undefined ||
    (Object.keys(draft) as Array<keyof FitStoryDraft>).some((key) => draft[key] !== original[key]);
  const discardMessage = t("Discard this draft? Your unsaved changes will be lost.");
  useUnsavedNavigationGuard({
    isDirty: storyChanged || storyLocked || phase === "review" || storyStatus === "conflict",
    message: discardMessage
  });
  const elapsedSecondsRef = useRef(0);
  const rehearsalStartedAt = useRef(0);
  const timingAccommodationTouched = useRef(false);
  const storyChanges = useRef(new Map<string, FitStoryRecord | undefined>());
  const storyTokens = useRef(new Map<string, DrillSessionWriteToken>());
  const editingStoryToken = useRef<DrillSessionWriteToken>(undefined);
  const editTrigger = useRef<HTMLButtonElement | null>(null);
  const startButton = useRef<HTMLButtonElement>(null);

  const savedStory = stories.find((story) => story.id === requestedStoryId) ?? stories[0];
  const selectedStoryId = requestedStoryId === unsavedStoryId ? unsavedStoryId : savedStory?.id ?? "";
  const selectedStory = selectedStoryId === unsavedStoryId ? unsavedStory : savedStory;
  const availablePrompts = prompts.filter((prompt) => prompt.competency === selectedStory?.competency);
  if (activePrompt && !availablePrompts.some((prompt) => prompt.id === activePrompt.id)) {
    availablePrompts.unshift(activePrompt);
  }
  const selectedPrompt = phase === "idle"
    ? availablePrompts.find((prompt) => prompt.id === selectedPromptId) ?? availablePrompts[0]
    : activePrompt;
  const reviewScore = scoreFitReview(completedCriteria);
  const selectedDurationSeconds = getEffectiveDurationSeconds(durationSeconds, timingAccommodation);
  const displayedDurationSeconds = phase === "idle" ? selectedDurationSeconds : activeDurationSeconds;
  const displayedTimerSeconds = displayedDurationSeconds === null
    ? elapsedSeconds
    : Math.max(0, (displayedDurationSeconds ?? selectedDurationSeconds ?? 0) - elapsedSeconds);

  useEffect(() => {
    let cancelled = false;
    let storage: AppStorage | undefined;

    try {
      storage = storageFactory();
      void loadFitStoryBank(storage)
        .then((loaded) => {
          if (cancelled) return;

          const loadedStories = loaded.map(({ story, token }) => {
            if (!storyChanges.current.has(story.id)) storyTokens.current.set(story.id, token);
            return story;
          });
          const storyById = new Map(loadedStories.map((story) => [story.id, story]));
          for (const [id, story] of storyChanges.current) {
            if (story === undefined) storyById.delete(id);
            else storyById.set(id, story);
          }
          const recoveredStories = [...storyById.values()].sort((first, second) => compareAbsoluteTimestamps(second.updatedAt, first.updatedAt));
          setStories(recoveredStories);
          setStoryStatus((current) => current === "loading" ? "idle" : current);
          setSelectedStoryId((current) => current === unsavedStoryId || recoveredStories.some((story) => story.id === current)
            ? current
            : recoveredStories[0]?.id ?? "");
        })
        .catch(() => {
          if (!cancelled) setStoryStatus((current) => current === "loading" ? "error" : current);
        })
        .finally(() => storage?.close());
    } catch {
      void Promise.resolve().then(() => {
        if (!cancelled) setStoryStatus((current) => current === "loading" ? "error" : current);
      });
    }

    return () => {
      cancelled = true;
    };
  }, [storageFactory]);

  useEffect(() => {
    let cancelled = false;
    let rememberedAccommodation: TimingAccommodation = "standard";

    try {
      rememberedAccommodation = readTimingAccommodationPreference();
    } catch {
      // Rehearsal stays available when local storage is blocked.
    }

    void Promise.resolve().then(() => {
      if (!cancelled && !timingAccommodationTouched.current) {
        setTimingAccommodation(rememberedAccommodation);
      }
    });

    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    if (phase !== "running" || activeDurationSeconds === undefined) return;

    const interval = window.setInterval(() => {
      const nextElapsedSeconds = Math.max(elapsedSecondsRef.current, Math.floor((Date.now() - rehearsalStartedAt.current) / 1_000));

      if (activeDurationSeconds !== null && nextElapsedSeconds >= activeDurationSeconds) {
        elapsedSecondsRef.current = activeDurationSeconds;
        setElapsedSeconds(activeDurationSeconds);
        setPhase("review");
        window.clearInterval(interval);
      } else {
        elapsedSecondsRef.current = nextElapsedSeconds;
        setElapsedSeconds(nextElapsedSeconds);
      }
    }, 1_000);
    return () => window.clearInterval(interval);
  }, [activeDurationSeconds, phase]);

  function validateCurrentDraft(): boolean {
    const errors = validateFitStoryDraft(draft);
    const firstInvalidField = Object.keys(errors)[0];
    setValidationErrors(errors);

    if (firstInvalidField === undefined) return true;

    window.requestAnimationFrame(() => document.getElementById(`fit-story-${firstInvalidField}`)?.focus());
    return false;
  }

  async function handleSaveStory(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (storyLocked || !validateCurrentDraft()) return;

    setStoryStatus("saving");
    let storage: AppStorage | undefined;

    try {
      const record = createFitStoryRecord(draft, new Date().toISOString(), editingStoryId);
      storage = storageFactory();
      const token = await saveFitStory(storage, record, editingStoryId === undefined ? undefined : editingStoryToken.current);
      storyTokens.current.set(record.id, token);
      storyChanges.current.set(record.id, record);
      setStories((current) => [record, ...current.filter((story) => story.id !== record.id)]);
      setSelectedStoryId(selectedStoryId === "" || selectedStoryId === unsavedStoryId ? record.id : selectedStoryId);

      if (selectedStoryId === record.id || selectedStoryId === "" || selectedStoryId === unsavedStoryId) {
        setSelectedPromptId(firstPromptId(prompts, record.competency));
      }

      setUnsavedStory(undefined);
      setDraft(createEmptyDraft());
      setEditingStoryId(undefined);
      setValidationErrors({});
      setStoryStatus("saved");
    } catch (error) {
      setStoryStatus(error instanceof AppStorageConflictError ? "conflict" : "error");
    } finally {
      storage?.close();
    }
  }

  function rehearseWithoutSaving() {
    if (storyLocked || !validateCurrentDraft() || !canReplaceReview()) return;

    setUnsavedStory({ ...draft });
    setSelectedStoryId(unsavedStoryId);
    setSelectedPromptId(firstPromptId(prompts, draft.competency));
    // The rehearsal uses a snapshot. Keep the editor's identity and revision for Update Story.
    setStoryStatus("idle");
    resetRehearsal();
    window.requestAnimationFrame(() => revealControl(startButton.current));
  }

  function handleStoryChange(update: Partial<FitStoryDraft>): void {
    if (storyStatus === "saving") return;
    if (storyStatus === "saved") setStoryStatus("idle");
    setDraft((current) => ({ ...current, ...update }));
    setValidationErrors((current) => {
      const next = { ...current };

      for (const field of Object.keys(update) as Array<keyof FitStoryDraft>) {
        delete next[field];
      }

      return next;
    });
  }

  function editStory(story: FitStoryRecord, trigger: HTMLButtonElement) {
    if (storyChanged && !window.confirm(discardMessage)) return;
    if (unsavedStory !== undefined) cancelStoryDraft();
    editTrigger.current = trigger;
    setEditingStoryId(story.id);
    window.requestAnimationFrame(() => revealControl(document.getElementById("fit-story-title")));
    editingStoryToken.current = storyTokens.current.get(story.id);
    setDraft({
      competency: story.competency,
      title: story.title,
      situation: story.situation,
      task: story.task,
      action: story.action,
      result: story.result,
      reflection: story.reflection
    });
    setValidationErrors({});
    setStoryStatus("idle");
  }

  function cancelEditing() {
    if (selectedStoryId === unsavedStoryId && !canReplaceReview()) return;
    const trigger = editingStoryId === undefined ? null : editTrigger.current;
    cancelStoryDraft();
    window.requestAnimationFrame(() => revealControl(trigger ?? document.getElementById("fit-story-title")));
  }

  function cancelStoryDraft() {
    const selectedUnsavedStory = selectedStoryId === unsavedStoryId;
    setEditingStoryId(undefined);
    setUnsavedStory(undefined);
    setDraft(createEmptyDraft());
    setValidationErrors({});
    setStoryStatus("idle");

    if (selectedUnsavedStory) {
      const nextStory = stories[0];
      setSelectedStoryId(nextStory?.id ?? "");
      setSelectedPromptId(nextStory === undefined ? "" : firstPromptId(prompts, nextStory.competency));
      resetRehearsal();
    }
  }

  async function removeStory(story: FitStoryRecord) {
    if (selectedStoryId === story.id && !canReplaceReview()) return;
    if (!window.confirm(t('Delete "{title}" from this browser?', { title: story.title }))) return;

    setStoryStatus("saving");
    let storage: AppStorage | undefined;

    try {
      storage = storageFactory();
      const token = await deleteFitStory(storage, story.id, storyTokens.current.get(story.id));
      storyTokens.current.set(story.id, token);
      storyChanges.current.set(story.id, undefined);

      setStories((current) => current.filter((candidate) => candidate.id !== story.id));

      if (editingStoryId === story.id) cancelStoryDraft();
      if (selectedStoryId === story.id) {
        setSelectedStoryId("");
        setSelectedPromptId("");
        resetRehearsal();
      }

      setStoryStatus("idle");
    } catch (error) {
      setStoryStatus(error instanceof AppStorageConflictError ? "conflict" : "error");
    } finally {
      storage?.close();
    }
  }

  function chooseStory(storyId: string, revealStart = false) {
    if (storyLocked || !canReplaceReview()) return;
    const story = storyId === unsavedStoryId
      ? unsavedStory
      : stories.find((candidate) => candidate.id === storyId);

    setSelectedStoryId(storyId);
    setSelectedPromptId(story === undefined ? "" : firstPromptId(prompts, story.competency));
    resetRehearsal();
    if (revealStart) window.requestAnimationFrame(() => revealControl(startButton.current));
  }

  function choosePrompt(promptId: string) {
    if (storyLocked || !canReplaceReview()) return;
    setSelectedPromptId(promptId);
    resetRehearsal();
  }

  function changeDuration(seconds: number) {
    setDurationSeconds(seconds === 90 ? 90 : 120);
    resetRehearsal();
  }

  function changeTimingAccommodation(accommodation: TimingAccommodation) {
    timingAccommodationTouched.current = true;
    setTimingAccommodation(accommodation);
    resetRehearsal();
  }

  function canReplaceReview() {
    return phase !== "review" || (completedCriteria.length === 0 && reviewStatus === "idle") ||
      window.confirm(discardMessage);
  }

  function resetRehearsal() {
    elapsedSecondsRef.current = 0;
    setElapsedSeconds(0);
    setActiveDurationSeconds(undefined);
    setActiveTimingAccommodation(undefined);
    setActivePrompt(undefined);
    setPhase("idle");
    setCompletedCriteria([]);
    resetSave();
  }

  function startRehearsal() {
    if (selectedStory === undefined || selectedPrompt === undefined) return;

    const effectiveDurationSeconds = getEffectiveDurationSeconds(durationSeconds, timingAccommodation);
    rehearsalStartedAt.current = Date.now();
    elapsedSecondsRef.current = 0;
    setElapsedSeconds(0);
    setActiveDurationSeconds(effectiveDurationSeconds);
    setActiveTimingAccommodation(timingAccommodation);
    setActivePrompt(selectedPrompt);
    setCompletedCriteria([]);
    resetSave();
    setPhase("running");

    if (rememberTimingAccommodation) {
      try {
        writeTimingAccommodationPreference(timingAccommodation);
      } catch {
        // A blocked preference write must not block rehearsal.
      }
    }
  }

  function toggleCriterion(id: FitReviewCriterionId) {
    setCompletedCriteria((current) =>
      current.includes(id) ? current.filter((criterion) => criterion !== id) : [...current, id]
    );
    resetSave();
  }

  function finishRehearsal() {
    const elapsed = Math.max(elapsedSecondsRef.current, Math.floor((Date.now() - rehearsalStartedAt.current) / 1_000));
    elapsedSecondsRef.current = activeDurationSeconds == null ? elapsed : Math.min(elapsed, activeDurationSeconds);
    setElapsedSeconds(elapsedSecondsRef.current);
    setPhase("review");
  }

  async function saveReview() {
    if (selectedPrompt === undefined || phase !== "review" || reviewStatus === "saving") return;
    const saved = await saveAttempt({
      completedAt: new Date().toISOString(),
      durationSeconds: elapsedSeconds,
      itemId: selectedPrompt.id,
      maxScore: reviewScore.maxScore,
      module: "fit",
      score: reviewScore.score,
      timingAccommodation: activeTimingAccommodation ?? "standard"
    });
    if (saved) setPhase("saved");
  }

  return (
    <div className="grid min-w-0 gap-8 xl:grid-cols-[minmax(0,1.08fr)_minmax(22rem,0.92fr)] xl:items-start">
      <section
        className="grid min-w-0 grid-cols-[minmax(0,1fr)] gap-6 border border-ink/15 border-t-2 border-t-coral bg-white p-5 sm:p-6"
        aria-labelledby="story-bank-heading"
      >
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <p className={cx(uiText.eyebrow, "text-coral")}>{t("Story Bank")}</p>
            <h2 className="mt-1 text-xl font-semibold text-ink" id="story-bank-heading">
              {t("STAR and PEI stories")}
            </h2>
          </div>
          <span className={badgeClass("neutral")}>{t("{count} saved", { count: formatNumber(stories.length) })}</span>
        </div>

        <StoryForm
          draft={draft}
          editing={editingStoryId !== undefined}
          ephemeral={unsavedStory !== undefined}
          errors={validationErrors}
          onCancel={cancelEditing}
          onChange={handleStoryChange}
          onRehearseWithoutSaving={rehearseWithoutSaving}
          onSubmit={handleSaveStory}
          running={phase === "running" || reviewStatus === "saving"}
          saving={storyStatus === "saving"}
        />

        <StoryStatusMessage status={storyStatus} />
        {storyStatus === "conflict" && editingStoryId !== undefined ? <button className={buttonClass("secondary")} onClick={() => {
          setEditingStoryId(undefined);
          editingStoryToken.current = undefined;
          setStoryStatus("idle");
        }} type="button">{t("Keep my draft as a new story")}</button> : null}

        <div className="grid gap-1">
          <h3 className={uiText.sectionTitle}>{t("Saved stories")}</h3>
          {stories.length === 0 && storyStatus !== "loading" ? (
            <p className={uiText.body}>{t("Add a story above, then save it or rehearse without saving.")}</p>
          ) : (
            <ul className="divide-y divide-ink/10">
              {stories.map((story) => (
                <li className="grid min-w-0 grid-cols-[minmax(0,1fr)] gap-3 py-4" key={story.id}>
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div className="min-w-0 max-w-full">
                      <span className={badgeClass("success")}>{t(fitCompetencyLabels[story.competency])}</span>
                      <h4 className="mt-2 font-semibold text-ink [overflow-wrap:anywhere]" dir="auto">{story.title}</h4>
                    </div>
                    <div className="flex flex-wrap gap-2">
                      <button className={buttonClass("secondary", "px-3")} disabled={storyLocked} onClick={(event) => editStory(story, event.currentTarget)} type="button">
                        {t("Edit")}
                      </button>
                      <button className={buttonClass("secondary", "px-3")} disabled={storyLocked} onClick={() => chooseStory(story.id, true)} type="button">
                        {t("Rehearse")}
                      </button>
                      <button className={buttonClass("danger", "px-3")} disabled={storyLocked} onClick={() => void removeStory(story)} type="button">
                        {t("Delete")}
                      </button>
                    </div>
                  </div>
                  <p className={cx(uiText.body, "[overflow-wrap:anywhere]")} dir="auto">{story.result}</p>
                </li>
              ))}
            </ul>
          )}
        </div>
      </section>

      <section
        className="grid min-w-0 grid-cols-[minmax(0,1fr)] gap-5 border border-ink/15 border-t-2 border-t-teal bg-white p-5 sm:p-6 xl:sticky xl:top-6"
        aria-labelledby="fit-rehearsal-heading"
        id="fit-rehearsal"
      >
        <div>
          <p className={cx(uiText.eyebrow, "text-teal")}>{t("Timed Rehearsal")}</p>
          <h2 className="mt-1 text-xl font-semibold text-ink" id="fit-rehearsal-heading">
            {t("Practice an interview answer")}
          </h2>
        </div>

        <div className="grid min-w-0 gap-4 sm:grid-cols-2 xl:grid-cols-1">
          <Field label={t("Story")}>
            <select
              className={uiInputs.base}
              disabled={storyLocked || (stories.length === 0 && unsavedStory === undefined)}
              onChange={(event) => chooseStory(event.currentTarget.value)}
              value={selectedStoryId}
            >
              {stories.length === 0 && unsavedStory === undefined ? <option value="">{t("No saved stories")}</option> : null}
              {unsavedStory === undefined ? null : (
                <option value={unsavedStoryId}>{t("Unsaved rehearsal draft")}</option>
              )}
              {stories.map((story) => (
                <option key={story.id} value={story.id}>
                  {story.title}
                </option>
              ))}
            </select>
          </Field>
          <Field label={t("Prompt")}>
            <select
              className={uiInputs.base}
              disabled={storyLocked || selectedStory === undefined}
              onChange={(event) => choosePrompt(event.currentTarget.value)}
              value={selectedPrompt?.id ?? ""}
            >
              {availablePrompts.map((prompt) => (
                <option key={prompt.id} value={prompt.id}>
                  {prompt.prompt}
                </option>
              ))}
            </select>
          </Field>
        </div>

        {selectedPrompt !== undefined ? (
          <div className="grid min-w-0 grid-cols-[minmax(0,1fr)] gap-3 border-l-4 border-teal bg-white/70 px-4 py-3">
            <p className="min-w-0 text-lg font-semibold leading-7 text-ink [overflow-wrap:anywhere]">{selectedPrompt.prompt}</p>
            <ul className="grid min-w-0 list-disc gap-1 pl-5 text-sm leading-6 text-ink/70">
              {selectedPrompt.followUps.map((followUp) => (
                <li className="min-w-0 [overflow-wrap:anywhere]" key={followUp}>{followUp}</li>
              ))}
            </ul>
          </div>
        ) : (
          <p className={uiText.body}>{t("Save a story or use a valid unsaved draft to unlock a matching rehearsal prompt.")}</p>
        )}

        <TimingAccommodationControl
          disabled={phase === "running" || phase === "review"}
          onChange={changeTimingAccommodation}
          onRememberChange={setRememberTimingAccommodation}
          remember={rememberTimingAccommodation}
          standardDurationSeconds={durationSeconds}
          value={timingAccommodation}
        />

        <div className="grid gap-4 sm:grid-cols-[1fr_auto] sm:items-end xl:grid-cols-1">
          <Field label={t("Answer time")}>
            <select
              className={uiInputs.base}
              disabled={phase === "running" || phase === "review"}
              onChange={(event) => changeDuration(Number(event.currentTarget.value))}
              value={durationSeconds}
            >
              {rehearsalDurations.map((seconds) => (
                <option key={seconds} value={seconds}>
                  {t("{seconds} seconds", { seconds: formatNumber(seconds) })}
                </option>
              ))}
            </select>
          </Field>
          <p
            aria-label={
              displayedDurationSeconds === null
                ? displayedTimerSeconds === 1
                  ? t("1 second elapsed")
                  : t("{seconds} seconds elapsed", { seconds: formatNumber(displayedTimerSeconds) })
                : displayedTimerSeconds === 1
                  ? t("1 second remaining")
                  : t("{seconds} seconds remaining", { seconds: formatNumber(displayedTimerSeconds) })
            }
            aria-live="off"
            className="min-w-32 text-center text-4xl font-semibold tabular-nums text-ink"
            role="timer"
          >
            {formatTimer(displayedTimerSeconds)}
          </p>
        </div>

        {activeTimingAccommodation === undefined ? null : (
          <ActiveTimingStatus
            accommodation={activeTimingAccommodation}
            effectiveDurationSeconds={activeDurationSeconds ?? null}
            standardDurationSeconds={durationSeconds}
          />
        )}

        <div className="flex flex-wrap gap-3">
          {phase === "running" ? (
            <button className={buttonClass("primary")} onClick={finishRehearsal} type="button">
              {t("Finish Rehearsal")}
            </button>
          ) : (
            <button ref={startButton} className={buttonClass("primary")} disabled={saving || selectedPrompt === undefined} onClick={() => { if (canReplaceReview()) startRehearsal(); }} type="button">
              {phase === "idle" ? t("Start Rehearsal") : t("Rehearse Again")}
            </button>
          )}
          {phase !== "idle" ? (
            <button className={buttonClass("secondary")} disabled={saving} onClick={() => { if (canReplaceReview()) resetRehearsal(); }} type="button">
              {t("Reset")}
            </button>
          ) : null}
        </div>

        {phase === "review" || phase === "saved" ? (
          <fieldset aria-labelledby="fit-self-review-heading" className="grid gap-3 border-t border-teal/20 pt-5">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <h3 className={uiText.sectionTitle} id="fit-self-review-heading">{t("Self-review checklist")}</h3>
              <span className={badgeClass(reviewScore.score === reviewScore.maxScore ? "success" : "neutral")}>
                {formatNumber(reviewScore.score)}/{formatNumber(reviewScore.maxScore)}
              </span>
            </div>
            {fitReviewCriteria.map((criterion) => (
              <label className="flex min-h-11 items-start gap-3 text-sm leading-6 text-ink" key={criterion.id}>
                <input
                  checked={completedCriteria.includes(criterion.id)}
                  className="mt-1 h-4 w-4 shrink-0 accent-teal"
                  disabled={phase === "saved" || reviewStatus === "saving"}
                  onChange={() => toggleCriterion(criterion.id)}
                  type="checkbox"
                />
                {t(criterion.label)}
              </label>
            ))}
            <p className={uiText.dense}>{t("This records your checklist selections; it does not grade your story text.")}</p>
            {phase === "review" ? (
              <button className={buttonClass("primary")} disabled={saving} onClick={() => {
                if (reviewStatus === "error") void retrySave().then((saved) => { if (saved) setPhase("saved"); });
                else void saveReview();
              }} type="button">
                {reviewStatus === "saving" ? t("Saving...") : reviewStatus === "error" ? t("Retry Save") : t("Save Self-Review")}
              </button>
            ) : null}
            <ReviewStatusMessage score={reviewScore.score} status={reviewStatus} />
          </fieldset>
        ) : null}
      </section>
    </div>
  );
}

function ActiveTimingStatus({
  accommodation,
  effectiveDurationSeconds,
  standardDurationSeconds
}: {
  accommodation: TimingAccommodation;
  effectiveDurationSeconds: number | null;
  standardDurationSeconds: number;
}) {
  const { formatDuration, t } = useI18n();
  const accommodationLabel = t(timingAccommodationLabels[accommodation]);

  return (
    <p
      aria-live="polite"
      className={statusMessageClass("neutral")}
      data-testid="fit-active-timing-accommodation"
      role="status"
    >
      {effectiveDurationSeconds === null
        ? t("{accommodation}. No automatic timeout; Standard limit: {standard}.", {
            accommodation: accommodationLabel,
            standard: formatDuration(standardDurationSeconds)
          })
        : t("{accommodation}. Active limit: {effective}; Standard limit: {standard}.", {
            accommodation: accommodationLabel,
            effective: formatDuration(effectiveDurationSeconds),
            standard: formatDuration(standardDurationSeconds)
          })}
    </p>
  );
}

function revealControl(control: HTMLElement | null) {
  control?.focus({ preventScroll: true });
  control?.scrollIntoView?.({ block: "center" });
}

function StoryForm({
  draft,
  editing,
  ephemeral,
  errors,
  onCancel,
  onChange,
  onRehearseWithoutSaving,
  onSubmit,
  running,
  saving
}: {
  draft: FitStoryDraft;
  editing: boolean;
  ephemeral: boolean;
  errors: FitStoryValidationErrors;
  onCancel(): void;
  onChange(update: Partial<FitStoryDraft>): void;
  onRehearseWithoutSaving(): void;
  onSubmit(event: FormEvent<HTMLFormElement>): void;
  running: boolean;
  saving: boolean;
}) {
  const { t } = useI18n();
  return (
    <form className="grid min-w-0 grid-cols-[minmax(0,1fr)] gap-4 border-y border-ink/10 py-5" noValidate onSubmit={onSubmit}>
      <fieldset className="contents" disabled={saving}>
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h3 className={uiText.sectionTitle}>{editing ? t("Edit story") : t("Add a story")}</h3>
          {editing || ephemeral ? (
            <button className={buttonClass("secondary", "px-3")} disabled={running} onClick={onCancel} type="button">
              {t("Cancel")}
            </button>
          ) : null}
        </div>

        {Object.keys(errors).length > 0 ? (
          <div aria-live="polite" className={statusMessageClass("error")} role="alert">
            <p className="text-sm font-semibold text-ink">{t("Complete every story field before continuing.")}</p>
          </div>
        ) : null}

        <div className="grid gap-4 sm:grid-cols-2">
          <Field error={errors.title} id="fit-story-title" label={t("Story title")}>
            <input
              aria-describedby={errors.title === undefined ? undefined : "fit-story-title-error"}
              aria-invalid={errors.title !== undefined}
              className={uiInputs.base}
              dir="auto"
              id="fit-story-title"
              maxLength={80}
              onChange={(event) => onChange({ title: event.currentTarget.value })}
              value={draft.title}
            />
          </Field>
          <Field error={errors.competency} id="fit-story-competency" label={t("Competency")}>
            <select
              aria-describedby={errors.competency === undefined ? undefined : "fit-story-competency-error"}
              aria-invalid={errors.competency !== undefined}
              className={uiInputs.base}
              id="fit-story-competency"
              onChange={(event) => onChange({ competency: event.currentTarget.value as FitCompetency })}
              value={draft.competency}
            >
              {(Object.entries(fitCompetencyLabels) as Array<[FitCompetency, string]>).map(([value, label]) => (
                <option key={value} value={value}>
                  {t(label)}
                </option>
              ))}
            </select>
          </Field>
        </div>

        <div className="grid gap-4 sm:grid-cols-2">
          {storyTextArea("situation", t("Situation"))}
          {storyTextArea("task", t("Task"))}
          {storyTextArea("action", t("Action"))}
          {storyTextArea("result", t("Result"))}
        </div>
        {storyTextArea("reflection", t("Reflection"))}

        <p className={uiText.dense}>
          {t("Story text is browser-local and unencrypted. Anyone with access to this browser profile can read saved stories.")} {" "}
          <Link className="font-semibold text-teal underline underline-offset-2" href="/settings">
            {t("Open Settings for backup and clear controls.")}
          </Link>
        </p>

        <div className="flex flex-wrap gap-3">
          <button className={buttonClass("primary")} disabled={saving || running} type="submit">
            {saving ? t("Saving...") : editing ? t("Update Story") : t("Save Story")}
          </button>
          <button
            className={buttonClass("secondary")}
            disabled={saving || running}
            onClick={onRehearseWithoutSaving}
            type="button"
          >
            {t("Rehearse Without Saving")}
          </button>
        </div>
      </fieldset>
    </form>
  );

  function storyTextArea(field: keyof Omit<FitStoryDraft, "competency" | "title">, label: string) {
    const id = `fit-story-${field}`;
    return (
      <Field error={errors[field]} id={id} label={label}>
        <textarea
          aria-describedby={errors[field] === undefined ? undefined : `${id}-error`}
          aria-invalid={errors[field] !== undefined}
          className={uiInputs.textarea}
          dir="auto"
          id={id}
          maxLength={1_200}
          onChange={(event) => onChange({ [field]: event.currentTarget.value })}
          value={draft[field]}
        />
      </Field>
    );
  }
}

function Field({ children, error, id, label }: { children: ReactNode; error?: string; id?: string; label: string }) {
  const { t } = useI18n();
  const errorId = id === undefined ? undefined : `${id}-error`;
  return (
    <label className="grid min-w-0 grid-cols-[minmax(0,1fr)] gap-2" htmlFor={id}>
      <span className={uiText.controlLabel}>{label}</span>
      {children}
      {error !== undefined ? (
        <span className="text-xs font-medium text-coral" id={errorId}>
          {t(error)}
        </span>
      ) : null}
    </label>
  );
}

function StoryStatusMessage({ status }: { status: StoryStatus }) {
  const { t } = useI18n();
  if (status === "idle" || status === "saving") return null;

  const content = {
    conflict: ["Story changed", "This story changed in another tab. Your edits are still here. Keep them as a new story or reload to review the saved version."],
    error: ["Story bank unavailable", "Your latest story change could not be saved."],
    loading: ["Story bank", "Loading stories saved in this browser..."],
    saved: ["Story saved", "Your story is available for local rehearsal."]
  }[status];

  return (
    <div aria-live="polite" className={statusMessageClass(status === "error" || status === "conflict" ? "error" : status === "saved" ? "success" : "neutral")}>
      <p className="text-sm font-semibold text-ink">{t(content[0])}</p>
      <p className={uiText.dense}>{t(content[1])}</p>
    </div>
  );
}

function ReviewStatusMessage({ score, status }: { score: number; status: SaveStatus }) {
  const { formatNumber, t } = useI18n();
  if (status === "idle" || status === "saving") return null;

  return (
    <div aria-live="polite" className={statusMessageClass(status === "error" ? "error" : "success")}>
      <p className="text-sm font-semibold text-ink">
        {status === "saved"
          ? t("Self-review saved locally: {score}/{total}.", {
              score: formatNumber(score),
              total: formatNumber(fitReviewCriteria.length)
            })
          : t("Self-review could not be saved.")}
      </p>
    </div>
  );
}

function createEmptyDraft(): FitStoryDraft {
  return {
    competency: "leadership",
    title: "",
    situation: "",
    task: "",
    action: "",
    result: "",
    reflection: ""
  };
}

function firstPromptId(prompts: readonly FitPracticePrompt[], competency: FitCompetency): string {
  return prompts.find((prompt) => prompt.competency === competency)?.id ?? "";
}

function formatTimer(seconds: number): string {
  return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, "0")}`;
}
