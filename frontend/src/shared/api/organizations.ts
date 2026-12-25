// GENERATED from server/src/shared — do not edit here. Run `pnpm sync-shared` in server/.
// Wire contract for organisations people run themselves: an academy, bootcamp or
// programme that adds its own teachers and sees every class it runs.
// Routes live under /api/v1/organizations.

export type OrganizationRole = "ADMIN" | "LEARNER" | "MENTOR";
export type OrganizationType = "COMPANY" | "EDUCATION";

export type OrganizationPolicySettings = {
  joinMode: "INVITE_ONLY" | "APPROVAL_REQUIRED" | "DOMAIN_AUTO_JOIN";
  instructorsCanCreateClasses: boolean;
  learnersCanJoinClasses: boolean;
  fullSeatBehavior: "REJECT" | "UNPAID_JOIN";
  reportsEnabled: boolean;
  csvExportsEnabled: boolean;
};

export type OrganizationPolicyView = {
  settings: OrganizationPolicySettings;
  platformOverrides: Partial<OrganizationPolicySettings>;
  effective: OrganizationPolicySettings;
  version: number;
};

export type MyOrganization = {
  id: string;
  name: string;
  type: OrganizationType;
  role: OrganizationRole;
  memberCount: number;
  classCount: number;
};

export type MyOrganizationsView = {
  organizations: MyOrganization[];
  pendingJoinRequests: Array<{ organizationId: string; organizationName: string; status: "PENDING" | "REJECTED"; createdAt: string }>;
};

export type OrganizationMemberRow = {
  userId: string;
  name: string;
  email: string | null;
  image?: string | null;
  role: OrganizationRole;
  joinedAt: string;
  classCount: number;
  classIds?: string[];
};

export type OrganizationInviteRow = {
  id: string;
  role: OrganizationRole;
  email: string | null;
  url: string;
  expiresAt: string;
  createdAt: string;
};

export type OrganizationClassRow = {
  id: string;
  name: string;
  teacher: { id: string; name: string; image?: string | null };
  memberCount: number;
  courses: Array<{ id: string; slug: string; title: string; coverUrl?: string | null }>;
  archived: boolean;
  startsAt: string | null;
  endsAt: string | null;
  /** True when the viewer may open the class: its teacher, or an organisation admin. */
  canOpen: boolean;
};

export type OrganizationStats = {
  teachers: number;
  classes: number;
  /** Distinct learners across the organisation's classes. */
  learners: number;
  /** Of those, how many studied a class course in the last 7 days. */
  activeLearners7d: number;
};

export type OrganizationDetail = {
  id: string;
  name: string;
  type: OrganizationType;
  viewerRole: OrganizationRole;
  creditBalance: number;
  billingEmail: string | null;
  purchaseOrder: string | null;
  emailDomain: string | null;
  policy: OrganizationPolicyView;
  activeApiKey: string | null;
  creditPurchases: Array<{ id: string; kind: string; credits: number; seatQuantity: number | null; amountCents: number; currency: string; status: string; createdAt: string; paidAt: string | null }>;
  courses: Array<{ id: string; slug: string; title: string; coverUrl?: string | null; status: "DRAFT" | "PUBLISHED" | "ARCHIVED"; visibility: "PUBLIC" | "ORGANIZATION"; pricingType: "FREE" | "PAID"; priceCents: number | null; currency: string; /** Members' price when the course is both internal and external; null otherwise. */ internalPricingType: "FREE" | "PAID" | null; internalPriceCents: number | null }>;
  createdAt: string;
  stats: OrganizationStats;
  members: OrganizationMemberRow[];
  /** Open invites. Empty unless the viewer is an admin. */
  invites: OrganizationInviteRow[];
  pendingJoinRequests: Array<{ id: string; userId: string; name: string; email: string; createdAt: string }>;
  classes: OrganizationClassRow[];
};

export type OrganizationInviteState = "valid" | "accepted" | "revoked" | "expired";

export type OrganizationInvitePreview = {
  state: OrganizationInviteState;
  organization: { id: string; name: string };
  role: OrganizationRole;
  /** Set when the invite is for one email address only. */
  email: string | null;
  invitedByName: string | null;
};

export type AcceptOrganizationInviteResult = { organizationId: string; role: OrganizationRole };

export type OrganizationReportStatus = "completed" | "in_progress" | "not_started" | "overdue";

export type OrganizationReportFilters = {
  teamId?: string;
  courseId?: string;
  status?: OrganizationReportStatus;
  search?: string;
};

export type OrganizationReportRow = {
  memberId: string;
  memberName: string;
  email: string | null;
  team: string;
  courseId: string;
  course: string;
  enrollment: string;
  progressPercent: number;
  scorePercent: number | null;
  overdueModules: number;
  lastActiveAt: string | null;
  completedAt: string | null;
  timeSpentSeconds: number;
  certificateIssued: boolean;
};

export const ORGANIZATION_ERROR_CODES = {
  ORGANIZATION_LIMIT: "ORGANIZATION_LIMIT",
  LAST_ADMIN: "LAST_ADMIN",
  INVITE_EXPIRED: "INVITE_EXPIRED",
  INVITE_REVOKED: "INVITE_REVOKED",
  INVITE_ACCEPTED: "INVITE_ACCEPTED",
  WRONG_ACCOUNT: "WRONG_ACCOUNT",
  ORGANIZATION_REQUIRED: "ORGANIZATION_REQUIRED",
} as const;
