import { Loader2 } from "lucide-react";

export default function BuilderLoading() {
  return (
    <div className="mt-6 flex items-center gap-2 rounded-xl border bg-card p-5 text-sm text-muted-foreground" role="status">
      <Loader2 className="size-4 animate-spin" /> Loading...
    </div>
  );
}
