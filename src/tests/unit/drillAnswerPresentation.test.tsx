import { fireEvent, screen, waitFor, within } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";

import { ActiveDrillSession } from "@/features/drills/ActiveDrillSession";
import { createDrillSession } from "@/features/drills/sessionFactory";
import { formatAnswerValue } from "@/lib/answerFormatting";
import { validateAnswer } from "@/lib/validation/validateAnswer";
import { renderWithStoredLocale, resetI18nTestState } from "@/tests/renderWithStoredLocale";
import { MemoryAppStorage } from "@/tests/unit/memoryAppStorage";

afterEach(resetI18nTestState);

describe("localized exact drill feedback", () => {
  it.each([4.5, 1e-13, 1.234567891234567])("shows a re-enterable exact answer for %s in German", async (value) => {
    const created = createDrillSession({ seed: `answer-${value}`, settings: { questionCount: 1, tags: ["addition"], timeMode: "untimed" } });
    const answer = { value, unit: "none" as const, tolerance: { type: "absolute" as const, value: 0 } };
    const questions = [{ ...created.questions[0], answer }];
    const storage = new MemoryAppStorage();
    await renderWithStoredLocale(<ActiveDrillSession initialSession={created.session} questions={questions}
      storageFactory={() => storage} />, "de").initialize();
    const input = screen.getByRole("textbox", { name: "Antwort" });
    await waitFor(() => expect(input).toBeEnabled());
    fireEvent.change(input, { target: { value: "0" } });
    fireEvent.submit(screen.getByTestId("active-answer-panel"));
    const panel = await screen.findByTestId("active-feedback-panel");
    const displayed = within(panel).getByText(formatAnswerValue(value, "none", "de"), { exact: true }).textContent!;
    expect(validateAnswer(displayed, answer, { locale: "de" }).isCorrect).toBe(true);
    if (value === 4.5) expect(displayed).toBe("4,5");
    else expect(displayed).not.toBe("0");
  });
});
