import { requestManualAccess } from "../services/enrollment/manual-access.js";
import type { Request, Response } from "express";
import { created, ok } from "../utils/responses.js";
import { selfEnroll } from "../services/enrollment/self-enroll.js";
import { archiveCourse, unarchiveCourse } from "../services/enrollment/archive-course.js";
import { loadCheckout } from "../services/enrollment/checkout.js";
import { createCourseCheckout } from "../services/payments/create-course-checkout.js";

// POST /api/v1/enrollments
export async function create(req: Request, res: Response) {
  const { courseId, couponCode } = req.body as { courseId: string; couponCode?: string };
  const result = await selfEnroll(req.user!.id, courseId, couponCode);
  created(res, result);
}

// GET /api/v1/courses/:courseSlug/checkout
export async function checkout(req: Request, res: Response) {
  ok(res, await loadCheckout(req.params.courseSlug as string, req.user!.id));
}

// POST /api/v1/enrollments/:enrollmentId/request-access
export async function requestAccess(req: Request, res: Response) {
  ok(res, await requestManualAccess(req.params.enrollmentId as string, req.user!.id));
}

// POST /api/v1/enrollments/:enrollmentId/checkout
export async function startCheckout(req: Request, res: Response) {
  const result = await createCourseCheckout(req.params.enrollmentId as string, req.user!.id, {
    customerIpAddress: req.ip,
  });
  ok(res, result);
}

// POST /api/v1/courses/:courseSlug/archive
export async function archive(req: Request, res: Response) {
  ok(res, await archiveCourse(req.params.courseSlug as string, req.user!));
}

// POST /api/v1/courses/:courseSlug/unarchive
export async function unarchive(req: Request, res: Response) {
  ok(res, await unarchiveCourse(req.params.courseSlug as string, req.user!));
}
