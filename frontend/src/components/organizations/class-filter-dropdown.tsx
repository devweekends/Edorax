"use client";

import { useMemo, useState } from "react";
import { Check, ChevronDown, Search, Users } from "lucide-react";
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

export type ClassFilterOption = {
  id: string;
  name: string;
  teacherName: string;
  count: number;
  coverUrl?: string | null;
};

const CLASS_SHADES = [
  "bg-[#2434E0]",
  "bg-[#1E293B]",
  "bg-[#312E81]",
  "bg-[#0F766E]",
] as const;

function classShade(name: string): string {
  let hash = 0;
  for (let i = 0; i < name.length; i++) {
    hash = (hash * 31 + name.charCodeAt(i)) | 0;
  }
  return CLASS_SHADES[Math.abs(hash) % CLASS_SHADES.length]!;
}

function initialsFor(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return "?";
  if (parts.length === 1) return parts[0]!.slice(0, 2).toUpperCase();
  return `${parts[0]![0] ?? ""}${parts[parts.length - 1]![0] ?? ""}`.toUpperCase();
}

export function ClassThumb({
  name,
  coverUrl,
  size = "md",
}: {
  name: string;
  coverUrl?: string | null;
  size?: "sm" | "md" | "lg";
}) {
  const box =
    size === "sm"
      ? "size-5 rounded text-[10px]"
      : size === "lg"
        ? "size-10 rounded-lg text-xs"
        : "size-8 rounded-lg text-xs";
  if (coverUrl) {
    return (
      <img
        src={coverUrl}
        alt=""
        className={cn(box, "shrink-0 border border-border object-cover")}
      />
    );
  }
  return (
    <span
      className={cn(
        box,
        "grid shrink-0 place-items-center font-semibold text-white",
        classShade(name),
      )}
    >
      {initialsFor(name)}
    </span>
  );
}

/** Searchable class dropdown with class cover thumbnails and instructor metadata. */
export function ClassFilterDropdown({
  value,
  allValue = "all",
  onChange,
  classes,
  allTitle,
  allSubtitle,
  groupSingular,
  groupPlural,
  countWord = "member",
  showUnassigned = false,
}: {
  value: string;
  allValue?: string;
  onChange: (value: string) => void;
  classes: ClassFilterOption[];
  allTitle: string;
  allSubtitle?: string;
  groupSingular: string;
  groupPlural: string;
  countWord?: string;
  showUnassigned?: boolean;
}) {
  const [classSearch, setClassSearch] = useState("");

  const selectedClass = useMemo(
    () => classes.find((cls) => cls.id === value) ?? null,
    [classes, value],
  );

  const filteredClasses = useMemo(() => {
    const q = classSearch.trim().toLowerCase();
    if (!q) return classes;
    return classes.filter(
      (cls) => cls.name.toLowerCase().includes(q) || cls.teacherName.toLowerCase().includes(q),
    );
  }, [classes, classSearch]);

  const pluralCountWord = countWord.endsWith("s") ? countWord : `${countWord}s`;

  return (
    <DropdownMenu>
      <DropdownMenuTrigger
        type="button"
        aria-label={`Filter by ${groupSingular}`}
        className="inline-flex h-9 min-w-44 items-center justify-between gap-2 rounded-md border border-input bg-background px-3 text-sm text-foreground shadow-xs outline-none transition-colors hover:bg-muted/40 focus-visible:border-[#2434E0] focus-visible:ring-2 focus-visible:ring-ring"
      >
        <span className="flex min-w-0 items-center gap-2">
          {selectedClass ? (
            <ClassThumb name={selectedClass.name} coverUrl={selectedClass.coverUrl} size="sm" />
          ) : (
            <Users className="size-3.5 shrink-0 text-muted-foreground" />
          )}
          <span className="truncate">
            {value === allValue
              ? allTitle
              : value === "UNASSIGNED"
                ? `No ${groupSingular} assigned`
                : selectedClass?.name ?? allTitle}
          </span>
        </span>
        <ChevronDown className="size-3.5 shrink-0 text-muted-foreground" />
      </DropdownMenuTrigger>

      <DropdownMenuContent align="end" className="w-80 p-2">
        <div className="mb-2 px-1">
          <div className="relative">
            <Search className="pointer-events-none absolute top-1/2 left-2.5 size-3.5 -translate-y-1/2 text-muted-foreground" />
            <input
              type="search"
              value={classSearch}
              onChange={(event) => setClassSearch(event.target.value)}
              onKeyDown={(event) => event.stopPropagation()}
              placeholder={`Find a ${groupSingular}...`}
              className="h-8 w-full rounded-md border border-input bg-background pr-2.5 pl-8 text-xs text-foreground outline-none focus-visible:border-ring"
            />
          </div>
        </div>

        <DropdownMenuGroup>
          <DropdownMenuLabel>Filter by {groupSingular}</DropdownMenuLabel>
          <DropdownMenuItem
            className={cn("gap-3 py-2", value === allValue && "bg-primary/10")}
            onClick={() => onChange(allValue)}
          >
            <span className="grid size-8 shrink-0 place-items-center rounded-lg border border-border bg-muted text-muted-foreground">
              <Users className="size-4" />
            </span>
            <span className="min-w-0 flex-1">
              <span className="block truncate text-sm font-medium">{allTitle}</span>
              {allSubtitle ? (
                <span className="block text-[11px] text-muted-foreground">{allSubtitle}</span>
              ) : null}
            </span>
            {value === allValue ? <Check className="size-4 shrink-0 text-[#2434E0]" /> : null}
          </DropdownMenuItem>

          <div className="max-h-60 space-y-0.5 overflow-y-auto py-0.5">
            {filteredClasses.map((cls) => {
              const selected = value === cls.id;
              return (
                <DropdownMenuItem
                  key={cls.id}
                  className={cn("gap-3 py-2", selected && "bg-primary/10")}
                  onClick={() => onChange(cls.id)}
                >
                  <ClassThumb name={cls.name} coverUrl={cls.coverUrl} />
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-sm font-medium">{cls.name}</span>
                    <span className="block truncate text-[11px] text-muted-foreground">
                      {cls.teacherName} · {cls.count} {cls.count === 1 ? countWord : pluralCountWord}
                    </span>
                  </span>
                  {selected ? <Check className="size-4 shrink-0 text-[#2434E0]" /> : null}
                </DropdownMenuItem>
              );
            })}
            {filteredClasses.length === 0 ? (
              <p className="px-2 py-3 text-center text-xs text-muted-foreground">No matching {groupPlural}</p>
            ) : null}
          </div>

          {showUnassigned ? (
            <>
              <DropdownMenuSeparator />
              <DropdownMenuItem
                className={cn("gap-3 py-2", value === "UNASSIGNED" && "bg-primary/10")}
                onClick={() => onChange("UNASSIGNED")}
              >
                <span className="grid size-8 shrink-0 place-items-center rounded-lg border border-dashed border-border text-xs text-muted-foreground">
                  —
                </span>
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-sm font-medium">No {groupSingular} assigned</span>
                  <span className="block text-[11px] text-muted-foreground">Unenrolled in any {groupSingular}</span>
                </span>
                {value === "UNASSIGNED" ? <Check className="size-4 shrink-0 text-[#2434E0]" /> : null}
              </DropdownMenuItem>
            </>
          ) : null}
        </DropdownMenuGroup>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
