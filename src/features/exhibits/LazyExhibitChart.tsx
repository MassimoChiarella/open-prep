"use client";

import { useEffect, useState } from "react";
import { LoadingState } from "@/components/LoadingState";
import { ExhibitTableRenderer } from "@/features/exhibits/ExhibitTableRenderer";
import type { ExhibitDataset } from "@/features/exhibits/exhibitTypes";
import { useI18n } from "@/features/i18n/I18nProvider";

type ChartRenderer = typeof import("@/features/exhibits/ExhibitChartRenderer").ExhibitChartRenderer;

let loadedChart: ChartRenderer | undefined;
let chartRequest: Promise<ChartRenderer> | undefined;

export function prepareExhibitChart(): Promise<ChartRenderer> {
  chartRequest ??= import("@/features/exhibits/ExhibitChartRenderer").then(
    ({ ExhibitChartRenderer }) => {
      loadedChart = ExhibitChartRenderer;
      return ExhibitChartRenderer;
    },
    (error: unknown) => {
      chartRequest = undefined;
      throw error;
    }
  );
  return chartRequest;
}

export function LazyExhibitChart({ dataset }: { dataset: ExhibitDataset }) {
  const { t } = useI18n();
  const [Chart, setChart] = useState(() => loadedChart);
  const [failed, setFailed] = useState(false);
  const [retryCount, setRetryCount] = useState(0);

  useEffect(() => {
    if (Chart !== undefined) return;

    let active = true;
    void prepareExhibitChart().then(
      (renderer) => { if (active) setChart(() => renderer); },
      () => { if (active) setFailed(true); }
    );

    return () => { active = false; };
  }, [Chart, retryCount]);

  if (Chart !== undefined) return <Chart dataset={dataset} />;
  if (!failed && retryCount === 0) return <LoadingState label="Loading exhibit practice..." />;

  return (
    <div className="grid gap-2">
      {failed ? (
        <div className="flex flex-wrap items-center justify-between gap-2">
          <p className="text-sm text-ink" role="status">{t("The chart could not load. You can use the table below.")}</p>
          <button
            className="inline-flex min-h-11 items-center rounded-md border border-ink/20 px-4 text-sm font-semibold text-ink hover:bg-paper"
            onClick={() => { setFailed(false); setRetryCount((count) => count + 1); }}
            type="button"
          >
            {t("Retry")}
          </button>
        </div>
      ) : <p className="text-sm text-ink" role="status">{t("Loading exhibit practice...")}</p>}
      <ExhibitTableRenderer dataset={dataset} />
    </div>
  );
}
