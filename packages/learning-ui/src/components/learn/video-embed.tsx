import { cn } from "../../lib/utils";
import { PlaySquare, ExternalLink } from "lucide-react";
import { resolveVideoEmbed } from "../../shared/lib/video-embed";

// MDX embed for videos: `<Video src="https://…" caption="…" />`.
// Direct video files render a native player; YouTube/Vimeo/Loom URLs render a
// privacy-friendly iframe. Any other host is refused outright — the reader's
// component allowlist exists so mentor content can't embed arbitrary pages
// (docs/09-security.mdx), so no raw-iframe fallback here either.

export function Video({
  src,
  title,
  caption,
  transcriptUrl,
}: {
  src: string;
  title?: string;
  caption?: string;
  transcriptUrl?: string;
}) {
  const resolved = src ? resolveVideoEmbed(src) : null;

  if (!resolved) {
    return (
      <div className="not-prose my-6 rounded-xl border border-dashed border-destructive/50 bg-destructive/5 p-4 text-sm text-destructive">
        Unsupported or invalid video source ({src || "empty"}). Use a direct .mp4/.webm file, or a YouTube, Vimeo, Loom,
        or Wistia link.
      </div>
    );
  }

  return (
    <section className="not-prose my-8 overflow-hidden rounded-2xl border border-border bg-card text-card-foreground ">
      <header className="flex items-center justify-between border-b border-border bg-muted/30 px-5 py-3.5 sm:px-6">
        <div className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-muted-foreground">
          <PlaySquare className="size-4 text-primary" />
          <span>Video walkthrough</span>
        </div>
        {transcriptUrl ? (
          <a
            href={transcriptUrl}
            target="_blank"
            rel="noreferrer"
            className="inline-flex items-center gap-1.5 text-xs font-medium text-muted-foreground transition-colors hover:text-foreground"
          >
            <span>Transcript</span>
            <ExternalLink className="size-3" />
          </a>
        ) : null}
      </header>

      <div className="space-y-4 p-4 sm:p-6">
        {title ? (
          <h3 className="text-base font-semibold tracking-tight text-foreground sm:text-lg">
            {title}
          </h3>
        ) : null}

        <div
          className={cn(
            "overflow-hidden rounded-xl border border-border bg-foreground ",
            resolved.kind === "iframe" && "aspect-video"
          )}
        >
          {resolved.kind === "video" ? (
            <video
              src={resolved.src}
              controls
              preload="metadata"
              crossOrigin={transcriptUrl ? "anonymous" : undefined}
              className="block h-auto w-full"
            >
              {transcriptUrl ? (
                <track kind="captions" srcLang="en" label="English" default src={transcriptUrl} />
              ) : null}
            </video>
          ) : (
            <iframe
              src={resolved.src}
              title={caption ?? title ?? "Embedded video"}
              allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; web-share"
              allowFullScreen
              loading="lazy"
              className="block size-full"
            />
          )}
        </div>

        {caption ? (
          <p className="text-center text-xs leading-relaxed text-muted-foreground">
            {caption}
          </p>
        ) : null}
      </div>
    </section>
  );
}
