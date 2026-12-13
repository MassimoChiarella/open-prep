"use client";

import { useEffect, useId, useState } from "react";

import { uiInputs } from "@/components/uiStyles";
import { useI18n } from "@/features/i18n/I18nProvider";
import {
  applyThemePreference,
  isThemePreference,
  readStoredThemePreference,
  saveThemePreference,
  themePreferenceStorageKey,
  type ThemePreference
} from "@/features/theme/theme";

export function ThemePreferenceSelect() {
  const { t } = useI18n();
  const selectId = useId();
  const [preference, setPreference] = useState<ThemePreference>("system");
  const [saveFailed, setSaveFailed] = useState(false);

  useEffect(() => {
    function restoreTheme() {
      const storedPreference = readStoredThemePreference();
      setPreference(storedPreference);
      applyThemePreference(storedPreference);
      setSaveFailed(false);
    }
    function onStorage(event: StorageEvent) {
      if (event.key === null || event.key === themePreferenceStorageKey) restoreTheme();
    }

    const timeoutId = window.setTimeout(restoreTheme);
    window.addEventListener("storage", onStorage);
    return () => {
      window.clearTimeout(timeoutId);
      window.removeEventListener("storage", onStorage);
    };
  }, []);

  return (
    <div className="grid max-w-sm gap-2 text-sm font-medium text-ink/80">
      <label htmlFor={selectId}>{t("Theme")}</label>
      <select
        id={selectId}
        className={uiInputs.compact}
        onChange={(event) => {
          const nextPreference = event.currentTarget.value;

          if (!isThemePreference(nextPreference)) return;

          setPreference(nextPreference);
          setSaveFailed(!saveThemePreference(nextPreference));
        }}
        value={preference}
      >
        <option value="system">{t("System")}</option>
        <option value="light">{t("Light")}</option>
        <option value="dark">{t("Dark")}</option>
      </select>
      {saveFailed ? (
        <div role="alert">
          <p>{t("Theme applied temporarily. Allow site storage, then retry to save it.")}</p>
          <button className="min-h-11 font-semibold underline" type="button" onClick={() => setSaveFailed(!saveThemePreference(preference))}>
            {t("Retry")}
          </button>
        </div>
      ) : null}
    </div>
  );
}
