-- Questions paid with the learner's own AI key do not count toward the platform's daily limits.
ALTER TABLE "LearnerQuestion" ADD COLUMN "ownKey" BOOLEAN NOT NULL DEFAULT false;
