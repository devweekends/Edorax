import { afterAll, beforeAll, describe, expect, it } from "vitest";
import request from "supertest";
import { createApp } from "../../src/app.js";
import { prisma } from "../../src/db/prisma.js";
import { createSession } from "../../src/services/auth/session.js";
import { createCourseFixture } from "../helpers/fixtures.js";

// Organisations a platform admin sets up: the first person is an admin, who invites
// mentors, and the mentors run classes without the platform instructor role.
// Organisations are not self-serve: only a platform admin creates one.

const app = createApp();
let fx: Awaited<ReturnType<typeof createCourseFixture>>;
const users: Record<"owner" | "teacher" | "second" | "stranger", { id: string; email: string; token: string }> = {} as never;
let orgId = "";
let classId = "";
let joinCode = "";
let openInviteUrl = "";
const extraOrgIds: string[] = [];

const as = (who: keyof typeof users) => ({ Authorization: `Bearer ${users[who].token}` });
const tokenOf = (url: string) => url.split("/org-invite/")[1]!;

beforeAll(async () => {
  fx = await createCourseFixture();
  for (const who of ["owner", "teacher", "second", "stranger"] as const) {
    const user = await prisma.user.create({
      data: { email: `${who}-${fx.tag}@test.local`, name: `The ${who}`, role: "MENTEE", emailVerified: new Date() },
    });
    users[who] = { id: user.id, email: user.email!, token: (await createSession(user.id)).sessionToken };
  }
});

afterAll(async () => {
  const ids = [orgId, ...extraOrgIds].filter(Boolean);
  await prisma.teachingClass.deleteMany({ where: { organizationId: { in: ids } } });
  await prisma.organization.deleteMany({ where: { id: { in: ids } } });
  const userIds = Object.values(users).map((user) => user.id);
  await prisma.enrollment.deleteMany({ where: { userId: { in: userIds } } });
  await prisma.session.deleteMany({ where: { userId: { in: userIds } } });
  await prisma.user.deleteMany({ where: { id: { in: userIds } } });
  await fx.cleanup();
});

describe("an organisation set up by a platform admin", () => {
  it("shows the organisation to its admin and lists it", async () => {
    // The platform admin flow is tested in admin.test.ts. Here the organisation already exists.
    const org = await prisma.organization.create({
      data: {
        name: "Lahore Code Academy",
        slug: `lahore-${fx.tag}`,
        type: "EDUCATION",
        members: { create: { userId: users.owner.id, role: "ADMIN" } },
      },
    });
    orgId = org.id;
    const other = await prisma.organization.create({ data: { name: "Elsewhere", slug: `elsewhere-${fx.tag}`, type: "EDUCATION" } });
    extraOrgIds.push(other.id);

    const detail = await request(app).get(`/api/v1/organizations/${orgId}`).set(as("owner"));
    expect(detail.status).toBe(200);
    expect(detail.body.data).toMatchObject({ name: "Lahore Code Academy", viewerRole: "ADMIN" });

    const mine = await request(app).get("/api/v1/organizations").set(as("owner"));
    expect(mine.body.data.organizations).toEqual([expect.objectContaining({ id: orgId, role: "ADMIN", memberCount: 1 })]);
  });

  it("is not self-serve: an ordinary account cannot create one", async () => {
    const res = await request(app).post("/api/v1/organizations").set(as("stranger")).send({ name: "My own org" });
    expect([404, 405]).toContain(res.status);
    expect(await prisma.organization.count({ where: { name: "My own org" } })).toBe(0);
  });

  it("hides an organisation from people outside it", async () => {
    expect((await request(app).get(`/api/v1/organizations/${orgId}`).set(as("stranger"))).status).toBe(404);
    expect((await request(app).post(`/api/v1/organizations/${orgId}/invites`).set(as("stranger")).send({ role: "MENTOR" })).status).toBe(404);
    // No organisation and no instructor role: no class tools.
    expect((await request(app).get("/api/v1/teach/classes").set(as("teacher"))).status).toBe(403);
  });
});

describe("inviting mentors", () => {
  let boundToken = "";

  it("makes an invite for one address and shows it to anyone holding the link", async () => {
    const res = await request(app).post(`/api/v1/organizations/${orgId}/invites`).set(as("owner")).send({ role: "MENTOR", email: users.teacher.email.toUpperCase() });
    expect(res.status).toBe(201);
    expect(res.body.data).toMatchObject({ role: "MENTOR", email: users.teacher.email });
    boundToken = tokenOf(res.body.data.url);

    const preview = await request(app).get(`/api/v1/organizations/invites/${boundToken}`);
    expect(preview.status).toBe(200);
    expect(preview.body.data).toMatchObject({ state: "valid", role: "MENTOR", email: users.teacher.email, organization: { id: orgId, name: "Lahore Code Academy" }, invitedByName: "The owner" });

    const detail = await request(app).get(`/api/v1/organizations/${orgId}`).set(as("owner"));
    expect(detail.body.data.invites).toHaveLength(1);
  });

  it("refuses the wrong account, then accepts once for the right one", async () => {
    const wrong = await request(app).post(`/api/v1/organizations/invites/${boundToken}/accept`).set(as("stranger"));
    expect(wrong.status).toBe(403);
    expect(wrong.body.code).toBe("WRONG_ACCOUNT");

    const ok = await request(app).post(`/api/v1/organizations/invites/${boundToken}/accept`).set(as("teacher"));
    expect(ok.status).toBe(200);
    expect(ok.body.data).toEqual({ organizationId: orgId, role: "MENTOR" });

    const again = await request(app).post(`/api/v1/organizations/invites/${boundToken}/accept`).set(as("teacher"));
    expect(again.status).toBe(409);
    expect(again.body.code).toBe("INVITE_ACCEPTED");
    expect((await request(app).get(`/api/v1/organizations/invites/${boundToken}`)).body.data.state).toBe("accepted");
  });

  it("does not move a mentor's personal courses on role changes or invite acceptance", async () => {
    await prisma.organizationMember.create({ data: { organizationId: orgId, userId: fx.mentor.id, role: "LEARNER" } });
    const changed = await request(app).patch(`/api/v1/organizations/${orgId}/members/${fx.mentor.id}`).set(as("owner")).send({ role: "MENTOR" });
    expect(changed.status).toBe(200);
    expect((await prisma.course.findUniqueOrThrow({ where: { id: fx.course.id }, select: { organizationId: true } })).organizationId).toBeNull();

    const mentorSession = await createSession(fx.mentor.id);
    const invite = await request(app).post(`/api/v1/organizations/${orgId}/invites`).set(as("owner"))
      .send({ role: "MENTOR", email: fx.mentor.email });
    const accepted = await request(app).post(`/api/v1/organizations/invites/${tokenOf(invite.body.data.url)}/accept`)
      .set({ Authorization: `Bearer ${mentorSession.sessionToken}` });
    expect(accepted.status).toBe(200);
    expect((await prisma.course.findUniqueOrThrow({ where: { id: fx.course.id }, select: { organizationId: true } })).organizationId).toBeNull();
    expect((await request(app).delete(`/api/v1/organizations/${orgId}/members/${fx.mentor.id}`).set(as("owner"))).status).toBe(204);
  });

  it("does not move a mentor's personal courses when they accept an organization invite", async () => {
    const mentorSession = await createSession(fx.mentor.id);
    const invite = await request(app).post(`/api/v1/organizations/${orgId}/invites`).set(as("owner")).send({ role: "MENTOR", email: fx.mentor.email });
    const accepted = await request(app).post(`/api/v1/organizations/invites/${tokenOf(invite.body.data.url)}/accept`)
      .set({ Authorization: `Bearer ${mentorSession.sessionToken}` });
    expect(accepted.status).toBe(200);
    expect((await prisma.course.findUniqueOrThrow({ where: { id: fx.course.id }, select: { organizationId: true } })).organizationId).toBeNull();
    expect((await request(app).delete(`/api/v1/organizations/${orgId}/members/${fx.mentor.id}`).set(as("owner"))).status).toBe(204);
  });

  it("lets an open link be used by whoever opens it first", async () => {
    const res = await request(app).post(`/api/v1/organizations/${orgId}/invites`).set(as("owner")).send({ role: "MENTOR" });
    openInviteUrl = res.body.data.url;
    expect(res.body.data.email).toBeNull();
    const accepted = await request(app).post(`/api/v1/organizations/invites/${tokenOf(openInviteUrl)}/accept`).set(as("second"));
    expect(accepted.status).toBe(200);
  });

  it("cancels an invite and reports an expired one", async () => {
    const made = await request(app).post(`/api/v1/organizations/${orgId}/invites`).set(as("owner")).send({ role: "ADMIN" });
    expect((await request(app).delete(`/api/v1/organizations/${orgId}/invites/${made.body.data.id}`).set(as("owner"))).status).toBe(204);
    const revoked = await request(app).post(`/api/v1/organizations/invites/${tokenOf(made.body.data.url)}/accept`).set(as("stranger"));
    expect(revoked.body.code).toBe("INVITE_REVOKED");

    const old = await request(app).post(`/api/v1/organizations/${orgId}/invites`).set(as("owner")).send({ role: "MENTOR" });
    await prisma.organizationInvite.update({ where: { id: old.body.data.id }, data: { expiresAt: new Date(Date.now() - 1000) } });
    const expired = await request(app).post(`/api/v1/organizations/invites/${tokenOf(old.body.data.url)}/accept`).set(as("stranger"));
    expect(expired.body.code).toBe("INVITE_EXPIRED");
  });

  it("keeps invites and roles in the admin's hands", async () => {
    expect((await request(app).post(`/api/v1/organizations/${orgId}/invites`).set(as("teacher")).send({ role: "MENTOR" })).status).toBe(403);
    expect((await request(app).patch(`/api/v1/organizations/${orgId}/members/${users.teacher.id}`).set(as("teacher")).send({ role: "ADMIN" })).status).toBe(403);
    // Teachers do not see open invite links.
    expect((await request(app).get(`/api/v1/organizations/${orgId}`).set(as("teacher"))).body.data.invites).toEqual([]);
  });
});

describe("organisation mentors run classes", () => {
  it("lets a teacher without the instructor role create a class, but only inside the organisation", async () => {
    const own = await request(app).post("/api/v1/teach/classes").set(as("teacher")).send({ name: "Own class", courseIds: [fx.course.id] });
    expect(own.status).toBe(403);
    expect(own.body.code).toBe("ORGANIZATION_REQUIRED");

    const outside = await request(app).post("/api/v1/teach/classes").set(as("teacher")).send({ name: "Elsewhere", courseIds: [fx.course.id], organizationId: extraOrgIds[0] });
    expect(outside.status).toBe(404);

    const res = await request(app).post("/api/v1/teach/classes").set(as("teacher")).send({ name: "Evening batch", courseIds: [fx.course.id], organizationId: orgId });
    expect(res.status).toBe(201);
    expect(res.body.data.organization).toEqual({ id: orgId, name: "Lahore Code Academy" });
    classId = res.body.data.id;
    joinCode = res.body.data.joinCode;
  });

  it("never grants the platform instructor role", async () => {
    expect((await prisma.user.findUniqueOrThrow({ where: { id: users.teacher.id } })).role).toBe("MENTEE");
    // An organisation mentor can open the teaching tools, with no platform role of their own.
    expect((await request(app).get("/api/v1/teach/courses").set(as("teacher"))).status).toBe(200);
    // Someone in no organisation still cannot.
    const outsider = await request(app).get("/api/v1/teach/courses").set(as("stranger"));
    expect(outsider.status).toBe(403);
    expect(outsider.body.code).toBe("INSTRUCTOR_REQUIRED");
  });

  it("shows the admin every class, learners and activity", async () => {
    expect((await request(app).post(`/api/v1/classes/join/${joinCode}`).set({ Authorization: `Bearer ${fx.learnerToken}` })).status).toBe(200);
    await prisma.enrollment.update({ where: { id: fx.enrollment.id }, data: { lastActiveAt: new Date() } });

    const res = await request(app).get(`/api/v1/organizations/${orgId}`).set(as("owner"));
    expect(res.status).toBe(200);
    expect(res.body.data.stats).toEqual({ teachers: 3, classes: 1, learners: 1, activeLearners7d: 1 });
    expect(res.body.data.classes).toEqual([expect.objectContaining({ id: classId, name: "Evening batch", memberCount: 1, canOpen: true, teacher: expect.objectContaining({ id: users.teacher.id, name: "The teacher" }) })]);
    expect(res.body.data.members.find((member: { userId: string }) => member.userId === users.teacher.id)).toMatchObject({ role: "MENTOR", classCount: 1 });

    expect((await request(app).get(`/api/v1/teach/classes/${classId}/gradebook`).set(as("owner"))).status).toBe(200);
    expect((await request(app).get(`/api/v1/teach/classes/${classId}/gradebook`).set(as("teacher"))).status).toBe(200);
  });

  it("keeps one teacher's class closed to another teacher", async () => {
    const view = await request(app).get(`/api/v1/organizations/${orgId}`).set(as("second"));
    expect(view.body.data.classes[0]).toMatchObject({ id: classId, canOpen: false });
    expect((await request(app).get(`/api/v1/teach/classes/${classId}`).set(as("second"))).status).toBe(404);
    expect((await request(app).get(`/api/v1/teach/classes/${classId}/gradebook/export`).set(as("second"))).status).toBe(404);
  });

  it("hides fellow learners and staff emails from organization learners", async () => {
    const peer = await prisma.user.create({
      data: { email: `peer-${fx.tag}@test.local`, name: "Peer Student", role: "MENTEE", emailVerified: new Date() },
    });
    await prisma.organizationMember.createMany({
      data: [
        { organizationId: orgId, userId: fx.learner.id, role: "LEARNER" },
        { organizationId: orgId, userId: peer.id, role: "LEARNER" },
      ],
    });
    try {
      const res = await request(app).get(`/api/v1/organizations/${orgId}`).set({ Authorization: `Bearer ${fx.learnerToken}` });
      expect(res.status).toBe(200);
      expect(res.body.data.viewerRole).toBe("LEARNER");
      const returnedIds = res.body.data.members.map((m: { userId: string }) => m.userId);
      expect(returnedIds).toContain(fx.learner.id);
      expect(returnedIds).not.toContain(peer.id);
      const staff = res.body.data.members.find((m: { userId: string }) => m.userId === users.teacher.id);
      expect(staff?.email).toBeNull();
    } finally {
      await prisma.organizationMember.deleteMany({ where: { organizationId: orgId, userId: { in: [fx.learner.id, peer.id] } } });
      await prisma.user.deleteMany({ where: { id: peer.id } });
    }
  });

  it("keeps organization courses and classes out of personal instructor views while allowing org authoring", async () => {
    const created = await request(app)
      .post(`/api/v1/organizations/${orgId}/courses`)
      .set(as("teacher"))
      .send({ title: `Org Scoped Course ${fx.tag}`, description: "Internal org course" });
    expect(created.status).toBe(201);
    const { courseSlug } = created.body.data as { courseSlug: string };
    const { id: courseId } = await prisma.course.findUniqueOrThrow({
      where: { slug: courseSlug },
      select: { id: true },
    });

    try {
      // Neither the org course creator nor another org mentor sees the org course in personal course lists.
      for (const actor of ["teacher", "second", "owner"] as const) {
        const list = await request(app).get("/api/v1/teach/courses").set(as(actor));
        expect(list.status).toBe(200);
        expect(list.body.data.courses.map((c: { id: string }) => c.id)).not.toContain(courseId);

        const ws = await request(app).get("/api/v1/teach/workspace").set(as(actor));
        expect(ws.status).toBe(200);
        expect(ws.body.data.courses.map((c: { id: string }) => c.id)).not.toContain(courseId);
        expect(ws.body.data.organizationCourses).toEqual(
          expect.arrayContaining([
            expect.objectContaining({ id: courseId, slug: courseSlug, organizationId: orgId, organizationOwned: true }),
          ])
        );
      }

      // Personal classes list and personal dashboard exclude organization classes and courses.
      const personalClasses = await request(app).get("/api/v1/teach/classes").set(as("teacher"));
      expect(personalClasses.status).toBe(200);
      expect(personalClasses.body.data.classes.map((c: { id: string }) => c.id)).not.toContain(classId);

      const personalDash = await request(app).get("/api/v1/teach/dashboard").set(as("teacher"));
      expect(personalDash.status).toBe(200);
      expect(personalDash.body.data.classes.map((c: { id: string }) => c.id)).not.toContain(classId);

      // Org private course is excluded from personal course-options, included when scoped to the org.
      await prisma.course.update({ where: { id: courseId }, data: { status: "PUBLISHED" } });
      const personalOptions = await request(app).get("/api/v1/teach/classes/course-options").set(as("teacher"));
      expect(personalOptions.status).toBe(200);
      expect(personalOptions.body.data.courses.map((c: { id: string }) => c.id)).not.toContain(courseId);

      const orgOptions = await request(app)
        .get(`/api/v1/teach/classes/course-options?organizationId=${encodeURIComponent(orgId)}`)
        .set(as("teacher"));
      expect(orgOptions.status).toBe(200);
      expect(orgOptions.body.data.courses.map((c: { id: string }) => c.id)).toContain(courseId);

      // Org staff can still open the course builder directly; outsiders cannot.
      expect((await request(app).get(`/api/v1/teach/courses/${courseSlug}/builder`).set(as("teacher"))).status).toBe(200);
      expect((await request(app).get(`/api/v1/teach/courses/${courseSlug}/builder`).set(as("owner"))).status).toBe(200);
      expect((await request(app).get(`/api/v1/teach/courses/${courseSlug}/builder`).set(as("stranger"))).status).toBe(403);
    } finally {
      await prisma.course.deleteMany({ where: { id: courseId } });
    }
  });
});

describe("changing who is in the organisation", () => {
  it("never leaves an organisation without an admin", async () => {
    const demote = await request(app).patch(`/api/v1/organizations/${orgId}/members/${users.owner.id}`).set(as("owner")).send({ role: "MENTOR" });
    expect(demote.status).toBe(409);
    expect(demote.body.code).toBe("LAST_ADMIN");
    const leave = await request(app).delete(`/api/v1/organizations/${orgId}/members/${users.owner.id}`).set(as("owner"));
    expect(leave.body.code).toBe("LAST_ADMIN");

    const promote = await request(app).patch(`/api/v1/organizations/${orgId}/members/${users.second.id}`).set(as("owner")).send({ role: "ADMIN" });
    expect(promote.status).toBe(200);
    expect(promote.body.data.members.find((member: { userId: string }) => member.userId === users.second.id).role).toBe("ADMIN");
  });

  it("takes a removed teacher's classes away from them and leaves them with the organisation", async () => {
    expect((await request(app).delete(`/api/v1/organizations/${orgId}/members/${users.teacher.id}`).set(as("owner"))).status).toBe(204);
    expect((await request(app).get(`/api/v1/teach/classes/${classId}`).set(as("teacher"))).status).toBe(403);
    expect((await request(app).get(`/api/v1/organizations/${orgId}`).set(as("teacher"))).status).toBe(404);
    // The new admin can open it, and the learner is still in it.
    const kept = await request(app).get(`/api/v1/teach/classes/${classId}`).set(as("second"));
    expect(kept.status).toBe(200);
    expect(kept.body.data.memberCount).toBe(1);
  });

  it("lets a member leave on their own", async () => {
    await prisma.teachingClassMember.create({ data: { classId, userId: users.second.id } });
    await prisma.organizationSeatAssignment.create({
      data: { organizationId: orgId, courseId: fx.course.id, userId: users.second.id, assignedById: users.owner.id },
    });
    const personalEnrollment = await prisma.enrollment.create({
      data: { courseId: fx.course.id, userId: users.second.id, status: "IN_PROGRESS", lifecycle: "ACTIVE", source: "SELF", startedAt: new Date() },
    });

    const domain = `${fx.tag}.test.local`;
    users.second.email = `second-${fx.tag}@${domain}`;
    await prisma.user.update({ where: { id: users.second.id }, data: { email: users.second.email } });
    await prisma.organization.update({ where: { id: orgId }, data: { emailDomain: domain } });
    try {
      expect((await request(app).delete(`/api/v1/organizations/${orgId}/members/${users.second.id}`).set(as("second"))).status).toBe(204);
      expect(await prisma.teachingClassMember.findUnique({ where: { classId_userId: { classId, userId: users.second.id } } })).toBeNull();
      expect(await prisma.organizationSeatAssignment.findFirst({ where: { organizationId: orgId, userId: users.second.id } })).toBeNull();
      expect(await prisma.organizationMemberRemoval.findUnique({ where: { organizationId_userId: { organizationId: orgId, userId: users.second.id } } })).not.toBeNull();
      expect(await prisma.enrollment.findUnique({ where: { id: personalEnrollment.id } })).not.toBeNull();

      await request(app).get("/api/v1/organizations").set(as("second"));
      expect(await prisma.organizationMember.findUnique({ where: { organizationId_userId: { organizationId: orgId, userId: users.second.id } } })).toBeNull();
      const classJoin = await request(app).post(`/api/v1/classes/join/${joinCode}`).set(as("second"));
      expect(classJoin.status).toBe(403);
      expect(classJoin.body.code).toBe("ORGANIZATION_REENTRY_REQUIRES_INVITE");

      const invite = await request(app).post(`/api/v1/organizations/${orgId}/invites`).set(as("owner")).send({ role: "LEARNER", email: users.second.email });
      const accepted = await request(app).post(`/api/v1/organizations/invites/${tokenOf(invite.body.data.url)}/accept`).set(as("second"));
      expect(accepted.status).toBe(200);
      expect(await prisma.organizationMemberRemoval.findUnique({ where: { organizationId_userId: { organizationId: orgId, userId: users.second.id } } })).toBeNull();
      expect((await request(app).delete(`/api/v1/organizations/${orgId}/members/${users.second.id}`).set(as("owner"))).status).toBe(204);
    } finally {
      await prisma.organization.update({ where: { id: orgId }, data: { emailDomain: null } });
    }
    const left = await request(app).get(`/api/v1/organizations/${orgId}`).set(as("owner"));
    expect(left.body.data.members.map((member: { userId: string }) => member.userId)).toEqual([users.owner.id]);
  });

  it("renames, for admins only", async () => {
    const res = await request(app).patch(`/api/v1/organizations/${orgId}`).set(as("owner")).send({ name: "Lahore Code School" });
    expect(res.status).toBe(200);
    expect(res.body.data.name).toBe("Lahore Code School");
  });
});
