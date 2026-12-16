"use client";

import { useCallback, useEffect, useState, type ReactNode } from "react";
import Link from "next/link";
import Image from "next/image";
import { useRouter } from "next/navigation";
import {
  Activity,
  BadgePercent,
  BarChart3,
  BookOpen,
  Building2,
  ChevronsUpDown,
  CircleHelp,
  ClipboardList,
  CreditCard,
  Gauge,
  GraduationCap,
  Home,
  LayoutDashboard,
  Menu,
  MessageSquareText,
  Search,
  Settings2,
  ShieldCheck,
  Ticket,
  UserCheck,
  Users,
} from "lucide-react";
import { Logo } from "@/components/brand/logo";
import { switchWorkspaceScopeAction, rememberWorkspaceScopeAction } from "@/server/actions/workspace-scope";
import { NotificationBell } from "@/components/notifications/notification-bell";
import { NotificationCenter } from "@/components/notifications/notification-center";
import { WorkspaceAccountMenu } from "@/components/workspace/workspace-account-menu";
import { DropdownMenu, DropdownMenuContent, DropdownMenuGroup, DropdownMenuItem, DropdownMenuLabel, DropdownMenuSeparator, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { OrganizationSwitcherDialog, orgCoverSrc } from "@/components/organizations/organization-switcher-dialog";
import { cn } from "@/lib/utils";
import { ROLE_LABEL } from "@/lib/organizations";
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
  audit: ClipboardList,
  invites: Ticket,
  settings: Settings2,
} as const;

const GROUPS: Array<{ title: string; keys: string[] }> = [
  { title: "Overview", keys: ["overview", "monitoring", "analytics"] },
  { title: "People & learning", keys: ["classes", "reviews", "questions", "people", "enrollments", "instructors", "compliance"] },
  { title: "Catalog & sales", keys: ["courses", "campaigns", "billing", "reports"] },
  { title: "Administration", keys: ["audit", "invites", "settings"] },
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

  const picker = activeOrg ? (
    <DropdownMenu>
      <DropdownMenuTrigger
        render={
          <button
            type="button"
            className="flex w-full items-center gap-2.5 rounded-lg border border-border bg-background px-2.5 py-2 text-left outline-none transition-colors hover:border-foreground/30 hover:bg-muted/40 focus-visible:ring-2 focus-visible:ring-ring"
            aria-label="Switch workspace or organization"
          />
        }
      >
        <span className="relative h-9 w-12 shrink-0 overflow-hidden rounded-md border border-border bg-muted">
          <Image
            unoptimized
            src={orgCoverSrc(activeOrg.type)}
            alt=""
            fill
            sizes="48px"
            className="object-cover"
          />
        </span>
        <span className="min-w-0 flex-1">
          <span className="block truncate text-sm font-semibold text-foreground">
            {activeOrg.name}
          </span>
          <span className="mt-0.5 block truncate text-[11px] text-muted-foreground">
            {activeOrg.type === "COMPANY" ? "Company" : "Education"} · {ROLE_LABEL[activeOrg.role]}
          </span>
        </span>
        <ChevronsUpDown className="size-4 shrink-0 text-muted-foreground" aria-hidden />
      </DropdownMenuTrigger>
      <DropdownMenuContent align="start" className="w-60 p-1.5">
        <DropdownMenuGroup>
          <DropdownMenuLabel>Switch scope</DropdownMenuLabel>
          <DropdownMenuItem
            className="min-h-9 gap-2 px-2"
            onClick={() => void switchWorkspaceScopeAction("personal")}
          >
            <Home className="size-4" />
            <span className="flex-1 truncate">Personal account</span>
          </DropdownMenuItem>
          {organizations.map((org) => (
            <DropdownMenuItem
              key={org.id}
              className={cn("min-h-9 gap-2 px-2", org.id === activeOrg.id && "bg-accent font-medium")}
              disabled={org.id === activeOrg.id}
              onClick={() => void switchWorkspaceScopeAction(org.id)}
            >
              {org.type === "COMPANY" ? <Building2 className="size-4 text-[#2434E0]" /> : <GraduationCap className="size-4 text-[#2434E0]" />}
              <span className="min-w-0 flex-1 truncate">{org.name}</span>
            </DropdownMenuItem>
          ))}
        </DropdownMenuGroup>
        {canSwitchOrg ? (
          <>
            <DropdownMenuSeparator />
            <DropdownMenuItem className="min-h-9 gap-2 px-2" onClick={() => setSwitcherOpen(true)}>
              <Search className="size-4" />
              <span className="flex-1">Find organization...</span>
            </DropdownMenuItem>
          </>
        ) : null}
      </DropdownMenuContent>
    </DropdownMenu>
  ) : canSwitchOrg ? (
    <button
      type="button"
      onClick={() => setSwitcherOpen(true)}
      className="flex w-full items-center gap-2 rounded-lg border border-border bg-background px-2.5 py-2 text-left text-sm text-muted-foreground outline-none transition-colors hover:border-foreground/30 hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring"
      aria-label="Jump to an organization"
    >
      <Search className="size-3.5 shrink-0" aria-hidden />
      <span className="min-w-0 flex-1 truncate text-[13px] font-medium">
        Jump to organization...
      </span>
      <kbd className="rounded border border-border bg-muted/60 px-1.5 py-0.5 font-mono text-[10px] text-muted-foreground">
        ⌘K
      </kbd>
    </button>
  ) : null;

  return <div className="min-h-dvh bg-muted/30 text-foreground">
    <div className="sticky top-0 z-40 border-b bg-background/95 backdrop-blur lg:hidden">
      <div className="flex h-14 items-center justify-between gap-2 px-4">
        <Link href="/organizations" aria-label="Organizations" className="inline-flex items-center outline-none focus-visible:ring-2 focus-visible:ring-ring"><Logo size="sm" /></Link>
        <div className="flex items-center gap-1.5">
          {canSwitchOrg ? (
            <button
              type="button"
              onClick={() => setSwitcherOpen(true)}
              className="inline-flex h-9 max-w-[10.5rem] items-center gap-1.5 rounded-lg border border-border bg-card px-2 text-xs font-medium text-foreground transition-colors hover:bg-muted"
              aria-label="Switch organization"
            >
              {activeOrg ? (
                <>
                  <span className="relative size-5 shrink-0 overflow-hidden rounded border border-border bg-muted">
                    <Image unoptimized src={orgCoverSrc(activeOrg.type)} alt="" fill sizes="20px" className="object-cover" />
                  </span>
                  <span className="truncate">{activeOrg.name}</span>
                  <ChevronsUpDown className="size-3.5 shrink-0 text-muted-foreground" />
                </>
              ) : (
                <>
                  <Search className="size-3.5 shrink-0 text-muted-foreground" />
                  <span className="truncate text-muted-foreground">Switch org</span>
                </>
              )}
            </button>
          ) : null}
          <NotificationBell />
          <WorkspaceAccountMenu current="learn" user={user} organizations={organizations} activeOrganizationId={organization?.id ?? null} signOutAction={signOutAction} compact />
          {groups.length ? <DropdownMenu>
            <DropdownMenuTrigger render={<button type="button" className="grid size-10 place-items-center rounded-lg border bg-card outline-none transition-colors hover:bg-muted focus-visible:ring-2 focus-visible:ring-ring" aria-label="Open organization navigation" />}><Menu className="size-5" /></DropdownMenuTrigger>
            <DropdownMenuContent align="end" className="max-h-[calc(100dvh-5rem)] w-[min(21rem,calc(100vw-2rem))] overflow-y-auto p-1.5">
              {groups.map((group, index) => <div key={group.title}>{index > 0 ? <DropdownMenuSeparator /> : null}<DropdownMenuGroup><DropdownMenuLabel>{group.title}</DropdownMenuLabel>
                {group.items.map((item) => { const Icon = ICONS[item.key as keyof typeof ICONS] ?? LayoutDashboard; return <DropdownMenuItem key={item.key} className={cn("min-h-11 py-2 text-[15px]", current?.key === item.key && "bg-accent font-medium")} onClick={() => router.push(href(item.key))}><Icon /><span className="min-w-0 flex-1 truncate">{labelFor(item)}</span></DropdownMenuItem>; })}
              </DropdownMenuGroup></div>)}
              <DropdownMenuSeparator />
              <DropdownMenuItem className="min-h-11 py-2 text-[15px]" onClick={() => void switchWorkspaceScopeAction("personal")}><Home /><span className="min-w-0 flex-1 truncate">Personal account</span></DropdownMenuItem>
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
      {picker ? <div className="shrink-0 border-b p-3">{picker}</div> : null}
      <nav aria-label="Organization sections" className="flex-1 space-y-5 overflow-y-auto p-3">
        {groups.length ? groups.map((group) => <div key={group.title} className="space-y-0.5">
          <p className="px-2.5 pb-1 text-[11px] font-semibold uppercase tracking-[0.12em] text-muted-foreground">{group.title}</p>
          {group.items.map((item) => { const Icon = ICONS[item.key as keyof typeof ICONS] ?? LayoutDashboard; const active = current?.key === item.key;
            return <Link key={item.key} href={href(item.key)} aria-current={active ? "page" : undefined} className={cn("flex items-center gap-2.5 rounded-lg px-2.5 py-2 text-sm outline-none transition-colors focus-visible:ring-2 focus-visible:ring-ring", active ? "bg-primary/10 font-semibold text-primary" : "font-medium text-muted-foreground hover:bg-muted hover:text-foreground")}><Icon className="size-4 shrink-0" aria-hidden /><span className="min-w-0 flex-1 truncate">{labelFor(item)}</span></Link>; })}
        </div>) : <div className="space-y-0.5"><p className="px-2.5 pb-1 text-[11px] font-semibold uppercase tracking-[0.12em] text-muted-foreground">Workspace</p><Link href="/organizations" aria-current="page" className="flex items-center gap-2.5 rounded-lg bg-primary/10 px-2.5 py-2 text-sm font-semibold text-primary"><Building2 className="size-4" aria-hidden />All organisations</Link></div>}
        <div className="space-y-0.5">
          <p className="px-2.5 pb-1 text-[11px] font-semibold uppercase tracking-[0.12em] text-muted-foreground">Account</p>
          <button
            type="button"
            onClick={() => void switchWorkspaceScopeAction("personal")}
            className="flex w-full items-center gap-2.5 rounded-lg px-2.5 py-2 text-left text-sm font-medium text-muted-foreground hover:bg-muted hover:text-foreground"
          >
            <Home className="size-4 shrink-0" aria-hidden />
            <span className="min-w-0 flex-1 truncate">Personal account</span>
          </button>
          {organization && canSwitchOrg ? (
            <Link href="/organizations" className="flex items-center gap-2.5 rounded-lg px-2.5 py-2 text-sm font-medium text-muted-foreground hover:bg-muted hover:text-foreground">
              <Building2 className="size-4" aria-hidden />All organisations
            </Link>
          ) : null}
        </div>
      </nav>
      <div className="shrink-0 border-t border-border/70 p-2"><WorkspaceAccountMenu current="learn" user={user} organizations={organizations} activeOrganizationId={organization?.id ?? null} signOutAction={signOutAction} /></div>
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
