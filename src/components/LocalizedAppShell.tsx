"use client";

import { usePathname } from "next/navigation";
import { type ReactNode, useEffect, useState } from "react";
import { flushSync } from "react-dom";

import { useHistoryNavigationGuard } from "@/components/useUnsavedChangesGuard";
import { AppNav } from "@/components/AppNav";
import { LocalSaveNotice } from "@/components/LocalSaveNotice";
import { I18nProvider, LanguageSelect, useI18n } from "@/features/i18n/I18nProvider";
import { OfflineStatusIndicator } from "@/features/offline/OfflineStatusIndicator";
import { subscribeToLocalDataInvalidation, type LocalDataWarning } from "@/features/settings/localDataInvalidation";
import { localDataInvalidationKinds, localPreferenceKeys, preferenceLabelByStorageKey } from "@/features/settings/localDataInventory";

export function LocalizedAppShell({ children }: { children: ReactNode }) {
  return (
    <I18nProvider>
      <AppChrome>{children}</AppChrome>
    </I18nProvider>
  );
}

function AppChrome({ children }: { children: ReactNode }) {
  const { t } = useI18n();
  const pathname = usePathname();
  const [invalidated, setInvalidated] = useState(false);
  useHistoryNavigationGuard();

  useEffect(() => subscribeToLocalDataInvalidation((_, warning) => {
    // Remove private text and its unload guard even if navigation stalls or fails.
    flushSync(() => setInvalidated(true));
    returnToNeutralRoute(window.location, warning);
  }), []);

  if (invalidated) {
    return <main className="p-6"><button type="button" onClick={() => returnToNeutralRoute(window.location)}>{t("Reload page")}</button></main>;
  }

  return (
    <div className="flex min-h-[100dvh] flex-col">
      <a
        className="sr-only z-50 bg-ink px-4 py-2 text-sm font-semibold text-white focus:not-sr-only focus:absolute focus:start-4 focus:top-4"
        href="#main-content"
      >
        {t("Skip to main content")}
      </a>
      <header className="border-b border-ink/15 border-t-2 border-t-coral bg-white/95">
        <div className="mx-auto flex w-full max-w-6xl flex-col px-4 sm:px-6 lg:px-8">
          <div className="grid gap-2 py-1 sm:flex sm:flex-wrap sm:items-center sm:justify-between sm:gap-6 sm:py-4">
            <div className="min-w-0">
              <p className="hidden text-[0.6875rem] font-semibold uppercase tracking-[0.14em] text-coral sm:block">
                {t("Consulting interview preparation")}
              </p>
              <p className="text-lg font-semibold leading-6 tracking-tight text-ink sm:mt-0.5 sm:text-xl sm:leading-7">
                OpenPrep
              </p>
            </div>
            <div className="flex min-w-0 flex-wrap items-center justify-between gap-2 sm:ml-auto sm:justify-end">
              <LanguageSelect />
              <OfflineStatusIndicator />
            </div>
          </div>
          <AppNav />
        </div>
      </header>
      <div id="main-content" tabIndex={-1}>
        {pathname === "/" ? <LocalDataWarningNotice /> : null}
        {children}
      </div>
    </div>
  );
}

export function returnToNeutralRoute(location: Pick<Location, "replace">, warning?: LocalDataWarning): void {
  // A fragment survives a reload even when browser storage is blocked. Never include preference values.
  if (!warning) return location.replace("/");
  const fragment = new URLSearchParams({ "local-data": warning.kind });
  if (warning.tabsUnavailable) fragment.set("tabs", "unavailable");
  for (const key of localPreferenceKeys) {
    if (warning.failedPreferenceKeys.includes(key)) fragment.append("failed", key);
  }
  location.replace("/#" + fragment.toString());
}

function LocalDataWarningNotice() {
  const { t } = useI18n();
  const [warning, setWarning] = useState<LocalDataWarning>();
  useEffect(() => {
    const fragment = new URLSearchParams(window.location.hash.slice(1));
    const kind = localDataInvalidationKinds.find((item) => item === fragment.get("local-data"));
    if (kind === undefined) return;
    const failedPreferenceKeys = localPreferenceKeys.filter((key) => fragment.getAll("failed").includes(key));
    const tabsUnavailable = fragment.get("tabs") === "unavailable";
    if (!tabsUnavailable && failedPreferenceKeys.length === 0) return;
    window.history.replaceState(window.history.state, "", "/");
    queueMicrotask(() => setWarning({ kind, failedPreferenceKeys, tabsUnavailable }));
  }, []);

  if (!warning) return null;
  const keys = warning.failedPreferenceKeys.map((key) => t(preferenceLabelByStorageKey[key])).join(", ");
  const preferences = keys === "" ? "" : warning.kind === "all_data_cleared"
    ? t("Saved records were cleared, but these preferences could not be removed: {keys}.", { keys })
    : t("Progress restored, but these preferences could not be saved: {keys}.", { keys });
  const tabs = !warning.tabsUnavailable ? "" : warning.kind === "all_data_cleared"
    ? t("Saved app data was cleared, but other open tabs could not be notified. Close or reload them before continuing.")
    : warning.kind === "personal_data_cleared"
      ? t("Personal data was cleared here, but other open tabs could not be notified. Close or reload them before continuing.")
      : t("Other open tabs could not be notified. Close or reload them before continuing.");
  return (
    <div className="mx-auto max-w-6xl px-4 pt-6 sm:px-6 lg:px-8">
      <LocalSaveNotice label={t("Save status")} tone="error" detail={[preferences, tabs].filter(Boolean).join(" ")} />
    </div>
  );
}
