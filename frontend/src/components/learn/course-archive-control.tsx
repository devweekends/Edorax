"use client";

import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Archive, ArchiveRestore, Loader2, MoreVertical } from "lucide-react";
import { toast } from "@/components/ui/app-toast";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { archiveCourseAction, unarchiveCourseAction } from "@/server/actions/enroll";

/**
 * Three-dots (`⋮`) menu on My learning course cards for archiving an active course
 * or restoring an archived course in one click.
 */
export function CourseCardArchiveMenu({
  courseSlug,
  courseTitle,
  canArchive,
  isArchived,
}: {
  courseSlug: string;
  courseTitle: string;
  canArchive: boolean;
  isArchived: boolean;
}) {
  const router = useRouter();
  const [pending, setPending] = useState(false);

  if (!canArchive && !isArchived) return null;

  const handleAction = async () => {
    if (pending) return;
    setPending(true);
    if (isArchived) {
      const res = await unarchiveCourseAction(courseSlug);
      setPending(false);
      if (!res.ok) {
        toast(res.error, "error");
        return;
      }
      toast(`"${courseTitle}" restored to My learning.`, "success");
      router.refresh();
      return;
    }

    const res = await archiveCourseAction(courseSlug);
    setPending(false);
    if (!res.ok) {
      toast(res.error, "error");
      return;
    }
    toast(`"${courseTitle}" moved to Archived.`, "success");
    router.refresh();
  };

  return (
    <DropdownMenu>
      <DropdownMenuTrigger
        render={
          <Button
            type="button"
            variant="ghost"
            size="icon-sm"
            disabled={pending}
            aria-label={`Course actions for ${courseTitle}`}
            className="shrink-0 text-muted-foreground hover:text-foreground"
          />
        }
      >
        {pending ? (
          <Loader2 className="size-4 animate-spin motion-reduce:animate-none" aria-hidden />
        ) : (
          <MoreVertical className="size-4" aria-hidden />
        )}
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-48">
        <DropdownMenuItem disabled={pending} onClick={() => void handleAction()}>
          {isArchived ? <ArchiveRestore aria-hidden /> : <Archive aria-hidden />}
          {isArchived ? "Restore to My learning" : "Archive course"}
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

/** One-click restore button shown on archived course cards and banners. */
export function RestoreCourseButton({
  courseSlug,
  courseTitle,
  size = "default",
}: {
  courseSlug: string;
  courseTitle: string;
  size?: "sm" | "default" | "lg";
}) {
  const router = useRouter();
  const [pending, setPending] = useState(false);

  const handleRestore = async () => {
    if (pending) return;
    setPending(true);
    const res = await unarchiveCourseAction(courseSlug);
    setPending(false);
    if (!res.ok) {
      toast(res.error, "error");
      return;
    }
    toast(`"${courseTitle}" restored to My learning.`, "success");
    router.refresh();
  };

  return (
    <Button type="button" variant="default" size={size} disabled={pending} onClick={() => void handleRestore()}>
      {pending ? (
        <Loader2 className="size-4 animate-spin motion-reduce:animate-none" aria-hidden />
      ) : (
        <ArchiveRestore className="size-4" aria-hidden />
      )}
      {pending ? "Restoring…" : "Restore to My learning"}
    </Button>
  );
}

/** Top notice shown on a course overview page when the learner has archived the course. */
export function ArchivedCourseBanner({
  courseSlug,
  courseTitle,
}: {
  courseSlug: string;
  courseTitle: string;
}) {
  return (
    <div className="mx-auto max-w-6xl px-5 pt-6 sm:px-6">
      <div className="flex flex-col gap-3 rounded-2xl border border-border bg-muted/40 p-4 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex items-start gap-3">
          <Archive className="mt-0.5 size-4 shrink-0 text-muted-foreground" aria-hidden />
          <p className="text-sm leading-5 text-muted-foreground">
            This course is in your <Link href="/my-courses?tab=archived" className="font-medium text-foreground underline underline-offset-4">Archived</Link> tab. Your progress, notes, and access stay saved.
          </p>
        </div>
        <RestoreCourseButton courseSlug={courseSlug} courseTitle={courseTitle} size="sm" />
      </div>
    </div>
  );
}

/** Subtle footer action on a course overview page to move the course to My learning -> Archived. */
export function CourseArchiveSection({
  courseSlug,
  courseTitle,
}: {
  courseSlug: string;
  courseTitle: string;
}) {
  const router = useRouter();
  const [archiving, setArchiving] = useState(false);

  const handleArchive = async () => {
    if (archiving) return;
    setArchiving(true);
    const res = await archiveCourseAction(courseSlug);
    if (!res.ok) {
      setArchiving(false);
      toast(res.error, "error");
      return;
    }
    setArchiving(false);
    toast(`"${courseTitle}" archived. You can restore it anytime from My learning → Archived.`, "success");
    router.push("/my-courses");
    router.refresh();
  };

  return (
    <div className="mx-auto max-w-6xl px-5 pb-10 sm:px-6">
      <div className="flex flex-col gap-3 border-t border-border pt-6 sm:flex-row sm:items-center sm:justify-between">
        <p className="text-xs leading-5 text-muted-foreground">
          Taking a break from this course? Archive it to hide it from your active list while keeping your progress, access, and certificates saved.
        </p>
        <Button
          type="button"
          variant="outline"
          size="sm"
          disabled={archiving}
          onClick={() => void handleArchive()}
          className="shrink-0 self-start text-muted-foreground hover:text-foreground sm:self-auto"
        >
          {archiving ? (
            <Loader2 className="size-3.5 animate-spin motion-reduce:animate-none" aria-hidden />
          ) : (
            <Archive className="size-3.5" aria-hidden />
          )}
          {archiving ? "Archiving…" : "Archive course"}
        </Button>
      </div>
    </div>
  );
}
