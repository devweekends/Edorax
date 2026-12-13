import { describe, expect, it } from "vitest";
import { buildVoiceTurnMessages, type VoicePromptContext } from "../../../src/services/ai/voice/prompts.js";

describe("Voice AI personalization prompt placement", () => {
  it("keeps learner personalization in the final user turn and out of the system prompt", () => {
    const ctx: VoicePromptContext = {
      mode: "learn-new",
      title: "Retries & Backoff",
      topic: "Jitter",
      promptContext: null,
      chapterText: "Use exponential backoff with full jitter.",
      privateRubric: null,
      focus: [],
      turnCount: 0,
      maxTurns: 8,
      personalization: "<learner-profile>\n- Role: Backend engineer\n</learner-profile>",
    };

    const messages = buildVoiceTurnMessages(ctx, [], "Why add jitter?");
    expect(messages).toHaveLength(2);
    expect(messages[0]?.role).toBe("system");
    expect(String(messages[0]?.content)).not.toContain("Role: Backend engineer");
    expect(String(messages[0]?.content)).not.toContain("</learner-profile>");
    expect(messages[1]?.role).toBe("user");
    expect(String(messages[1]?.content)).toContain("<learner-profile>");
    expect(String(messages[1]?.content)).toContain("<learner_turn>Why add jitter?</learner_turn>");
  });
});
