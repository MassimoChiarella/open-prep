import { describe, expect, it } from "vitest";

import {
  generateQuestionFromTemplate,
  generateQuestionsFromTemplates,
  generateSimilarQuestionFromTemplates,
  getQuestionGenerationCapacity
} from "@/features/questions/questionGenerator";
import { starterQuestionTemplates } from "@/data/questionTemplates/starterTemplates";
import type { DrillSettings, QuestionTemplate } from "@/lib/domain";
import { createSeededRandom } from "@/lib/random/seededRandom";
import { validateAnswer } from "@/lib/validation/validateAnswer";

describe("question generation", () => {
  it("uses a copyable result in explanations while keeping the exact computed answer for scoring", () => {
    const template = starterQuestionTemplates.find((item) => item.id === "percentage_points_expert_001")!;
    const question = generateQuestionFromTemplate({
      ...template,
      variables: {
        oldRate: { type: "percentage", values: [57.5] },
        increase: { type: "percentage", values: [36.5] },
        decrease: { type: "percentage", values: [16.5] }
      }
    }, { difficulty: "expert", random: createSeededRandom("clean-explanation") });
    expect(question.answer.value).toBe(57.5 * 1.365 * 0.835 - 57.5);
    expect(question.explanation.steps[1]).toContain("= 8.0370625 percentage points.");
  });

  it("recovers from a zero margin on the first draw of a drill or similar question", () => {
    const template: QuestionTemplate = {
      ...starterQuestionTemplates[0], id: "question-pack:example-generated-retail:retail_revenue_generated_001",
      category: "business_math", tags: ["revenue", "multiplication"],
      variables: { price: { type: "integer", min: 20, max: 55 }, cost: { type: "integer", min: 30, max: 43 } },
      promptTemplate: "Price {price} and cost {cost}. What volume covers fixed costs?",
      formula: { expression: "10000 / (price - cost)" }, explanationTemplate: { steps: ["{answer}"] }
    };
    const settings = drillSettings({ categories: ["business_math"], difficulty: "beginner", questionCount: 1 });
    const [source] = generateQuestionsFromTemplates([template], settings, "recorded");
    const seed = 'drill-pool-1v2dcq-20261212T120000000Z:similar:question-pack:example-generated-retail:retail_revenue_generated_001:v2:[["cost",32],["price",43]]:1';
    const random = createSeededRandom(`${seed}:0`);
    expect(() => generateQuestionFromTemplate(random.pick([template]), { difficulty: settings.difficulty, random, settings }))
      .toThrow("divide by zero");
    const initial = generateQuestionsFromTemplates([template], settings, `${seed}:0`);
    expect(initial).toHaveLength(1);
    expect(Number.isFinite(initial[0].answer.value)).toBe(true);
    expect(generateQuestionsFromTemplates([template], settings, `${seed}:0`)).toEqual(initial);
    const next = generateSimilarQuestionFromTemplates([template], source, settings, seed);
    expect(next).toBeDefined();
    expect(next?.id).not.toBe(source.id);
    expect(generateSimilarQuestionFromTemplates([template], source, settings, seed)).toEqual(next);
    const invalid = { ...template, formula: { expression: "10000 / (price - price)" } };
    expect(() => generateQuestionsFromTemplates([invalid], settings, seed)).toThrow("divide by zero");
    expect(generateSimilarQuestionFromTemplates([invalid], source, settings, seed)).toBeUndefined();
  });

  it("retains distinct templates whose legacy variant IDs collided", () => {
    const templates: QuestionTemplate[] = [
      { ...starterQuestionTemplates[0], id: "a-x-1", variables: { y: { type: "integer", values: [2] } },
        promptTemplate: "What is {y} + 10?", formula: { expression: "y + 10" }, explanationTemplate: { steps: ["{answer}"] } },
      { ...starterQuestionTemplates[0], id: "a", variables: { x: { type: "integer", values: [1] }, y: { type: "integer", values: [2] } },
        promptTemplate: "What is {x} + {y}?", formula: { expression: "x + y" }, explanationTemplate: { steps: ["{answer}"] } }
    ];
    const settings = drillSettings({ categories: ["arithmetic"], difficulty: "beginner", questionCount: 2 });
    expect(getQuestionGenerationCapacity(templates, settings)).toBe(2);
    for (const allowFewer of [false, true]) {
      const questions = generateQuestionsFromTemplates(templates, settings, "collision", allowFewer);
      expect(questions).toHaveLength(2);
      expect(new Set(questions.map((question) => question.id)).size).toBe(2);
      expect(questions.map((question) => question.answer.value).sort((a, b) => a - b)).toEqual([3, 12]);
    }
  });

  it("encodes variant names and signed decimal values in stable code-unit order", () => {
    const template: QuestionTemplate = {
      ...starterQuestionTemplates[0], id: "question-pack:example:signed",
      variables: { z: { type: "decimal", values: [-1.25] }, _a: { type: "integer", values: [0] }, A: { type: "integer", values: [2] } },
      promptTemplate: "What is {z} + {_a} + {A}?", formula: { expression: "z + _a + A" }, explanationTemplate: { steps: ["{answer}"] }
    };
    const options = () => ({ difficulty: "beginner" as const, random: createSeededRandom(1) });
    const original = generateQuestionFromTemplate(template, options());
    const reordered = generateQuestionFromTemplate({ ...template, variables: Object.fromEntries(Object.entries(template.variables).reverse()) }, options());
    expect(original.id).toBe('question-pack:example:signed:v2:[["A",2],["_a",0],["z",-1.25]]');
    expect(reordered.id).toBe(original.id);
    const positive = generateQuestionFromTemplate({ ...template, variables: { ...template.variables, z: { type: "decimal", values: [1.25] } } }, options());
    expect(positive.id).not.toBe(original.id);
    const negativeZero = generateQuestionFromTemplate({ ...template, variables: { ...template.variables, _a: { type: "integer", values: [-0] } } }, options());
    expect(negativeZero.id).toBe(original.id);
  });

  it("excludes queued legacy content when a new variant has a different ID", () => {
    const template: QuestionTemplate = {
      ...starterQuestionTemplates[0], id: "legacy", variables: { a: { type: "integer", values: [1, 2] } },
      promptTemplate: "What is {a}?", formula: { expression: "a" }, explanationTemplate: { steps: ["{answer}"] }
    };
    const settings = drillSettings({ categories: ["arithmetic"], difficulty: "beginner", questionCount: 2 });
    const queue = generateQuestionsFromTemplates([template], settings, "legacy-queue").map((question) => ({
      ...question, id: `legacy-a-${question.answer.value}`
    }));
    expect(generateSimilarQuestionFromTemplates([template], queue[0], settings, "similar", queue)).toBeUndefined();
    const next = generateSimilarQuestionFromTemplates([template], queue[0], settings, "similar", [queue[0]]);
    expect(next).toBeDefined();
    expect(next?.answer.value).not.toBe(queue[0].answer.value);
  });

  it("deduplicates custom arithmetic by expression across starter templates", () => {
    const settings = drillSettings({
      categories: ["arithmetic"], difficulty: "beginner", questionCount: 10,
      tags: ["multiplication"], arithmeticNumberFormat: "integer", arithmeticTermCount: 2,
      arithmeticMultiplicationStyle: "single_digit"
    });
    for (let seed = 0; seed < 20; seed += 1) {
      const questions = generateQuestionsFromTemplates(starterQuestionTemplates, settings, `audit-duplicates-${seed}`);
      expect(new Set(questions.map((question) => question.prompt)).size).toBe(questions.length);
    }
    expect(getQuestionGenerationCapacity(starterQuestionTemplates, settings, 100)).toBe(64);
  });

  it("counts decimal range capacity consistently with generation", () => {
    const template: QuestionTemplate = {
      ...starterQuestionTemplates[0], variables: { a: { type: "decimal", min: 0.1, max: 0.3, step: 0.1 } },
      formula: { expression: "a" }, promptTemplate: "What is {a}?", explanationTemplate: { steps: ["{answer}"] }
    };
    const settings = drillSettings({ categories: ["arithmetic"], difficulty: "beginner", questionCount: 3 });
    expect(getQuestionGenerationCapacity([template], settings)).toBe(3);
    expect(generateQuestionsFromTemplates([template], settings, "audit-range-capacity").map((question) => question.answer.value).sort()).toEqual([0.1, 0.2, 0.3]);
  });

  it.each([[1e-13, 3e-13], [-3e-13, -1e-13]])("preserves fine range %s..%s in generation, rendering and capacity", (min, max) => {
    const template: QuestionTemplate = {
      ...starterQuestionTemplates[0], variables: { a: { type: "decimal", min, max, step: 1e-13 } },
      formula: { expression: "a * 10000000000000" }, promptTemplate: "Calculate {a} times 10000000000000.",
      explanationTemplate: { steps: ["The answer is {answer}."] }
    };
    const settings = drillSettings({ categories: ["arithmetic"], difficulty: "beginner", questionCount: 3 });
    expect(getQuestionGenerationCapacity([template], settings)).toBe(3);
    const questions = generateQuestionsFromTemplates([template], settings, "fine-range");
    expect(new Set(questions.map(({ id }) => id)).size).toBe(3);
    for (const question of questions) {
      const value = question.metadata!.variables!.a;
      expect(value).toBeGreaterThanOrEqual(min);
      expect(value).toBeLessThanOrEqual(max);
      expect(question.prompt).toContain(String(value));
      expect(Math.abs(question.answer.value)).toBeGreaterThanOrEqual(1);
    }
  });

  it("requires percentage-point answers for both beginner percentage-point templates", () => {
    const templates = starterQuestionTemplates.filter((template) => /^percentage_points_beginner_/u.test(template.id));
    expect(templates).toHaveLength(2);
    for (const template of templates) {
      const question = generateQuestionFromTemplate(template, { difficulty: "beginner", random: createSeededRandom("audit-points") });
      expect(question.answer.unit).toBe("percentage_points");
      for (const suffix of ["", " pp", " percentage points"]) {
        expect(validateAnswer(`${question.answer.value}${suffix}`, question.answer).isCorrect).toBe(true);
      }
      expect(validateAnswer(`${question.answer.value}%`, question.answer).isCorrect).toBe(false);
    }
  });

  it("generates a numeric question from a template", () => {
    const question = generateQuestionFromTemplate(starterQuestionTemplates[0], {
      difficulty: "beginner",
      random: createSeededRandom("one-question")
    });

    expect(question).toMatchObject({
      type: "numeric",
      category: "arithmetic",
      tags: ["addition"],
      difficulty: "beginner",
      answer: {
        unit: "none"
      },
      metadata: {
        sourceType: "generated"
      }
    });
    expect(question.prompt).toMatch(/^What is \d+ \+ \d+\?$/);
    expect(question.explanation.steps[1]).toContain(String(question.answer.value));
  });

  it("generates deterministic question sets from starter templates", () => {
    const settings = drillSettings({
      categories: ["arithmetic", "percentages"],
      difficulty: "beginner",
      questionCount: 4
    });

    const first = generateQuestionsFromTemplates(starterQuestionTemplates, settings, "session-seed");
    const second = generateQuestionsFromTemplates(starterQuestionTemplates, settings, "session-seed");

    expect(first).toEqual(second);
    expect(first.map((question) => question.id)).toEqual([
      'multiplication_beginner_007:v2:[["a",200],["b",4]]',
      'multiplication_beginner_003:v2:[["a",18],["b",25]]',
      'multiplication_beginner_005:v2:[["a",75],["b",10]]',
      'mixed_operations_beginner_008:v2:[["a",360],["b",30],["divisor",6]]'
    ]);
    expect(new Set(first.map((question) => question.id)).size).toBe(first.length);
  });

  it("retains the actionable error when no templates match a generation request", () => {
    expect(() => generateQuestionsFromTemplates(starterQuestionTemplates, drillSettings({
      categories: ["exhibit_math"], difficulty: "beginner", questionCount: 5
    }), "no-matching-template")).toThrow("No question templates match the requested drill settings.");
  });

  it("applies granular arithmetic settings to deterministic generated questions", () => {
    const settings = drillSettings({
      arithmeticAllowNegatives: true,
      arithmeticNumberFormat: "decimal",
      arithmeticOperandSize: "large",
      arithmeticTermCount: 4,
      categories: ["arithmetic"],
      difficulty: "beginner",
      questionCount: 3,
      tags: ["addition"],
      unitPreference: "m"
    });
    const questions = generateQuestionsFromTemplates(starterQuestionTemplates, settings, "custom-arithmetic");

    expect(questions).toHaveLength(3);
    for (const question of questions) {
      const variables = Object.values(question.metadata?.variables ?? {}).filter(
        (value): value is number => typeof value === "number"
      );

      expect(question).toMatchObject({ answer: { unit: "m" }, category: "arithmetic", tags: ["addition"] });
      expect(question.prompt).toContain("Answer in millions (M).");
      expect(question.explanation.shortcut).toBeDefined();
      expect(variables).toHaveLength(4);
      expect(variables.some((value) => value < 0)).toBe(true);
      expect(variables.every((value) => !Number.isInteger(value))).toBe(true);
      expect(variables.every((value) => Math.abs(value) >= 200)).toBe(true);
    }
  });

  it("stores percentage arithmetic in fractional form and accepts natural input", () => {
    const question = generateQuestionsFromTemplates(
      starterQuestionTemplates,
      drillSettings({
        arithmeticTermCount: 2,
        categories: ["arithmetic"],
        difficulty: "beginner",
        questionCount: 1,
        tags: ["addition"],
        unitPreference: "percentage"
      }),
      "percentage-arithmetic"
    )[0];

    expect(question.answer.unit).toBe("percentage");
    expect(validateAnswer(`${question.answer.value * 100}%`, question.answer)).toMatchObject({ isCorrect: true });
  });

  it("accepts practical two-decimal rounding for generated formulas by default", () => {
    const template: QuestionTemplate = {
      id: "generated-repeating-decimal",
      category: "arithmetic",
      tags: ["division"],
      difficulty: ["beginner"],
      promptTemplate: "What is {numerator} / {denominator}?",
      variables: {
        numerator: { type: "integer", values: [2] },
        denominator: { type: "integer", values: [3] }
      },
      formula: { expression: "numerator / denominator" },
      answerUnit: "none",
      explanationTemplate: { steps: ["Divide {numerator} by {denominator} to get {answer}."] }
    };
    const question = generateQuestionFromTemplate(template, {
      difficulty: "beginner",
      random: createSeededRandom("rounded-generated-answer")
    });

    expect(question.answer.tolerance).toEqual({ type: "absolute", value: 0.005 });
    expect(validateAnswer("0.67", question.answer).isCorrect).toBe(true);
    expect(validateAnswer("0.68", question.answer).isCorrect).toBe(false);
  });

  it("applies the two-decimal default in displayed percentage points", () => {
    const template: QuestionTemplate = {
      id: "generated-percentage-rounding",
      category: "percentages",
      tags: ["percentage_change"],
      difficulty: ["beginner"],
      promptTemplate: "What percentage is {numerator} / {denominator}?",
      variables: {
        numerator: { type: "integer", values: [1] },
        denominator: { type: "integer", values: [3] }
      },
      formula: { expression: "numerator / denominator" },
      answerUnit: "percentage",
      explanationTemplate: { steps: ["Divide {numerator} by {denominator} to get {answer}."] }
    };
    const question = generateQuestionFromTemplate(template, {
      difficulty: "beginner",
      random: createSeededRandom("rounded-generated-percentage")
    });

    expect(question.answer.tolerance).toEqual({ type: "absolute", value: 0.00005 });
    expect(validateAnswer("33.33%", question.answer).isCorrect).toBe(true);
    expect(validateAnswer("33.34%", question.answer).isCorrect).toBe(false);
  });

  it("keeps bundled percentage-output templates canonical and documents both entry forms", () => {
    const templates = starterQuestionTemplates.filter((template) =>
      template.promptTemplate.includes("Enter the percentage as a number or with %.")
    );

    expect(templates).toHaveLength(29);
    for (const template of templates) {
      const question = generateQuestionFromTemplate(template, {
        difficulty: template.difficulty[0],
        random: createSeededRandom(`canonical-percentage:${template.id}`)
      });
      const displayedValue = question.answer.value * 100;

      expect(question.answer.unit, template.id).toBe("percentage");
      expect(validateAnswer(String(displayedValue), question.answer, { selectedUnit: "percentage" }).isCorrect, template.id).toBe(true);
      expect(validateAnswer(`${displayedValue}%`, question.answer).isCorrect, template.id).toBe(true);
      expect(validateAnswer(`${question.answer.value}%`, question.answer).isCorrect, template.id).toBe(false);
    }
  });

  it.each([
    ["200 / 3", "66.67"],
    ["391900 / 32", "12246.88"],
    ["1 / 3", "0.33"]
  ])("accepts audited generated rounding example %s as %s", (expression, learnerAnswer) => {
    const template: QuestionTemplate = {
      id: `generated-audit-${learnerAnswer}`,
      category: "arithmetic",
      tags: ["division"],
      difficulty: ["beginner"],
      promptTemplate: "Calculate {value}.",
      variables: { value: { type: "integer", values: [1] } },
      formula: { expression },
      explanationTemplate: { steps: ["The answer is {answer}."] }
    };
    const question = generateQuestionFromTemplate(template, {
      difficulty: "beginner",
      random: createSeededRandom(`audit:${learnerAnswer}`)
    });

    expect(validateAnswer(learnerAnswer, question.answer).isCorrect).toBe(true);
  });

  it("honors an explicit generated comparison policy", () => {
    const template: QuestionTemplate = {
      id: "generated-explicit-tolerance",
      category: "arithmetic",
      tags: ["division"],
      difficulty: ["beginner"],
      promptTemplate: "What is {numerator} / {denominator}?",
      variables: {
        numerator: { type: "integer", values: [2] },
        denominator: { type: "integer", values: [3] }
      },
      formula: { expression: "numerator / denominator" },
      tolerance: { type: "absolute", value: 0.0001 },
      roundingRule: "exact",
      explanationTemplate: { steps: ["Divide {numerator} by {denominator} to get {answer}."] }
    };
    const question = generateQuestionFromTemplate(template, {
      difficulty: "beginner",
      random: createSeededRandom("explicit-generated-answer")
    });

    expect(question.answer).toMatchObject({
      roundingRule: "exact",
      tolerance: { type: "absolute", value: 0.0001 }
    });
    expect(validateAnswer("0.67", question.answer).isCorrect).toBe(false);
  });

  it("accepts two-decimal learner answers across a 7,680-question generated corpus", () => {
    const supportedTemplates = starterQuestionTemplates.flatMap((template) =>
      template.difficulty.map((difficulty) => ({ difficulty, template }))
    );

    for (let index = 0; index < 7_680; index += 1) {
      const { difficulty, template } = supportedTemplates[index % supportedTemplates.length];
      const question = generateQuestionFromTemplate(template, {
        difficulty,
        random: createSeededRandom(`rounding-corpus:${index}`)
      });
      const displayValue = question.answer.unit === "percentage"
        ? question.answer.value * 100
        : question.answer.value;
      const rawInput = question.answer.unit === "percentage"
        ? `${displayValue.toFixed(2)}%`
        : question.answer.unit === "currency"
          ? `$${displayValue.toFixed(2)}`
          : displayValue.toFixed(2);

      expect(validateAnswer(rawInput, question.answer).isCorrect, `${template.id}: ${rawInput}`).toBe(true);
    }
  });

  it("throws when a template difficulty does not match generation options", () => {
    expect(() =>
      generateQuestionFromTemplate(starterQuestionTemplates[0], {
        difficulty: "expert",
        random: createSeededRandom("wrong-difficulty")
      })
    ).toThrow('Template "addition_beginner_001" does not support difficulty "expert".');
  });

  it("throws when enough unique questions cannot be generated", () => {
    const settings = drillSettings({
      categories: ["arithmetic"],
      difficulty: "beginner",
      tags: ["addition"],
      questionCount: 500
    });

    expect(() => generateQuestionsFromTemplates(starterQuestionTemplates, settings, "too-many")).toThrow(
      "Unable to generate enough unique questions for the requested settings."
    );
  });

  it("reports the audited 24-item filtered capacity and never exposes 30", () => {
    const settings = drillSettings({
      categories: ["growth_compounding"],
      difficulty: "expert",
      questionCount: 30,
      tags: ["compound_growth"]
    });

    expect(getQuestionGenerationCapacity(starterQuestionTemplates, settings)).toBe(24);
    expect(
      generateQuestionsFromTemplates(
        starterQuestionTemplates,
        { ...settings, questionCount: 24 },
        "audited-capacity-24"
      )
    ).toHaveLength(24);
  });

  it("keeps all enabled counts constructible across the 216-filter capacity matrix", () => {
    const profiles = [
      ["arithmetic", ["addition"], ["division"]],
      ["percentages", ["percentage_of_number"], ["percentage_change"]],
      ["fractions_decimals_ratios", ["fraction_conversion"], ["ratio_conversion"]],
      ["growth_compounding", ["simple_growth"], ["compound_growth"]],
      ["business_math", ["revenue"], ["margin"]],
      ["weighted_averages", ["weighted_average"], ["weighted_average", "revenue"]]
    ] as const;
    const difficulties = ["beginner", "intermediate", "advanced", "expert"] as const;
    const requestedCounts = [5, 10, 30] as const;
    let combinations = 0;

    for (const [category, firstTags, secondTags] of profiles) {
      for (const difficulty of difficulties) {
        for (const tags of [undefined, firstTags, secondTags] as const) {
          for (const questionCount of requestedCounts) {
            combinations += 1;
            const settings = drillSettings({
              categories: [category],
              difficulty,
              questionCount,
              tags: tags === undefined ? undefined : [...tags]
            });
            const capacity = getQuestionGenerationCapacity(starterQuestionTemplates, settings);

            if (questionCount <= capacity) {
              expect(() =>
                generateQuestionsFromTemplates(
                  starterQuestionTemplates,
                  settings,
                  `capacity-matrix:${combinations}`
                )
              ).not.toThrow();
            } else {
              expect(capacity).toBeLessThan(questionCount);
            }
          }
        }
      }
    }

    expect(combinations).toBe(216);
  });

  it("generates a deterministic fresh variant for a similar-question retry", () => {
    const settings = drillSettings({
      categories: ["arithmetic"],
      difficulty: "beginner",
      questionCount: 2,
      tags: ["addition"]
    });
    const source = generateQuestionsFromTemplates(starterQuestionTemplates, settings, "similar-source")[0];
    const first = generateSimilarQuestionFromTemplates(
      starterQuestionTemplates,
      source,
      settings,
      "similar-retry",
      [source]
    );
    const second = generateSimilarQuestionFromTemplates(
      starterQuestionTemplates,
      source,
      settings,
      "similar-retry",
      [source]
    );

    expect(first).toBeDefined();
    expect(first).toEqual(second);
    expect(first).toMatchObject({ category: source.category, difficulty: source.difficulty });
    expect(first?.tags).toContain("addition");
    expect(first?.id).not.toBe(source.id);
    expect(
      first?.prompt !== source.prompt ||
        JSON.stringify(first?.metadata?.variables) !== JSON.stringify(source.metadata?.variables)
    ).toBe(true);
  });
});

function drillSettings(
  overrides: Pick<DrillSettings, "categories" | "difficulty" | "questionCount"> & Partial<DrillSettings>
): DrillSettings {
  return {
    ...overrides,
    categories: overrides.categories,
    difficulty: overrides.difficulty,
    questionCount: overrides.questionCount,
    tags: overrides.tags,
    timeMode: "untimed",
    feedbackMode: overrides.feedbackMode ?? "instant",
  };
}
