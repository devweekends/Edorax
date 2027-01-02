import { prisma } from "../../db/prisma.js";
import { Router } from "express";
import { z } from "zod";
import { authenticate } from "../../middlewares/authenticate.js";
import { requireVerified } from "../../middlewares/require-verified.js";
import { requireAdmin } from "../../middlewares/require-admin.js";
import { validateBody } from "../../middlewares/validate.js";
import { ok } from "../../utils/responses.js";
import { activatePeriod, currentPeriod, subscriptionsEnabled } from "../../services/learning-subscription.js";
import { interviewRate } from "../../services/ai/interview/funding.js";
import { creditBalance } from "../../services/gamification/credits.js";

const router = Router();
router.use(authenticate, requireVerified);
async function summary(userId: string) {
  const period = await currentPeriod(userId);
  if (!period) return { active: false };
  const { endsAt, grant, lessonCost, tutorCost } = period;
  return { active: true, endsAt, grant, lessonCost, tutorCost, interviewCost: interviewRate(), balance: await creditBalance(userId) };
}

router.get("/", async (req, res) => {
  res.set("Cache-Control", "private, no-store");
  const userId = req.user!.id;
  const plan = await summary(userId);
  if (!plan.active) return void ok(res, plan);
  const entries = await prisma.creditEntry.findMany({
    where: { userId, source: "subscription" },
    orderBy: [{ createdAt: "desc" }, { id: "desc" }],
    select: { createdAt: true, sourceKey: true, amount: true },
    take: 8,
  });
  const labels: Record<string, string> = {
    grant: "Period grant", lesson: "Lesson AI", tutor: "Live tutor", refund: "Lesson refund",
    interview: "Mock interview", "interview-refund": "Interview refund",
  };
  const activity = entries.map(({ createdAt, sourceKey, amount }) => ({
    createdAt, amount, label: labels[sourceKey.split(":")[1] ?? ""] ?? "Subscription",
  }));
  ok(res, { ...plan, activity });
});

router.get("/learners/:userId", requireAdmin, async (req, res) => {
  res.set("Cache-Control", "private, no-store");
  if (!subscriptionsEnabled()) return void ok(res, { enabled: false });
  const userId = String(req.params.userId);
  const plan = await summary(userId);
  ok(res, { enabled: true, ...plan, balance: plan.balance ?? await creditBalance(userId) });
});

const amount = z.number().int().min(1).max(1_000_000);
const activation = z.object({
  userId: z.string().min(1).max(128),
  requestId: z.string().uuid(),
  days: z.number().int().min(1).max(366),
  grant: amount,
  lessonCost: amount,
  tutorCost: amount,
}).strict();

router.post("/periods", requireAdmin, validateBody(activation), async (req, res) => {
  ok(res, await activatePeriod(activation.parse(req.body), req.user!.id));
});
export default router;
