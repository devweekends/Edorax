"use client";

import { useEffect, useState } from "react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { apiFetch } from "@/lib/api-client";
import { organizationErrorText } from "@/lib/organizations";
import { CheckCircle2, Clock3, TrendingUp, Wallet } from "lucide-react";
import { EmptyState, Field, Panel, StatTile, inputClass } from "@/components/organizations/organization-ui";
import type { OrganizationDetail } from "@/shared/api/organizations";

type Wallet = {
  totalEarnedCents: number; alreadyPaidCents: number; pendingWithdrawalCents: number; availableBalanceCents: number; currency: string; withdrawalsEnabled: boolean;
  withdrawals: Array<{ id: string; amountCents: number; currency: string; status: "REQUESTED" | "PAID" | "REJECTED"; note: string; requestedAt: string }>;
  recentEarnings: Array<{ id: string; courseTitle: string; learnerLabel: string; instructorShareCents: number; currency: string; paidAt: string | null; status: "AVAILABLE" | "PENDING_WITHDRAWAL" | "PAID" }>;
};

const money = (cents: number, currency = "USD") => `${currency} ${(cents / 100).toFixed(2)}`;

/** Money from sales of the organization's own courses. It belongs to the organization; an admin asks for a payout. */
export function OrganizationEarnings({ detail }: { detail: OrganizationDetail }) {
  const base = `/api/v1/organizations/${encodeURIComponent(detail.id)}/wallet`;
  const [wallet, setWallet] = useState<Wallet | null>(null);
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const load = () => apiFetch<Wallet>(base).then(setWallet);
  useEffect(() => { load().catch((reason) => setError(organizationErrorText(reason))); }, [base]);
  const withdraw = async () => {
    setBusy(true); setError(null);
    try { await apiFetch(`${base}/withdraw`, { method: "POST", json: { note } }); setNote(""); await load(); }
    catch (reason) { setError(organizationErrorText(reason)); }
    finally { setBusy(false); }
  };
  if (!wallet) return <Panel title="Course earnings" description="Money from sales of your organization’s own courses.">{error ? <p role="alert" className="text-sm text-destructive">{error}</p> : <p className="text-sm text-muted-foreground">Loading…</p>}</Panel>;
  const tiles = [
    { label: "Available", value: wallet.availableBalanceCents, icon: Wallet, tone: "primary" as const },
    { label: "Pending payout", value: wallet.pendingWithdrawalCents, icon: Clock3, tone: "amber" as const },
    { label: "Paid out", value: wallet.alreadyPaidCents, icon: CheckCircle2, tone: "green" as const },
    { label: "Total earned", value: wallet.totalEarnedCents, icon: TrendingUp, tone: "blue" as const },
  ];
  return <Panel title="Course earnings" description="When someone outside your organization buys one of your courses, your share is credited here. The platform pays it out when you ask.">
    <div className="grid grid-cols-2 gap-4 xl:grid-cols-4">
      {tiles.map((tile) => <StatTile key={tile.label} label={tile.label} value={money(tile.value, wallet.currency)} icon={tile.icon} tone={tile.tone} />)}
    </div>
    {wallet.withdrawalsEnabled
      ? <div className="grid gap-3 rounded-xl bg-muted/40 p-4 sm:grid-cols-[1fr_auto] sm:items-end">
          <Field label="Where should we send it?" hint="Bank details or payout instructions. Only platform admins see this."><input aria-label="Payout destination" value={note} maxLength={240} onChange={(event) => setNote(event.target.value)} placeholder="Account name, bank, IBAN or other payout details" className={inputClass} /></Field>
          <Button type="button" disabled={busy || wallet.availableBalanceCents <= 0 || !note.trim()} loading={busy} onClick={() => void withdraw()}>Request payout</Button>
        </div>
      : <p className="text-sm text-muted-foreground">Payout requests are switched off by the platform right now.</p>}
    {error ? <p role="alert" className="text-sm text-destructive">{error}</p> : null}
    <div className="space-y-2"><p className="font-medium">Recent sales</p>
      {wallet.recentEarnings.length ? <ul className="divide-y divide-border overflow-hidden rounded-xl border">{wallet.recentEarnings.map((row) => <li key={row.id} className="flex flex-wrap items-center justify-between gap-2 px-4 py-3 text-sm"><div className="min-w-0"><p className="font-medium">{row.courseTitle}</p><p className="text-muted-foreground">{row.learnerLabel}{row.paidAt ? ` · ${new Date(row.paidAt).toLocaleDateString()}` : ""}</p></div><div className="flex items-center gap-2"><span className="font-bold tabular-nums">{money(row.instructorShareCents, row.currency)}</span><Badge variant={row.status === "PAID" ? "default" : row.status === "AVAILABLE" ? "secondary" : "outline"}>{row.status === "PENDING_WITHDRAWAL" ? "Payout requested" : row.status === "PAID" ? "Paid out" : "Available"}</Badge></div></li>)}</ul> : <EmptyState>No sales yet. Courses set to Internal and external appear in the public catalog; earnings from them show here.</EmptyState>}
    </div>
    {wallet.withdrawals.length ? <div className="space-y-2"><p className="font-medium">Payout requests</p><ul className="divide-y divide-border overflow-hidden rounded-xl border">{wallet.withdrawals.map((item) => <li key={item.id} className="flex flex-wrap items-center justify-between gap-2 px-4 py-3 text-sm"><span>{money(item.amountCents, item.currency)} · {new Date(item.requestedAt).toLocaleDateString()}</span><Badge variant={item.status === "PAID" ? "default" : item.status === "REJECTED" ? "destructive" : "secondary"}>{item.status.charAt(0) + item.status.slice(1).toLowerCase()}</Badge></li>)}</ul></div> : null}
  </Panel>;
}
