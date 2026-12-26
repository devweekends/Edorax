import { Loader2 } from "lucide-react";

// Shown while the chat loads after Start. Same frame as the chat, so the page does not jump.
export default function BuilderChatLoading() {
  return (
    <section className="overflow-hidden rounded-xl border bg-card" aria-busy="true">
      <header className="border-b px-5 py-4">
        <div className="h-3 w-24 animate-pulse rounded bg-muted" />
        <div className="mt-3 h-4 w-2/3 animate-pulse rounded bg-muted" />
      </header>
      <div className="flex h-[min(55vh,520px)] flex-col items-center justify-center gap-3 bg-muted/30 text-sm text-muted-foreground" role="status">
        <Loader2 className="size-5 animate-spin" />
        Getting your chat ready...
      </div>
      <div className="border-t px-5 py-4"><div className="h-14 animate-pulse rounded-md bg-muted" /></div>
    </section>
  );
}
