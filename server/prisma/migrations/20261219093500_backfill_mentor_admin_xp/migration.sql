-- Backfill historical XP ledger entries, cached totals, and current-week course leaderboard
-- membership for non-MENTEE accounts (MENTOR / ADMIN) with ACTIVE or COMPLETED non-DROPPED
-- enrollments. Idempotent via deterministic IDs and ON CONFLICT DO NOTHING.

-- 1a. Completed chapters with at least one active required completable block (20 XP).
WITH eligible_chapters AS (
  SELECT DISTINCT ON (e."userId", cp."chapterId")
    e."userId" AS user_id,
    e."id" AS enrollment_id,
    c."courseId" AS course_id,
    cp."chapterId" AS chapter_id,
    cp."completedAt" AS completed_at,
    (cp."completedAt" AT TIME ZONE 'UTC' AT TIME ZONE COALESCE(ptn.name, 'UTC'))::date AS day_key,
    date_trunc('week', cp."completedAt")::date AS week_key,
    EXISTS (
      SELECT 1
      FROM "Block" b
      WHERE b."chapterId" = cp."chapterId"
        AND b."archivedAt" IS NULL
        AND b."required" = true
        AND b."type" IN (
          'QUIZ',
          'TEST',
          'MUST_READ',
          'OPEN_QUESTION',
          'CODE',
          'PREDICT',
          'AI_INTERVIEW',
          'CAPSTONE_CHECK'
        )
    ) AS has_completable
  FROM "ChapterProgress" cp
  JOIN "Enrollment" e ON e."id" = cp."enrollmentId"
  JOIN "User" u ON u."id" = e."userId"
  JOIN "Chapter" c ON c."id" = cp."chapterId"
  LEFT JOIN "UserProfile" up ON up."userId" = u."id"
  LEFT JOIN pg_timezone_names ptn ON ptn.name = up."timezone"
  WHERE u."role" <> 'MENTEE'
    AND e."userId" IS NOT NULL
    AND e."status" <> 'DROPPED'
    AND e."lifecycle" IN ('ACTIVE', 'COMPLETED')
    AND cp."status" = 'COMPLETED'
    AND cp."completedAt" IS NOT NULL
  ORDER BY e."userId", cp."chapterId", cp."completedAt" ASC
)
INSERT INTO "XpEntry" (
  "id",
  "userId",
  "enrollmentId",
  "courseId",
  "source",
  "sourceKey",
  "amount",
  "dayKey",
  "weekKey",
  "createdAt"
)
SELECT
  'bf_xp_' || md5(user_id || ':chapter:' || chapter_id),
  user_id,
  enrollment_id,
  course_id,
  'chapter_completed',
  'chapter:' || chapter_id,
  20,
  day_key,
  week_key,
  completed_at
FROM eligible_chapters
WHERE has_completable = true
ON CONFLICT ("userId", "sourceKey") DO NOTHING;

-- 1b. Light completed chapters with no active required completable blocks (10 XP, 5/day cap).
WITH eligible_light AS (
  SELECT DISTINCT ON (e."userId", cp."chapterId")
    e."userId" AS user_id,
    e."id" AS enrollment_id,
    c."courseId" AS course_id,
    cp."chapterId" AS chapter_id,
    cp."completedAt" AS completed_at,
    (cp."completedAt" AT TIME ZONE 'UTC' AT TIME ZONE COALESCE(ptn.name, 'UTC'))::date AS day_key,
    date_trunc('week', cp."completedAt")::date AS week_key
  FROM "ChapterProgress" cp
  JOIN "Enrollment" e ON e."id" = cp."enrollmentId"
  JOIN "User" u ON u."id" = e."userId"
  JOIN "Chapter" c ON c."id" = cp."chapterId"
  LEFT JOIN "UserProfile" up ON up."userId" = u."id"
  LEFT JOIN pg_timezone_names ptn ON ptn.name = up."timezone"
  WHERE u."role" <> 'MENTEE'
    AND e."userId" IS NOT NULL
    AND e."status" <> 'DROPPED'
    AND e."lifecycle" IN ('ACTIVE', 'COMPLETED')
    AND cp."status" = 'COMPLETED'
    AND cp."completedAt" IS NOT NULL
    AND NOT EXISTS (
      SELECT 1
      FROM "Block" b
      WHERE b."chapterId" = cp."chapterId"
        AND b."archivedAt" IS NULL
        AND b."required" = true
        AND b."type" IN (
          'QUIZ',
          'TEST',
          'MUST_READ',
          'OPEN_QUESTION',
          'CODE',
          'PREDICT',
          'AI_INTERVIEW',
          'CAPSTONE_CHECK'
        )
    )
    AND NOT EXISTS (
      SELECT 1
      FROM "XpEntry" x
      WHERE x."userId" = e."userId"
        AND x."sourceKey" = 'chapter:' || cp."chapterId"
    )
  ORDER BY e."userId", cp."chapterId", cp."completedAt" ASC
),
capped_light AS (
  SELECT
    el.*,
    COALESCE((
      SELECT COUNT(*)
      FROM "XpEntry" x
      WHERE x."userId" = el.user_id
        AND x."source" = 'light_chapter_completed'
        AND x."dayKey" = el.day_key
    ), 0) AS existing_light,
    ROW_NUMBER() OVER (
      PARTITION BY el.user_id, el.day_key
      ORDER BY el.completed_at ASC, el.chapter_id ASC
    ) AS rn
  FROM eligible_light el
)
INSERT INTO "XpEntry" (
  "id",
  "userId",
  "enrollmentId",
  "courseId",
  "source",
  "sourceKey",
  "amount",
  "dayKey",
  "weekKey",
  "createdAt"
)
SELECT
  'bf_xp_' || md5(user_id || ':chapter:' || chapter_id),
  user_id,
  enrollment_id,
  course_id,
  'light_chapter_completed',
  'chapter:' || chapter_id,
  10,
  day_key,
  week_key,
  completed_at
FROM capped_light
WHERE existing_light + rn <= 5
ON CONFLICT ("userId", "sourceKey") DO NOTHING;

-- 2a. Quiz chapter passed (15 XP first try, 10 XP second try, 5 XP later tries).
WITH quiz_chapters AS (
  SELECT DISTINCT ON (e."userId", cp."chapterId")
    e."userId" AS user_id,
    e."id" AS enrollment_id,
    c."courseId" AS course_id,
    cp."chapterId" AS chapter_id,
    cp."completedAt" AS completed_at,
    (cp."completedAt" AT TIME ZONE 'UTC' AT TIME ZONE COALESCE(ptn.name, 'UTC'))::date AS day_key,
    date_trunc('week', cp."completedAt")::date AS week_key
  FROM "ChapterProgress" cp
  JOIN "Enrollment" e ON e."id" = cp."enrollmentId"
  JOIN "User" u ON u."id" = e."userId"
  JOIN "Chapter" c ON c."id" = cp."chapterId"
  LEFT JOIN "UserProfile" up ON up."userId" = u."id"
  LEFT JOIN pg_timezone_names ptn ON ptn.name = up."timezone"
  WHERE u."role" <> 'MENTEE'
    AND e."userId" IS NOT NULL
    AND e."status" <> 'DROPPED'
    AND e."lifecycle" IN ('ACTIVE', 'COMPLETED')
    AND cp."status" = 'COMPLETED'
    AND cp."completedAt" IS NOT NULL
    AND c."readerMode" = 'QUIZ'
  ORDER BY e."userId", cp."chapterId", cp."completedAt" ASC
),
latest_responses AS (
  SELECT DISTINCT ON (r."userId", r."blockId")
    r."id",
    r."userId",
    r."blockId",
    r."attempt",
    r."isCorrect",
    r."score",
    r."maxScore"
  FROM "Response" r
  JOIN "User" u ON u."id" = r."userId"
  WHERE u."role" <> 'MENTEE'
    AND r."status" <> 'DRAFT'
  ORDER BY r."userId", r."blockId", r."attempt" DESC, r."submittedAt" DESC
),
quiz_summary AS (
  SELECT
    qc.user_id,
    qc.enrollment_id,
    qc.course_id,
    qc.chapter_id,
    qc.completed_at,
    qc.day_key,
    qc.week_key,
    COUNT(b."id") AS total_blocks,
    COUNT(*) FILTER (
      WHERE lr."id" IS NOT NULL
        AND (lr."isCorrect" = true OR b."config"->>'allowRetry' = 'false')
    ) AS satisfied_blocks,
    COALESCE(MAX(lr."attempt"), 1) AS max_attempt
  FROM quiz_chapters qc
  JOIN "Block" b
    ON b."chapterId" = qc.chapter_id
    AND b."type" = 'QUIZ'
    AND b."archivedAt" IS NULL
  LEFT JOIN latest_responses lr
    ON lr."userId" = qc.user_id
    AND lr."blockId" = b."id"
  GROUP BY
    qc.user_id,
    qc.enrollment_id,
    qc.course_id,
    qc.chapter_id,
    qc.completed_at,
    qc.day_key,
    qc.week_key
)
INSERT INTO "XpEntry" (
  "id",
  "userId",
  "enrollmentId",
  "courseId",
  "source",
  "sourceKey",
  "amount",
  "dayKey",
  "weekKey",
  "createdAt"
)
SELECT
  'bf_xp_' || md5(user_id || ':quiz:' || chapter_id),
  user_id,
  enrollment_id,
  course_id,
  'quiz_passed',
  'quiz:' || chapter_id,
  CASE
    WHEN max_attempt <= 1 THEN 15
    WHEN max_attempt = 2 THEN 10
    ELSE 5
  END,
  day_key,
  week_key,
  completed_at
FROM quiz_summary
WHERE total_blocks > 0
  AND satisfied_blocks = total_blocks
ON CONFLICT ("userId", "sourceKey") DO NOTHING;

-- 2b. Quiz chapter perfect score (+5 XP).
WITH quiz_chapters AS (
  SELECT DISTINCT ON (e."userId", cp."chapterId")
    e."userId" AS user_id,
    e."id" AS enrollment_id,
    c."courseId" AS course_id,
    cp."chapterId" AS chapter_id,
    cp."completedAt" AS completed_at,
    (cp."completedAt" AT TIME ZONE 'UTC' AT TIME ZONE COALESCE(ptn.name, 'UTC'))::date AS day_key,
    date_trunc('week', cp."completedAt")::date AS week_key
  FROM "ChapterProgress" cp
  JOIN "Enrollment" e ON e."id" = cp."enrollmentId"
  JOIN "User" u ON u."id" = e."userId"
  JOIN "Chapter" c ON c."id" = cp."chapterId"
  LEFT JOIN "UserProfile" up ON up."userId" = u."id"
  LEFT JOIN pg_timezone_names ptn ON ptn.name = up."timezone"
  WHERE u."role" <> 'MENTEE'
    AND e."userId" IS NOT NULL
    AND e."status" <> 'DROPPED'
    AND e."lifecycle" IN ('ACTIVE', 'COMPLETED')
    AND cp."status" = 'COMPLETED'
    AND cp."completedAt" IS NOT NULL
    AND c."readerMode" = 'QUIZ'
  ORDER BY e."userId", cp."chapterId", cp."completedAt" ASC
),
latest_responses AS (
  SELECT DISTINCT ON (r."userId", r."blockId")
    r."id",
    r."userId",
    r."blockId",
    r."isCorrect",
    r."score",
    r."maxScore"
  FROM "Response" r
  JOIN "User" u ON u."id" = r."userId"
  WHERE u."role" <> 'MENTEE'
    AND r."status" <> 'DRAFT'
  ORDER BY r."userId", r."blockId", r."attempt" DESC, r."submittedAt" DESC
),
quiz_summary AS (
  SELECT
    qc.user_id,
    qc.enrollment_id,
    qc.course_id,
    qc.chapter_id,
    qc.completed_at,
    qc.day_key,
    qc.week_key,
    COUNT(b."id") AS total_blocks,
    COUNT(*) FILTER (
      WHERE lr."id" IS NOT NULL
        AND (lr."isCorrect" = true OR b."config"->>'allowRetry' = 'false')
    ) AS satisfied_blocks,
    CASE
      WHEN SUM(COALESCE(lr."maxScore", 0)) > 0
        THEN ROUND((SUM(COALESCE(lr."score", 0))::numeric / SUM(COALESCE(lr."maxScore", 0))::numeric) * 100)
      ELSE 0
    END AS score_pct
  FROM quiz_chapters qc
  JOIN "Block" b
    ON b."chapterId" = qc.chapter_id
    AND b."type" = 'QUIZ'
    AND b."archivedAt" IS NULL
  LEFT JOIN latest_responses lr
    ON lr."userId" = qc.user_id
    AND lr."blockId" = b."id"
  GROUP BY
    qc.user_id,
    qc.enrollment_id,
    qc.course_id,
    qc.chapter_id,
    qc.completed_at,
    qc.day_key,
    qc.week_key
)
INSERT INTO "XpEntry" (
  "id",
  "userId",
  "enrollmentId",
  "courseId",
  "source",
  "sourceKey",
  "amount",
  "dayKey",
  "weekKey",
  "createdAt"
)
SELECT
  'bf_xp_' || md5(user_id || ':quiz_perfect:' || chapter_id),
  user_id,
  enrollment_id,
  course_id,
  'quiz_perfect',
  'quiz_perfect:' || chapter_id,
  5,
  day_key,
  week_key,
  completed_at
FROM quiz_summary
WHERE total_blocks > 0
  AND satisfied_blocks = total_blocks
  AND score_pct = 100
ON CONFLICT ("userId", "sourceKey") DO NOTHING;

-- 3. Completed courses (100 XP).
WITH eligible_courses AS (
  SELECT DISTINCT ON (e."userId", e."courseId")
    e."userId" AS user_id,
    e."id" AS enrollment_id,
    e."courseId" AS course_id,
    e."completedAt" AS completed_at,
    (e."completedAt" AT TIME ZONE 'UTC' AT TIME ZONE COALESCE(ptn.name, 'UTC'))::date AS day_key,
    date_trunc('week', e."completedAt")::date AS week_key
  FROM "Enrollment" e
  JOIN "User" u ON u."id" = e."userId"
  LEFT JOIN "UserProfile" up ON up."userId" = u."id"
  LEFT JOIN pg_timezone_names ptn ON ptn.name = up."timezone"
  WHERE u."role" <> 'MENTEE'
    AND e."userId" IS NOT NULL
    AND e."status" = 'COMPLETED'
    AND e."lifecycle" IN ('ACTIVE', 'COMPLETED')
    AND e."completedAt" IS NOT NULL
  ORDER BY e."userId", e."courseId", e."completedAt" ASC
)
INSERT INTO "XpEntry" (
  "id",
  "userId",
  "enrollmentId",
  "courseId",
  "source",
  "sourceKey",
  "amount",
  "dayKey",
  "weekKey",
  "createdAt"
)
SELECT
  'bf_xp_' || md5(user_id || ':course:' || course_id),
  user_id,
  enrollment_id,
  course_id,
  'course_completed',
  'course:' || course_id,
  100,
  day_key,
  week_key,
  completed_at
FROM eligible_courses
ON CONFLICT ("userId", "sourceKey") DO NOTHING;

-- 4. Approved open answers (15 XP).
WITH approved_answers AS (
  SELECT DISTINCT ON (r."userId", r."blockId")
    r."userId" AS user_id,
    r."enrollmentId" AS enrollment_id,
    c."courseId" AS course_id,
    r."blockId" AS block_id,
    rev."createdAt" AS approved_at,
    (rev."createdAt" AT TIME ZONE 'UTC' AT TIME ZONE COALESCE(ptn.name, 'UTC'))::date AS day_key,
    date_trunc('week', rev."createdAt")::date AS week_key
  FROM "Review" rev
  JOIN "Response" r ON r."id" = rev."responseId"
  JOIN "Block" b ON b."id" = r."blockId"
  JOIN "Chapter" c ON c."id" = b."chapterId"
  JOIN "Enrollment" e ON e."id" = r."enrollmentId"
  JOIN "User" u ON u."id" = r."userId"
  LEFT JOIN "UserProfile" up ON up."userId" = u."id"
  LEFT JOIN pg_timezone_names ptn ON ptn.name = up."timezone"
  WHERE u."role" <> 'MENTEE'
    AND rev."verdict" = 'APPROVED'
    AND e."status" <> 'DROPPED'
    AND e."lifecycle" IN ('ACTIVE', 'COMPLETED')
  ORDER BY r."userId", r."blockId", rev."createdAt" ASC
)
INSERT INTO "XpEntry" (
  "id",
  "userId",
  "enrollmentId",
  "courseId",
  "source",
  "sourceKey",
  "amount",
  "dayKey",
  "weekKey",
  "createdAt"
)
SELECT
  'bf_xp_' || md5(user_id || ':answer:' || block_id),
  user_id,
  enrollment_id,
  course_id,
  'answer_approved',
  'answer:' || block_id,
  15,
  day_key,
  week_key,
  approved_at
FROM approved_answers
ON CONFLICT ("userId", "sourceKey") DO NOTHING;

-- 5. Met weekly and daily study goals (25 XP / 10 XP).
INSERT INTO "XpEntry" (
  "id",
  "userId",
  "enrollmentId",
  "courseId",
  "source",
  "sourceKey",
  "amount",
  "dayKey",
  "weekKey",
  "createdAt"
)
SELECT
  'bf_xp_' || md5(
    ev."userId" || ':' ||
    CASE
      WHEN ev."type" = 'weekly_goal_met' THEN 'weekly_goal:' || substring(ev."dedupeKey" FROM 17)
      ELSE 'daily_goal:' || substring(ev."dedupeKey" FROM 16)
    END
  ),
  ev."userId",
  NULL,
  NULL,
  ev."type",
  CASE
    WHEN ev."type" = 'weekly_goal_met' THEN 'weekly_goal:' || substring(ev."dedupeKey" FROM 17)
    ELSE 'daily_goal:' || substring(ev."dedupeKey" FROM 16)
  END,
  CASE WHEN ev."type" = 'weekly_goal_met' THEN 25 ELSE 10 END,
  (ev."createdAt" AT TIME ZONE 'UTC' AT TIME ZONE COALESCE(ptn.name, 'UTC'))::date,
  date_trunc('week', ev."createdAt")::date,
  ev."createdAt"
FROM "EngagementEvent" ev
JOIN "User" u ON u."id" = ev."userId"
LEFT JOIN "UserProfile" up ON up."userId" = u."id"
LEFT JOIN pg_timezone_names ptn ON ptn.name = up."timezone"
WHERE u."role" <> 'MENTEE'
  AND (
    (ev."type" = 'weekly_goal_met' AND ev."dedupeKey" LIKE 'weekly_goal_met:%')
    OR (ev."type" = 'daily_goal_met' AND ev."dedupeKey" LIKE 'daily_goal_met:%')
  )
  AND EXISTS (
    SELECT 1
    FROM "Enrollment" e
    WHERE e."userId" = u."id"
      AND e."status" <> 'DROPPED'
      AND e."lifecycle" IN ('ACTIVE', 'COMPLETED')
  )
ON CONFLICT ("userId", "sourceKey") DO NOTHING;

-- 6a. Rebuild cached User.xpTotal for non-MENTEE accounts from the ledger.
UPDATE "User" u
SET "xpTotal" = COALESCE((
  SELECT SUM(x."amount")
  FROM "XpEntry" x
  WHERE x."userId" = u."id"
), 0)
WHERE u."role" <> 'MENTEE';

-- 6b. Rebuild cached Enrollment.xpTotal for non-MENTEE accounts from the ledger.
UPDATE "Enrollment" e
SET "xpTotal" = COALESCE((
  SELECT SUM(x."amount")
  FROM "XpEntry" x
  WHERE x."enrollmentId" = e."id"
), 0)
FROM "User" u
WHERE e."userId" = u."id"
  AND u."role" <> 'MENTEE';

-- 7a. Ensure current-week LeaderboardGroup rows exist for opted-in non-MENTEE course XP.
WITH current_boards AS (
  SELECT DISTINCT
    x."courseId" AS course_id,
    e."organizationId" AS organization_id,
    x."weekKey" AS week_key
  FROM "XpEntry" x
  JOIN "User" u ON u."id" = x."userId"
  JOIN "Enrollment" e ON e."id" = x."enrollmentId"
  WHERE x."courseId" IS NOT NULL
    AND x."weekKey" = date_trunc('week', NOW() AT TIME ZONE 'UTC')::date
    AND u."role" <> 'MENTEE'
    AND u."leaderboardOptIn" = true
    AND u."gamificationHidden" = false
    AND e."status" <> 'DROPPED'
    AND e."lifecycle" IN ('ACTIVE', 'COMPLETED')
    AND NOT EXISTS (
      SELECT 1
      FROM "OrganizationCourse" oc
      WHERE oc."organizationId" = e."organizationId"
        AND oc."courseId" = x."courseId"
        AND oc."leaderboardEnabled" = false
    )
)
INSERT INTO "LeaderboardGroup" ("id", "courseId", "organizationId", "weekKey")
SELECT
  'bf_lg_' || md5(cb.course_id || ':' || COALESCE(cb.organization_id, 'direct') || ':' || cb.week_key::text),
  cb.course_id,
  cb.organization_id,
  cb.week_key
FROM current_boards cb
WHERE NOT EXISTS (
  SELECT 1
  FROM "LeaderboardGroup" lg
  WHERE lg."courseId" = cb.course_id
    AND lg."organizationId" IS NOT DISTINCT FROM cb.organization_id
    AND lg."weekKey" = cb.week_key
);

-- 7b. Seat opted-in non-MENTEE users on their current-week course leaderboards.
WITH eligible_members AS (
  SELECT DISTINCT
    x."userId" AS user_id,
    x."courseId" AS course_id,
    e."organizationId" AS organization_id,
    x."weekKey" AS week_key
  FROM "XpEntry" x
  JOIN "User" u ON u."id" = x."userId"
  JOIN "Enrollment" e ON e."id" = x."enrollmentId"
  WHERE x."courseId" IS NOT NULL
    AND x."weekKey" = date_trunc('week', NOW() AT TIME ZONE 'UTC')::date
    AND u."role" <> 'MENTEE'
    AND u."leaderboardOptIn" = true
    AND u."gamificationHidden" = false
    AND e."status" <> 'DROPPED'
    AND e."lifecycle" IN ('ACTIVE', 'COMPLETED')
    AND NOT EXISTS (
      SELECT 1
      FROM "OrganizationCourse" oc
      WHERE oc."organizationId" = e."organizationId"
        AND oc."courseId" = x."courseId"
        AND oc."leaderboardEnabled" = false
    )
)
INSERT INTO "LeaderboardMember" ("groupId", "userId", "courseId", "weekKey")
SELECT
  (
    SELECT lg."id"
    FROM "LeaderboardGroup" lg
    WHERE lg."courseId" = em.course_id
      AND lg."organizationId" IS NOT DISTINCT FROM em.organization_id
      AND lg."weekKey" = em.week_key
    ORDER BY lg."createdAt" ASC, lg."id" ASC
    LIMIT 1
  ),
  em.user_id,
  em.course_id,
  em.week_key
FROM eligible_members em
ON CONFLICT DO NOTHING;
