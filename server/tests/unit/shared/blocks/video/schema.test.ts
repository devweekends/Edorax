import { describe, expect, it } from "vitest";
import { VideoConfigSchema } from "../../../../../src/shared/blocks/video/schema.js";

const base = {
  title: "Cookie lesson",
  sourceUrl: "https://audio.edorax.com/videos/l2-04-09-cookie/l2-04-09-cookie-720p.mp4",
};

describe("VideoConfigSchema transcriptUrl", () => {
  it("accepts an HTTPS .vtt captions file", () => {
    const parsed = VideoConfigSchema.safeParse({
      ...base,
      transcriptUrl: "https://audio.edorax.com/videos/l2-04-09-cookie/l2-04-09-cookie-720p.vtt",
    });
    expect(parsed.success).toBe(true);
  });

  it("accepts a config without captions", () => {
    expect(VideoConfigSchema.safeParse(base).success).toBe(true);
  });

  it("rejects a captions URL that is not .vtt", () => {
    const parsed = VideoConfigSchema.safeParse({ ...base, transcriptUrl: "https://example.com/captions.txt" });
    expect(parsed.success).toBe(false);
  });

  it("rejects a non-HTTPS captions URL in production", () => {
    const prev = process.env.NODE_ENV;
    process.env.NODE_ENV = "production";
    try {
      const parsed = VideoConfigSchema.safeParse({ ...base, transcriptUrl: "http://example.com/a.vtt" });
      expect(parsed.success).toBe(false);
    } finally {
      process.env.NODE_ENV = prev;
    }
  });

  it("still requires sourceUrl to be a video", () => {
    expect(VideoConfigSchema.safeParse({ ...base, sourceUrl: "https://example.com/page" }).success).toBe(false);
  });
});
