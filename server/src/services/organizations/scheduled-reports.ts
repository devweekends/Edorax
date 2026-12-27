import { prisma } from "../../db/prisma.js";
import { sendEmail } from "../email/send.js";
import { organizationReportData } from "./reports.js";
import { getOrganizationPolicy } from "./policies.js";
import { ForbiddenError } from "../../utils/errors.js";

function nextWeeklyDate(dayOfWeek: number, from = new Date()) {
  const next = new Date(from);
  const days = (dayOfWeek - next.getUTCDay() + 7) % 7 || 7;
  next.setUTCDate(next.getUTCDate() + days);
  next.setUTCHours(9, 0, 0, 0);
  return next;
}

export async function saveWeeklyReportSchedule(input: { organizationId: string; email: string; dayOfWeek: number }) {
  const policy = await getOrganizationPolicy(input.organizationId);
  if (!policy.effective.reportsEnabled) throw new ForbiddenError("Organization reports are disabled by policy.", "ORGANIZATION_REPORTS_DISABLED");
  return prisma.organizationReportSchedule.upsert({
    where: { organizationId: input.organizationId },
    create: { ...input, nextSendAt: nextWeeklyDate(input.dayOfWeek) },
    update: { email: input.email, dayOfWeek: input.dayOfWeek, active: true, nextSendAt: nextWeeklyDate(input.dayOfWeek) },
  });
}

export async function runOrganizationScheduledReports(now = new Date()) {
  const schedules = await prisma.organizationReportSchedule.findMany({ where: { active: true, nextSendAt: { lte: now } }, include: { organization: { select: { name: true } } }, take: 100 });
  let sent = 0;
  for (const schedule of schedules) {
    const policy = await getOrganizationPolicy(schedule.organizationId);
    if (!policy.effective.reportsEnabled) {
      await prisma.organizationReportSchedule.update({ where: { id: schedule.id }, data: { nextSendAt: nextWeeklyDate(schedule.dayOfWeek, now) } });
      continue;
    }
    const rows = await organizationReportData(schedule.organizationId);
    const completed = rows.filter((row) => row.enrollment === "COMPLETED").length;
    const avgProgress = rows.length ? Math.round(rows.reduce((sum, row) => sum + row.progressPercent, 0) / rows.length) : 0;
    const result = await sendEmail({
      to: schedule.email,
      subject: `${schedule.organization.name} weekly learning report`,
      text: `${schedule.organization.name}: ${rows.length} member-course records, ${completed} completions, ${avgProgress}% average progress. View the live organization report at /organizations/${schedule.organizationId}.`,
      html: `<h2>${schedule.organization.name} weekly learning report</h2><p>${rows.length} member-course records</p><p>${completed} completions</p><p>${avgProgress}% average progress</p><p><a href="/organizations/${schedule.organizationId}">Open organization report</a></p>`,
      idempotencyKey: `org-report-${schedule.id}-${schedule.nextSendAt.toISOString().slice(0, 10)}`,
    });
    if (!result.sent) continue;
    await prisma.organizationReportSchedule.update({ where: { id: schedule.id }, data: { lastSentAt: now, nextSendAt: nextWeeklyDate(schedule.dayOfWeek, now) } });
    sent += 1;
  }
  return { due: schedules.length, sent };
}
