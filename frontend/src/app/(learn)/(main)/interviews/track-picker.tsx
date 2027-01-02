"use client";

import Link from "next/link";
import { useEffect, useRef, useState, type FormEvent } from "react";
import { ArrowRight, Clock3, FileCheck2 } from "lucide-react";
import { motion } from "motion/react";
import {
  ReducedMotionConfig,
  scale,
  useMotionTokens,
  useShouldReduceMotion,
} from "@animate-ui/react/utils/motion";
import { TopicArt } from "@/components/voice/topic-art";
import { apiFetch } from "@/lib/api-client";
import { cn } from "@/lib/utils";
import type { LearnerAssignedInterviewView } from "@/shared/api/assigned-interviews";
import { interviewCatalog, type AttemptView, type InterviewAccessView, type InterviewTrackView } from "@/shared/api/interviews";
import { scoreTone } from "./score-tone";
import { VoiceRoom, type InterviewRoomTarget } from "./voice-room";

const COVER_SLUGS = new Set(["full-stack", "ai-engineering", "founder", "frontend", "backend", "custom-topic"]);

function TrackCover({ slug, alt }: { slug: string; alt: string }) {
  const [failed, setFailed] = useState(!COVER_SLUGS.has(slug));

  if (failed) {
    return (
      <TopicArt
        id={slug === "custom-topic" ? "custom" : slug}
        mode="interview"
        className="aspect-video w-full shrink-0 border-b border-border object-cover"
      />
    );
  }

  const src = `/images/interviews/${slug}.webp`;

  return (
    <div className="aspect-video w-full shrink-0 overflow-hidden border-b border-border bg-foreground">
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img
        src={src}
        alt={alt}
        width={1280}
        height={720}
        loading="eager"
        decoding="async"
        onError={() => setFailed(true)}
        className="size-full object-cover transition-transform duration-300 group-hover:scale-[1.02] motion-reduce:transform-none"
      />
    </div>
  );
}

function durationLabel(seconds: number) {
  return [Math.floor(seconds / 60) ? Math.floor(seconds / 60) + " min" : "", seconds % 60 ? seconds % 60 + " sec" : ""].filter(Boolean).join(" ");
}

function initialsFor(name: string | null, role: string): string {
  const source = (name?.trim() || role.trim()).split(/\s+/).filter(Boolean);
  if (source.length >= 2) return `${source[0][0]}${source[1][0]}`.toUpperCase();
  return (source[0]?.slice(0, 2) ?? "IN").toUpperCase();
}

function TrackPickerInner({ initialTopic }: { initialTopic?: string }) {
  const { spring } = useMotionTokens();
  const reducedMotion = useShouldReduceMotion();
  const chosen = useRef<string | null>(null);
  const heading = useRef<HTMLHeadingElement>(null);
  const optionsRef = useRef<HTMLUListElement>(null);
  const initialHandled = useRef(false);

  const [tracks, setTracks] = useState<InterviewTrackView[]>();
  const [assigned, setAssigned] = useState<LearnerAssignedInterviewView[]>([]);
  const [access, setAccess] = useState<InterviewAccessView | null>(null);
  const [selected, select] = useState<InterviewRoomTarget>();
  const [resumed, resume] = useState<AttemptView | null>(null);
  const [reportId, setReportId] = useState<string | null>(null);
  const [customInput, setCustomInput] = useState("");
  const [failed, setFailed] = useState(false);
  const [retry, refresh] = useState(0);

  const defaultDurationSeconds = tracks?.[0]?.durationSeconds ?? 1500;
  const defaultInactivitySeconds = tracks?.[0]?.inactivityTimeoutSeconds ?? 60;

  useEffect(() => {
    const controller = new AbortController();
    const options = { signal: controller.signal, cache: "no-store" } as const;
    Promise.all([
      apiFetch<unknown>("/api/v1/interviews/tracks", options),
      apiFetch<{ attempt: AttemptView | null; latestReportId: string | null }>("/api/v1/interviews/attempts/active", options),
      apiFetch<{ interviews: LearnerAssignedInterviewView[] }>("/api/v1/voice/assigned", options).catch(() => ({ interviews: [] })),
      apiFetch<InterviewAccessView>("/api/v1/interviews/access", options).catch(() => null),
    ]).then(([data, { attempt, latestReportId }, assignedRes, accessRes]) => {
      if (controller.signal.aborted) return;
      const catalog = interviewCatalog.parse(data);
      const assignedItems = assignedRes.interviews ?? [];
      const inactivity = catalog.tracks[0]?.inactivityTimeoutSeconds ?? 60;
      const duration = catalog.tracks[0]?.durationSeconds ?? 1500;

      setTracks(catalog.tracks);
      setAssigned(assignedItems);
      setAccess(accessRes);
      resume(attempt);
      setReportId(latestReportId);

      if (attempt) {
        if (attempt.trackId) {
          const track = catalog.tracks.find((item) => item.id === attempt.trackId);
          select({
            kind: "track",
            track: {
              id: attempt.trackId,
              name: track?.name ?? "Current",
              slug: track?.slug ?? "",
              topics: track?.topics ?? [],
              description: track?.description ?? "",
              durationSeconds: attempt.durationSeconds,
              inactivityTimeoutSeconds: attempt.inactivitySeconds,
            },
          });
        } else if (attempt.assignedInterviewId) {
          const found = assignedItems.find((item) => item.id === attempt.assignedInterviewId);
          if (found) {
            select({
              kind: "assigned",
              assigned: found,
              inactivityTimeoutSeconds: attempt.inactivitySeconds,
            });
          } else {
            select({
              kind: "custom",
              topic: "Assigned interview",
              durationSeconds: attempt.durationSeconds,
              inactivityTimeoutSeconds: attempt.inactivitySeconds,
            });
          }
        } else if (attempt.customTopic) {
          select({
            kind: "custom",
            topic: attempt.customTopic,
            durationSeconds: attempt.durationSeconds,
            inactivityTimeoutSeconds: attempt.inactivitySeconds,
          });
        }
        return;
      }

      if (initialTopic && !initialHandled.current) {
        initialHandled.current = true;
        const clean = initialTopic.trim();
        if (clean) {
          const matchedTrack = catalog.tracks.find(
            (t) => t.slug.toLowerCase() === clean.toLowerCase() || t.name.toLowerCase() === clean.toLowerCase()
          );
          if (matchedTrack) {
            select({ kind: "track", track: matchedTrack });
          } else if (clean.length >= 2) {
            select({
              kind: "custom",
              topic: clean.slice(0, 160),
              durationSeconds: duration,
              inactivityTimeoutSeconds: inactivity,
            });
          }
        }
      }
    }).catch(() => {
      if (!controller.signal.aborted) setFailed(true);
    });
    return () => controller.abort();
  }, [retry, initialTopic]);

  useEffect(() => {
    if (selected) heading.current?.focus();
    else if (chosen.current) {
      const buttons = optionsRef.current?.querySelectorAll("button");
      const target = Array.from(buttons ?? []).find(button => button.value === chosen.current);
      (target ?? buttons?.[0])?.focus();
      chosen.current = null;
    }
  }, [selected]);

  function openCustomTopic(event: FormEvent) {
    event.preventDefault();
    const clean = customInput.trim();
    if (clean.length < 2) return;
    select({
      kind: "custom",
      topic: clean.slice(0, 160),
      durationSeconds: defaultDurationSeconds,
      inactivityTimeoutSeconds: defaultInactivitySeconds,
    });
  }

  if (failed) {
    return (
      <div role="alert" className="flex flex-wrap items-center justify-between gap-4 border border-border bg-card p-5">
        <span className="text-sm text-foreground">Could not load interviews.</span>
        <button
          type="button"
          onClick={() => { setFailed(false); refresh(retry + 1); }}
          className="min-h-10 bg-primary px-4 text-sm font-bold text-primary-foreground"
        >
          Try again
        </button>
      </div>
    );
  }

  if (!tracks) {
    return (
      <div role="status" className="space-y-4">
        <p className="sr-only">Loading interviews...</p>
        <div aria-hidden className="grid gap-5 sm:grid-cols-2 lg:grid-cols-3">
          {[1, 2, 3, 4, 5, 6].map((n) => (
            <div key={n} className="h-72 border border-border bg-muted/60" />
          ))}
        </div>
      </div>
    );
  }

  if (selected) {
    const roomKey =
      selected.kind === "track"
        ? `track:${selected.track.id}`
        : selected.kind === "assigned"
          ? `assigned:${selected.assigned.id}`
          : `custom:${selected.topic}`;
    return (
      <VoiceRoom
        key={roomKey}
        target={selected}
        resumed={resumed}
        access={access}
        headingRef={heading}
        leave={() => { resume(null); select(undefined); refresh((value) => value + 1); }}
      />
    );
  }

  const canSubmitCustom = customInput.trim().length >= 2;

  return (
    <div className="space-y-11">
      {access?.creditOffer && (
        <p className="rounded-xl border bg-card px-5 py-4 text-sm">
          You have {access.creditOffer.balance} Build Credits. A new interview costs {access.creditOffer.cost} credits
          on the platform key. Pathment assignments and sessions using your own key do not spend credits.
        </p>
      )}
      {access && !access.canStartTracks && (
        <div className="flex flex-wrap items-center justify-between gap-4 border border-border bg-card px-5 py-4">
          <p className="max-w-3xl text-sm leading-6 text-foreground">
            <strong className="font-bold">How to start a voice interview:</strong>{" "}
            enrol in a paid course, open an interview assigned to you on Pathment, or add your own Gemini key in settings.
            {" "}

          </p>
          <div className="flex flex-wrap items-center gap-3 text-sm font-bold">
            <Link href="/catalog" className="text-primary underline underline-offset-4">
              Browse courses
            </Link>
            <Link href="/settings/profile#interview-gemini-key" className="text-primary underline underline-offset-4">
              Add Gemini key
            </Link>
          </div>
        </div>
      )}

      {reportId && (
        <div className="flex flex-wrap items-center justify-between gap-3 border border-border bg-card px-5 py-3.5">
          <div className="flex items-center gap-2.5 text-sm font-medium text-foreground">
            <FileCheck2 className="size-4 shrink-0 text-primary" aria-hidden />
            <span>Your latest scored interview report is ready.</span>
          </div>
          <Link
            className="inline-flex items-center gap-1.5 text-sm font-bold text-primary hover:underline underline-offset-4"
            href={`/interviews/${encodeURIComponent(reportId)}/report`}
          >
            View latest report
            <ArrowRight className="size-4" aria-hidden />
          </Link>
        </div>
      )}

      {assigned.length > 0 && (
        <section aria-labelledby="assigned-interviews-heading" className="space-y-4">
          <div className="flex items-baseline justify-between gap-3">
            <h2 id="assigned-interviews-heading" className="text-2xl font-bold tracking-[-0.02em] text-foreground">
              Assigned by your mentor
            </h2>
            <span className="text-sm tabular-nums text-muted-foreground">
              {assigned.length} {assigned.length === 1 ? "interview" : "interviews"}
            </span>
          </div>

          <ul className={cn("grid gap-5", assigned.length === 1 ? "grid-cols-1" : "md:grid-cols-2")}>
            {assigned.map((item) => {
              const completed = Boolean(item.latestReportId) || item.latestSession?.status === "FINISHED";
              const interviewer = item.interviewerName
                ? `${item.interviewerName}, ${item.interviewerRole}`
                : item.interviewerRole;
              const assignedBy = item.organizationName ?? item.assignedByName;
              const tone = typeof item.latestReportScore === "number" ? scoreTone(item.latestReportScore) : null;
              const isSingle = assigned.length === 1;

              return (
                <li key={item.id} className="h-full">
                  <motion.button
                    type="button"
                    whileHover={reducedMotion ? undefined : { y: -2 }}
                    whileTap={reducedMotion ? undefined : { scale: scale.choice }}
                    transition={spring.highlight}
                    onClick={() =>
                      select({
                        kind: "assigned",
                        assigned: item,
                        inactivityTimeoutSeconds: defaultInactivitySeconds,
                      })
                    }
                    className={cn(
                      "group flex h-full w-full border border-border bg-card text-left outline-none transition-colors hover:border-primary focus-visible:outline-3 focus-visible:outline-offset-2 focus-visible:outline-focus",
                      isSingle ? "flex-col sm:flex-row sm:items-stretch" : "flex-col justify-between",
                    )}
                  >
                    <div
                      className={cn(
                        "flex shrink-0 flex-col justify-between gap-3 bg-foreground p-5 text-background",
                        isSingle ? "sm:w-72" : "flex-row items-center py-3.5",
                      )}
                    >
                      <div className="flex min-w-0 items-start gap-3">
                        <span
                          aria-hidden
                          className="grid size-10 shrink-0 place-items-center bg-brand-yellow font-mono text-sm font-extrabold text-foreground"
                        >
                          {initialsFor(item.interviewerName, item.interviewerRole)}
                        </span>
                        <div className="min-w-0 space-y-0.5">
                          <span className="block text-sm font-bold leading-snug text-background">{interviewer}</span>
                          {assignedBy ? (
                            <span className="block text-xs text-background/70">Assigned by {assignedBy}</span>
                          ) : null}
                        </div>
                      </div>
                      <div className="flex items-center gap-2 text-xs text-background/80">
                        <Clock3 className="size-3.5 shrink-0" aria-hidden />
                        <span className="tabular-nums">{item.maxMinutes} min</span>
                      </div>
                    </div>

                    <div className="flex min-w-0 flex-1 flex-col justify-between gap-4 p-5 sm:p-6">
                      <div className="space-y-2">
                        <div className="flex flex-wrap items-start justify-between gap-2">
                          <h3 className="text-xl font-bold leading-snug tracking-[-0.02em] text-foreground">
                            {item.title}
                          </h3>
                          {tone && typeof item.latestReportScore === "number" ? (
                            <span className={cn("shrink-0 border px-2 py-0.5 text-xs font-bold tabular-nums", tone.badge)}>
                              {item.latestReportScore}/100
                            </span>
                          ) : completed ? (
                            <span className="shrink-0 bg-ok-soft px-2 py-0.5 text-xs font-bold text-ok">
                              Completed
                            </span>
                          ) : null}
                        </div>
                        {item.learnerBrief ? (
                          <p className="max-w-3xl text-sm leading-6 text-muted-foreground">{item.learnerBrief}</p>
                        ) : null}
                      </div>

                      <div className="flex items-center justify-between border-t border-border pt-3.5 text-sm">
                        <span className="text-xs text-muted-foreground">Live voice room · Scored report</span>
                        <span className="inline-flex shrink-0 items-center gap-1.5 font-bold text-primary">
                          {completed ? "Open or retry" : "Open interview"}
                          <ArrowRight
                            className="size-4 transition-transform group-hover:translate-x-0.5"
                            aria-hidden
                          />
                        </span>
                      </div>
                    </div>
                  </motion.button>
                </li>
              );
            })}
          </ul>
        </section>
      )}

      <section aria-labelledby="practice-tracks-heading" className="space-y-5">
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <h2 id="practice-tracks-heading" className="text-2xl font-bold tracking-[-0.02em] text-foreground">
            Practice tracks
          </h2>
          <p className="text-sm text-muted-foreground">Choose a curated role rubric or create your own topic.</p>
        </div>

        {!tracks.length && (
          <p role="status" className="text-sm text-muted-foreground">No interview tracks are available right now.</p>
        )}

        <ul ref={optionsRef} className="grid gap-5 sm:grid-cols-2 lg:grid-cols-3">
          {tracks.map((track) => (
            <li key={track.id} className="h-full">
              <motion.button
                type="button"
                value={track.id}
                whileHover={reducedMotion ? undefined : { y: -2 }}
                whileTap={reducedMotion ? undefined : { scale: scale.choice }}
                transition={spring.highlight}
                onClick={() => { chosen.current = track.id; select({ kind: "track", track }); }}
                className="group flex h-full w-full flex-col border border-border bg-card text-left outline-none transition-colors hover:border-primary focus-visible:outline-3 focus-visible:outline-offset-2 focus-visible:outline-focus"
              >
                <TrackCover slug={track.slug} alt={`${track.name} interview cover`} />
                <span className="flex min-w-0 flex-1 flex-col p-5">
                  <span className="block text-xl font-bold leading-snug tracking-[-0.02em] text-foreground">
                    {track.name}
                  </span>
                  <span className="mt-1.5 grow text-sm leading-6 text-muted-foreground">
                    {track.description}
                  </span>
                  <span className="mt-4 flex w-full items-center justify-between border-t border-border pt-3.5 text-sm">
                    <span className="inline-flex items-center gap-1.5 text-xs font-medium text-muted-foreground tabular-nums">
                      <Clock3 className="size-3.5" aria-hidden />
                      {durationLabel(track.durationSeconds)} · {track.topics.length} topics
                    </span>
                    <span className="inline-flex items-center gap-1 font-bold text-primary">
                      Start
                      <ArrowRight className="size-4 transition-transform group-hover:translate-x-0.5" aria-hidden />
                    </span>
                  </span>
                </span>
              </motion.button>
            </li>
          ))}

          {/* 6th card in the 3x2 grid: Your own topic with matching full-bleed cover */}
          <li className="h-full">
            <form
              onSubmit={openCustomTopic}
              className="flex h-full w-full flex-col border border-border bg-card"
            >
              <TrackCover slug="custom-topic" alt="Custom topic interview cover" />
              <div className="flex min-w-0 flex-1 flex-col p-5">
                <label
                  htmlFor="custom-interview-topic"
                  className="block text-xl font-bold leading-snug tracking-[-0.02em] text-foreground"
                >
                  Your own topic
                </label>
                <p className="mt-1.5 text-sm leading-6 text-muted-foreground">
                  Type any role, stack, or scenario for a live voice interview and scored report.
                </p>
                <div className="mt-4 flex flex-col gap-2.5 pt-1">
                  <input
                    id="custom-interview-topic"
                    type="text"
                    maxLength={160}
                    value={customInput}
                    onChange={(event) => setCustomInput(event.target.value)}
                    placeholder="e.g. Junior Python developer"
                    className="min-h-11 w-full border border-border bg-background px-3 text-sm text-foreground placeholder:text-muted-foreground focus:border-primary focus:outline-none"
                  />
                  <button
                    type="submit"
                    disabled={!canSubmitCustom}
                    className="inline-flex min-h-11 w-full items-center justify-center gap-2 bg-primary px-4 text-sm font-bold text-primary-foreground transition-colors hover:bg-primary/90 focus-visible:outline-3 focus-visible:outline-offset-2 focus-visible:outline-focus disabled:cursor-not-allowed disabled:bg-muted disabled:text-muted-foreground"
                  >
                    Use this topic
                    <ArrowRight className="size-4" aria-hidden />
                  </button>
                </div>
              </div>
            </form>
          </li>
        </ul>
      </section>
    </div>
  );
}

export function TrackPicker(props: { initialTopic?: string }) {
  return (
    <ReducedMotionConfig>
      <TrackPickerInner {...props} />
    </ReducedMotionConfig>
  );
}
