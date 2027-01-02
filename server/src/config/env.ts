import "dotenv/config";
import { z } from "zod";
import { isValidSemver } from "../utils/semver.js";

// Every environment variable the API reads is declared here and validated once at
// boot. Modules import `env`, never `process.env`, so a missing or malformed value
// fails fast with a readable message instead of surfacing deep inside a request.

const commaList = z
  .string()
  .default("")
  .transform((value) =>
    value
      .split(",")
      .map((item) => item.trim())
      .filter(Boolean)
  );

const optionalString = z
  .string()
  .optional()
  .transform((value) => (value && value.trim() ? value.trim() : undefined));

const optionalSemver = (name: string) =>
  optionalString.refine(
    (value) => value === undefined || isValidSemver(value),
    `${name} must be a plain semver version such as 0.1.0 or 0.2.0-beta.1`
  );

const isHttpUrl = (value: string) => {
  try {
    return ["http:", "https:"].includes(new URL(value).protocol);
  } catch {
    return false;
  }
};

const schema = z.object({
  NODE_ENV: z
    .enum(["development", "test", "production"])
    .default("development"),
  PORT: z.coerce.number().int().positive().default(4000),
  LOG_LEVEL: z
    .enum(["fatal", "error", "warn", "info", "debug", "trace", "silent"])
    .default("info"),

  DATABASE_URL: z.string().min(1, "DATABASE_URL is required"),

  /** Public URL of the web app — redirects and email links point here. */
  APP_URL: z.string().url().default("http://localhost:3000"),
  /** Browser origins allowed to call the API directly. */
  CORS_ORIGINS: commaList,

  AUTH_RESEND_KEY: optionalString,

  /** PostHog project key (phc_...), the same one as the web app's. Product events are off without it. */
  POSTHOG_KEY: optionalString,
  POSTHOG_HOST: optionalString.transform((value) => (value ?? "https://us.i.posthog.com").replace(/\/$/, "")),

  /**
   * Edorax's own share of every paid sale, in whole percent. The seller (instructor, or the organization for
   * its own courses) gets the rest. 30 leaves the seller 70%, the same split courses had before this setting.
   * Platform campaigns keep their own fixed 50/50 split, and free or organization-funded seats pay nothing.
   * Also the default Edorax fee kept back on refunds until an admin saves a refund policy.
   */
  PLATFORM_FEE_PERCENT: z.coerce.number().int().min(0).max(100).default(40),

  /**
   * Sign in with Google. Both must be set to turn it on; the API boots without them and the
   * button stays hidden. In Google Cloud, add `${APP_URL}/api/v1/auth/google/callback` as an
   * authorized redirect URI of the OAuth client.
   */
  GOOGLE_CLIENT_ID: optionalString,
  GOOGLE_CLIENT_SECRET: optionalString,
  /** 32 random bytes, base64, used to encrypt organizations' SSO client secrets (openssl rand -base64 32). */
  SSO_ENCRYPTION_KEY: optionalString,
  EMAIL_FROM: z.string().default("buildment <onboarding@resend.dev>"),
  ADMIN_NOTIFY_EMAIL: commaList,

  /** Shared secret an external scheduler presents to the jobs endpoints. */
  CRON_SECRET: optionalString,
  /** In-process scheduled jobs (study reminders, cleanup). Turn off when another replica or an external cron owns them. */
  JOBS_ENABLED: z
    .string()
    .optional()
    .transform((value) => value !== "false"),
  WEEKLY_GOAL_REMINDER_HOUR_UTC: z.coerce
    .number()
    .int()
    .min(0)
    .max(23)
    .default(9),
  /** Daily job that deletes quiz camera stills older than 30 days. */
  INTEGRITY_RETENTION_HOUR_UTC: z.coerce
    .number()
    .int()
    .min(0)
    .max(23)
    .default(3),

  /** Background worker that sends queued notification email and pushes live notifications. */
  NOTIFICATION_WORKER_ENABLED: z
    .string()
    .optional()
    .transform((value) => value !== "false"),
  NOTIFICATION_WORKER_INTERVAL_MS: z.coerce
    .number()
    .int()
    .min(1_000)
    .max(300_000)
    .default(5_000),
  /** Most routine study reminders one user can get in 24 hours, across all their courses. 0 turns them off. */
  REMINDER_DAILY_LIMIT: z.coerce.number().int().min(0).max(5).default(1),
  /**
   * Signs notification-stream tickets. Optional for one API process (a random secret is made at
   * boot); set the same value on every replica when the API runs more than one.
   */
  REALTIME_TOKEN_SECRET: optionalString,

  /** OpenRouter access for AI review drafts; drafting is disabled without a key. */
  OPENROUTER_API_KEY: optionalString,
  OPENROUTER_REVIEW_MODEL: optionalString,
  /** Default model for learner AI interviews; each learner may pick another one. */
  OPENROUTER_INTERVIEW_MODEL: optionalString,
  /**
   * 32 random bytes, base64, used to encrypt learners' own AI keys (AES-256-GCM).
   * Without it the AI interview feature reports that it is not set up.
   */
  /**
   * AI course builder (instructor panel). The course engine is a separate service: the platform
   * signs the instructor in, then calls it with this shared token and the org id. Leave ENGINE_URL
   * unset to switch the builder off.
   */
  ENGINE_URL: optionalString.refine(
    (value) => value === undefined || /^https?:\/\//.test(value),
    "ENGINE_URL must start with http:// or https://"
  ),
  ENGINE_API_TOKEN: optionalString,
  /** The most one engine run may be given as a budget from the builder, in USD. */
  AI_BUILDER_MAX_BUDGET_USD: z.coerce.number().positive().max(5000).default(30),
  AI_KEY_ENCRYPTION_KEY: optionalString.refine(
    (value) =>
      value === undefined ||
      (/^[A-Za-z0-9+/]+={0,2}$/.test(value) &&
        Buffer.from(value, "base64").length === 32),
    "AI_KEY_ENCRYPTION_KEY must be 32 bytes encoded as base64 (for example: openssl rand -base64 32)",
  ),

  /**
   * "Ask about this chapter" & practice quizzes for every learner. Uses ANTHROPIC_API_KEY first, or
   * falls back to OPENROUTER_API_KEY / GEMINI_API_KEY. On whenever one provider key is set.
   * Limits are counted in the database.
   */
  ANTHROPIC_API_KEY: optionalString,
  GEMINI_API_KEY: optionalString,
  LEARNER_QA_MODEL: z.string().trim().min(1).default("claude-haiku-5-5"),
  LEARNER_QA_OPENROUTER_MODEL: optionalString,
  LEARNER_QA_GEMINI_MODEL: optionalString,
  /** Questions plus practice quizzes one learner may use per UTC day (they share one count). */
  INTERVIEW_BUILD_CREDITS: z.coerce.number().int().min(0).max(1_000_000).default(0),
  LEARNING_SUBSCRIPTIONS_ENABLED: z.enum(["true", "false"]).default("false"),
  LEARNER_QA_DAILY_LIMIT: z.coerce.number().int().min(1).max(500).default(40),
  /** Questions the whole platform may answer per UTC day, the cap on the Anthropic bill. */
  LEARNER_QA_GLOBAL_DAILY_LIMIT: z.coerce.number().int().min(1).max(100_000).default(500),
  /**
   * Days the text of a chapter question and its answer (and any learner feedback comment) is kept for
   * administrators to review answer quality. After that the daily retention job removes the text and
   * keeps only usage counts and non-content labels. See docs/18-ai-answer-quality.mdx.
   */
  LEARNER_QA_RETENTION_DAYS: z.coerce.number().int().min(7).max(730).default(90),
  /**
   * Independent model that scores stored answers when an administrator asks for an AI evaluation. Uses
   * ANTHROPIC_API_KEY first, then OPENROUTER_API_KEY / GEMINI_API_KEY (with that provider's QA model).
   * It never runs on its own, and its scores are kept apart from human-verified accuracy.
   */
  AI_QA_EVAL_MODEL: z.string().trim().min(1).default("claude-sonnet-5-5"),
  /** AI evaluations one administrator may run per UTC day, and the whole platform. */
  AI_QA_EVAL_DAILY_LIMIT: z.coerce.number().int().min(1).max(2_000).default(100),
  AI_QA_EVAL_GLOBAL_DAILY_LIMIT: z.coerce.number().int().min(1).max(20_000).default(300),
  /**
   * Open questions written from a learner's earlier answers (`personalize: true`) use the
   * learner's own AI key. This caps how many prompts one learner can have written per UTC
   * day; past the cap, or without a key, the learner sees the authored question.
   */
  PERSONALIZED_PROMPT_DAILY_LIMIT: z.coerce.number().int().min(1).max(500).default(30),
  /**
   * The home page's live AI demo (services/ai/home-demo): preset questions only, answers cached,
   * a daily cap on model calls and a saved answer on any problem. On whenever ANTHROPIC_API_KEY is
   * set; HOME_AI_DEMO_ENABLED=false turns it off and the page then shows the saved answers.
   */
  HOME_AI_DEMO_ENABLED: z
    .string()
    .optional()
    .transform((value) => value !== "false"),
  /** Model calls the demo may make per UTC day, across all visitors. */
  HOME_AI_DEMO_DAILY_LIMIT: z.coerce.number().int().min(0).max(5_000).default(100),
  /** How long one generated answer is reused for every visitor who picks the same question. */
  HOME_AI_DEMO_CACHE_MINUTES: z.coerce.number().int().min(1).max(10_080).default(60),

  /**
   * Capstone checker (docs/16-capstone-checker-and-certificates.mdx): automated checks plus an AI
   * grade with the platform's ANTHROPIC_API_KEY, the same key the chapter questions use. On whenever
   * the key is set; CAPSTONE_CHECK_ENABLED=false switches it off. Only courses with a capstone block
   * use it, and the limits are counted in the database like the chapter question limits.
   */
  CAPSTONE_CHECK_ENABLED: z
    .string()
    .optional()
    .transform((value) => value !== "false"),
  CAPSTONE_MODEL: z.string().trim().min(1).default("claude-sonnet-5-5"),
  CAPSTONE_EFFORT: z.enum(["low", "medium", "high"]).default("medium"),
  /** Input budget for one check; the repo snapshot is trimmed to fit. */
  CAPSTONE_MAX_INPUT_TOKENS: z.coerce.number().int().min(4_000).max(200_000).default(40_000),
  CAPSTONE_MAX_OUTPUT_TOKENS: z.coerce.number().int().min(1_000).max(32_000).default(8_000),
  /** Checks one learner may start per capstone block per UTC day. */
  CAPSTONE_LEARNER_DAILY_LIMIT: z.coerce.number().int().min(1).max(50).default(3),
  /** AI grades the whole platform may run per UTC day, the cap on the Anthropic bill. */
  CAPSTONE_GLOBAL_DAILY_LIMIT: z.coerce.number().int().min(1).max(10_000).default(150),
  /**
   * Automatic first-pass reviews: every pending open answer gets an AI draft (feedback,
   * verdict, score) on the platform's ANTHROPIC_API_KEY, and the mentor approves or edits it.
   * Nothing reaches the learner until a mentor sends it. AI_REVIEW_AUTO_DRAFT=false turns it off.
   */
  AI_REVIEW_AUTO_DRAFT: z
    .string()
    .optional()
    .transform((value) => value !== "false"),
  /**
   * Automatic kudos on real milestones (capstone passed, module or course finished, a streak).
   * Each milestone gives kudos at most once per learner. KUDOS_AUTO=false turns them off.
   */
  KUDOS_AUTO: z
    .string()
    .optional()
    .transform((value) => value !== "false"),
  AI_REVIEW_MODEL: z.string().trim().min(1).default("claude-haiku-5-5"),
  /**
   * Suggested replies to learner questions. These are few and need the whole course in view
   * (links, which chapter covers what), so they run on a stronger model than the bulk reviews.
   */
  HELP_REPLY_MODEL: z.string().trim().min(1).default("claude-sonnet-5-5"),
  /** Drafts the whole platform may make per UTC day, the cap on the Anthropic bill. */
  AI_REVIEW_DAILY_LIMIT: z.coerce.number().int().min(1).max(20_000).default(1_000),
  /**
   * Short answers graded on the platform's key (learners without their own key). Counted in
   * the PlatformAiCall table before the model is called, so they hold across restarts and replicas.
   */
  SHORT_ANSWER_PLATFORM_DAILY_LIMIT: z.coerce.number().int().min(1).max(1_000).default(40),
  SHORT_ANSWER_PLATFORM_GLOBAL_DAILY_LIMIT: z.coerce.number().int().min(1).max(200_000).default(3_000),
  /** Suggested help replies one mentor may ask for per UTC day, and the whole platform. */
  HELP_REPLY_DRAFT_DAILY_LIMIT: z.coerce.number().int().min(1).max(2_000).default(60),
  HELP_REPLY_DRAFT_GLOBAL_DAILY_LIMIT: z.coerce.number().int().min(1).max(50_000).default(500),
  /**
   * Reusable Voice AI sessions (scenario, interview, exercise, learn-new, recall).
   * Uses the learner's saved BYOK key first, or falls back to the platform AI key under daily caps.
   */
  VOICE_AI_ENABLED: z
    .string()
    .optional()
    .transform((value) => value !== "false"),
  VOICE_AI_DAILY_TURNS_LIMIT: z.coerce.number().int().min(1).max(500).default(30),
  VOICE_AI_GLOBAL_DAILY_LIMIT: z.coerce.number().int().min(1).max(100_000).default(2_000),
  VOICE_AI_MAX_MINUTES: z.coerce.number().int().min(2).max(20).default(7),
  /** Mock interviews run longer than other voice modes. */
  VOICE_INTERVIEW_MAX_MINUTES: z.coerce.number().int().min(2).max(30).default(25),
  /** Voice sessions one learner may start per UTC day (keeps the table and the prompts bounded). */
  VOICE_AI_DAILY_SESSIONS_LIMIT: z.coerce.number().int().min(1).max(500).default(40),
  /**
   * Server speech (text to speech), transcription and live streaming all use the platform's own keys,
   * so each has its own per-learner and platform-wide daily cap, counted in PlatformAiCall.
   * A live session streams audio for up to VOICE_AI_MAX_MINUTES, so its caps are much lower.
   */
  VOICE_TTS_DAILY_LIMIT: z.coerce.number().int().min(1).max(2_000).default(120),
  VOICE_TTS_GLOBAL_DAILY_LIMIT: z.coerce.number().int().min(1).max(200_000).default(3_000),
  VOICE_STT_DAILY_LIMIT: z.coerce.number().int().min(1).max(2_000).default(100),
  VOICE_STT_GLOBAL_DAILY_LIMIT: z.coerce.number().int().min(1).max(200_000).default(3_000),
  VOICE_LIVE_DAILY_LIMIT: z.coerce.number().int().min(1).max(100).default(6),
  VOICE_LIVE_GLOBAL_DAILY_LIMIT: z.coerce.number().int().min(1).max(10_000).default(300),
  VOICE_LIVE_ENABLED: z
    .string()
    .optional()
    .transform((value) => value !== "false"),
  GEMINI_INTERVIEW_LIVE_MODEL: z.string().trim().min(1).default("gemini-3.8-live"),
  GEMINI_LIVE_MODEL: z.string().trim().min(1).default("gemini-3.8-live"),
  VOICE_TTS_PROVIDER: z.enum(["none", "gemini", "openai", "elevenlabs"]).default("none"),
  GEMINI_TTS_MODEL: z.string().trim().min(1).default("gemini-3.8-flash-lite-tts"),
  GEMINI_TTS_VOICE: z.string().trim().min(1).default("Kore"),
  OPENAI_API_KEY: optionalString,
  OPENAI_TTS_VOICE: z.string().trim().min(1).default("alloy"),
  ELEVENLABS_API_KEY: optionalString,
  ELEVENLABS_VOICE_ID: z.string().trim().min(1).default("S0ypc51SmsvcKXTWvjqJ"),
  /** Optional fine-grained GitHub token, public read only. Without it the API allows 60 calls an hour, about 12 checks. */
  GITHUB_TOKEN: optionalString,
  /** Edorax's LinkedIn company id for Add to profile; without it LinkedIn gets the name "Edorax" as text. */
  CERTIFICATE_LINKEDIN_ORG_ID: optionalString,

  /** Private Cloudflare R2 bucket used for instructor-uploaded course images. */
  R2_ENDPOINT: optionalString,
  R2_BUCKET: optionalString,
  R2_ACCESS_KEY_ID: optionalString,
  R2_SECRET_ACCESS_KEY: optionalString,
  /**
   * Signs the short-lived links mentors use to view quiz snapshots. Set it when more
   * than one API replica runs; otherwise each process makes its own at boot.
   */
  INTEGRITY_MEDIA_SECRET: optionalString,

  /**
   * Key the desktop app signs its Secure-exam reports with (system check, heartbeat, finish).
   * The same value is built into the app when it is packaged (EDORAX_SECURE_APP_KEY). Without
   * it, production refuses Secure exams. Outside production a built-in development key is used.
   */
  SECURE_APP_SIGNING_KEY: optionalString.refine(
    (value) => value === undefined || value.length >= 32,
    "SECURE_APP_SIGNING_KEY must be at least 32 characters (for example: openssl rand -base64 32)",
  ),

  /**
   * Our own sentence-transformers service (backend-src/similarity-service) used to compare written
   * answers. Optional: without it the check falls back to word overlap.
   */
  SIMILARITY_SERVICE_URL: optionalString,

  /**
   * Hosted shell labs on Community Cloud's lab machines: a lab the browser cannot run (Docker, a VM,
   * more machines, a firewall) opens on the lab page instead of only in the desktop app. Both must be
   * set to turn it on: the Labs API's address, ending in /labs/v1, and the service key Community Cloud
   * issued for this site. The key stays on this server; a browser only gets single-use terminal addresses.
   */
  CC_LABS_URL: optionalString.refine(
    (value) => value === undefined || isHttpUrl(value),
    "CC_LABS_URL must be the Labs API's address, such as https://meshlycloud.com/labs/v1"
  ),
  CC_LABS_KEY: optionalString,

  /**
   * Gamification switches (docs/14-gamification.mdx), each on unless set to "false". Levels and
   * leaderboards are built from XP, so they switch off with it.
   */
  GAMIFICATION_XP: z
    .string()
    .optional()
    .transform((value) => value !== "false"),
  GAMIFICATION_STREAK_FREEZES: z
    .string()
    .optional()
    .transform((value) => value !== "false"),
  GAMIFICATION_LEVELS: z
    .string()
    .optional()
    .transform((value) => value !== "false"),
  GAMIFICATION_CAREER_LEVELS: z
    .string()
    .optional()
    .transform((value) => value !== "false"),
  GAMIFICATION_CREDITS: z
    .string()
    .optional()
    .transform((value) => value !== "false"),
  GAMIFICATION_LEADERBOARDS: z
    .string()
    .optional()
    .transform((value) => value !== "false"),
  GAMIFICATION_LEAGUE_TIERS: z
    .string()
    .optional()
    .transform((value) => value !== "false"),
  GAMIFICATION_RECOVERY: z
    .string()
    .optional()
    .transform((value) => value !== "false"),

  /**
   * DEFAULT policy for forced desktop updates. Admins override it per platform (darwin, win32, linux)
   * in the admin dashboard; a platform without a saved policy uses these values. The app sends its
   * version in X-Edorax-Desktop-Version and gets 426 DESKTOP_UPDATE_REQUIRED while it is lower than
   * the minimum. The default 0.0.0 blocks nothing. Changing them needs an environment change and a restart.
   */
  DESKTOP_MIN_VERSION: optionalSemver("DESKTOP_MIN_VERSION"),
  /** Newest released desktop version, for a soft "update available" prompt. Defaults to DESKTOP_MIN_VERSION. */
  DESKTOP_LATEST_VERSION: optionalSemver("DESKTOP_LATEST_VERSION"),
  DESKTOP_DOWNLOAD_URL: z.string().trim().url().default("https://github.com/devweekends/Edorax/releases/latest"),
  /** Optional short text shown in the update screen; replaces the default 426 message. */
  DESKTOP_UPDATE_MESSAGE: optionalString,

  /** Local testing only: e2e suites sign up repeatedly from one IP. Never set in production. */
  DISABLE_RATE_LIMITS: z
    .string()
    .optional()
    .transform((value) => value === "true"),

  /**
   * Polar checkout for paid course enrollment. The token and the webhook secret must both be set
   * before learners can start a Polar session; the API still boots without them so local/dev stays
   * usable. Each course gets its own Polar product on its first checkout, so no product id is set.
   */
  POLAR_ACCESS_TOKEN: optionalString,
  POLAR_WEBHOOK_SECRET: optionalString,
  POLAR_ENVIRONMENT: z.enum(["sandbox", "production"]).default("sandbox"),
});

type Parsed = z.infer<typeof schema>;
/** The parsed environment with the desktop version defaults filled in. */
export type Env = Omit<Parsed, "DESKTOP_MIN_VERSION" | "DESKTOP_LATEST_VERSION"> & {
  DESKTOP_MIN_VERSION: string;
  DESKTOP_LATEST_VERSION: string;
};

function loadEnv(): Env {
  const parsed = schema.safeParse(process.env);
  if (!parsed.success) {
    const problems = parsed.error.issues
      .map((issue) => `  ${issue.path.join(".") || "(root)"}: ${issue.message}`)
      .join("\n");
    throw new Error(`Invalid environment configuration:\n${problems}`);
  }
  const desktopMinVersion = parsed.data.DESKTOP_MIN_VERSION ?? "0.0.0";
  return {
    ...parsed.data,
    APP_URL: parsed.data.APP_URL.replace(/\/$/, ""),
    DESKTOP_MIN_VERSION: desktopMinVersion,
    DESKTOP_LATEST_VERSION: parsed.data.DESKTOP_LATEST_VERSION ?? desktopMinVersion,
  };
}

export const env = loadEnv();

/** Origins a browser may open the notification stream from: the web app plus any direct API clients. */
export const realtimeOrigins = [...new Set([env.APP_URL, ...env.CORS_ORIGINS])];

export const isProduction = env.NODE_ENV === "production";
export const rateLimitsEnabled = !(env.DISABLE_RATE_LIMITS && !isProduction);
export const isTest = env.NODE_ENV === "test";
/** Chapter questions & practice quizzes are on for everyone when at least one platform AI key is set. */
export const learnerQaAvailable = Boolean(env.ANTHROPIC_API_KEY || env.OPENROUTER_API_KEY || env.GEMINI_API_KEY);

export const homeAiDemoAvailable = env.HOME_AI_DEMO_ENABLED && Boolean(env.ANTHROPIC_API_KEY);
/** Capstone AI checks need both the switch and the key; automated checks never run without them either. */
export const capstoneCheckAvailable = env.CAPSTONE_CHECK_ENABLED && Boolean(env.ANTHROPIC_API_KEY);
/** Paid course Polar checkout needs the org token and the webhook secret. */
export const polarPaymentsConfigured = Boolean(env.POLAR_ACCESS_TOKEN && env.POLAR_WEBHOOK_SECRET);

/** Automatic AI first-pass reviews for open answers, on the platform key. */
export const aiReviewAutoDraftAvailable = env.AI_REVIEW_AUTO_DRAFT && Boolean(env.ANTHROPIC_API_KEY);

/**
 * Instant short-answer grading for learners without their own key runs on the platform key, so
 * nobody is blocked on a graded short answer. A learner's own key, when saved, is used first.
 */
export const shortAnswerPlatformKeyAvailable = Boolean(env.ANTHROPIC_API_KEY);

/** Voice AI platform fallback is on when VOICE_AI_ENABLED is true and at least one platform AI key is set. */
export const voiceAiPlatformAvailable =
  env.VOICE_AI_ENABLED && Boolean(env.ANTHROPIC_API_KEY || env.OPENROUTER_API_KEY || env.GEMINI_API_KEY);

/** Optional server-side TTS synthesis; browser SpeechSynthesis is used when unconfigured. */
export function isVoiceTtsConfigured(): boolean {
  return (
    (env.VOICE_TTS_PROVIDER === "gemini" && Boolean(env.GEMINI_API_KEY)) ||
    (env.VOICE_TTS_PROVIDER === "openai" && Boolean(env.OPENAI_API_KEY)) ||
    (env.VOICE_TTS_PROVIDER === "elevenlabs" && Boolean(env.ELEVENLABS_API_KEY))
  );
}
export const voiceTtsConfigured = isVoiceTtsConfigured();
