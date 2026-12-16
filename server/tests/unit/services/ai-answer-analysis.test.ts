import { describe, expect, it } from "vitest";
import {
  categorizeQuestion,
  detectSignals,
  evaluateByRules,
  looksLikeDecline,
  normalizeQuestion,
  questionHash,
} from "../../../src/services/ai/chapter-qa/analysis.js";

describe("question normalisation and hashing", () => {
  it("ignores case, punctuation and spacing", () => {
    expect(normalizeQuestion("  How do I   reverse a LIST??  ")).toBe("how do i reverse a list");
    expect(questionHash("How do I reverse a list?")).toBe(questionHash("how do i reverse a list"));
  });

  it("keeps non-latin text and numbers", () => {
    expect(normalizeQuestion("¿Qué es un cierre? 2+2")).toBe("qué es un cierre 2 2");
    expect(normalizeQuestion("什么是闭包？")).toBe("什么是闭包");
  });

  it("gives different questions different hashes and nothing for an empty question", () => {
    expect(questionHash("What is a closure?")).not.toBe(questionHash("What is a promise?"));
    expect(questionHash("?!  ")).toBeNull();
    expect(questionHash("What is a closure?")).toMatch(/^[0-9a-f]{64}$/);
  });
});

describe("question categories", () => {
  const cases: Array<[string, string]> = [
    ["I get a TypeError and my script crashes", "TROUBLESHOOTING"],
    ["The build fails with exit code 1", "TROUBLESHOOTING"],
    ["How do I write a for loop in Python?", "CODING"],
    ["What does `map` return?", "CODING"],
    ["How should I deploy this to a server?", "TECHNICAL"],
    ["Summarize this chapter for me", "COURSE"],
    ["What is the main idea of this lesson?", "COURSE"],
    ["What is a closure?", "CONCEPT"],
    ["Explain the difference between a stack and a queue", "CONCEPT"],
    ["Can I take a break now?", "GENERAL"],
    ["¿Puedes ayudarme con esto?", "GENERAL"],
  ];
  it.each(cases)("%s → %s", (text, expected) => {
    expect(categorizeQuestion(text)).toBe(expected);
  });

  it("puts a problem report ahead of a code or concept wording", () => {
    expect(categorizeQuestion("Why does my Python function throw an error?")).toBe("TROUBLESHOOTING");
  });
});

describe("learner signals", () => {
  it("spots a request for a simpler explanation", () => {
    expect(detectSignals("Can you explain that in simple terms?")).toContain("SIMPLIFY_REQUEST");
    expect(detectSignals("this is too complicated, eli5 please")).toContain("SIMPLIFY_REQUEST");
  });

  it("spots a correction and a clarification request", () => {
    expect(detectSignals("That's wrong, a set has no order")).toContain("CORRECTION");
    expect(detectSignals("I don't understand the second step")).toContain("CLARIFICATION");
    expect(detectSignals("Can you elaborate on that?")).toContain("CLARIFICATION");
  });

  it("returns nothing for a plain question", () => {
    expect(detectSignals("What is a closure?")).toEqual([]);
  });
});

describe("decline detection", () => {
  it("recognises the prompt's one-sentence decline", () => {
    expect(looksLikeDecline("I can only help with this chapter, so ask me about prices on orders.")).toBe(true);
  });

  it("does not treat a normal answer as a decline", () => {
    expect(looksLikeDecline("A receipt must show what the customer agreed to pay, which is why the chapter stores the price on the order line.")).toBe(false);
    expect(looksLikeDecline(`This chapter says you can only copy prices at checkout. ${"More detail follows here. ".repeat(12)}`)).toBe(false);
  });
});

describe("heuristic answer checks", () => {
  const question = "How does a closure keep access to variables?";

  it("scores an on-topic, finished answer without claiming it is correct", () => {
    const result = evaluateByRules({
      question,
      answer: "A closure keeps access to the variables around where it was created. The function carries those variables with it, so a counter can keep its value between calls.",
      declined: false,
    });
    expect(result.relevance).toBeGreaterThanOrEqual(4);
    expect(result.completeness).toBe(4);
    expect(result.clarity).toBe(4);
    expect(result.flags).toEqual([]);
    expect(result).not.toHaveProperty("accuracy");
    expect(result.rationale.completeness).toMatch(/does not check that every part/);
  });

  it("flags an answer that shares almost no words with the question", () => {
    const result = evaluateByRules({ question, answer: "Photosynthesis converts sunlight into chemical energy inside the chloroplasts of green plants.", declined: false });
    expect(result.relevance).toBe(1);
    expect(result.flags).toContain("LOW_OVERLAP");
  });

  it("flags a cut-off answer, an open code block and a very short answer", () => {
    expect(evaluateByRules({ question, answer: "A closure keeps access to variables because the function carries the scope it was created in and then", declined: false }).flags).toContain("TRUNCATED");
    const open = evaluateByRules({ question, answer: "Here is the idea about a closure and variables:\n```js\nconst a = 1;", declined: false });
    expect(open.flags).toContain("UNBALANCED_CODE_FENCE");
    expect(open.completeness).toBe(2);
    const short = evaluateByRules({ question, answer: "Yes.", declined: false });
    expect(short.flags).toContain("TOO_SHORT");
    expect(short.completeness).toBe(2);
  });

  it("flags long sentences and headings", () => {
    const long = `${"word ".repeat(40)}end. ${"word ".repeat(40)}end.`;
    const result = evaluateByRules({ question, answer: `## Closures\n${long}`, declined: false });
    expect(result.flags).toEqual(expect.arrayContaining(["LONG_SENTENCES", "USES_HEADINGS"]));
    expect(result.clarity).toBe(2);
  });

  it("does not score a decline", () => {
    const result = evaluateByRules({ question: "tell me about cats", answer: "I can only help with this chapter.", declined: true });
    expect(result).toMatchObject({ relevance: null, completeness: null, clarity: null, flags: ["DECLINED"] });
  });

  it("does not guess relevance for a question with too few distinctive words", () => {
    const result = evaluateByRules({ question: "why?", answer: "Because the value is copied when the order is placed, so later changes do not affect it.", declined: false });
    expect(result.relevance).toBeNull();
    expect(result.rationale.relevance).toMatch(/too few/);
  });
});
