"use client";

import { useMemo, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  ArrowUpRight,
  BarChart3,
  BookOpen,
  ChevronDown,
  ChevronUp,
  Plus,
  Search,
  Settings2,
  SlidersHorizontal,
} from "lucide-react";
import { apiFetch } from "@/lib/api-client";
import { organizationErrorText } from "@/lib/organizations";
import { cn } from "@/lib/utils";
import { ClassThumb } from "@/components/organizations/class-filter-dropdown";
import { OrganizationCourseCreate } from "@/components/organizations/organization-course-create";
import { OrganizationEarnings } from "@/components/organizations/organization-earnings";
import { OrganizationSharing } from "@/components/organizations/organization-sharing";
import { OrganizationSeatManager } from "@/components/organizations/organization-seat-manager";
import { EmptyState, Field, MoneyInput, Panel, Segmented } from "@/components/organizations/organization-ui";
import { Badge } from "@/components/ui/badge";
import { Button, buttonVariants } from "@/components/ui/button";
import type { OrganizationDetail } from "@/shared/api/organizations";

type CourseSubTab = "catalog" | "sharing" | "earnings";
type StatusFilter = "ALL" | "PUBLISHED" | "DRAFT";
type OrgCourse = OrganizationDetail["courses"][number];

function priceLabel(type: "FREE" | "PAID", cents: number | null, currency: string) {
  return type === "PAID" ? `${currency} ${((cents ?? 0) / 100).toFixed(2)}` : "Free";
}

function summarizePricing(course: OrgCourse, internalOnly: boolean): string {
  if (internalOnly) {
    const type = course.internalPricingType ?? course.pricingType;
    const cents = course.internalPricingType ? course.internalPriceCents : course.priceCents;
    return `Internal: ${priceLabel(type, cents, course.currency)}`;
  }
  if (course.visibility === "PUBLIC") {
    const memberType = course.internalPricingType ?? course.pricingType;
    const memberCents = course.internalPricingType ? course.internalPriceCents : course.priceCents;
    const memberPrice = priceLabel(memberType, memberCents, course.currency);
    const publicPrice = priceLabel(course.pricingType, course.priceCents, course.currency);
    return memberPrice === publicPrice
      ? `${memberPrice} (Members & Public)`
      : `Members: ${memberPrice} · Public: ${publicPrice}`;
  }
  return `Members: ${priceLabel(course.pricingType, course.priceCents, course.currency)}`;
}

export function OrganizationCourses({ detail }: { detail: OrganizationDetail }) {
  const isAdmin = detail.viewerRole === "ADMIN";
  const canCreate = isAdmin || detail.viewerRole === "MENTOR";

  const [subTab, setSubTab] = useState<CourseSubTab>("catalog");
  const [showCreate, setShowCreate] = useState(false);
  const [search, setSearch] = useState("");
  const [statusFilter, setStatusFilter] = useState<StatusFilter>("ALL");
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [expandedCourseId, setExpandedCourseId] = useState<string | null>(null);

  const ownedIds = useMemo(() => new Set(detail.courses.map((course) => course.id)), [detail.courses]);

  const classNamesByCourseId = useMemo(() => {
    const map = new Map<string, string[]>();
    for (const classroom of detail.classes) {
      if (classroom.archived) continue;
      for (const course of classroom.courses) {
        const list = map.get(course.id) ?? [];
        list.push(classroom.name);
        map.set(course.id, list);
      }
    }
    return map;
  }, [detail.classes]);

  const externalCourses = useMemo(() => {
    const map = new Map<
      string,
      { course: OrganizationDetail["classes"][number]["courses"][number]; classes: string[] }
    >();
    for (const classroom of detail.classes) {
      for (const course of classroom.courses) {
        if (ownedIds.has(course.id)) continue;
        const current = map.get(course.id) ?? { course, classes: [] };
        current.classes.push(classroom.name);
        map.set(course.id, current);
      }
    }
    return [...map.values()].sort((a, b) => a.course.title.localeCompare(b.course.title));
  }, [detail.classes, ownedIds]);

  const statusCounts = useMemo(() => {
    const needle = search.trim().toLowerCase();
    const matched = detail.courses.filter((c) => !needle || c.title.toLowerCase().includes(needle));
    return {
      ALL: matched.length,
      PUBLISHED: matched.filter((c) => c.status === "PUBLISHED").length,
      DRAFT: matched.filter((c) => c.status === "DRAFT").length,
    };
  }, [detail.courses, search]);

  const visibleCourses = useMemo(() => {
    const needle = search.trim().toLowerCase();
    return detail.courses.filter((course) => {
      if (needle && !course.title.toLowerCase().includes(needle)) return false;
      if (statusFilter !== "ALL" && course.status !== statusFilter) return false;
      return true;
    });
  }, [detail.courses, search, statusFilter]);

  const toggle = (id: string) =>
    setSelected((current) => {
      const next = new Set(current);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });

  const allVisibleSelected =
    visibleCourses.length > 0 && visibleCourses.every((course) => selected.has(course.id));

  const subTabs: Array<{ key: CourseSubTab; label: string }> = [
    { key: "catalog", label: `Courses (${detail.courses.length})` },
    ...(isAdmin ? [{ key: "sharing" as const, label: "Seats & Sharing" }] : []),
    ...(isAdmin && detail.type === "EDUCATION" ? [{ key: "earnings" as const, label: "Earnings" }] : []),
  ];

  return (
    <section aria-label="Organization courses" className="space-y-6">
      <header className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h2 className="text-2xl font-semibold tracking-tight text-foreground">Courses</h2>
          <p className="mt-1 text-sm text-muted-foreground">
            {isAdmin
              ? detail.type === "COMPANY"
                ? "Manage curriculum and internal employee pricing."
                : "Manage curriculum, member pricing, shared seats, and public catalog visibility."
              : "Create draft courses and manage curriculum for classes you teach."}
          </p>
        </div>

        {canCreate ? (
          <Button
            type="button"
            onClick={() => {
              setSubTab("catalog");
              setShowCreate((prev) => !prev);
            }}
            className="h-9 shrink-0 bg-[#2434E0] text-white hover:bg-[#2434E0]/90"
          >
            <Plus className="size-4" aria-hidden />
            <span>{showCreate ? "Hide form" : "New course"}</span>
          </Button>
        ) : null}
      </header>

      {subTabs.length > 1 ? (
        <div
          role="tablist"
          aria-label="Course sections"
          className="inline-flex overflow-hidden rounded-lg border border-border bg-card"
        >
          {subTabs.map((tab, idx) => {
            const active = subTab === tab.key;
            return (
              <button
                key={tab.key}
                type="button"
                role="tab"
                aria-selected={active}
                onClick={() => setSubTab(tab.key)}
                className={cn(
                  "h-9 px-3.5 text-sm font-medium transition-colors",
                  idx > 0 && "border-l border-border",
                  active
                    ? "bg-[#2434E0] text-white"
                    : "text-muted-foreground hover:bg-muted hover:text-foreground",
                )}
              >
                {tab.label}
              </button>
            );
          })}
        </div>
      ) : null}

      {subTab === "catalog" ? (
        <div className="space-y-4">
          {showCreate && canCreate ? (
            <OrganizationCourseCreate
              organizationId={detail.id}
              onClose={() => setShowCreate(false)}
            />
          ) : null}

          <div className="flex flex-col gap-3 rounded-xl border border-border bg-card p-3.5">
            <div className="flex flex-wrap items-center justify-between gap-2.5">
              <div className="relative min-w-[200px] flex-1">
                <Search
                  className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground"
                  aria-hidden
                />
                <input
                  type="search"
                  value={search}
                  onChange={(event) => setSearch(event.target.value)}
                  placeholder="Search organization courses..."
                  aria-label="Search courses"
                  className="h-9 w-full rounded-md border border-input bg-background pr-3 pl-9 text-sm text-foreground placeholder:text-muted-foreground outline-none focus-visible:border-[#2434E0] focus-visible:ring-2 focus-visible:ring-ring"
                />
              </div>

              {isAdmin && visibleCourses.length > 1 ? (
                <label className="inline-flex h-9 cursor-pointer items-center gap-2 rounded-md border border-border bg-background px-3 text-xs font-medium text-foreground hover:bg-muted/40">
                  <input
                    type="checkbox"
                    checked={allVisibleSelected}
                    onChange={() =>
                      setSelected(
                        allVisibleSelected ? new Set() : new Set(visibleCourses.map((course) => course.id)),
                      )
                    }
                    className="size-3.5 accent-[#2434E0]"
                  />
                  <span>Select all</span>
                </label>
              ) : null}
            </div>

            <div
              role="group"
              aria-label="Course status filter"
              className="flex flex-wrap gap-1.5 border-t border-border/60 pt-2.5"
            >
              {(
                [
                  { key: "ALL", label: "All courses" },
                  { key: "PUBLISHED", label: "Published" },
                  { key: "DRAFT", label: "Drafts" },
                ] as const
              ).map((pill) => {
                const active = statusFilter === pill.key;
                return (
                  <button
                    key={pill.key}
                    type="button"
                    aria-pressed={active}
                    onClick={() => setStatusFilter(pill.key)}
                    className={cn(
                      "inline-flex items-center gap-1.5 rounded-md border px-3 py-1 text-xs font-medium transition-colors",
                      active
                        ? "border-[#2434E0] bg-[#2434E0] text-white"
                        : "border-border bg-background text-muted-foreground hover:text-foreground",
                    )}
                  >
                    <span>{pill.label}</span>
                    <span className={cn("tabular-nums", active ? "text-white/80" : "text-muted-foreground")}>
                      {statusCounts[pill.key]}
                    </span>
                  </button>
                );
              })}
            </div>
          </div>

          {isAdmin && selected.size > 0 ? (
            <BulkAccessBar
              organizationId={detail.id}
              internalOnly={detail.type === "COMPANY"}
              courseIds={[...selected]}
              onClear={() => setSelected(new Set())}
            />
          ) : null}

          {detail.courses.length === 0 ? (
            <EmptyState>
              {isAdmin
                ? "No organization courses yet. Click New course to create one, or invite an instructor to build curriculum."
                : "No organization courses yet. Click New course to create a draft course for your classes."}
            </EmptyState>
          ) : visibleCourses.length === 0 ? (
            <EmptyState>No courses match your current search or filter.</EmptyState>
          ) : (
            <ul className="space-y-3">
              {visibleCourses.map((course) => {
                const usedIn = classNamesByCourseId.get(course.id) ?? [];
                const expanded = expandedCourseId === course.id;
                const isSelected = selected.has(course.id);

                return (
                  <li
                    key={course.id}
                    className={cn(
                      "overflow-hidden rounded-xl border bg-card transition-colors",
                      isSelected ? "border-[#2434E0]" : "border-border",
                    )}
                  >
                    <div className="flex flex-col gap-4 p-4 xl:flex-row xl:items-center xl:justify-between">
                      <div className="flex min-w-0 flex-1 items-start gap-3">
                        {isAdmin ? (
                          <input
                            type="checkbox"
                            aria-label={`Select ${course.title}`}
                            checked={isSelected}
                            onChange={() => toggle(course.id)}
                            className="mt-2.5 size-4 shrink-0 accent-[#2434E0]"
                          />
                        ) : null}

                        <ClassThumb name={course.title} coverUrl={course.coverUrl ?? null} size="lg" />

                        <div className="min-w-0 space-y-1">
                          <div className="flex flex-wrap items-center gap-2">
                            <h3 className="truncate text-base font-semibold tracking-tight text-foreground">
                              {course.title}
                            </h3>
                            <Badge variant={course.status === "PUBLISHED" ? "default" : "outline"}>
                              {course.status === "PUBLISHED"
                                ? "Published"
                                : course.status === "DRAFT"
                                  ? "Draft"
                                  : "Archived"}
                            </Badge>
                            <Badge variant="secondary">
                              {course.visibility === "PUBLIC" && detail.type !== "COMPANY" ? "Internal & Public" : "Internal only"}
                            </Badge>
                          </div>

                          <p className="text-xs text-muted-foreground">
                            <span className="font-medium text-foreground">{summarizePricing(course, detail.type === "COMPANY")}</span>
                            <span className="mx-1.5">·</span>
                            {usedIn.length > 0
                              ? `Used in ${usedIn.join(", ")}`
                              : "Not assigned to any class yet"}
                          </p>
                        </div>
                      </div>

                      <div className="flex shrink-0 flex-wrap items-center gap-2">
                        {isAdmin ? (
                          <Button
                            type="button"
                            variant={expanded ? "secondary" : "outline"}
                            size="sm"
                            aria-expanded={expanded}
                            onClick={() => setExpandedCourseId(expanded ? null : course.id)}
                          >
                            <SlidersHorizontal className="size-3.5" aria-hidden />
                            <span>Access &amp; pricing</span>
                            {expanded ? (
                              <ChevronUp className="size-3.5" aria-hidden />
                            ) : (
                              <ChevronDown className="size-3.5" aria-hidden />
                            )}
                          </Button>
                        ) : null}

                        <Link
                          href={`/courses/${encodeURIComponent(course.slug)}/edit`}
                          className={buttonVariants({ variant: "outline", size: "sm" })}
                        >
                          <BookOpen className="size-3.5" aria-hidden />
                          <span>Curriculum</span>
                        </Link>
                        <Link
                          href={`/courses/${encodeURIComponent(course.slug)}/reports`}
                          className={buttonVariants({ variant: "outline", size: "sm" })}
                        >
                          <BarChart3 className="size-3.5" aria-hidden />
                          <span>Reports</span>
                        </Link>
                        <Link
                          href={`/courses/${encodeURIComponent(course.slug)}/settings`}
                          className={buttonVariants({ variant: "outline", size: "sm" })}
                        >
                          <Settings2 className="size-3.5" aria-hidden />
                          <span>Settings</span>
                        </Link>
                      </div>
                    </div>

                    {isAdmin && expanded ? (
                      <CourseAccessControl
                        organizationId={detail.id}
                        internalOnly={detail.type === "COMPANY"}
                        course={course}
                      />
                    ) : null}
                  </li>
                );
              })}
            </ul>
          )}

          {externalCourses.length > 0 ? (
            <Panel
              title="External courses used by classes"
              description="Courses from other instructors or the public catalog assigned to your classes."
            >
              <ul className="divide-y divide-border">
                {externalCourses.map(({ course, classes }) => (
                  <li
                    key={course.id}
                    className="flex flex-wrap items-center justify-between gap-3 py-3 first:pt-0 last:pb-0"
                  >
                    <div className="flex min-w-0 items-center gap-3">
                      <ClassThumb name={course.title} coverUrl={course.coverUrl ?? null} size="md" />
                      <div className="min-w-0">
                        <p className="truncate font-medium text-foreground">{course.title}</p>
                        <p className="mt-0.5 truncate text-xs text-muted-foreground">
                          Used in {classes.join(", ")}
                        </p>
                      </div>
                    </div>
                    <Link
                      href={`/courses/${encodeURIComponent(course.slug)}`}
                      className={buttonVariants({ variant: "outline", size: "sm" })}
                    >
                      <span>View course</span>
                      <ArrowUpRight className="size-3.5" aria-hidden />
                    </Link>
                  </li>
                ))}
              </ul>
            </Panel>
          ) : null}
        </div>
      ) : null}

      {subTab === "sharing" && isAdmin ? (
        <div className="space-y-6">
          <OrganizationSeatManager detail={detail} />
          <OrganizationSharing detail={detail} />
        </div>
      ) : null}

      {subTab === "earnings" && isAdmin && detail.type === "EDUCATION" ? (
        <OrganizationEarnings detail={detail} />
      ) : null}
    </section>
  );
}

function PriceRow({
  title,
  hint,
  course,
  type,
  price,
  currency,
  onType,
  onPrice,
  onCurrency,
}: {
  title: string;
  hint: string;
  course: string;
  type: "FREE" | "PAID";
  price: string;
  currency: string;
  onType: (value: "FREE" | "PAID") => void;
  onPrice: (value: string) => void;
  onCurrency?: (value: string) => void;
}) {
  return (
    <Field label={title} hint={hint}>
      <div className="flex flex-wrap items-center gap-2">
        <Segmented
          label={`${title} for ${course}`}
          value={type}
          onChange={onType}
          options={[
            { value: "FREE", label: "Free" },
            { value: "PAID", label: "Paid" },
          ]}
        />
        <MoneyInput
          label={`${title} amount for ${course}`}
          value={type === "PAID" ? price : ""}
          currency={currency}
          onChange={onPrice}
          onCurrency={onCurrency}
          disabled={type === "FREE"}
        />
      </div>
    </Field>
  );
}

function CourseAccessControl({
  organizationId,
  internalOnly,
  course,
}: {
  organizationId: string;
  internalOnly: boolean;
  course: OrgCourse;
}) {
  const router = useRouter();
  const storedSetting: "PUBLIC" | "ORGANIZATION" | "DRAFT" =
    course.status === "DRAFT" ? "DRAFT" : course.visibility;
  const currentSetting = internalOnly && storedSetting === "PUBLIC" ? "ORGANIZATION" : storedSetting;
  const initialInternalType = course.internalPricingType ?? course.pricingType;
  const initialInternalCents = course.internalPricingType
    ? course.internalPriceCents ?? 0
    : course.priceCents ?? 0;
  const initialPriceType = internalOnly ? initialInternalType : course.pricingType;
  const initialPriceCents = internalOnly ? initialInternalCents : course.priceCents ?? 0;

  const [setting, setSetting] = useState<"PUBLIC" | "ORGANIZATION" | "DRAFT">(currentSetting);
  const [pricingType, setPricingType] = useState<"FREE" | "PAID">(initialPriceType);
  const [price, setPrice] = useState(initialPriceCents ? (initialPriceCents / 100).toFixed(2) : "");
  const [internalType, setInternalType] = useState<"FREE" | "PAID">(initialInternalType);
  const [internalPrice, setInternalPrice] = useState(
    initialInternalCents ? (initialInternalCents / 100).toFixed(2) : "",
  );
  const [currency, setCurrency] = useState(course.currency ?? "USD");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);

  const audience = setting === "DRAFT" ? (internalOnly ? "ORGANIZATION" : course.visibility) : setting;
  const both = !internalOnly && audience === "PUBLIC";
  const cents = (value: string) => Math.round(Number(value || "0") * 100);
  const validPrice = (type: "FREE" | "PAID", value: string) =>
    type === "FREE" || (Number.isFinite(Number(value)) && Number(value) > 0);

  const save = async () => {
    setBusy(true);
    setError(null);
    setSaved(false);
    try {
      await apiFetch(
        `/api/v1/organizations/${encodeURIComponent(organizationId)}/courses/${encodeURIComponent(course.id)}/access`,
        {
          method: "PATCH",
          json: {
            setting,
            pricingType,
            priceCents: pricingType === "PAID" ? cents(price) : 0,
            currency,
            ...(both
              ? {
                  internalPricingType: internalType,
                  internalPriceCents: internalType === "PAID" ? cents(internalPrice) : 0,
                }
              : {}),
          },
        },
      );
      setSaved(true);
      router.refresh();
    } catch (reason) {
      setError(organizationErrorText(reason));
    } finally {
      setBusy(false);
    }
  };

  const priceChanged =
    pricingType !== initialPriceType ||
    (pricingType === "PAID" && cents(price) !== initialPriceCents) ||
    currency.toUpperCase() !== (course.currency ?? "USD") ||
    (both &&
      (internalType !== initialInternalType ||
        (internalType === "PAID" && cents(internalPrice) !== initialInternalCents)));

  const valid =
    validPrice(pricingType, price) && (!both || validPrice(internalType, internalPrice)) && currency.length === 3;
  const dirty = (internalOnly && storedSetting === "PUBLIC") || setting !== currentSetting || priceChanged;

  const audienceOptions: Array<{ value: "ORGANIZATION" | "PUBLIC" | "DRAFT"; label: string }> = [
    { value: "ORGANIZATION", label: "Internal only" },
    ...(!internalOnly ? [{ value: "PUBLIC" as const, label: "Internal & Public" }] : []),
    { value: "DRAFT", label: "Draft" },
  ];

  return (
    <div className="space-y-4 border-t border-border bg-muted/30 p-4">
      <Field label="Who is this course for?">
        <Segmented
          label={`Audience for ${course.title}`}
          value={setting}
          onChange={(value) => {
            setSetting(value);
            setSaved(false);
          }}
          options={audienceOptions}
        />
      </Field>

      {setting !== "DRAFT" ? (
        <div className="grid gap-4 sm:grid-cols-2">
          {both ? (
            <>
              <PriceRow
                title="Members price"
                hint="What your org members pay."
                course={course.title}
                type={internalType}
                price={internalPrice}
                currency={currency}
                onType={(value) => {
                  setInternalType(value);
                  setSaved(false);
                }}
                onPrice={(value) => {
                  setInternalPrice(value);
                  setSaved(false);
                }}
              />
              <PriceRow
                title="Public price"
                hint="What outside learners pay."
                course={course.title}
                type={pricingType}
                price={price}
                currency={currency}
                onType={(value) => {
                  setPricingType(value);
                  setSaved(false);
                }}
                onPrice={(value) => {
                  setPrice(value);
                  setSaved(false);
                }}
                onCurrency={(value) => {
                  setCurrency(value);
                  setSaved(false);
                }}
              />
            </>
          ) : (
            <PriceRow
              title="Members price"
              hint="One price for your organization members."
              course={course.title}
              type={pricingType}
              price={price}
              currency={currency}
              onType={(value) => {
                setPricingType(value);
                setSaved(false);
              }}
              onPrice={(value) => {
                setPrice(value);
                setSaved(false);
              }}
              onCurrency={(value) => {
                setCurrency(value);
                setSaved(false);
              }}
            />
          )}
        </div>
      ) : null}

      <div className="flex flex-wrap items-center justify-end gap-3">
        {error ? (
          <span role="alert" className="mr-auto text-sm text-destructive">
            {error}
          </span>
        ) : saved && !dirty ? (
          <span role="status" className="mr-auto text-sm font-medium text-emerald-700 dark:text-emerald-300">
            Saved
          </span>
        ) : null}
        <Button type="button" size="sm" disabled={busy || !dirty || !valid} loading={busy} onClick={() => void save()}>
          Save changes
        </Button>
      </div>
    </div>
  );
}

type BulkResult = { updated: string[]; failed: Array<{ courseId: string; message: string }> };

function BulkAccessBar({
  organizationId,
  internalOnly,
  courseIds,
  onClear,
}: {
  organizationId: string;
  internalOnly: boolean;
  courseIds: string[];
  onClear: () => void;
}) {
  const router = useRouter();
  const [setting, setSetting] = useState<"PUBLIC" | "ORGANIZATION" | "DRAFT">("ORGANIZATION");
  const [pricingType, setPricingType] = useState<"FREE" | "PAID">("FREE");
  const [price, setPrice] = useState("");
  const [internalType, setInternalType] = useState<"FREE" | "PAID">("FREE");
  const [internalPrice, setInternalPrice] = useState("");
  const [currency, setCurrency] = useState("USD");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [failed, setFailed] = useState<BulkResult["failed"]>([]);

  const both = setting === "PUBLIC";
  const draft = setting === "DRAFT";
  const cents = (value: string) => Math.round(Number(value || "0") * 100);
  const ok = (type: "FREE" | "PAID", value: string) =>
    type === "FREE" || (Number.isFinite(Number(value)) && Number(value) > 0);
  const valid =
    draft || (ok(pricingType, price) && (!both || ok(internalType, internalPrice)) && currency.length === 3);

  const apply = async () => {
    setBusy(true);
    setError(null);
    setFailed([]);
    try {
      const result = await apiFetch<BulkResult>(
        `/api/v1/organizations/${encodeURIComponent(organizationId)}/courses/access`,
        {
          method: "PATCH",
          json: {
            courseIds,
            setting,
            ...(draft
              ? {}
              : {
                  pricingType,
                  priceCents: pricingType === "PAID" ? cents(price) : 0,
                  currency,
                  ...(both
                    ? {
                        internalPricingType: internalType,
                        internalPriceCents: internalType === "PAID" ? cents(internalPrice) : 0,
                      }
                    : {}),
                }),
          },
        },
      );
      setFailed(result.failed);
      router.refresh();
      if (!result.failed.length) onClear();
    } catch (reason) {
      setError(organizationErrorText(reason));
    } finally {
      setBusy(false);
    }
  };

  const audienceOptions: Array<{ value: "ORGANIZATION" | "PUBLIC" | "DRAFT"; label: string }> = [
    { value: "ORGANIZATION", label: "Internal only" },
    ...(!internalOnly ? [{ value: "PUBLIC" as const, label: "Internal & Public" }] : []),
    { value: "DRAFT", label: "Draft" },
  ];

  return (
    <div role="region" aria-label="Bulk course settings" className="space-y-4 rounded-xl border border-[#2434E0] bg-card p-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="text-sm font-semibold tracking-tight text-foreground">
          {courseIds.length} {courseIds.length === 1 ? "course" : "courses"} selected
        </p>
        <Button type="button" size="sm" variant="ghost" onClick={onClear}>
          Clear selection
        </Button>
      </div>

      <Field label="Set audience for selected courses">
        <Segmented
          label="Audience for selected courses"
          value={setting}
          onChange={setSetting}
          options={audienceOptions}
        />
      </Field>

      {draft ? (
        <p className="text-xs text-muted-foreground">Selected courses close for enrollment. Prices stay unchanged.</p>
      ) : (
        <div className="grid gap-4 sm:grid-cols-2">
          {both ? (
            <>
              <PriceRow
                title="Members price"
                hint="What your org members pay."
                course="selected courses"
                type={internalType}
                price={internalPrice}
                currency={currency}
                onType={setInternalType}
                onPrice={setInternalPrice}
              />
              <PriceRow
                title="Public price"
                hint="What outside learners pay."
                course="selected courses"
                type={pricingType}
                price={price}
                currency={currency}
                onType={setPricingType}
                onPrice={setPrice}
                onCurrency={setCurrency}
              />
            </>
          ) : (
            <PriceRow
              title="Members price"
              hint="One price for your organization members."
              course="selected courses"
              type={pricingType}
              price={price}
              currency={currency}
              onType={setPricingType}
              onPrice={setPrice}
              onCurrency={setCurrency}
            />
          )}
        </div>
      )}

      {error ? <p role="alert" className="text-sm text-destructive">{error}</p> : null}
      {failed.length ? (
        <div role="alert" className="space-y-1 rounded-md bg-muted/40 p-3 text-sm">
          <p className="font-medium text-destructive">
            {failed.length} {failed.length === 1 ? "course" : "courses"} could not be updated.
          </p>
          <ul className="list-disc pl-5 text-muted-foreground">
            {failed.map((item) => (
              <li key={item.courseId}>{item.message}</li>
            ))}
          </ul>
        </div>
      ) : null}

      <div className="flex justify-end">
        <Button
          type="button"
          size="sm"
          disabled={busy || !valid}
          loading={busy}
          onClick={() => void apply()}
          className="bg-[#2434E0] text-white hover:bg-[#2434E0]/90"
        >
          Apply to {courseIds.length} {courseIds.length === 1 ? "course" : "courses"}
        </Button>
      </div>
    </div>
  );
}
