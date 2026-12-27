import type { ReactNode } from "react";
import type { LucideIcon } from "lucide-react";
import { cn } from "@/lib/utils";

/** Shared pieces for the organization workspace, built on Edorax tokens: Cobalt actions, Line borders, flat white cards, Marker-yellow focus. */

export const selectClass = "h-10 rounded-md border border-input bg-background px-3 text-sm text-foreground shadow-xs outline-none focus-visible:border-ring focus-visible:ring-[3px] focus-visible:ring-ring/50 disabled:opacity-50";
export const inputClass = "h-10 w-full min-w-0 rounded-md border border-input bg-background px-3 text-sm text-foreground shadow-xs outline-none placeholder:text-muted-foreground focus-visible:border-ring focus-visible:ring-[3px] focus-visible:ring-ring/50 disabled:opacity-50";

/** A white card with a heading, a short line of help and an optional action. */
export function Panel({ title, description, action, children, className }: { title: string; description?: string; action?: ReactNode; children: ReactNode; className?: string }) {
  return <section aria-label={title} className={cn("rounded-2xl border border-border/80 bg-card shadow-[0_1px_2px_rgb(10_15_44/4%)]", className)}>
    <header className="flex flex-wrap items-start justify-between gap-3 border-b border-border px-4 py-4 sm:px-6">
      <div className="min-w-0"><h3 className="text-base font-semibold tracking-tight text-foreground">{title}</h3>{description ? <p className="mt-1 max-w-prose text-sm text-muted-foreground">{description}</p> : null}</div>
      {action}
    </header>
    <div className="space-y-4 p-4 sm:p-6">{children}</div>
  </section>;
}

export function PageHeading({ title, description }: { title: string; description?: string }) {
  return <div><h2 className="text-lg font-semibold tracking-tight text-foreground">{title}</h2>{description ? <p className="mt-1 text-sm text-muted-foreground">{description}</p> : null}</div>;
}

export function Field({ label, hint, className, children }: { label: string; hint?: string; className?: string; children: ReactNode }) {
  return <div className={cn("space-y-1.5", className)}><span className="block text-xs font-medium text-muted-foreground">{label}</span>{children}{hint ? <p className="text-xs text-muted-foreground">{hint}</p> : null}</div>;
}

/** One choice out of a few. The selected option is Cobalt. */
export function Segmented<T extends string>({ label, value, options, onChange, disabled }: { label: string; value: T; options: Array<{ value: T; label: string }>; onChange: (value: T) => void; disabled?: boolean }) {
  return <div role="radiogroup" aria-label={label} className="inline-flex overflow-hidden rounded-lg border border-input">
    {options.map((option) => <button key={option.value} type="button" role="radio" aria-checked={value === option.value} disabled={disabled}
      onClick={() => onChange(option.value)}
      className={cn("h-9 px-3 text-sm font-medium transition-colors outline-none focus-visible:ring-[3px] focus-visible:ring-ring/50 disabled:opacity-50", value === option.value ? "bg-primary text-primary-foreground" : "bg-card text-foreground hover:bg-muted")}>{option.label}</button>)}
  </div>;
}

/** Amount with its currency code in front. */
export function MoneyInput({ label, value, currency, onChange, onCurrency, disabled }: { label: string; value: string; currency: string; onChange: (value: string) => void; onCurrency?: (value: string) => void; disabled?: boolean }) {
  return <div className={cn("flex h-10 w-40 items-center overflow-hidden rounded-md border border-input bg-background shadow-xs focus-within:border-ring focus-within:ring-[3px] focus-within:ring-ring/50", disabled && "opacity-50")}>
    {onCurrency
      ? <input aria-label={`Currency for ${label}`} value={currency} maxLength={3} disabled={disabled} onChange={(event) => onCurrency(event.target.value.toUpperCase())} className="h-full w-12 border-r border-input bg-muted px-2 text-center text-xs font-bold outline-none" />
      : <span className="flex h-full w-12 items-center justify-center border-r border-input bg-muted text-xs font-bold" aria-hidden>{currency}</span>}
    <input aria-label={label} type="number" min="0.01" step="0.01" inputMode="decimal" value={value} disabled={disabled} onChange={(event) => onChange(event.target.value)} placeholder="0.00" className="h-full min-w-0 flex-1 bg-transparent px-2 text-sm tabular-nums outline-none" />
  </div>;
}

export function EmptyState({ children }: { children: ReactNode }) {
  return <p className="rounded-2xl border border-dashed border-border bg-card bg-muted/40 p-6 text-center text-sm text-muted-foreground">{children}</p>;
}

const TONE = {
  primary: "bg-primary/10 text-primary",
  blue: "bg-sky-500/10 text-sky-700 dark:text-sky-300",
  green: "bg-emerald-500/10 text-emerald-700 dark:text-emerald-300",
  amber: "bg-amber-500/10 text-amber-700 dark:text-amber-300",
} as const;

/** A number with a label and a tinted icon, like the admin dashboard tiles. */
export function StatTile({ label, value, note, icon: Icon, tone = "primary" }: { label: string; value: string; note?: string; icon: LucideIcon; tone?: keyof typeof TONE }) {
  return <div className="flex flex-col rounded-2xl border border-border bg-card p-4 shadow-sm sm:p-5">
    <div className="flex items-center justify-between gap-2"><p className="text-[11px] font-medium uppercase tracking-[0.08em] text-muted-foreground">{label}</p><span className={cn("grid size-8 shrink-0 place-items-center rounded-lg", TONE[tone])}><Icon className="size-4" aria-hidden /></span></div>
    <p className="mt-3 whitespace-nowrap text-xl font-semibold tracking-tight tabular-nums sm:text-2xl">{value}</p>
    {note ? <p className="mt-auto pt-3 text-xs text-muted-foreground">{note}</p> : null}
  </div>;
}
