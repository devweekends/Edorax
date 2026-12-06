import { describe, expect, it } from "vitest";
import { mergeIncomingAnswers } from "@buildment/learning-ui/lib/learning-log-merge";

describe("mergeIncomingAnswers", () => {
  it("keeps what the learner typed when an older server copy arrives", () => {
    const merged = mergeIncomingAnswers({ a: "I typed a longer answer" }, { a: "I typed" }, new Set(["a"]));
    expect(merged.a).toBe("I typed a longer answer");
  });

  it("takes the server copy for answers the learner has not touched", () => {
    const merged = mergeIncomingAnswers({ a: "", b: "" }, { a: "saved earlier", b: "also saved" }, new Set(["b"]));
    expect(merged).toEqual({ a: "saved earlier", b: "" });
  });
});
