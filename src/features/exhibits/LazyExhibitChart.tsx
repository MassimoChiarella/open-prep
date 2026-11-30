"use client";

import { lazy, Suspense } from "react";
import { LoadingState } from "@/components/LoadingState";
import type { ExhibitDataset } from "@/features/exhibits/exhibitTypes";

const Chart = lazy(async () => ({
  default: (await import("@/features/exhibits/ExhibitChartRenderer")).ExhibitChartRenderer
}));

export function LazyExhibitChart({ dataset }: { dataset: ExhibitDataset }) {
  return (
    <Suspense fallback={<LoadingState label="Loading exhibit practice..." />}>
      <Chart dataset={dataset} />
    </Suspense>
  );
}
