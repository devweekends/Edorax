"use client";

import { useCallback, useEffect, useState, type ReactNode } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  Activity,
  BadgePercent,
  BarChart3,
  BookOpen,
  Building2,
  CircleHelp,
  ClipboardList,
  CreditCard,
  Gauge,
  GraduationCap,
  LayoutDashboard,
  Menu,
  MessageSquareText,
  Settings2,
  ShieldCheck,
  Stamp,
  Ticket,
  UserCheck,
  Users,
} from "lucide-react";
import { Logo } from "@/components/brand/logo";
import { switchWorkspaceScopeAction, rememberWorkspaceScopeAction } from "@/server/actions/workspace-scope";
import { NotificationBell } from "@/components/notifications/notification-bell";
import { NotificationCenter } from "@/components/notifications/notification-center";
import { WorkspaceAccountMenu } from "@/components/workspace/workspace-account-menu";
import { RoleSwitcher, WorkspaceSwitcher } from "@/components/workspace/workspace-switcher";
import { DropdownMenu, DropdownMenuContent, DropdownMenuGroup, DropdownMenuItem, DropdownMenuLabel, DropdownMenuSeparator, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { OrganizationSwitcherDialog } from "@/components/organizations/organization-switcher-dialog";
import { cn } from "@/lib/utils";
import type { MyOrganization } from "@/shared/api/organizations";

export type OrganizationSection = { key: string; label: string; node: ReactNode };

const ICONS = {
  overview: LayoutDashboard,
  analytics: BarChart3,
  monitoring: Gauge,
  classes: GraduationCap,
  reviews: MessageSquareText,
  questions: CircleHelp,
  people: Users,
  enrollments: UserCheck,
  instructors: GraduationCap,
  compliance: ShieldCheck,
  courses: BookOpen,
  campaigns: BadgePercent,
  billing: CreditCard,
  reports: Activity,
  approvals: Stamp,
  audit: ClipboardList,
  invites: Ticket,
  settings: Settings2,
} as const;

const GROUPS: Array<{ title: string; keys: string[] }> = [
  { title: "Overview", keys: ["overview", "monitoring", "analytics"] },
  { title: "People & learning", keys: ["classes", "reviews", "questions", "people", "enrollments", "instructors", "compliance"] },
  { title: "Catalog & sales", keys: ["courses", "campaigns", "billing", "reports"] },
  { title: "Administration", keys: ["approvals", "audit", "invites", "settings"] },
];

type Props = {
  children: ReactNode;
  user: { name?: string | null; email?: string | null; image?: string | null; role?: string };
  signOutAction: () => Promise<void>;
  organizations: MyOrganization[];
  /** Absent on the organization list page. */
  organization?: { id: string; type: "COMPANY" | "EDUCATION" };
  sections?: Array<{ key: string; label: string }>;
  activeKey?: string;
};

/** The organization workspace chrome: fixed sidebar, searchable organization switcher, grouped navigation and account menu. */
export function OrganizationShell({ children, user, signOutAction, organizations, organization, sections = [], activeKey }: Props) {
  const router = useRouter();
  const [switcherOpen, setSwitcherOpen] = useState(false);

  const activeOrg = organization
    ? organizations.find((item) => item.id === organization.id) ?? null
    : null;

  const canSwitchOrg = organizations.length > 1;

  useEffect(() => {
    if (!organization?.id) return;
    void rememberWorkspaceScopeAction(organization.id);
  }, [organization?.id]);

  useEffect(() => {
    if (!canSwitchOrg) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === "k") {
        event.preventDefault();
        setSwitcherOpen((prev) => !prev);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [canSwitchOrg]);

  const handleSelectOrganization = useCallback(
    (org: MyOrganization) => {
      void switchWorkspaceScopeAction(org.id);
    },
    []
  );

  const handleViewAllOrganizations = useCallback(() => {
    router.push("/organizations");
  }, [router]);

  const href = (key: string) => `/organizations/${encodeURIComponent(organization!.id)}?tab=${key}`;
  const labelFor = (section: { key: string; label: string }) => section.key === "classes" && organization?.type === "COMPANY" ? "Teams" : section.label;
  const groups = GROUPS.map((group) => ({ title: group.title, items: sections.filter((section) => group.keys.includes(section.key)) })).filter((group) => group.items.length);
  const current = sections.find((section) => section.key === (activeKey ?? "overview")) ?? sections[0];

  return <div className="min-h-dvh bg-muted/30 text-foreground">
    <div className="sticky top-0 z-40 border-b bg-background/95 backdrop-blur lg:hidden">
      <div className="flex h-14 items-center justify-between gap-2 px-4">
        <Link href="/organizations" aria-label="Organizations" className="inline-flex items-center outline-none focus-visible:ring-2 focus-visible:ring-ring"><Logo size="sm" /></Link>
        <div className="flex items-center gap-1.5">
          <NotificationBell />
          <WorkspaceSwitcher
            organizations={organizations}
            activeOrganizationId={organization?.id ?? null}
            onFindOrganizations={canSwitchOrg ? () => setSwitcherOpen(true) : undefined}
            compact
          />
          <RoleSwitcher current="learn" userRole={user.role} organization={activeOrg} compact />
          <WorkspaceAccountMenu current="learn" user={user} organizations={organizations} activeOrganizationId={organization?.id ?? null} signOutAction={signOutAction} compact />
          {groups.length ? <DropdownMenu>
            <DropdownMenuTrigger render={<button type="button" className="grid size-10 place-items-center rounded-lg border bg-card outline-none transition-colors hover:bg-muted focus-visible:ring-2 focus-visible:ring-ring" aria-label="Open organization navigation" />}><Menu className="size-5" /></DropdownMenuTrigger>
            <DropdownMenuContent align="end" className="max-h-[calc(100dvh-5rem)] w-[min(21rem,calc(100vw-2rem))] overflow-y-auto p-1.5">
              {groups.map((group, index) => <div key={group.title}>{index > 0 ? <DropdownMenuSeparator /> : null}<DropdownMenuGroup><DropdownMenuLabel>{group.title}</DropdownMenuLabel>
                {group.items.map((item) => { const Icon = ICONS[item.key as keyof typeof ICONS] ?? LayoutDashboard; return <DropdownMenuItem key={item.key} className={cn("min-h-11 py-2 text-[15px]", current?.key === item.key && "bg-accent font-medium")} onClick={() => router.push(href(item.key))}><Icon /><span className="min-w-0 flex-1 truncate">{labelFor(item)}</span></DropdownMenuItem>; })}
              </DropdownMenuGroup></div>)}
              <DropdownMenuSeparator />
              {canSwitchOrg ? <DropdownMenuItem className="min-h-11 py-2 text-[15px]" onClick={() => router.push("/organizations")}><Building2 /><span className="min-w-0 flex-1 truncate">All organisations</span></DropdownMenuItem> : null}
            </DropdownMenuContent>
          </DropdownMenu> : null}
        </div>
      </div>
      {current ? <p className="flex items-center gap-2 border-t px-4 py-2 text-sm font-medium">{(() => { const Icon = ICONS[current.key as keyof typeof ICONS] ?? LayoutDashboard; return <Icon className="size-4 text-primary" aria-hidden />; })()}{labelFor(current)}</p> : null}
    </div>

    <aside className="fixed inset-y-0 left-0 z-40 hidden w-60 flex-col border-r border-border/70 bg-card lg:flex">
      <div className="flex h-16 shrink-0 items-center justify-between gap-3 border-b px-4">
        <Link href="/organizations" aria-label="Organizations" className="inline-flex items-center outline-none focus-visible:ring-2 focus-visible:ring-ring"><Logo size="sm" /></Link>
        <NotificationBell />
      </div>
      <div className="shrink-0 border-b p-3">
        <WorkspaceSwitcher
          organizations={organizations}
          activeOrganizationId={organization?.id ?? null}
          onFindOrganizations={canSwitchOrg ? () => setSwitcherOpen(true) : undefined}
        />
      </div>
      <nav aria-label="Organization sections" className="flex-1 space-y-5 overflow-y-auto p-3">
        {groups.length ? groups.map((group) => <div key={group.title} className="space-y-0.5">
          <p className="px-2.5 pb-1 text-[11px] font-semibold uppercase tracking-[0.12em] text-muted-foreground">{group.title}</p>
          {group.items.map((item) => { const Icon = ICONS[item.key as keyof typeof ICONS] ?? LayoutDashboard; const active = current?.key === item.key;
            return <Link key={item.key} href={href(item.key)} aria-current={active ? "page" : undefined} className={cn("flex items-center gap-2.5 rounded-lg px-2.5 py-2 text-sm outline-none transition-colors focus-visible:ring-2 focus-visible:ring-ring", active ? "bg-primary/10 font-semibold text-primary" : "font-medium text-muted-foreground hover:bg-muted hover:text-foreground")}><Icon className="size-4 shrink-0" aria-hidden /><span className="min-w-0 flex-1 truncate">{labelFor(item)}</span></Link>; })}
        </div>) : <div className="space-y-0.5"><p className="px-2.5 pb-1 text-[11px] font-semibold uppercase tracking-[0.12em] text-muted-foreground">Workspace</p><Link href="/organizations" aria-current="page" className="flex items-center gap-2.5 rounded-lg bg-primary/10 px-2.5 py-2 text-sm font-semibold text-primary"><Building2 className="size-4" aria-hidden />All organisations</Link></div>}
      </nav>
      <div className="shrink-0 space-y-1 border-t border-border/70 p-2">
        <RoleSwitcher current="learn" userRole={user.role} organization={activeOrg} />
        <WorkspaceAccountMenu current="learn" user={user} organizations={organizations} activeOrganizationId={organization?.id ?? null} signOutAction={signOutAction} />
      </div>
    </aside>

    <main className="min-h-dvh lg:pl-60"><div className="mx-auto w-full max-w-7xl px-4 py-8 sm:px-6 sm:py-10 lg:px-10"><NotificationCenter />{children}</div></main>

    <OrganizationSwitcherDialog
      open={switcherOpen}
      onClose={() => setSwitcherOpen(false)}
      organizations={organizations}
      activeOrganizationId={organization?.id ?? null}
      onSelectOrganization={handleSelectOrganization}
      onViewAllOrganizations={handleViewAllOrganizations}
    />
  </div>;
}
