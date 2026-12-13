"use client";

import Link from "next/link";
import { type FormEvent, useEffect, useMemo, useRef, useState } from "react";

import { ArrowIcon } from "@/components/ArrowIcon";
import { EmptyState } from "@/components/EmptyState";
import { LoadingState } from "@/components/LoadingState";
import { LocalSaveNotice } from "@/components/LocalSaveNotice";
import { PageHeader } from "@/components/PageHeader";
import { useUnsavedNavigationGuard } from "@/components/useUnsavedChangesGuard";
import { badgeClass, buttonClass, cx, uiInputs, uiText } from "@/components/uiStyles";
import { arePrepProfileFirmsWithinLimit, loadPracticeAttempts, loadPrepProfile, prepProfileFirmsLimitMessage, savePrepProfile } from "@/features/case-practice/practiceRecords";
import { useI18n } from "@/features/i18n/I18nProvider";
import type {
  PrepExperienceLevel,
  PrepProfileRecord
} from "@/features/case-practice/practiceTypes";
import {
  createWeeklyPrepRoadmap,
  maximumWeeklySessions,
  minimumWeeklySessions,
  selectedPrepPlanFocuses,
  summarizeOrderedAttempts,
  type PrepAttemptSummary,
  type PrepPlanFocusId,
  type PrepPlanProfile,
  type WeeklyPrepRoadmap
} from "@/features/case-practice/plan/prepPlan";
import { loadProgressSummary, type ProgressSummary } from "@/features/progress/progressAggregation";
import { loadBrowserProgressSummary } from "@/features/progress/browserProgress";
import { questionPackPoolPreferenceStorageKey, readQuestionPackPoolPreference } from "@/features/question-packs/questionPackPoolPreference";
import { subscribeToLocalDataInvalidation } from "@/features/settings/localDataInvalidation";
import { AppStorageConflictError, type AppStorage } from "@/lib/storage/appStorageTypes";
import { createIndexedDbAppStorage } from "@/lib/storage/indexedDbAppStorage";
import { maxStoredStringLength } from "@/lib/validation/inputLimits";

interface ProfileDraft {
  experienceLevel: PrepExperienceLevel;
  interviewDate: string;
  targetFirms: string;
  weeklySessions: number | "";
}

type LoadState =
  | { status: "error" }
  | {
      attempts: PrepAttemptSummary;
      progress: ProgressSummary;
      status: "ready";
      today: string;
    }
  | { status: "loading" };

type SaveStatus = "conflict" | "error" | "idle" | "saved" | "saving";

const defaultDraft: ProfileDraft = {
  experienceLevel: "beginner",
  interviewDate: "",
  targetFirms: "",
  weeklySessions: 5
};

export function PrepPlanView({
  storageFactory = createIndexedDbAppStorage
}: {
  storageFactory?: () => AppStorage;
} = {}) {
  const { t } = useI18n();
  const [draft, setDraft] = useState<ProfileDraft>(defaultDraft);
  const [savedDraft, setSavedDraft] = useState(defaultDraft);
  useUnsavedNavigationGuard({
    isDirty: (Object.keys(draft) as Array<keyof ProfileDraft>).some((key) => draft[key] !== savedDraft[key]),
    message: t("Discard this draft? Your unsaved changes will be lost.")
  });
  const [hasSavedProfile, setHasSavedProfile] = useState(false);
  const reviewedProfile = useRef<PrepProfileRecord>();
  const [loadState, setLoadState] = useState<LoadState>({ status: "loading" });
  const [availableFocuses, setAvailableFocuses] = useState<ReadonlySet<PrepPlanFocusId> | "loading" | undefined>("loading");
  const [saveStatus, setSaveStatus] = useState<SaveStatus>("idle");
  const saveInFlight = useRef(false);
  const lifecycleRevision = useRef(0);
  const mounted = useRef(false);

  // Recheck the selected pool without reloading the profile or replacing edits made in this tab.
  useEffect(() => {
    let revision = 0;
    const refresh = async () => {
      const current = ++revision;
      const pool = readQuestionPackPoolPreference();
      if (pool.mode !== "selected_only") {
        setAvailableFocuses(undefined);
        return;
      }
      let storage: AppStorage | undefined;
      try {
        storage = storageFactory();
        const source = storage;
        const packs = await Promise.all(pool.selectedPackIds.map((id) => source.get("question_packs", id)));
        if (revision === current) setAvailableFocuses(selectedPrepPlanFocuses(packs));
      } catch {
        if (revision === current) setAvailableFocuses(new Set());
      } finally {
        storage?.close();
      }
    };
    const onStorage = (event: StorageEvent) => {
      if (event.key === questionPackPoolPreferenceStorageKey || event.key === null) void refresh();
    };
    void refresh();
    window.addEventListener("storage", onStorage);
    return () => {
      revision += 1;
      window.removeEventListener("storage", onStorage);
    };
  }, [storageFactory]);

  useEffect(() => {
    mounted.current = true;
    const unsubscribe = subscribeToLocalDataInvalidation(() => { lifecycleRevision.current += 1; });
    return () => {
      mounted.current = false;
      lifecycleRevision.current += 1;
      unsubscribe();
    };
  }, []);

  useEffect(() => {
    let active: AbortController | undefined;
    const load = () => {
      active?.abort();
      const controller = new AbortController();
      active = controller;
      const now = new Date();
      void (async () => {
        let storage: AppStorage | undefined;
        try {
          storage = storageFactory();
          const [profile, progress, attempts] = await Promise.all([
            loadPrepProfile(storage),
            storageFactory === createIndexedDbAppStorage
              ? loadBrowserProgressSummary({ now: now.toISOString(), notebook: "omit" }, controller.signal)
              : loadProgressSummary(storage, { now: now.toISOString() }),
            loadPracticeAttempts(storage)
          ]);
          if (controller.signal.aborted) return;
          reviewedProfile.current = profile;
          const loaded = profile === undefined ? defaultDraft : toDraft(profile);
          setDraft(loaded);
          setSavedDraft(loaded);
          setHasSavedProfile(profile !== undefined);
          setLoadState({ attempts: summarizeOrderedAttempts(attempts), progress, status: "ready", today: localDateKey(now) });
        } catch {
          if (!controller.signal.aborted) setLoadState({ status: "error" });
        } finally {
          storage?.close();
        }
      })();
    };
    const unsubscribe = subscribeToLocalDataInvalidation(() => {
      setLoadState({ status: "loading" });
      load();
    });
    load();

    return () => {
      unsubscribe();
      active?.abort();
    };
  }, [storageFactory]);

  const profile = useMemo(() => toPlanProfile(draft, savedDraft), [draft, savedDraft]);
  const { experienceLevel, interviewDate, weeklySessions } = profile;
  const firmsTooLong = draft.targetFirms.length > maxStoredStringLength || !arePrepProfileFirmsWithinLimit(profile.targetFirms);
  const roadmap = useMemo(
    () =>
      loadState.status === "ready" && availableFocuses !== "loading"
        ? createWeeklyPrepRoadmap({
            attempts: loadState.attempts,
            availableFocuses,
            profile: { experienceLevel, interviewDate, weeklySessions },
            progress: loadState.progress,
            today: loadState.today
          })
        : undefined,
    [loadState, availableFocuses, experienceLevel, interviewDate, weeklySessions]
  );

  async function handleSave(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (saveInFlight.current || firmsTooLong || !event.currentTarget.checkValidity()) return;
    saveInFlight.current = true;
    const revision = lifecycleRevision.current;
    setSaveStatus("saving");

    let storage: AppStorage | undefined;

    try {
      storage = storageFactory();
      const saved = await savePrepProfile(storage, {
        ...profile,
        updatedAt: new Date().toISOString()
      }, reviewedProfile.current);

      if (!mounted.current || revision !== lifecycleRevision.current) return;
      reviewedProfile.current = saved;
      const savedValues = toDraft(saved);
      setDraft(savedValues);
      setSavedDraft(savedValues);
      setHasSavedProfile(true);
      setSaveStatus("saved");
    } catch (error) {
      if (mounted.current && revision === lifecycleRevision.current) setSaveStatus(error instanceof AppStorageConflictError ? "conflict" : "error");
    } finally {
      saveInFlight.current = false;
      if (mounted.current && revision !== lifecycleRevision.current) setSaveStatus("idle");
      storage?.close();
    }
  }

  return (
    <main className="mx-auto flex w-full max-w-6xl flex-1 flex-col gap-8 px-4 py-8 sm:px-6 lg:px-8">
      <PageHeader
        action={{ href: "/case-practice", label: t("Back to Case Practice") }}
        description={t("Set your preparation constraints and use local performance evidence to prioritize the week.")}
        eyebrow={t("Preparation")}
        title={t("Weekly Prep Plan")}
      />

      {loadState.status === "loading" || (loadState.status === "ready" && availableFocuses === "loading") ? (
        <LoadingState
          detail={t("Reading your profile and saved practice history from this browser.")}
          label={t("Building your preparation snapshot...")}
        />
      ) : null}

      {loadState.status === "error" ? (
        <EmptyState
          action={{ href: "/case-practice", label: t("Return to Case Practice") }}
          description={t("Your local preparation profile and practice history could not be read in this browser.")}
          secondaryAction={{ href: "/settings", label: t("Open Settings") }}
          title={t("Preparation data is unavailable.")}
          tone="error"
        />
      ) : null}

      {loadState.status === "ready" && roadmap !== undefined ? (
        <>
          <div className="grid items-start gap-6 lg:grid-cols-[minmax(0,1fr)_20rem]">
            <form
              aria-busy={saveStatus === "saving"}
              className="grid gap-5 border border-ink/15 border-t-2 border-t-coral bg-white p-5 sm:p-6"
              onSubmit={handleSave}
            >
              <fieldset className="grid min-w-0 gap-5" disabled={saveStatus === "saving"}>
              <div className="grid gap-1">
                <h2 className={uiText.sectionTitle}>{t("Preparation profile")}</h2>
                <p className={uiText.body}>{t("The roadmap updates as these inputs change.")}</p>
              </div>

              <div className="grid gap-4 sm:grid-cols-2">
                <label className={cx(uiText.controlLabel, "grid gap-2")}>
                  {t("Experience level")}
                  <select
                    className={uiInputs.base}
                    onChange={(event) => {
                      const experienceLevel = event.currentTarget.value as PrepExperienceLevel;
                      setDraft((current) => ({
                        ...current,
                        experienceLevel
                      }));
                      setSaveStatus("idle");
                    }}
                    value={draft.experienceLevel}
                  >
                    <option value="beginner">{t("Beginner")}</option>
                    <option value="intermediate">{t("Intermediate")}</option>
                    <option value="advanced">{t("Advanced")}</option>
                  </select>
                </label>

                <label className={cx(uiText.controlLabel, "grid gap-2")}>
                  {t("Interview date (optional)")}
                  <input
                    aria-describedby="prep-profile-shared-device-disclosure"
                    className={uiInputs.base}
                    min={loadState.today}
                    onChange={(event) => {
                      const interviewDate = event.currentTarget.value;
                      setDraft((current) => ({ ...current, interviewDate }));
                      setSaveStatus("idle");
                    }}
                    type="date"
                    value={draft.interviewDate}
                  />
                </label>

                <label className={cx(uiText.controlLabel, "grid gap-2 sm:col-span-2")}>
                  {t("Target firms (optional)")}
                  <input
                    aria-describedby={`target-firms-help prep-profile-shared-device-disclosure${firmsTooLong ? " target-firms-error" : ""}`}
                    aria-invalid={firmsTooLong || undefined}
                    className={uiInputs.base}
                    dir="auto"
                    onChange={(event) => {
                      const targetFirms = event.currentTarget.value;
                      setDraft((current) => ({ ...current, targetFirms }));
                      setSaveStatus("idle");
                    }}
                    placeholder={t("Firm A, Firm B")}
                    type="text"
                    value={draft.targetFirms}
                  />
                  {firmsTooLong ? <span id="target-firms-error" role="alert">{t(prepProfileFirmsLimitMessage)}</span> : null}
                  <span className={uiText.dense} id="target-firms-help">
                      {t("Separate firm names with commas. These are reference notes and do not change your practice priorities.")}
                  </span>
                </label>

                <label className={cx(uiText.controlLabel, "grid gap-2")}>
                  {t("Practice sessions per week")}
                  <input
                    className={uiInputs.base}
                    max={maximumWeeklySessions}
                    min={minimumWeeklySessions}
                    onChange={(event) => {
                      const value = event.currentTarget.valueAsNumber;
                      setDraft((current) => ({
                        ...current,
                        weeklySessions: Number.isNaN(value) ? "" : value
                      }));
                      setSaveStatus("idle");
                    }}
                    required
                    type="number"
                    value={draft.weeklySessions}
                  />
                </label>
              </div>

              <div
                className="grid min-w-0 grid-cols-[minmax(0,1fr)] gap-2 border-s-2 border-coral bg-coral/10 px-3 py-3 [overflow-wrap:anywhere]"
                id="prep-profile-shared-device-disclosure"
              >
                <p className={uiText.dense}>
                  {t("Saved preparation profile data is browser-local, unencrypted, and visible to anyone with access to this browser profile.")}
                </p>
                <Link className="w-fit max-w-full break-words text-sm font-semibold text-teal underline" href="/settings">
                  {t("Manage backups and clear saved data in Settings")}
                </Link>
              </div>

              <div className="flex flex-wrap items-center gap-3">
                <button className={buttonClass("primary")} disabled={saveStatus === "saving" || firmsTooLong} type="submit">
                  {saveStatus === "saving" ? t("Saving...") : hasSavedProfile ? t("Update Profile") : t("Save Profile")}
                </button>
                <p className={uiText.dense}>{t("Saved only in this browser.")}</p>
              </div>
              </fieldset>

              {saveStatus === "saved" ? (
                <LocalSaveNotice detail={t("Your preparation profile and weekly target are saved.")} />
              ) : null}
              {saveStatus === "conflict" ? (
                <LocalSaveNotice label={t("Save failed")} tone="error" detail={t("Your preparation profile changed in another tab. Reload before editing the saved profile.")} />
              ) : null}
              {saveStatus === "error" ? (
                <LocalSaveNotice
                  detail={t("Your profile could not be saved. Your current plan preview is still available.")}
                  label={t("Save failed")}
                  tone="error"
                />
              ) : null}
            </form>

            <PlanSnapshot
              attempts={loadState.attempts.count}
              firms={profile.targetFirms}
              progress={loadState.progress}
              roadmap={roadmap}
            />
          </div>

          <WeeklyRoadmap roadmap={roadmap} />
        </>
      ) : null}
    </main>
  );
}

function PlanSnapshot({
  attempts,
  firms,
  progress,
  roadmap
}: {
  attempts: number;
  firms: readonly string[];
  progress: ProgressSummary;
  roadmap: WeeklyPrepRoadmap;
}) {
  const { formatNumber, t } = useI18n();
  return (
    <aside className="grid gap-4 border border-ink/15 border-t-2 border-t-teal bg-white p-5 sm:p-6">
      <div className="grid gap-1">
        <p className={cx(uiText.eyebrow, "text-teal")}>{t("Plan basis")}</p>
        <h2 className={uiText.sectionTitle}>{t("Current snapshot")}</h2>
      </div>
      <dl className="grid gap-3">
        <SnapshotItem label={t("Weekly sessions")} value={formatNumber(roadmap.totalSessions)} />
        <SnapshotItem label={t("Interview timing")} value={formatInterviewTiming(roadmap.daysUntilInterview, formatNumber, t)} />
        <SnapshotItem label={t("Math questions")} value={formatNumber(progress.dashboard.totalQuestionsAnswered)} />
        <SnapshotItem label={t("Case attempts")} value={formatNumber(attempts)} />
        <SnapshotItem label={t("Target firms")} value={firms.length === 0 ? t("Not specified") : firms.join(", ")} />
      </dl>
    </aside>
  );
}

function SnapshotItem({ label, value }: { label: string; value: string }) {
  return (
    <div className="min-w-0 border-b border-teal/10 pb-3 last:border-0 last:pb-0">
      <dt className={uiText.dense}>{label}</dt>
      <dd className="mt-1 break-words text-sm font-semibold text-ink" dir="auto">{value}</dd>
    </div>
  );
}

function WeeklyRoadmap({ roadmap }: { roadmap: WeeklyPrepRoadmap }) {
  const { formatNumber, t } = useI18n();
  if (roadmap.items.length === 0) {
    return (
      <EmptyState
        action={{ href: "/settings#question-pool-settings", label: t("Question Pool Settings") }}
        description={t("Select installed packs or include built-in content to build your weekly plan.")}
        title={t("No practice is available in the current question pool.")}
      />
    );
  }
  return (
    <section aria-labelledby="weekly-roadmap-heading" className="grid gap-5">
      <div className="grid gap-2 sm:flex sm:items-end sm:justify-between">
        <div>
          <p className={cx(uiText.eyebrow, "text-coral")}>{t("Prioritized roadmap")}</p>
          <h2 className="mt-1 text-2xl font-semibold text-ink" id="weekly-roadmap-heading">
            {t("This week")}
          </h2>
        </div>
        <p className={uiText.bodyStrong}>
          {t("{sessions} {sessionLabel} across {focuses} {focusLabel}", {
            sessions: formatNumber(roadmap.totalSessions),
            sessionLabel: t(roadmap.totalSessions === 1 ? "session" : "sessions"),
            focuses: formatNumber(roadmap.items.length),
            focusLabel: t(roadmap.items.length === 1 ? "focus" : "focuses")
          })}
        </p>
      </div>

      <ol className="grid gap-4 md:grid-cols-2">
        {roadmap.items.map((item, index) => (
          <li
            className="group flex h-full flex-col gap-3 border border-ink/15 border-t-2 border-t-teal bg-white p-5 transition-colors hover:bg-mint/20 focus-within:border-teal sm:p-6"
            key={item.id}
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className={badgeClass(index === 0 ? "success" : "neutral")}>
                {t("Priority {number}", { number: formatNumber(index + 1) })}
              </span>
              <span className={uiText.dense}>
                {t("{count} {label}", {
                  count: formatNumber(item.sessions),
                  label: t(item.sessions === 1 ? "session" : "sessions")
                })}
              </span>
            </div>
            <h3 className={uiText.sectionTitle}>{t(item.title)}</h3>
            <p className={uiText.bodyStrong}>{t(item.reason)}</p>
            <p className={uiText.body}>{t(item.description)}</p>
            <Link className={buttonClass("secondary", "mt-auto gap-3")} href={item.href}>
              <span>{t("Open {title}", { title: t(item.title) })}</span>
              <span aria-hidden="true" className="rtl:rotate-180">
                <ArrowIcon />
              </span>
            </Link>
          </li>
        ))}
      </ol>

      <details className="border-y border-ink/20 py-4">
        <summary className="cursor-pointer text-sm font-semibold text-ink transition-colors hover:text-teal focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-teal">{t("Browse all ranked practice areas")}</summary>
        <ol className="mt-4 grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
          {roadmap.priorities.map((item, index) => (
            <li key={item.id}>
              <Link
                className="flex min-h-11 items-center justify-between gap-3 border border-ink/15 bg-white px-3 py-2 text-sm font-semibold text-ink transition-colors hover:border-teal hover:bg-mint/30 hover:text-teal focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-teal"
                href={item.href}
              >
                <span className="min-w-0 break-words">{t(item.title)}</span>
                <span aria-label={t("Priority {number}", { number: formatNumber(index + 1) })} className="shrink-0 text-xs text-ink/65">
                  {formatNumber(index + 1)}
                </span>
              </Link>
            </li>
          ))}
        </ol>
      </details>
    </section>
  );
}

function toDraft(profile: PrepProfileRecord): ProfileDraft {
  return {
    experienceLevel: profile.experienceLevel,
    interviewDate: profile.interviewDate ?? "",
    targetFirms: profile.targetFirms.join(", "),
    weeklySessions: profile.weeklySessions
  };
}

function toPlanProfile(draft: ProfileDraft, savedDraft: ProfileDraft): PrepPlanProfile {
  return {
    experienceLevel: draft.experienceLevel,
    interviewDate: draft.interviewDate || undefined,
    targetFirms: normalizeFirms(draft.targetFirms),
    weeklySessions: draft.weeklySessions === "" ? savedDraft.weeklySessions || minimumWeeklySessions : draft.weeklySessions
  };
}

function normalizeFirms(value: string): string[] {
  const firms = new Map<string, string>();

  for (const firm of value.split(",").map((item) => item.trim()).filter(Boolean)) {
    firms.set(firm.toLocaleLowerCase(), firm);
  }

  return [...firms.values()];
}

function localDateKey(date: Date): string {
  return [
    date.getFullYear(),
    String(date.getMonth() + 1).padStart(2, "0"),
    String(date.getDate()).padStart(2, "0")
  ].join("-");
}

function formatInterviewTiming(
  days: number | undefined,
  formatNumber: ReturnType<typeof useI18n>["formatNumber"],
  t: ReturnType<typeof useI18n>["t"]
): string {
  if (days === undefined) {
    return t("Not scheduled");
  }
  if (days < 0) {
    return t("Date passed; update profile");
  }
  if (days === 0) {
    return t("Today");
  }

  return t("{count} {label}", { count: formatNumber(days), label: t(days === 1 ? "day" : "days") });
}
