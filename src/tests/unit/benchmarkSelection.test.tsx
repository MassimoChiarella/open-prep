import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { benchmarkTests } from "@/data/questionBank/benchmarkTests";
import { BenchmarkSelectionView } from "@/features/benchmarks/BenchmarkSelectionView";
import {
  buildBenchmarkSelectionHref,
  buildBenchmarkSessionHref
} from "@/features/benchmarks/benchmarkSession";
import { renderWithStoredLocale, resetI18nTestState } from "@/tests/renderWithStoredLocale";
import * as indexedDbAppStorage from "@/lib/storage/indexedDbAppStorage";
import { MemoryAppStorage } from "@/tests/unit/memoryAppStorage";

afterEach(() => { resetI18nTestState(); vi.restoreAllMocks(); });

describe("BenchmarkSelectionView", () => {
  it("preserves a repeat's timing selection when launching or changing the benchmark", () => {
    render(<BenchmarkSelectionView benchmarks={benchmarkTests} initialTimingAccommodation="time_and_a_half" />);
    expect(screen.getByRole("link", { name: "Begin Benchmark" })).toHaveAttribute(
      "href", "/benchmark/session?benchmark=beginner&timingAccommodation=time_and_a_half"
    );
    expect(screen.getByRole("link", { name: "Select Expert Benchmark" })).toHaveAttribute(
      "href", "/benchmark?benchmark=expert-pressure&timingAccommodation=time_and_a_half"
    );
  });

  it("localizes the benchmark decision surface", async () => {
    const locale = renderWithStoredLocale(<BenchmarkSelectionView benchmarks={benchmarkTests} />, "es");

    expect(screen.getByRole("heading", { name: "Benchmark your performance" })).toBeInTheDocument();
    await locale.initialize();

    expect(screen.getByRole("heading", { name: "Evalúa tu rendimiento" })).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: "Elige una prueba" })).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Iniciar prueba" })).toBeInTheDocument();
  });

  it("presents every benchmark as a complete decision option", async () => {
    render(<BenchmarkSelectionView benchmarks={benchmarkTests} />);

    expect(
      screen.getByRole("heading", { name: "Benchmark your performance" }),
    ).toBeInTheDocument();
    expect(screen.getByTestId("benchmark-card-beginner")).toHaveClass("border-teal");
    expect(
      within(screen.getByTestId("benchmark-card-beginner")).getByText("Difficulty").closest("dl")
    ).toHaveClass("grid-cols-1", "min-[360px]:grid-cols-2", "xl:row-span-2", "xl:grid-rows-subgrid");

    for (const benchmark of benchmarkTests) {
      const card = screen.getByTestId(`benchmark-card-${benchmark.id}`);

      expect(card).toHaveClass("xl:row-span-4", "xl:grid-rows-subgrid");
      expect(within(card).getByRole("heading", { name: benchmark.title })).toBeInTheDocument();
      expect(within(card).getByText("Difficulty")).toBeInTheDocument();
      expect(within(card).getByText("Time")).toBeInTheDocument();
      expect(within(card).getByText("Pace")).toBeInTheDocument();
      expect(within(card).getByText("Focus")).toBeInTheDocument();
      expect(within(card).getByText("Focus").closest("div")).toHaveClass("min-w-0");

      const link = within(card).getByRole("link");
      expect(link).toHaveAttribute("href", buildBenchmarkSelectionHref(benchmark.id));
    }

    expect(screen.queryByTestId("benchmark-comparison")).not.toBeInTheDocument();
    expect(screen.queryByTestId("benchmark-details")).not.toBeInTheDocument();

    const confirmation = screen.getByTestId("benchmark-confirmation");
    expect(confirmation).toHaveClass("border", "p-5", "sm:p-6", "gap-6");
    expect(within(confirmation).getByRole("heading", { name: "Ready to begin?" })).toBeInTheDocument();
    expect(within(confirmation).getByText(/Beginner Benchmark/)).toBeInTheDocument();
    expect(within(confirmation).getByRole("link", { name: "Begin Benchmark" })).toHaveAttribute(
      "href",
      buildBenchmarkSessionHref("beginner"),
    );

    const historyDisclosure = screen.getByTestId("benchmark-history-disclosure");
    expect(historyDisclosure).not.toHaveAttribute("open");
    expect(within(historyDisclosure).getByText("Saved benchmark history")).toBeInTheDocument();

    expect(screen.queryByTestId("benchmark-history")).not.toBeInTheDocument();
  });

  it("shows one concise start confirmation for the selected benchmark", async () => {
    render(<BenchmarkSelectionView benchmarks={benchmarkTests} selectedBenchmarkId="expert-pressure" />);

    const selectedCard = screen.getByTestId("benchmark-card-expert-pressure");
    expect(selectedCard).toHaveClass("border-teal");
    expect(
      within(selectedCard).getByRole("link", { name: "Expert Benchmark selected" }),
    ).toHaveAttribute("aria-current", "true");
    expect(within(selectedCard).getByText("Expert")).toBeInTheDocument();
    expect(within(selectedCard).getByText("10 min")).toBeInTheDocument();
    expect(within(selectedCard).getByText("30 sec/question")).toBeInTheDocument();
    expect(within(selectedCard).getByText("Business Math")).toBeInTheDocument();

    const confirmation = screen.getByTestId("benchmark-confirmation");
    expect(confirmation).toHaveTextContent("Expert Benchmark");
    expect(confirmation).toHaveTextContent("locked 10 min run with 20 questions");
    expect(confirmation).toHaveTextContent("Hints stay off");
    expect(within(confirmation).getByRole("link", { name: "Begin Benchmark" })).toHaveAttribute(
      "href",
      buildBenchmarkSessionHref("expert-pressure"),
    );

    expect(screen.queryByTestId("benchmark-history")).not.toBeInTheDocument();
  });

  it("keeps legacy confirmation links and question-pack routing deterministic", async () => {
    render(
      <BenchmarkSelectionView
        benchmarks={benchmarkTests}
        confirmBenchmarkId="expert-pressure"
        questionPackId="pack-one"
        selectedBenchmarkId="expert-pressure"
      />,
    );

    expect(screen.getAllByTestId("benchmark-confirmation")).toHaveLength(1);
    expect(screen.getByRole("link", { name: "Begin Benchmark" })).toHaveAttribute(
      "href",
      buildBenchmarkSessionHref("expert-pressure", "pack-one"),
    );
    expect(buildBenchmarkSelectionHref("expert-pressure", "pack-one")).toBe(
      "/benchmark?benchmark=expert-pressure&pack=pack-one",
    );
    expect(screen.queryByTestId("benchmark-history")).not.toBeInTheDocument();
  });

  it("loads history on first open and retains that view after collapsing it", async () => {
    const storage = new MemoryAppStorage();
    const createStorage = vi.spyOn(indexedDbAppStorage, "createIndexedDbAppStorage").mockReturnValue(storage);
    const readPage = vi.spyOn(storage, "getPage");
    render(<BenchmarkSelectionView benchmarks={benchmarkTests} />);
    expect(createStorage).not.toHaveBeenCalled();
    expect(screen.queryByTestId("benchmark-history")).not.toBeInTheDocument();

    const disclosure = screen.getByTestId("benchmark-history-disclosure");
    fireEvent.click(within(disclosure).getByText("Saved benchmark history"));
    await screen.findByTestId("benchmark-history");
    await waitFor(() => expect(screen.queryByTestId("benchmark-history-loading")).not.toBeInTheDocument());
    const history = screen.getByTestId("benchmark-history");
    expect(createStorage).toHaveBeenCalledTimes(1);
    expect(readPage).toHaveBeenCalledTimes(1);

    fireEvent.click(within(disclosure).getByText("Saved benchmark history"));
    expect(disclosure).not.toHaveAttribute("open");
    expect(screen.getByTestId("benchmark-history")).toBe(history);
    fireEvent.click(within(disclosure).getByText("Saved benchmark history"));
    expect(screen.getByTestId("benchmark-history")).toBe(history);
    expect(createStorage).toHaveBeenCalledTimes(1);
    expect(readPage).toHaveBeenCalledTimes(1);
  });
});
