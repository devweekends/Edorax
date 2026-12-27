"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import Image from "next/image";
import { usePathname, useRouter } from "next/navigation";
import {
  Activity,
  ArrowLeft,
  Award,
  BarChart3,
  BookOpenText,
  Bot,
  Building2,
  ChevronsUpDown,
  CircleHelp,
  Eye,
  Flag,
  Gauge,
  GraduationCap,
  Headphones,
  LayoutDashboard,
  LibraryBig,
  Megaphone,
  Menu,
  MessageSquareText,
  Search,
  Settings2,
  ShieldAlert,
  ShieldCheck,
  Sparkles,
  Stethoscope,
  Users,
  Wallet,
  type LucideIcon,
} from "lucide-react";
import { WorkspaceAccountMenu } from "@/components/workspace/workspace-account-menu";
import { RoleSwitcher, WorkspaceSwitcher } from "@/components/workspace/workspace-switcher";
import { Logo } from "@/components/brand/logo";
import { Badge } from "@/components/ui/badge";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { cn } from "@/lib/utils";
import { NotificationBell } from "@/components/notifications/notification-bell";
import { CourseSwitcherDialog, courseCoverSrc } from "@/components/teach/course-switcher-dialog";
import { helpUiCopy } from "@/shared/lib/help-ui-copy";
import type { InstructorAccessView } from "@/shared/lib/instructor-access";
import type { MyOrganization } from "@/shared/api/organizations";

export type MentorSidebarCourse = {
  id: string;
  slug: string;
  title: string;
  coverUrl?: string | null;
  status: string;
  organizationId?: string | null;
  organizationOwned?: boolean;
  chapterCount: number;
  learnerCount: number;
  pendingReviews: number;
  openHelpRequests: number;
  openFeedback?: number;
};

type NavItem = {
  label: string;
  href: string;
  icon: LucideIcon;
  active: boolean;
  count?: number;
  /** Never fetch ahead: the target changes state when opened. */
  noPrefetch?: boolean;
};

/** Course sub-pages that exist on every course and can be kept when switching courses. */
const SAFE_COURSE_SUBPAGES = new Set([
  "edit",
  "preview",
  "reports",
  "diagnostics",
  "activity",
  "scores",
  "integrity",
  "mentees",
  "announce",
  "settings",
]);

function statusLabel(status: string): string {
  const upper = status.toUpperCase();
  if (upper === "PUBLISHED") return "Published";
  if (upper === "ARCHIVED") return "Archived";
  return "Draft";
}

function targetCourseHref(pathname: string, fromSlug: string | null, toSlug: string): string {
  if (!fromSlug) return `/courses/${toSlug}/edit`;
  const prefix = `/courses/${fromSlug}/`;
  if (!pathname.startsWith(prefix)) return `/courses/${toSlug}/edit`;
  const rest = pathname.slice(prefix.length).split("/").filter(Boolean);
  const section = rest[0];
  if (section && rest.length === 1 && SAFE_COURSE_SUBPAGES.has(section)) {
    return `/courses/${toSlug}/${section}`;
  }
  if (section === "mentees") {
    return `/courses/${toSlug}/mentees`;
  }
  return `/courses/${toSlug}/edit`;
}

export function MentorWorkspaceSidebar({
  courses,
  organizationCourses = [],
  user,
  instructorAccess,
  organizations = [],
  signOutAction,
}: {
  courses: MentorSidebarCourse[];
  organizationCourses?: MentorSidebarCourse[];
  user: { name?: string | null; email?: string | null; role?: string };
  instructorAccess: InstructorAccessView;
  organizations?: MyOrganization[];
  signOutAction: () => Promise<void>;
}) {
  const pathname = usePathname();
  const router = useRouter();
  const [switcherOpen, setSwitcherOpen] = useState(false);

  const allKnownCourses = useMemo(
    () => [...courses, ...organizationCourses],
    [courses, organizationCourses]
  );
  const routeCourseSlug = courseSlugFromPath(pathname, allKnownCourses);
  const activeCourse = useMemo(
    () => (routeCourseSlug ? allKnownCourses.find((course) => course.slug === routeCourseSlug) ?? null : null),
    [allKnownCourses, routeCourseSlug]
  );
  const activeOrgId = activeCourse?.organizationId ?? null;
  const activeOrganization = useMemo(
    () => (activeOrgId ? organizations.find((org) => org.id === activeOrgId) ?? null : null),
    [activeOrgId, organizations]
  );
  const switcherCourses = useMemo(
    () => (activeOrgId ? organizationCourses.filter((course) => course.organizationId === activeOrgId) : courses),
    [activeOrgId, courses, organizationCourses]
  );
  const inCourseMode = Boolean(activeCourse);
  const courseBase = activeCourse ? `/courses/${activeCourse.slug}` : null;
  const backHref = activeOrgId ? `/organizations/${encodeURIComponent(activeOrgId)}?tab=courses` : "/workspace";
  const backLabel = activeOrgId
    ? `Back to ${activeOrganization?.name ?? "organization"}`
    : "Back to workspace";
  const homeHref = activeOrgId ? `/organizations/${encodeURIComponent(activeOrgId)}` : "/workspace";

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === "k") {
        event.preventDefault();
        setSwitcherOpen((prev) => !prev);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, []);

  const handleSelectCourse = useCallback(
    (course: MentorSidebarCourse) => {
      router.push(targetCourseHref(pathname, routeCourseSlug, course.slug));
    },
    [pathname, routeCourseSlug, router]
  );

  const handleViewAllCourses = useCallback(() => {
    router.push(activeOrgId ? `/organizations/${encodeURIComponent(activeOrgId)}?tab=courses` : "/courses");
  }, [activeOrgId, router]);

  const ownsCourses = courses.length === 0 || courses.some((course) => !course.organizationOwned);

  const total = (pick: (course: MentorSidebarCourse) => number | undefined) =>
    courses.reduce((sum, course) => sum + (pick(course) ?? 0), 0);

  // ── Mode 1: Workspace navigation (when outside a course) ────────────────────
  const workspaceItems: NavItem[] = [
    {
      label: "Dashboard",
      href: "/workspace",
      icon: LayoutDashboard,
      active: pathname === "/workspace",
    },
    {
      label: "My courses",
      href: "/courses",
      icon: LibraryBig,
      active: pathname === "/courses",
      count: courses.length,
    },
    {
      label: "Courses overview",
      href: "/courses-overview",
      icon: Gauge,
      active: pathname.startsWith("/courses-overview"),
    },
    {
      label: "Audiobooks",
      href: "/workspace/audiobooks",
      icon: Headphones,
      active: pathname.startsWith("/workspace/audiobooks"),
    },
    ...(ownsCourses
      ? [
          {
            label: "Wallet & Payouts",
            href: "/wallet",
            icon: Wallet,
            active: pathname.startsWith("/wallet"),
          },
          {
            label: "Campaigns",
            href: "/campaigns",
            icon: Sparkles,
            active: pathname.startsWith("/campaigns"),
          },
        ]
      : []),
  ];

  const teachingItems: NavItem[] = [
    {
      label: "Learners",
      href: "/learners",
      icon: Users,
      active: pathname.startsWith("/learners"),
      count: total((course) => course.learnerCount),
    },
    {
      label: "Classes",
      href: "/classes",
      icon: GraduationCap,
      active: pathname.startsWith("/classes"),
    },
    {
      label: "Answers to check",
      href: "/review",
      icon: MessageSquareText,
      active: pathname.startsWith("/review"),
      count: total((course) => course.pendingReviews),
    },
    {
      label: helpUiCopy.mentorNav,
      href: "/help",
      icon: CircleHelp,
      active: pathname.startsWith("/help"),
      count: total((course) => course.openHelpRequests),
    },
    {
      label: "Feedback",
      href: "/feedback",
      icon: Flag,
      active: pathname.startsWith("/feedback"),
      count: total((course) => course.openFeedback ?? 0),
    },
    {
      label: "AI grading",
      href: "/ai-grading",
      icon: Bot,
      active: pathname.startsWith("/ai-grading"),
    },
    {
      label: "Organisations",
      href: "/open-organizations",
      noPrefetch: true,
      icon: Building2,
      active: pathname.startsWith("/organizations"),
    },
  ];

  // ── Mode 2: Course navigation (when inside /courses/[slug]/*) ───────────────
  const courseContentItems: NavItem[] = courseBase
    ? [
        {
          label: "Curriculum",
          href: `${courseBase}/edit`,
          icon: BookOpenText,
          active: pathname.endsWith("/edit") || pathname.includes("/chapters/"),
          count: activeCourse?.chapterCount,
        },
        {
          label: "Preview draft",
          href: `${courseBase}/preview`,
          icon: Eye,
          active: pathname.endsWith("/preview"),
        },
      ]
    : [];

  const courseInsightItems: NavItem[] = courseBase
    ? [
        {
          label: "Reports",
          href: `${courseBase}/reports`,
          icon: BarChart3,
          active: pathname.includes("/reports"),
        },
        {
          label: "Diagnostics",
          href: `${courseBase}/diagnostics`,
          icon: Stethoscope,
          active: pathname.includes("/diagnostics"),
        },
        {
          label: "Daily activity",
          href: `${courseBase}/activity`,
          icon: Activity,
          active: pathname.includes("/activity"),
        },
        {
          label: "Scores",
          href: `${courseBase}/scores`,
          icon: Award,
          active: pathname.includes("/scores"),
        },
        {
          label: "Integrity",
          href: `${courseBase}/integrity`,
          icon: ShieldAlert,
          active: pathname.includes("/integrity"),
        },
      ]
    : [];

  const courseManageItems: NavItem[] =
    courseBase && activeCourse
      ? [
          {
            label: "Learners",
            href: `${courseBase}/mentees`,
            icon: Users,
            active: pathname.includes("/mentees"),
            count: activeCourse.learnerCount,
          },
          {
            label: "Answers to check",
            href: activeOrgId
              ? `/organizations/${encodeURIComponent(activeOrgId)}?tab=reviews`
              : `/review?courseId=${encodeURIComponent(activeCourse.id)}`,
            icon: MessageSquareText,
            active: false,
            count: activeCourse.pendingReviews,
          },
          {
            label: helpUiCopy.mentorNav,
            href: activeOrgId
              ? `/organizations/${encodeURIComponent(activeOrgId)}?tab=questions`
              : `/help?courseId=${encodeURIComponent(activeCourse.id)}`,
            icon: CircleHelp,
            active: false,
            count: activeCourse.openHelpRequests,
          },
          {
            label: "Announce",
            href: `${courseBase}/announce`,
            icon: Megaphone,
            active: pathname.endsWith("/announce"),
          },
          {
            label: "Settings",
            href: `${courseBase}/settings`,
            icon: Settings2,
            active: pathname.endsWith("/settings"),
          },
        ]
      : [];

  return (
    <>
      {/* Mobile top bar */}
      <div className="sticky top-0 z-40 flex h-16 items-center justify-between gap-2 border-b bg-background/95 px-4 backdrop-blur lg:hidden">
        <Logo size="sm" />
        <div className="flex items-center gap-1.5">
          <button
            type="button"
            onClick={() => setSwitcherOpen(true)}
            className="inline-flex h-9 max-w-[11rem] items-center gap-2 rounded-lg border border-border bg-card px-2 text-xs font-medium text-foreground transition-colors hover:bg-muted"
            aria-label="Switch course"
          >
            {activeCourse ? (
              <>
                <span className="relative size-5 shrink-0 overflow-hidden rounded border border-border bg-muted">
                  <Image
                    unoptimized
                    src={courseCoverSrc(activeCourse)}
                    alt=""
                    fill
                    sizes="20px"
                    className="object-cover"
                  />
                </span>
                <span className="truncate">{activeCourse.title}</span>
                <ChevronsUpDown className="size-3.5 shrink-0 text-muted-foreground" />
              </>
            ) : (
              <>
                <Search className="size-3.5 shrink-0 text-muted-foreground" />
                <span className="truncate text-muted-foreground">Courses</span>
              </>
            )}
          </button>
          <NotificationBell />
          <WorkspaceSwitcher organizations={organizations} activeOrganizationId={activeOrgId} compact />
          <RoleSwitcher current="teach" userRole={user.role} instructorAccess={instructorAccess} organization={activeOrganization} compact />
          <WorkspaceAccountMenu current="teach" user={user} signOutAction={signOutAction} compact />
          <DropdownMenu>
            <DropdownMenuTrigger
              render={
                <button
                  type="button"
                  className="grid size-10 place-items-center rounded-lg border bg-card outline-none transition-colors hover:bg-muted focus-visible:ring-2 focus-visible:ring-ring"
                  aria-label="Open mentor workspace navigation"
                />
              }
            >
              <Menu className="size-5" />
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end" className="max-h-[calc(100dvh-5rem)] w-[min(21rem,calc(100vw-2rem))] overflow-y-auto p-1.5">
              {inCourseMode ? (
                <>
                  <DropdownMenuGroup>
                    <DropdownMenuItem className="min-h-11 py-2 text-[15px]" onClick={() => router.push(backHref)}>
                      <ArrowLeft />
                      <span className="truncate">{backLabel}</span>
                    </DropdownMenuItem>
                  </DropdownMenuGroup>
                  <DropdownMenuSeparator />
                  <MobileItems label="Content" items={courseContentItems} router={router} />
                  <DropdownMenuSeparator />
                  <MobileItems label="Insights" items={courseInsightItems} router={router} />
                  <DropdownMenuSeparator />
                  <MobileItems label="Manage" items={courseManageItems} router={router} />
                </>
              ) : (
                <>
                  <MobileItems label="Teaching" items={teachingItems} router={router} />
                  <DropdownMenuSeparator />
                  <MobileItems label="Workspace" items={workspaceItems} router={router} />
                </>
              )}
              {user.role === "ADMIN" ? (
                <>
                  <DropdownMenuSeparator />
                  <DropdownMenuGroup>
                    <DropdownMenuItem className="min-h-11 py-2 text-[15px]" onClick={() => router.push("/admin")}>
                      <ShieldCheck />
                      <span className="min-w-0 flex-1 truncate">Admin console</span>
                    </DropdownMenuItem>
                  </DropdownMenuGroup>
                </>
              ) : null}
            </DropdownMenuContent>
          </DropdownMenu>
        </div>
      </div>

      {/* Desktop two-mode sidebar */}
      <aside className="fixed inset-y-0 left-0 z-40 hidden w-60 border-r bg-card lg:flex lg:flex-col">
        <div className="flex h-16 shrink-0 items-center justify-between gap-3 border-b px-4">
          <Link href={homeHref} className="inline-flex outline-none focus-visible:ring-2 focus-visible:ring-ring">
            <Logo size="sm" />
          </Link>
          <NotificationBell />
        </div>

        <div className="shrink-0 border-b p-3">
          <WorkspaceSwitcher organizations={organizations} activeOrganizationId={activeOrgId} />
        </div>

        {/* Mode-aware top context block */}
        <div className="shrink-0 border-b p-3">
          {inCourseMode && activeCourse ? (
            <div className="space-y-2.5">
              <Link
                href={backHref}
                className="inline-flex max-w-full items-center gap-1.5 rounded-md px-1 py-0.5 text-xs font-medium text-muted-foreground transition-colors hover:text-foreground"
              >
                <ArrowLeft className="size-3.5 shrink-0" aria-hidden />
                <span className="truncate">{backLabel}</span>
              </Link>
              <button
                type="button"
                onClick={() => setSwitcherOpen(true)}
                className="group block w-full overflow-hidden rounded-xl border border-border bg-background text-left outline-none transition-colors hover:border-foreground/30 focus-visible:ring-2 focus-visible:ring-ring"
                aria-label="Switch course"
              >
                <div className="relative aspect-[16/8] w-full overflow-hidden border-b border-border bg-muted">
                  <Image
                    unoptimized
                    src={courseCoverSrc(activeCourse)}
                    alt=""
                    fill
                    sizes="216px"
                    className="object-cover transition-transform duration-300 group-hover:scale-[1.03]"
                  />
                  <span className="absolute left-2 top-2 rounded border border-foreground/15 bg-background/95 px-1.5 py-0.5 text-[10px] font-semibold text-foreground">
                    {statusLabel(activeCourse.status)}
                  </span>
                  <span className="absolute right-2 top-2 inline-flex items-center gap-1 rounded border border-foreground/15 bg-background/95 px-1.5 py-0.5 text-[10px] font-medium text-foreground">
                    Switch
                    <ChevronsUpDown className="size-3 text-muted-foreground" aria-hidden />
                  </span>
                </div>
                <div className="px-2.5 py-2">
                  <span className="block truncate text-sm font-semibold text-foreground">
                    {activeCourse.title}
                  </span>
                  <span className="mt-0.5 block truncate text-[11px] text-muted-foreground">
                    {activeCourse.learnerCount} {activeCourse.learnerCount === 1 ? "learner" : "learners"} · {activeCourse.chapterCount} ch
                  </span>
                </div>
              </button>
            </div>
          ) : (
            <button
              type="button"
              onClick={() => setSwitcherOpen(true)}
              className="flex w-full items-center gap-2 rounded-lg border border-border bg-background px-2.5 py-2 text-left text-sm text-muted-foreground outline-none transition-colors hover:border-foreground/30 hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring"
              aria-label="Jump to a course"
            >
              {courses.length > 0 ? (
                <span className="flex shrink-0 -space-x-1.5" aria-hidden>
                  {courses.slice(0, 3).map((course) => (
                    <span
                      key={course.id}
                      className="relative size-5 overflow-hidden rounded border border-background bg-muted ring-1 ring-border"
                    >
                      <Image
                        unoptimized
                        src={courseCoverSrc(course)}
                        alt=""
                        fill
                        sizes="20px"
                        className="object-cover"
                      />
                    </span>
                  ))}
                </span>
              ) : (
                <Search className="size-3.5 shrink-0" aria-hidden />
              )}
              <span className="min-w-0 flex-1 truncate text-[13px] font-medium">
                Jump to course...
              </span>
              <kbd className="rounded border border-border bg-muted/60 px-1.5 py-0.5 font-mono text-[10px] text-muted-foreground">
                ⌘K
              </kbd>
            </button>
          )}
        </div>

        {/* Mode-aware navigation */}
        <nav
          aria-label={inCourseMode ? "Course navigation" : "Instructor workspace"}
          className="min-h-0 flex-1 space-y-5 overflow-y-auto p-3"
        >
          {inCourseMode ? (
            <>
              <SidebarGroup label="Content" items={courseContentItems} />
              <SidebarGroup label="Insights" items={courseInsightItems} />
              <SidebarGroup label="Manage" items={courseManageItems} />
            </>
          ) : (
            <>
              <SidebarGroup label="Workspace" items={workspaceItems} />
              <SidebarGroup label="Teaching" items={teachingItems} />
            </>
          )}
        </nav>

        <div className="shrink-0 space-y-1 border-t p-2">
          <RoleSwitcher current="teach" userRole={user.role} instructorAccess={instructorAccess} organization={activeOrganization} />
          <WorkspaceAccountMenu current="teach" user={user} signOutAction={signOutAction} />
        </div>
      </aside>

      <CourseSwitcherDialog
        open={switcherOpen}
        onClose={() => setSwitcherOpen(false)}
        courses={switcherCourses}
        activeCourseSlug={routeCourseSlug}
        onSelectCourse={handleSelectCourse}
        onViewAllCourses={handleViewAllCourses}
        allCoursesLabel={activeOrgId ? `Manage organization courses (${switcherCourses.length})` : undefined}
      />
    </>
  );
}

function SidebarGroup({ label, items }: { label: string; items: NavItem[] }) {
  return (
    <div>
      <p className="px-2 text-[11px] font-semibold uppercase tracking-[0.14em] text-muted-foreground">
        {label}
      </p>
      <div className="mt-1.5">
        <SidebarItems items={items} />
      </div>
    </div>
  );
}

function SidebarItems({ items }: { items: NavItem[] }) {
  return (
    <div className="space-y-0.5">
      {items.map((item) => {
        const Icon = item.icon;
        const classes = cn(
          "flex items-center gap-2.5 rounded-lg px-2.5 py-2 text-sm font-medium outline-none transition-colors focus-visible:ring-2 focus-visible:ring-ring",
          item.active
            ? "bg-foreground text-background"
            : "text-muted-foreground hover:bg-muted hover:text-foreground"
        );
        return (
          <Link
            key={item.label}
            href={item.href}
            prefetch={item.noPrefetch ? false : undefined}
            aria-current={item.active ? "page" : undefined}
            className={classes}
          >
            <Icon className="size-4 shrink-0" />
            <span className="min-w-0 flex-1 truncate">{item.label}</span>
            {item.count !== undefined && item.count > 0 ? (
              <span
                className={cn(
                  "min-w-5 rounded-full px-1.5 py-0.5 text-center text-[10px] tabular-nums",
                  item.active ? "bg-background/15 text-background" : "bg-muted text-muted-foreground"
                )}
              >
                {item.count > 99 ? "99+" : item.count}
              </span>
            ) : null}
          </Link>
        );
      })}
    </div>
  );
}

function MobileItems({
  label,
  items,
  router,
}: {
  label?: string;
  items: NavItem[];
  router: ReturnType<typeof useRouter>;
}) {
  return (
    <DropdownMenuGroup>
      {label ? <DropdownMenuLabel>{label}</DropdownMenuLabel> : null}
      {items.map((item) => {
        const Icon = item.icon;
        return (
          <DropdownMenuItem
            key={item.label}
            className={cn("min-h-11 py-2 text-[15px]", item.active && "bg-accent font-medium")}
            onClick={() => router.push(item.href)}
          >
            <Icon />
            <span className="min-w-0 flex-1 truncate">{item.label}</span>
            {item.count !== undefined && item.count > 0 ? (
              <Badge variant="secondary" className="h-5 min-w-5 justify-center px-1.5 text-[10px]">
                {item.count > 99 ? "99+" : item.count}
              </Badge>
            ) : null}
          </DropdownMenuItem>
        );
      })}
    </DropdownMenuGroup>
  );
}

function courseSlugFromPath(pathname: string, courses: MentorSidebarCourse[]): string | null {
  const match = pathname.match(/^\/courses\/([^/]+)(?:\/|$)/);
  const slug = match?.[1];
  return slug && courses.some((course) => course.slug === slug) ? slug : null;
}
