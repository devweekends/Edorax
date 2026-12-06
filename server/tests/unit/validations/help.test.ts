import { describe, expect, it } from "vitest";
import { lessonReportBody } from "../../../src/validations/help.js";

const base = { courseId: "c1", chapterId: "ch1", category: "TYPO" };

describe("lessonReportBody", () => {
  it("needs a real note when there is no screenshot", () => {
    expect(lessonReportBody.safeParse({ ...base, body: "short" }).success).toBe(false);
    expect(lessonReportBody.safeParse({ ...base }).success).toBe(false);
    expect(lessonReportBody.safeParse({ ...base, body: "The second paragraph has a missing word." }).success).toBe(true);
  });

  it("lets a screenshot stand in for the note", () => {
    expect(lessonReportBody.safeParse({ ...base, attachmentIds: ["a1"] }).success).toBe(true);
    expect(lessonReportBody.safeParse({ ...base, body: "", attachmentIds: ["a1"] }).success).toBe(true);
  });
});
