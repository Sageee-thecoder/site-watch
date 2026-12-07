import { useEffect, useRef, useState } from "react";
import { useSearchParams } from "react-router-dom";
import { Check, CreditCard, ExternalLink, Minus, ShieldCheck, Sparkles, X } from "lucide-react";
import { useAuth } from "../lib/auth";
import { useApi } from "../lib/hooks";
import { apiClient } from "../lib/api";
import { useToast } from "../lib/toast";
import type { BillingResponse, PlanInfo } from "../lib/types";
import { Badge, Button, Card, CardBody, CardHeader, ConfirmDialog, ErrorState, PageHeader, ProgressBar, Skeleton } from "../components/ui";
import { formatDate, formatMoney } from "../lib/format";
import { cn } from "../lib/cn";

function planFeatures(plan: PlanInfo): Array<{ label: string; included: boolean }> {
  return [
    { label: `${plan.maxWebsites} monitored websites`, included: true },
    { label: `Checks as often as every ${plan.minIntervalMinutes} min`, included: true },
    { label: `${plan.historyDays} days of history`, included: true },
    { label: "Client management", included: plan.features.clients },
    { label: "Public status pages", included: plan.features.statusPages },
    { label: "PDF maintenance reports", included: plan.features.pdfReports },
    { label: "Custom branding", included: plan.features.customBranding },
    { label: "White-label reports", included: plan.features.whiteLabel },
    { label: "Extra alert recipients", included: plan.features.advancedNotifications },
  ];
}

function statusTone(status: string): "success" | "warning" | "danger" | "neutral" {
  if (["active", "trialing"].includes(status)) return "success";
  if (["past_due", "incomplete"].includes(status)) return "warning";
  if (["canceled", "unpaid", "incomplete_expired"].includes(status)) return "danger";
  return "neutral";
}

export function BillingPage() {
  const { me, refresh } = useAuth();
  const { success, error: toastError, info } = useToast();
  const billing = useApi<BillingResponse>("/billing");
  const [params, setParams] = useSearchParams();
  const [busyPlan, setBusyPlan] = useState<string | null>(null);
  const [portalBusy, setPortalBusy] = useState(false);
  const [cancelOpen, setCancelOpen] = useState(false);
  const [cancelBusy, setCancelBusy] = useState(false);
  const handledCheckout = useRef(false);

  useEffect(() => {
    if (handledCheckout.current) return;
    const checkout = params.get("checkout");
    if (checkout === "success") {
      handledCheckout.current = true;
      info("Payment received. Your plan updates as soon as the payment provider confirms it.");
      window.setTimeout(() => {
        billing.refetch();
        void refresh();
      }, 2500);
      setParams({}, { replace: true });
    } else if (checkout === "canceled") {
      handledCheckout.current = true;
      info("Checkout canceled - no changes were made.");
      setParams({}, { replace: true });
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [params]);

  if (!me) return null;
  const data = billing.data;
  const currentPlanId = data?.plan.id ?? me.entitlements.planId;

  const checkout = async (planId: string) => {
    setBusyPlan(planId);
    try {
      const result = await apiClient.post<{ url: string }>("/billing/checkout", { planId });
      window.location.href = result.url;
    } catch (err) {
      toastError(err instanceof Error ? err.message : "Could not start checkout");
      setBusyPlan(null);
    }
  };

  const openPortal = async () => {
    setPortalBusy(true);
    try {
      const result = await apiClient.post<{ url: string }>("/billing/portal");
      window.location.href = result.url;
    } catch (err) {
      toastError(err instanceof Error ? err.message : "Could not open the billing portal");
      setPortalBusy(false);
    }
  };

  const cancelPlan = async () => {
    setCancelBusy(true);
    try {
      const result = await apiClient.post<{ cancelAtPeriodEnd?: boolean; downgraded?: boolean }>("/billing/cancel");
      success(result.cancelAtPeriodEnd ? "Your plan will end at the close of this billing period." : "You are now on the Free plan.");
      setCancelOpen(false);
      billing.refetch();
      await refresh();
    } catch (err) {
      toastError(err instanceof Error ? err.message : "Could not change your plan");
    } finally {
      setCancelBusy(false);
    }
  };

  return (
    <div>
      <PageHeader
        title="Billing"
        description="Your plan, usage and payment history. Entitlements are enforced by the server."
        actions={
          data?.subscription.managedByStripe ? (
            <Button variant="outline" size="sm" onClick={openPortal} loading={portalBusy} icon={!portalBusy ? <ExternalLink className="h-3.5 w-3.5" /> : undefined}>
              Manage billing
            </Button>
          ) : undefined
        }
      />

      {billing.loading && !data ? (
        <div className="space-y-4"><Skeleton className="h-32" /><Skeleton className="h-64" /></div>
      ) : billing.error ? (
        <ErrorState message={billing.error} onRetry={billing.refetch} />
      ) : data ? (
        <div className="space-y-4">
          {!data.billingConfigured && (
            <div className="flex items-start gap-3 rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-[13px] text-amber-800 dark:border-amber-900/60 dark:bg-amber-950/40 dark:text-amber-200">
              <ShieldCheck className="mt-0.5 h-4 w-4 shrink-0" />
              <span>
                Payments are not configured on this deployment, so upgrades are disabled. You can still downgrade to Free. An administrator can enable Stripe with the documented environment variables.
              </span>
            </div>
          )}

          <div className="grid gap-4 lg:grid-cols-3">
            <Card className="lg:col-span-2">
              <CardHeader title="Current plan" description="Subscriptions are verified against the payment provider, never the browser." />
              <CardBody className="pt-5">
                <div className="flex flex-wrap items-start justify-between gap-4">
                  <div>
                    <div className="flex items-center gap-2">
                      <span className="text-xl font-semibold tracking-[-0.03em] text-ink-900 dark:text-white">{data.plan.name}</span>
                      <Badge tone={data.plan.id === "free" ? "neutral" : "success"}>{data.plan.id === "free" ? "Free" : "Paid"}</Badge>
                      <Badge tone={statusTone(data.subscription.status)}>{data.subscription.status}</Badge>
                    </div>
                    <p className="mt-1 text-sm text-ink-400">
                      {formatMoney(data.plan.priceCents)} / month
                      {data.subscription.currentPeriodEnd ? ` · ${data.subscription.cancelAtPeriodEnd ? "ends" : "renews"} ${formatDate(data.subscription.currentPeriodEnd)}` : ""}
                    </p>
                    {data.subscription.cancelAtPeriodEnd && (
                      <p className="mt-1 text-xs text-amber-600 dark:text-amber-400">Cancels at the end of the current period.</p>
                    )}
                  </div>
                  <div className="flex gap-2">
                    {data.plan.id !== "free" && !data.subscription.cancelAtPeriodEnd && (
                      <Button variant="outline" size="sm" onClick={() => setCancelOpen(true)}>Cancel plan</Button>
                    )}
                    {data.plan.id !== "free" && data.subscription.managedByStripe && (
                      <Button variant="outline" size="sm" onClick={openPortal} loading={portalBusy}>Billing portal</Button>
                    )}
                  </div>
                </div>
              </CardBody>
            </Card>

            <Card>
              <CardHeader title="Usage" description="This billing period" />
              <CardBody className="pt-5">
                <div className="flex items-end justify-between">
                  <span className="text-2xl font-semibold tracking-[-0.04em] tabular-nums text-ink-900 dark:text-white">{data.usage.websites}</span>
                  <span className="text-xs text-ink-400">of {data.usage.maxWebsites} websites</span>
                </div>
                <ProgressBar className="mt-3" value={data.usage.websites} max={data.usage.maxWebsites} />
                <p className="mt-3 text-[11px] leading-5 text-ink-400">
                  {data.usage.websites >= data.usage.maxWebsites
                    ? "You have reached your plan limit. Upgrade to add more websites."
                    : `${data.usage.maxWebsites - data.usage.websites} website slots remaining.`}
                </p>
              </CardBody>
            </Card>
          </div>

          <div>
            <div className="mb-3 flex items-end justify-between">
              <div>
                <h2 className="text-sm font-semibold text-ink-900 dark:text-ink-100">Plans</h2>
                <p className="text-xs text-ink-400">Prices are initial hypotheses and may change as we validate them with customers.</p>
              </div>
            </div>
            <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-4">
              {data.plans.map((plan) => {
                const isCurrent = plan.id === currentPlanId;
                const isFree = plan.id === "free";
                const canBuy = data.billingConfigured && data.configuredPlans.includes(plan.id);
                return (
                  <Card key={plan.id} className={cn("relative flex flex-col p-5", isCurrent && "border-brand-500/60 ring-1 ring-brand-500/30 dark:border-brand-500/50")}>
                    {isCurrent && <span className="absolute right-3 top-3 rounded bg-brand-600 px-1.5 py-0.5 text-[9px] font-semibold uppercase tracking-wide text-white">Current</span>}
                    <div className="flex items-center gap-1.5">
                      <span className="text-[13px] font-semibold text-ink-900 dark:text-ink-100">{plan.name}</span>
                      {plan.id === "professional" && <Sparkles className="h-3 w-3 text-brand-600 dark:text-brand-400" />}
                    </div>
                    <div className="mt-2 flex items-baseline gap-1">
                      <span className="text-2xl font-semibold tracking-[-0.04em] text-ink-900 dark:text-white">{formatMoney(plan.priceCents)}</span>
                      <span className="text-[11px] text-ink-400">/mo</span>
                    </div>
                    <ul className="mt-4 flex-1 space-y-2">
                      {planFeatures(plan).map((feature) => (
                        <li key={feature.label} className={cn("flex items-start gap-2 text-[11px] leading-4", feature.included ? "text-ink-600 dark:text-ink-300" : "text-ink-300 dark:text-ink-600")}>
                          {feature.included ? <Check className="mt-0.5 h-3 w-3 shrink-0 text-brand-600 dark:text-brand-400" /> : <Minus className="mt-0.5 h-3 w-3 shrink-0" />}
                          {feature.label}
                        </li>
                      ))}
                    </ul>
                    <div className="mt-5">
                      {isCurrent ? (
                        <Button variant="outline" size="sm" className="w-full" disabled>Current plan</Button>
                      ) : isFree ? (
                        <Button variant="outline" size="sm" className="w-full" onClick={() => setCancelOpen(true)}>Downgrade to Free</Button>
                      ) : (
                        <Button
                          size="sm"
                          className="w-full"
                          disabled={!canBuy}
                          loading={busyPlan === plan.id}
                          onClick={() => checkout(plan.id)}
                          title={!canBuy ? "Payments are not configured for this plan" : undefined}
                        >
                          {canBuy ? `Upgrade to ${plan.name}` : "Unavailable"}
                        </Button>
                      )}
                    </div>
                  </Card>
                );
              })}
            </div>
          </div>

          <Card>
            <CardHeader title="Billing history" description="Invoices recorded from the payment provider." action={<CreditCard className="h-4 w-4 text-ink-300 dark:text-ink-600" />} />
            {data.invoices.length === 0 ? (
              <div className="px-5 py-10 text-center text-xs text-ink-400">No invoices yet.</div>
            ) : (
              <div className="divide-y divide-ink-100 dark:divide-ink-800/80">
                {data.invoices.map((invoice) => (
                  <div key={invoice.id} className="flex flex-wrap items-center gap-3 px-5 py-3 text-xs">
                    <span className="min-w-0 flex-1 truncate text-ink-600 dark:text-ink-300">{invoice.number ?? invoice.id}</span>
                    <span className="text-ink-400">{formatDate(invoice.createdAt)}</span>
                    <span className="w-20 text-right font-medium tabular-nums text-ink-800 dark:text-ink-100">{formatMoney(invoice.amountCents, invoice.currency.toUpperCase())}</span>
                    <Badge tone={invoice.status === "paid" ? "success" : "warning"}>{invoice.status}</Badge>
                    {invoice.hostedInvoiceUrl && (
                      <a href={invoice.hostedInvoiceUrl} target="_blank" rel="noreferrer" className="text-brand-700 hover:underline dark:text-brand-400">View</a>
                    )}
                    {invoice.invoicePdfUrl && (
                      <a href={invoice.invoicePdfUrl} target="_blank" rel="noreferrer" className="text-brand-700 hover:underline dark:text-brand-400">PDF</a>
                    )}
                  </div>
                ))}
              </div>
            )}
          </Card>
        </div>
      ) : null}

      <ConfirmDialog
        open={cancelOpen}
        onClose={() => setCancelOpen(false)}
        onConfirm={cancelPlan}
        loading={cancelBusy}
        title={currentPlanId === "free" ? "You are already on Free" : "Cancel your paid plan?"}
        description={
          currentPlanId === "free"
            ? "There is nothing to cancel."
            : data?.subscription.managedByStripe
              ? "Your plan stays active until the end of the billing period, then moves to Free."
              : "This account will move to the Free plan immediately."
        }
        confirmLabel={currentPlanId === "free" ? "Close" : "Cancel plan"}
      />
    </div>
  );
}
