import { localDateKey } from "@/features/progress/localCalendar";
import type { MistakeNotebookRecord } from "@/lib/storage/appStorageTypes";
import { compareAbsoluteTimestamps } from "@/lib/storage/storedTimestamps";

export type NotebookFilters = Partial<Record<"category" | "tag" | "errorType" | "missedDate", string>>;
export const notebookPageSize = 6;

export function matchesNotebookFilters(record: MistakeNotebookRecord, filters: NotebookFilters, timeZone?: string) {
  return (!filters.category || record.category === filters.category) &&
    (!filters.tag || record.tags.some((tag) => tag === filters.tag)) &&
    (!filters.errorType || record.errorTypes.some((error) => error === filters.errorType)) &&
    (!filters.missedDate || localDateKey(record.missedAt, timeZone) === filters.missedDate);
}

export function sortMistakes(first: MistakeNotebookRecord, second: MistakeNotebookRecord): number {
  if (first.status !== second.status) return first.status === "unresolved" ? -1 : 1;
  return compareAbsoluteTimestamps(second.missedAt, first.missedAt) || first.id.localeCompare(second.id);
}

export type NotebookPage = ReturnType<typeof createNotebookPage>;

export function createNotebookPage(
  mistakes: readonly MistakeNotebookRecord[], filters: NotebookFilters = {}, offset = 0
) {
  // Callers supply the same newest-first ordering for the initial snapshot and later pages.
  const matches = mistakes.filter((item) => matchesNotebookFilters(item, filters));
  const start = Math.min(offset, Math.max(0, Math.floor((matches.length - 1) / notebookPageSize) * notebookPageSize));
  const unresolved = (item: MistakeNotebookRecord) => item.status === "unresolved";
  return {
    total: mistakes.length,
    unresolved: mistakes.filter(unresolved).length,
    matched: matches.length,
    retryable: matches.filter(unresolved).length,
    categories: [...new Set(mistakes.map((item) => item.category))].sort(),
    tags: [...new Set(mistakes.flatMap((item) => item.tags))].sort(),
    errors: [...new Set(mistakes.flatMap((item) => item.errorTypes))].sort(),
    offset: start,
    rows: matches.slice(start, start + notebookPageSize).map(({ id, prompt, status, category, tags, errorTypes, missedAt, rawInput }) =>
      ({ id, prompt, status, category, tags, errorTypes, missedAt, rawInput }))
  };
}
