// GENERATED from server/src/shared — do not edit here. Run `pnpm sync-shared` in server/.
import type { OrganizationRole, OrganizationType } from "./organizations";

export type OrgTrainingDueDate = {
  moduleId: string;
  title: string;
  dueAt: string;
  done: boolean;
  overdue: boolean;
  dueSoon: boolean;
};

export type OrgTrainingCourse = {
  id: string;
  slug: string;
  title: string;
  coverUrl?: string | null;
  percentComplete: number;
  completed: boolean;
  overdueCount: number;
  dueSoonCount: number;
  nextDueAt: string | null;
  nextDueTitle: string | null;
  dueDates: OrgTrainingDueDate[];
  resumeHref: string;
};

export type OrgTrainingClass = {
  id: string;
  name: string;
  teacherName: string | null;
  teacherImage?: string | null;
  startsAt: string | null;
  endsAt: string | null;
  overdueCount: number;
  dueSoonCount: number;
  nextDueAt: string | null;
  courses: OrgTrainingCourse[];
};

export type LearnerOrganizationTraining = {
  id: string;
  name: string;
  slug: string;
  type: OrganizationType;
  role: OrganizationRole;
  completionPercent: number;
  overdueCount: number;
  dueSoonCount: number;
  nextDueAt: string | null;
  nextDueTitle: string | null;
  resumeHref: string | null;
  classes: OrgTrainingClass[];
  directCourses: OrgTrainingCourse[];
};

export type LearnerOrgTrainingView = {
  organizations: LearnerOrganizationTraining[];
};
