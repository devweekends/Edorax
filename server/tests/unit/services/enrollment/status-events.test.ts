import { describe, expect, it } from "vitest";
import { progressStatusReason } from "../../../../src/services/enrollment/status-events.js";

describe("progressStatusReason", () => {
  it("names the cause of an automatic status change", () => {
    expect(progressStatusReason("ASSIGNED", "IN_PROGRESS")).toBe("STARTED");
    expect(progressStatusReason("IN_PROGRESS", "COMPLETED")).toBe("COMPLETED");
    expect(progressStatusReason("ASSIGNED", "COMPLETED")).toBe("COMPLETED");
    expect(progressStatusReason("DROPPED", "IN_PROGRESS")).toBe("REACTIVATED");
    expect(progressStatusReason("COMPLETED", "IN_PROGRESS")).toBe("REOPENED");
  });
});
