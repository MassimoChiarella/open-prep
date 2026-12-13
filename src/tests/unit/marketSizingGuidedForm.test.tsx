import { act, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { marketSizingTemplates } from "@/data/marketSizing/marketSizingTemplates";
import { LanguageSelect } from "@/features/i18n/I18nProvider";
import { MarketSizingGuidedForm } from "@/features/market-sizing/MarketSizingGuidedForm";
import type { MarketSizingTemplate } from "@/features/market-sizing/marketSizingTypes";
import { MemoryAppStorage } from "@/tests/unit/memoryAppStorage";
import { renderWithI18n, resetI18nTestState } from "@/tests/renderWithStoredLocale";

afterEach(() => {
  vi.restoreAllMocks();
  resetI18nTestState();
});

describe("MarketSizingGuidedForm", () => {
  it("adds explicit units without inferring them and prevents duplicate scoring of the same estimate", async () => {
    const storage = new MemoryAppStorage();
    render(<MarketSizingGuidedForm storageFactory={() => storage} templates={marketSizingTemplates} />);
    completeCoffeeAssumptions();
    const percent = screen.getByLabelText("Percent who buy prepared coffee");
    fireEvent.change(percent, { target: { value: "60" } });
    const range = screen.getByTestId("market-sizing-range-coffee_drinker_rate");
    expect(range).toHaveTextContent("Entered: 6,000%");
    fireEvent.click(screen.getByRole("button", { name: "Add %" }));
    expect(percent).toHaveFocus();
    expect(percent).toHaveValue("60%");
    expect(range).toHaveTextContent("Entered: 60%");
    expect(screen.queryByRole("button", { name: "Add %" })).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "Continue to Calculation" }));
    fireEvent.click(screen.getByRole("button", { name: "Continue to Final Answer" }));
    const answer = screen.getByLabelText("Final answer (Currency)");
    fireEvent.change(answer, { target: { value: "2628000000" } });
    expect(screen.getByText(/No unit/)).toHaveTextContent("2,628,000,000");
    fireEvent.click(screen.getByRole("button", { name: "Add $" }));
    expect(answer).toHaveFocus();
    expect(answer).toHaveValue("$2628000000");
    expect(screen.getByText("Entered:")).toHaveTextContent("$2,628,000,000");
    fireEvent.click(screen.getByRole("button", { name: "Submit Answer" }));
    fireEvent.change(screen.getByLabelText("Interpretation"), { target: { value: "plausible" } });
    const score = screen.getByRole("button", { name: "Score Draft" });
    const writes = vi.spyOn(storage, "put");
    fireEvent.click(score);
    await screen.findByText("Score 100/100 saved on this device.");
    expect(score).toHaveAttribute("aria-disabled", "true");
    fireEvent.click(score);
    fireEvent.submit(score.closest("form")!);
    expect(writes).toHaveBeenCalledOnce();
    expect(storage.peekAll("market_sizing_attempts")).toEqual([
      expect.objectContaining({ finalAnswer: "$2628000000", score: 100 })
    ]);
  });

  it("shows the entered precision near a range boundary and the applicable rounding before submission", () => {
    render(<MarketSizingGuidedForm templates={marketSizingTemplates} />);
    completeCoffeeAssumptions();
    fireEvent.change(screen.getByLabelText("Percent who buy prepared coffee"), { target: { value: "34.99%" } });
    const range = screen.getByTestId("market-sizing-range-coffee_drinker_rate");
    expect(range).toHaveTextContent("Entered: 34.99%");
    expect(range).toHaveTextContent("Outside range.");
    fireEvent.click(screen.getByRole("button", { name: "Continue to Calculation" }));
    fireEvent.click(screen.getByRole("button", { name: "Continue to Final Answer" }));
    expect(screen.getByLabelText("Final answer (Currency)")).toHaveAccessibleDescription(/Rounding: Nearest 1M/);
  });

  it("preserves all review work when discarding a draft is cancelled, then permits a confirmed switch", () => {
    const confirm = vi.spyOn(window, "confirm").mockReturnValue(false);
    render(<MarketSizingGuidedForm templates={marketSizingTemplates} />);
    prepareCoffeeEstimate();
    fireEvent.change(screen.getByLabelText("Notes"), { target: { value: "Check again" } });
    const prompt = screen.getByLabelText("Prompt");
    const changePrompt = () => fireEvent.change(prompt, { target: { value: marketSizingTemplates[1].id } });
    changePrompt();
    fireEvent.click(screen.getByRole("button", { name: "Reset" }));
    expect(confirm).toHaveBeenCalledTimes(2);
    expect(prompt).toHaveValue(marketSizingTemplates[0].id);
    expect(screen.getByLabelText("Notes")).toHaveValue("Check again");
    expect(screen.getByLabelText("Interpretation")).toHaveValue("plausible");
    confirm.mockReturnValue(true);
    changePrompt();
    expect(prompt).toHaveValue(marketSizingTemplates[1].id);
    expect(screen.queryByLabelText("Notes")).not.toBeInTheDocument();
  });

  it("allows overlong notes to be corrected before attempting a write", async () => {
    const storage = new MemoryAppStorage();
    render(<MarketSizingGuidedForm storageFactory={() => storage} templates={marketSizingTemplates} />);
    prepareCoffeeEstimate();
    const note = screen.getByLabelText("Notes");
    const score = screen.getByRole("button", { name: "Score Draft" });
    fireEvent.change(note, { target: { value: "a".repeat(100001) } });
    expect(note).toHaveAttribute("aria-invalid", "true");
    expect(note).toHaveAccessibleDescription(/100,000 characters/);
    expect(score).toBeDisabled();
    fireEvent.submit(score.closest("form")!);
    expect(storage.peekAll("market_sizing_attempts")).toHaveLength(0);
    fireEvent.change(note, { target: { value: "a".repeat(100000) } });
    fireEvent.click(score);
    await screen.findByText("Score 100/100 saved on this device.");
    expect(storage.peekAll("market_sizing_attempts")[0].note).toHaveLength(100000);
  });

  it("retries the same completed estimate after an uncertain save", async () => {
    const storage = new MemoryAppStorage();
    const confirm = vi.spyOn(window, "confirm").mockReturnValue(false);
    const unload = () => window.dispatchEvent(new Event("beforeunload", { cancelable: true }));
    const originalPut = storage.put.bind(storage);
    const writes = vi.spyOn(storage, "put").mockImplementationOnce(async (store, record) => {
      await originalPut(store, record);
      throw new Error("Response lost after commit");
    });
    render(<MarketSizingGuidedForm storageFactory={() => storage} templates={marketSizingTemplates} />);
    expect(unload()).toBe(true);
    prepareCoffeeEstimate();
    expect(unload()).toBe(false);
    const settings = screen.getByRole("link", { name: /Manage backups/ });
    expect(fireEvent.click(settings)).toBe(false);
    fireEvent.click(screen.getByRole("button", { name: "Score Draft" }));
    const retry = await screen.findByRole("button", { name: "Retry Save" });
    expect(fireEvent.click(settings)).toBe(false);
    expect(confirm).toHaveBeenCalledTimes(2);
    expect(unload()).toBe(false);
    const original = structuredClone(storage.peekAll("market_sizing_attempts"));
    fireEvent.click(retry);
    expect(screen.queryByText("Could not save this market sizing attempt on this device.")).not.toBeInTheDocument();
    await screen.findByText("Score 100/100 saved on this device.");
    expect(unload()).toBe(true);
    fireEvent.change(screen.getByLabelText("Notes"), { target: { value: "New note" } });
    expect(unload()).toBe(false);
    expect(screen.queryByText("Score 100/100 saved on this device.")).not.toBeInTheDocument();
    expect(writes.mock.calls[1]).toEqual(writes.mock.calls[0]);
    expect(storage.peekAll("market_sizing_attempts")).toEqual(original);
  });

  it("retries the original score after a locale change makes the current number format invalid", async () => {
    const storage = new MemoryAppStorage();
    const originalPut = storage.put.bind(storage);
    const writes = vi.spyOn(storage, "put").mockImplementationOnce(async (store, record) => {
      await originalPut(store, record);
      throw new Error("Response lost after commit");
    });
    const locale = renderWithI18n(<><LanguageSelect /><MarketSizingGuidedForm storageFactory={() => storage} templates={marketSizingTemplates} /></>);
    fireEvent.change(screen.getByLabelText("Language"), { target: { value: "en" } });
    await locale.waitForLocale("en");
    completeCoffeeAssumptions();
    fireEvent.click(screen.getByRole("button", { name: "Continue to Calculation" }));
    fireEvent.click(screen.getByRole("button", { name: "Continue to Final Answer" }));
    fireEvent.change(screen.getByLabelText("Final answer (Currency)"), { target: { value: "$2,628,000,000" } });
    fireEvent.click(screen.getByRole("button", { name: "Submit Answer" }));
    fireEvent.change(screen.getByLabelText("Interpretation"), { target: { value: "plausible" } });
    fireEvent.click(screen.getByRole("button", { name: "Score Draft" }));
    await screen.findByRole("button", { name: "Retry Save" });
    const original = structuredClone(storage.peekAll("market_sizing_attempts"));
    fireEvent.change(screen.getByLabelText("Language"), { target: { value: "fr" } });
    await locale.waitForLocale("fr");
    expect(within(screen.getByTestId("market-sizing-score")).getByText("100/100 pts")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Réessayer l’enregistrement" }));
    await screen.findByText("Score de 100/100 enregistré sur cet appareil.");
    expect(within(screen.getByTestId("market-sizing-score")).getByText("100/100 pts")).toBeInTheDocument();
    expect(writes.mock.calls[1]).toEqual(writes.mock.calls[0]);
    expect(storage.peekAll("market_sizing_attempts")).toEqual(original);
  });

  it.each(["prompt", "notes"])("ignores an old estimate save after changing %s", async (change) => {
    vi.spyOn(window, "confirm").mockReturnValue(true);
    const storage = new MemoryAppStorage();
    let release!: () => void;
    const pending = new Promise<void>((resolve) => { release = resolve; });
    const originalPut = storage.put.bind(storage);
    vi.spyOn(storage, "put").mockImplementationOnce(async (store, record) => { await pending; await originalPut(store, record); });
    render(<MarketSizingGuidedForm storageFactory={() => storage} templates={marketSizingTemplates} />);
    submitCoffeeEstimate();
    if (change === "prompt") fireEvent.change(screen.getByLabelText("Prompt"), { target: { value: marketSizingTemplates[1].id } });
    else fireEvent.change(screen.getByLabelText("Notes"), { target: { value: "New estimate note" } });
    await act(async () => release());
    expect(screen.queryByText("Score 100/100 saved on this device.")).not.toBeInTheDocument();
    expect(storage.peekAll("market_sizing_attempts")).toHaveLength(1);
    if (change === "notes") expect(screen.getByLabelText("Notes")).toHaveValue("New estimate note");
  });

  it("offers alternate practice when prompts are unavailable", () => {
    render(<MarketSizingGuidedForm templates={[]} />);

    expect(screen.getByRole("heading", { name: "Market sizing prompts are unavailable." })).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Start Drill" })).toHaveAttribute("href", "/drills");
    expect(screen.getByRole("link", { name: "Try Exhibits" })).toHaveAttribute("href", "/exhibits");
  });

  it("isolates source-language prompt content from the surrounding interface direction", () => {
    render(<MarketSizingGuidedForm templates={marketSizingTemplates} />);

    expect(screen.getByText(marketSizingTemplates[0].prompt)).toHaveAttribute("dir", "auto");
    expect(screen.getByText(marketSizingTemplates[0].description)).toHaveAttribute("dir", "auto");
    expect(screen.getAllByText(marketSizingTemplates[0].senseCheck.prompt)[0]).toHaveAttribute("dir", "auto");
  });

  it("uses whole-number controls and blocks fractional integer assumptions", () => {
    render(<MarketSizingGuidedForm templates={marketSizingTemplates} />);

    const population = screen.getByLabelText("Population");
    const cupsPerDay = screen.getByLabelText("Purchased cups per drinker per day");
    expect(population).toHaveAttribute("inputmode", "numeric");
    expect(population).toHaveAttribute("step", "1");
    expect(cupsPerDay).toHaveAttribute("inputmode", "decimal");
    expect(cupsPerDay).toHaveAttribute("step", "any");

    fireEvent.change(population, { target: { value: "3000000.5" } });
    fireEvent.change(screen.getByLabelText("Percent who buy prepared coffee"), { target: { value: "60%" } });
    fireEvent.change(cupsPerDay, { target: { value: "1" } });
    fireEvent.change(screen.getByLabelText("Purchase days per year"), { target: { value: "365" } });
    fireEvent.change(screen.getByLabelText("Average price per cup"), { target: { value: "$4" } });
    fireEvent.click(screen.getByLabelText("Sense-check completed"));

    expect(screen.getByTestId("market-sizing-range-population")).toHaveTextContent("Enter a whole number.");
    expect(screen.getByRole("button", { name: "Continue to Calculation" })).toBeDisabled();
  });

  it("exposes the complete selected choice in an adjacent wrapping description", () => {
    const selectedLabel = "C".repeat(500);
    const choiceTemplate: MarketSizingTemplate = {
      ...marketSizingTemplates[0],
      inputSteps: [
        {
          id: "customer_segment",
          inputKind: "choice",
          label: "Customer segment",
          options: [{ id: "enterprise", label: selectedLabel }],
          required: false
        },
        ...marketSizingTemplates[0].inputSteps
      ]
    };

    render(<MarketSizingGuidedForm templates={[choiceTemplate]} />);

    const choice = screen.getByLabelText("Customer segment");
    expect(screen.queryByTestId("market-sizing-selected-choice-customer_segment")).not.toBeInTheDocument();

    fireEvent.change(choice, { target: { value: "enterprise" } });

    const selectedChoice = screen.getByTestId("market-sizing-selected-choice-customer_segment");
    expect(choice).toHaveValue("enterprise");
    expect(choice).toHaveAttribute("aria-describedby", selectedChoice.id);
    expect(selectedChoice).toHaveClass("min-w-0", "grid-cols-[minmax(0,1fr)]", "[overflow-wrap:anywhere]");
    expect(within(selectedChoice).getByText(selectedLabel)).toHaveAttribute("dir", "auto");

    fireEvent.change(choice, { target: { value: "" } });
    expect(choice).not.toHaveAttribute("aria-describedby");
    expect(screen.queryByTestId("market-sizing-selected-choice-customer_segment")).not.toBeInTheDocument();
  });

  it("scores and persists a completed guided estimate", async () => {
    const storage = new MemoryAppStorage();

    render(<MarketSizingGuidedForm storageFactory={() => storage} templates={marketSizingTemplates} />);

    completeCoffeeAssumptions();
    fireEvent.click(screen.getByRole("button", { name: "Continue to Calculation" }));
    fireEvent.click(screen.getByRole("button", { name: "Continue to Final Answer" }));
    fireEvent.change(screen.getByLabelText("Final answer (Currency)"), { target: { value: "$2.628B" } });
    fireEvent.click(screen.getByRole("button", { name: "Submit Answer" }));
    fireEvent.change(screen.getByLabelText("Interpretation"), { target: { value: "plausible" } });
    fireEvent.click(screen.getByRole("button", { name: "Score Draft" }));

    expect(await screen.findByText("Score 100/100 saved on this device.")).toBeInTheDocument();
    expect(storage.peekAll("market_sizing_attempts")).toEqual([
      expect.objectContaining({ score: 100, templateId: "market_coffee_city_001" })
    ]);
  });

  it("discloses shared-browser exposure beside notes without changing persistence", async () => {
    const storage = new MemoryAppStorage();

    render(<MarketSizingGuidedForm storageFactory={() => storage} templates={marketSizingTemplates} />);

    completeCoffeeAssumptions();
    fireEvent.click(screen.getByRole("button", { name: "Continue to Calculation" }));
    fireEvent.click(screen.getByRole("button", { name: "Continue to Final Answer" }));
    fireEvent.change(screen.getByLabelText("Final answer (Currency)"), { target: { value: "$2.628B" } });
    fireEvent.click(screen.getByRole("button", { name: "Submit Answer" }));

    const note = screen.getByLabelText("Notes");
    const disclosureText = screen.getByText(
      "Saved self-review notes are browser-local, unencrypted, and visible to anyone with access to this browser profile."
    );
    const disclosure = disclosureText.closest("#market-sizing-note-shared-device-disclosure");
    if (!(disclosure instanceof HTMLElement)) throw new Error("Missing note disclosure container.");

    expect(note).toHaveAttribute("aria-describedby", "market-sizing-note-shared-device-disclosure");
    expect(note).toHaveAttribute("dir", "auto");
    expect(disclosure).toHaveClass("min-w-0", "grid-cols-[minmax(0,1fr)]", "[overflow-wrap:anywhere]");
    expect(within(disclosure).getByRole("link", { name: "Manage backups and clear saved data in Settings" }))
      .toHaveAttribute("href", "/settings");

    fireEvent.change(note, { target: { value: "Recheck the demand-side assumption." } });
    fireEvent.change(screen.getByLabelText("Interpretation"), { target: { value: "plausible" } });
    fireEvent.click(screen.getByRole("button", { name: "Score Draft" }));

    expect(await screen.findByText("Score 100/100 saved on this device.")).toBeInTheDocument();
    expect(storage.peekAll("market_sizing_attempts")).toEqual([
      expect.objectContaining({ note: "Recheck the demand-side assumption.", score: 100 })
    ]);
  });

  it("withholds the calculated result and answer evaluation until final-answer submission", () => {
    render(<MarketSizingGuidedForm templates={marketSizingTemplates} />);

    completeCoffeeAssumptions();
    fireEvent.click(screen.getByRole("button", { name: "Continue to Calculation" }));

    expect(screen.getByTestId("market-sizing-calculation-inputs")).toHaveTextContent("3,000,000");
    expect(screen.getByTestId("market-sizing-calculation-section")).toHaveTextContent(
      "population * coffeeDrinkerRate * cupsPerDay * purchaseDaysPerYear * pricePerCup"
    );
    expect(screen.queryByText("$2,628,000,000")).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "Continue to Final Answer" }));
    const answerInput = screen.getByLabelText("Final answer (Currency)");

    fireEvent.change(answerInput, { target: { value: "$1B" } });
    expect(screen.queryByTestId("market-sizing-final-answer-status")).not.toBeInTheDocument();
    expect(screen.queryByText("$2,628,000,000")).not.toBeInTheDocument();

    fireEvent.change(answerInput, { target: { value: "$2.628B" } });
    expect(screen.queryByText("Final answer matches the calculated result.")).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Submit Answer" }));

    expect(screen.getByTestId("market-sizing-review-result")).toHaveTextContent("$2,628,000,000");
    expect(screen.getByTestId("market-sizing-review-result")).toHaveTextContent(
      "Final answer matches the calculated result."
    );
  });

  it("shows a unitless calculated answer as a number that can be entered again", () => {
    render(<MarketSizingGuidedForm templates={marketSizingTemplates.map((template) => ({ ...template, outputUnit: "none" }))} />);
    completeCoffeeAssumptions();
    fireEvent.click(screen.getByRole("button", { name: "Continue to Calculation" }));
    fireEvent.click(screen.getByRole("button", { name: "Continue to Final Answer" }));
    fireEvent.change(screen.getByLabelText(/Final answer \(/), { target: { value: "2,628,000,000" } });
    fireEvent.click(screen.getByRole("button", { name: "Submit Answer" }));
    const result = screen.getByTestId("market-sizing-review-result");
    expect(result).toHaveTextContent("Final answer matches the calculated result.");
    expect(result).toHaveTextContent("2,628,000,000");
    expect(result).not.toHaveTextContent(/2,628,000,000 none/i);
  });

  it("accepts a final answer within 10% when the interview margin is selected", () => {
    render(<MarketSizingGuidedForm templates={marketSizingTemplates} />);

    fireEvent.click(screen.getByRole("checkbox", { name: /Accept answers within 10%/ }));
    completeCoffeeAssumptions();
    fireEvent.click(screen.getByRole("button", { name: "Continue to Calculation" }));
    fireEvent.click(screen.getByRole("button", { name: "Continue to Final Answer" }));
    fireEvent.change(screen.getByLabelText("Final answer (Currency)"), { target: { value: "$2.4B" } });
    fireEvent.click(screen.getByRole("button", { name: "Submit Answer" }));

    expect(screen.getByTestId("market-sizing-review-result")).toHaveTextContent(
      "Final answer matches the calculated result."
    );
  });

  it("associates invalid final-answer guidance without revealing correctness", () => {
    render(<MarketSizingGuidedForm templates={marketSizingTemplates} />);

    completeCoffeeAssumptions();
    fireEvent.click(screen.getByRole("button", { name: "Continue to Calculation" }));
    fireEvent.click(screen.getByRole("button", { name: "Continue to Final Answer" }));

    const answerInput = screen.getByLabelText("Final answer (Currency)");
    fireEvent.change(answerInput, { target: { value: "not a number" } });

    expect(answerInput).toHaveAttribute("aria-describedby", "market-sizing-rounding market-sizing-final-answer-status");
    expect(screen.getByTestId("market-sizing-final-answer-status")).toHaveTextContent("Enter a valid number.");
    expect(screen.getByRole("button", { name: "Submit Answer" })).toBeDisabled();
  });

  it("shows formula failures and does not allow the draft to advance", () => {
    const unsafeTemplate = {
      ...marketSizingTemplates[0],
      finalFormula: { ...marketSizingTemplates[0].finalFormula, expression: "population / cupsPerDay" }
    };
    render(<MarketSizingGuidedForm templates={[unsafeTemplate]} />);

    completeCoffeeAssumptions("0");

    expect(screen.getByTestId("market-sizing-calculation-error")).toHaveTextContent(
      "Formula cannot divide by zero. Change the assumptions and try again."
    );
    expect(screen.getByRole("button", { name: "Continue to Calculation" })).toBeDisabled();
  });
});

function completeCoffeeAssumptions(cupsPerDay = "1"): void {
  fireEvent.change(screen.getByLabelText("Population"), { target: { value: "3000000" } });
  fireEvent.change(screen.getByLabelText("Percent who buy prepared coffee"), { target: { value: "60%" } });
  fireEvent.change(screen.getByLabelText("Purchased cups per drinker per day"), { target: { value: cupsPerDay } });
  fireEvent.change(screen.getByLabelText("Purchase days per year"), { target: { value: "365" } });
  fireEvent.change(screen.getByLabelText("Average price per cup"), { target: { value: "$4" } });
  fireEvent.click(screen.getByLabelText("Sense-check completed"));
}

function prepareCoffeeEstimate(): void {
  completeCoffeeAssumptions();
  fireEvent.click(screen.getByRole("button", { name: "Continue to Calculation" }));
  fireEvent.click(screen.getByRole("button", { name: "Continue to Final Answer" }));
  fireEvent.change(screen.getByLabelText("Final answer (Currency)"), { target: { value: "$2.628B" } });
  fireEvent.click(screen.getByRole("button", { name: "Submit Answer" }));
  fireEvent.change(screen.getByLabelText("Interpretation"), { target: { value: "plausible" } });
}

function submitCoffeeEstimate(): void {
  prepareCoffeeEstimate();
  fireEvent.click(screen.getByRole("button", { name: "Score Draft" }));
}
