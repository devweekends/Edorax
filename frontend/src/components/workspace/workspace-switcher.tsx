"use client";

import { Building2, Check, ChevronDown, GraduationCap, Home, LayoutDashboard, Search, Shield, ChevronsUpDown } from "lucide-react";
import { useRouter } from "next/navigation";
import { useTransition } from "react";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { setActiveSurfaceAction } from "@/server/actions/active-surface";
import { switchWorkspaceScopeAction } from "@/server/actions/workspace-scope";
import type { MyOrganization } from "@/shared/api/organizations";
import type { InstructorAccessView } from "@/shared/lib/instructor-access";
import { organizationRoleLabel } from "@/lib/organizations";
import { cn } from "@/lib/utils";

type Workspace = "learn" | "teach" | "admin";

export function WorkspaceSwitcher({
  organizations = [],
  activeOrganizationId = null,
  onFindOrganizations,
  compact = false,
  className,
}: {
  organizations?: MyOrganization[];
  activeOrganizationId?: string | null;
  onFindOrganizations?: () => void;
  compact?: boolean;
  className?: string;
}) {
  const [pending, startTransition] = useTransition();
  const activeOrganization = activeOrganizationId
    ? organizations.find((organization) => organization.id === activeOrganizationId) ?? null
    : null;
  const active = activeOrganization
    ? { label: activeOrganization.name, icon: activeOrganization.type === "COMPANY" ? Building2 : GraduationCap }
    : { label: "Personal account", icon: Home };
  const ActiveIcon = active.icon;

  const selectScope = (scope: string) => {
    startTransition(async () => {
      await switchWorkspaceScopeAction(scope);
    });
  };

  return (
    <DropdownMenu>
      <DropdownMenuTrigger
        render={
          <button
            type="button"
            disabled={pending}
            aria-label="Switch workspace"
            className={cn(
              "flex items-center gap-2 rounded-lg border border-border bg-background outline-none transition-colors hover:border-foreground/30 hover:bg-muted/40 focus-visible:ring-2 focus-visible:ring-ring",
              compact ? "size-10 justify-center" : "w-full px-2.5 py-2 text-left",
              className
            )}
          />
        }
      >
        <ActiveIcon className="size-4 shrink-0 text-primary" aria-hidden />
        {!compact ? (
          <>
            <span className="min-w-0 flex-1">
              <span className="block truncate text-sm font-semibold">{active.label}</span>
              {activeOrganization ? (
                <span className="block truncate text-[11px] text-muted-foreground">
                  {activeOrganization.type === "COMPANY" ? "Company workspace" : "Education workspace"}
                </span>
              ) : null}
            </span>
            <ChevronsUpDown className="size-4 shrink-0 text-muted-foreground" aria-hidden />
          </>
        ) : null}
      </DropdownMenuTrigger>
      <DropdownMenuContent side={compact ? "right" : "bottom"} align="start" className="w-56 p-1.5">
        <DropdownMenuGroup>
          <DropdownMenuLabel>Workspaces</DropdownMenuLabel>
          <DropdownMenuItem
            className="min-h-9 gap-2 px-2"
            disabled={pending || !activeOrganizationId}
            onClick={() => selectScope("personal")}
          >
            <Home className="size-4" aria-hidden />
            <span className="flex-1">Personal account</span>
            {!activeOrganizationId ? <Check className="size-4" aria-label="Current workspace" /> : null}
          </DropdownMenuItem>
          {organizations.map((organization) => {
            const Icon = organization.type === "COMPANY" ? Building2 : GraduationCap;
            const selected = organization.id === activeOrganizationId;
            return (
              <DropdownMenuItem
                key={organization.id}
                className="min-h-9 gap-2 px-2"
                disabled={pending || selected}
                onClick={() => selectScope(organization.id)}
              >
                <Icon className="size-4" aria-hidden />
                <span className="min-w-0 flex-1 truncate">{organization.name}</span>
                {selected ? <Check className="size-4" aria-label="Current workspace" /> : null}
              </DropdownMenuItem>
            );
          })}
          {onFindOrganizations ? (
            <DropdownMenuItem
              className="min-h-9 gap-2 px-2"
              onClick={onFindOrganizations}
            >
              <Search className="size-4" aria-hidden />
              <span className="flex-1">Find organization...</span>
            </DropdownMenuItem>
          ) : null}
        </DropdownMenuGroup>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

export function RoleSwitcher({
  current,
  userRole,
  instructorAccess,
  organization,
  compact = false,
  className,
}: {
  current: Workspace;
  userRole?: string;
  instructorAccess?: InstructorAccessView;
  organization?: Pick<MyOrganization, "role" | "type"> | null;
  compact?: boolean;
  className?: string;
}) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const role = instructorAccess?.role ?? userRole;
  const isAdmin = role === "ADMIN";
  const canTeach = isAdmin || role === "MENTOR";
  const options = [
    { key: "learn" as const, label: "Learner", icon: GraduationCap, visible: true },
    { key: "teach" as const, label: "Instructor", icon: LayoutDashboard, visible: canTeach },
    { key: "admin" as const, label: "Admin", icon: Shield, visible: isAdmin },
  ].filter((option) => option.visible);
  const currentLabel = organization
    ? organizationRoleLabel(organization.role, organization.type)
    : options.find((option) => option.key === current)?.label ?? "Learner";
  const CurrentIcon = organization
    ? organization.role === "ADMIN" ? Shield : organization.role === "MENTOR" ? LayoutDashboard : GraduationCap
    : options.find((option) => option.key === current)?.icon ?? GraduationCap;

  const selectRole = (workspace: Workspace) => {
    startTransition(async () => {
      if (workspace === "admin") {
        router.push("/admin");
        return;
      }
      await setActiveSurfaceAction(workspace);
    });
  };

  const roleTrigger = (
    <div
      title={`Role: ${currentLabel}`}
      className={cn(
        "flex items-center gap-2 rounded-lg",
        compact ? "size-10 justify-center" : "w-full px-2.5 py-2",
        className
      )}
    >
      <CurrentIcon className="size-4 shrink-0 text-muted-foreground" aria-hidden />
      {!compact ? (
        <>
          <span className="min-w-0 flex-1">
            <span className="block text-[10px] font-semibold uppercase tracking-[0.12em] text-muted-foreground">Role</span>
            <span className="block truncate text-sm font-medium">{currentLabel}</span>
          </span>
          {!organization && options.length > 1 ? <ChevronDown className="size-4 shrink-0 text-muted-foreground" aria-hidden /> : null}
        </>
      ) : null}
    </div>
  );

  if (organization || options.length < 2) {
    return <div aria-label={`Current role: ${currentLabel}`} className={compact ? "" : "w-full"}>{roleTrigger}</div>;
  }

  return (
    <DropdownMenu>
      <DropdownMenuTrigger
        render={
          <button
            type="button"
            disabled={pending}
            aria-label={`Switch role, current role: ${currentLabel}`}
            className={cn(
              "rounded-lg text-left outline-none transition-colors hover:bg-muted focus-visible:ring-2 focus-visible:ring-ring",
              compact ? "grid size-10 place-items-center" : "w-full"
            )}
          />
        }
      >
        {roleTrigger}
      </DropdownMenuTrigger>
      <DropdownMenuContent side={compact ? "right" : "bottom"} align="start" className="w-56 p-1.5">
        <DropdownMenuGroup>
          <DropdownMenuLabel>Switch role</DropdownMenuLabel>
          {options.map(({ key, label, icon: Icon }) => (
            <DropdownMenuItem
              key={key}
              className="min-h-9 gap-2 px-2"
              disabled={pending || current === key}
              onClick={() => selectRole(key)}
            >
              <Icon className="size-4" aria-hidden />
              <span className="flex-1">{label}</span>
              {current === key ? <Check className="size-4" aria-label="Current role" /> : null}
            </DropdownMenuItem>
          ))}
        </DropdownMenuGroup>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
