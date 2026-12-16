// GENERATED from server/src/shared — do not edit here. Run `pnpm sync-shared` in server/.
/** Shared response types for the Educator (EDUCATION) organization admin dashboard. */

export interface EducatorOrgDashboardKpis {
  activeCohorts: number;
  totalLearners: number;
  activeLearners7d: number;
  completionRatePercent: number;
  certificatesTotal: number;
  certificates30d: number;
  pendingReviews: number;
  openHelpThreads: number;
}

export interface EducatorInstructorClassRef {
  id: string;
  name: string;
  memberCount: number;
  avgProgressPercent: number;
  overdueCount: number;
  coverUrl?: string | null;
}

export interface EducatorInstructorWorkloadRow {
  userId: string;
  name: string;
  email: string;
  image?: string | null;
  role?: "ADMIN" | "MENTOR";
  classCount: number;
  learnerCount: number;
  classLearnerCount?: number;
  avgProgressPercent?: number;
  overdueCount?: number;
  pendingReviews: number;
  openHelpThreads: number;
  classes?: EducatorInstructorClassRef[];
}

export interface EducatorDailyActivityPoint {
  date: string;
  activeLearners: number;
  studyMinutes: number;
}

export interface EducatorDistributionBucket {
  label: string;
  count: number;
}

export interface EducatorOrgAnalyticsSummary {
  avgScorePercent: number | null;
  studyMinutes7d: number;
  studyMinutes30d: number;
  classLearners: number;
  classActiveLearners7d: number;
  overdueLearners: number;
  totalEnrollments: number;
  completedEnrollments: number;
}

export interface EducatorOrgAnalyticsBreakdown {
  summary: EducatorOrgAnalyticsSummary;
  dailyActivity30d: EducatorDailyActivityPoint[];
  progressDistribution: EducatorDistributionBucket[];
  scoreDistribution: EducatorDistributionBucket[];
}

export interface EducatorCohortHealthRow {
  id: string;
  name: string;
  teacherName: string;
  coverUrl?: string | null;
  memberCount: number;
  courseCount: number;
  avgProgressPercent: number;
  avgScorePercent?: number | null;
  studyHours30d?: number;
  activeLearners7d?: number;
  overdueCount: number;
  nextDueAt: string | null;
  dailyActivity30d?: EducatorDailyActivityPoint[];
}

export interface EducatorCourseSnapshotRow {
  id: string;
  slug: string;
  title: string;
  coverUrl?: string | null;
  enrolledCount: number;
  completedCount: number;
  avgProgressPercent: number;
  avgScorePercent?: number | null;
  studyHours30d?: number;
  certificatesCount: number;
}

export interface EducatorOrgDashboardView {
  organizationId: string;
  organizationName: string;
  generatedAt: string;
  kpis: EducatorOrgDashboardKpis;
  instructors: EducatorInstructorWorkloadRow[];
  cohorts: EducatorCohortHealthRow[];
  courses: EducatorCourseSnapshotRow[];
  analytics?: EducatorOrgAnalyticsBreakdown;
}
