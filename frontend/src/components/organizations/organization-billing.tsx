"use client";

import { useState } from "react";
import { apiFetch } from "@/lib/api-client";
import type { OrganizationDetail } from "@/shared/api/organizations";
import type { ClassCourseRef } from "@/shared/api/classes";
import { Button } from "@/components/ui/button";
import { OrganizationCoupons } from "@/components/organizations/organization-coupons";

export function OrganizationBilling({ detail, courses }: { detail: OrganizationDetail; courses: ClassCourseRef[] }) {
  const [credits, setCredits] = useState("5000");
  const [billingEmail, setBillingEmail] = useState(detail.billingEmail ?? "");
  const [purchaseOrder, setPurchaseOrder] = useState(detail.purchaseOrder ?? "");
  const [busy, setBusy] = useState(false);
  const [saving, setSaving] = useState(false);
  const [portalBusy, setPortalBusy] = useState(false);
  const [billingSaved, setBillingSaved] = useState(false);
  const paidCourses = courses.filter((course) => course.pricingType === "PAID" && !course.organizationId);
  const [seatCourseId, setSeatCourseId] = useState(paidCourses[0]?.id ?? "");
  const [seats, setSeats] = useState("1");
  const [error, setError] = useState<string | null>(null);

  async function checkout() {
    setBusy(true);
    setError(null);
    try {
      const result = await apiFetch<{ url: string }>(`/api/v1/organizations/${encodeURIComponent(detail.id)}/billing/credits/checkout`, {
        method: "POST", json: { credits: Number(credits) },
      });
      window.location.assign(result.url);
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "Could not start checkout.");
      setBusy(false);
    }
  }

  async function saveBilling() {
    setSaving(true);
    setError(null);
    setBillingSaved(false);
    try {
      await apiFetch<OrganizationDetail>(`/api/v1/organizations/${encodeURIComponent(detail.id)}/billing`, {
        method: "PATCH", json: { billingEmail: billingEmail || null, purchaseOrder: purchaseOrder || null },
      });
      setBillingSaved(true);
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "Could not save billing details.");
    } finally { setSaving(false); }
  }

  async function openBillingPortal() {
    setPortalBusy(true);
    setError(null);
    try {
      const result = await apiFetch<{ url: string }>(`/api/v1/organizations/${encodeURIComponent(detail.id)}/billing/portal`, { method: "POST" });
      window.location.assign(result.url);
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "Could not open invoices and receipts.");
      setPortalBusy(false);
    }
  }

  async function buySeats() {
    setBusy(true); setError(null);
    try {
      const result = await apiFetch<{ url: string }>(`/api/v1/organizations/${encodeURIComponent(detail.id)}/billing/seats/checkout`, { method: "POST", json: { courseId: seatCourseId, seats: Number(seats) } });
      window.location.assign(result.url);
    } catch (caught) { setError(caught instanceof Error ? caught.message : "Could not start seat checkout."); setBusy(false); }
  }

  return (
    <section className="w-full max-w-none space-y-5 rounded-2xl border border-border/80 bg-card shadow-[0_1px_2px_rgb(10_15_44/4%)] p-5 sm:p-6">
      <div>
        <h2 className="text-2xl font-semibold tracking-tight text-foreground">Organization credits</h2>
        <p className="mt-1 text-sm text-muted-foreground">Balance: {detail.creditBalance.toLocaleString()} credits. One credit is one cent.</p>
      </div>
      <label className="block space-y-2 text-sm font-medium">
        Credits to add
        <input className="h-10 w-full rounded-md border border-input bg-background shadow-xs outline-none focus-visible:border-ring focus-visible:ring-[3px] focus-visible:ring-ring/50 px-3 font-normal" type="number" min={5000} max={1000000} step={1000} value={credits} onChange={(event) => setCredits(event.target.value)} />
        <span className="block text-xs font-normal text-muted-foreground">$ {(Number(credits || 0) * (Number(credits) >= 500000 ? .85 : Number(credits) >= 200000 ? .9 : Number(credits) >= 50000 ? .95 : 1) / 100).toFixed(2)} USD · volume discounts from 50,000 credits</span>
      </label>
      {error ? <p role="alert" className="text-sm text-destructive">{error}</p> : null}
      <div className="flex flex-wrap gap-3">
        <Button type="button" disabled={busy} onClick={checkout}>{busy ? "Opening secure checkout…" : "Buy credits by card"}</Button>
        <Button type="button" variant="outline" disabled={portalBusy} onClick={openBillingPortal}>{portalBusy ? "Opening…" : "View invoices and receipts"}</Button>
      </div>
      <div className="space-y-3 border-t pt-4"><h3 className="font-semibold">Seats for individual mentor courses</h3>{paidCourses.length ? <><div className="grid gap-3 sm:grid-cols-[minmax(0,1fr)_9rem_auto] sm:items-end"><label className="space-y-1 text-sm font-medium">Course<select aria-label="Course" className="mt-1 h-10 w-full rounded-md border border-input bg-background shadow-xs outline-none focus-visible:border-ring focus-visible:ring-[3px] focus-visible:ring-ring/50 px-3 text-sm font-normal" value={seatCourseId} onChange={(e) => setSeatCourseId(e.target.value)}>{paidCourses.map((course) => <option key={course.id} value={course.id}>{course.title} · {course.currency} {((course.priceCents ?? 0) / 100).toFixed(2)} per seat</option>)}</select></label><label className="space-y-1 text-sm font-medium">Seats<input aria-label="Number of seats" className="mt-1 h-10 w-full rounded-md border border-input bg-background shadow-xs outline-none focus-visible:border-ring focus-visible:ring-[3px] focus-visible:ring-ring/50 px-3 text-sm font-normal" type="number" min="1" max="10000" value={seats} onChange={(e) => setSeats(e.target.value)} /></label><Button type="button" variant="outline" disabled={busy || !seatCourseId} onClick={buySeats}>Buy seats</Button></div><p className="text-xs text-muted-foreground">Volume discounts: 5% from 50 seats, 10% from 200, and 15% from 500.</p></> : <p className="rounded-2xl border border-dashed border-border bg-card p-4 text-sm text-muted-foreground">No paid individual courses are available for seat purchase yet. Org-owned courses are managed in the Courses tab.</p>}</div>
      <p className="text-xs text-muted-foreground">Card payment is handled securely by Polar. Receipts and invoices are available in the billing portal.</p>
      <div className="space-y-3 border-t pt-4">
        <h3 className="font-semibold">Billing details</h3>
        <div className="grid gap-3 sm:grid-cols-2"><label className="space-y-1 text-sm">Billing email<input aria-label="Billing email" className="mt-1 h-10 w-full rounded-md border border-input bg-background shadow-xs outline-none focus-visible:border-ring focus-visible:ring-[3px] focus-visible:ring-ring/50 px-3 text-sm" type="email" value={billingEmail} onChange={(event) => setBillingEmail(event.target.value)} placeholder="billing@company.com" /></label>
        <label className="space-y-1 text-sm">Purchase order reference<input aria-label="Purchase order" className="mt-1 h-10 w-full rounded-md border border-input bg-background shadow-xs outline-none focus-visible:border-ring focus-visible:ring-[3px] focus-visible:ring-ring/50 px-3 text-sm" value={purchaseOrder} onChange={(event) => setPurchaseOrder(event.target.value)} placeholder="Optional" /></label></div>
        <div className="flex flex-wrap items-center gap-3"><Button type="button" variant="outline" disabled={saving} onClick={saveBilling}>{saving ? "Saving…" : "Save billing details"}</Button>{billingSaved ? <span role="status" className="text-sm text-muted-foreground">Billing details saved.</span> : null}</div>
      </div>
      {detail.creditPurchases.length ? <div className="space-y-3 border-t pt-4"><h3 className="font-semibold">Recent purchases</h3><ul className="divide-y">{detail.creditPurchases.map((purchase) => <li key={purchase.id} className="flex justify-between gap-4 py-3 text-sm"><span>{purchase.kind === "SEATS" ? `${purchase.seatQuantity ?? 0} course seats` : `${purchase.credits.toLocaleString()} credits`} · {new Date(purchase.createdAt).toLocaleDateString()}</span><span>{purchase.status} · ${(purchase.amountCents / 100).toFixed(2)}</span></li>)}</ul></div> : null}
      <div className="border-t pt-4"><OrganizationCoupons detail={detail} /></div>
    </section>
  );
}
