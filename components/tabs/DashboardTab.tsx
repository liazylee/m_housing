"use client";

import { useEffect, useState } from "react";
import { Plus } from "lucide-react";
import { useT } from "@/components/i18n";
import { ExplainedMetric } from "@/components/ui/metrics";
import { NumberField } from "@/components/ui/fields";
import { money, percent } from "@/lib/format";
import { activeScenario, calculateBudget } from "@/lib/valuation";
import type { BudgetResult, BuyerSetting, EvaluatedListing, MarketSnapshot } from "@/lib/types";

export function DashboardTab({
  setting,
  budget,
  listings,
  market,
  onNew,
  onOpenShortlist,
  onOpenFlags,
  onOpenMarket
}: {
  setting: BuyerSetting;
  budget: BudgetResult;
  listings: EvaluatedListing[];
  market: MarketSnapshot | null;
  onNew: () => void;
  onOpenShortlist: () => void;
  onOpenFlags: () => void;
  onOpenMarket: () => void;
}) {
  const t = useT();
  const d = t.dashboard;
  const [probePrice, setProbePrice] = useState(String(Math.floor(budget.comfortablePrice)));
  useEffect(() => {
    setProbePrice(String(Math.floor(budget.comfortablePrice)));
  }, [setting.activeScenario, budget.comfortablePrice]);
  const scenario = activeScenario(setting);
  const probeBudget = calculateBudget(scenario, Number(probePrice || 0));
  const transactionCosts = scenario.legalAndClosingCost + scenario.surveyCost + scenario.movingCost + scenario.furnitureBudget;
  const probePriceValue = Number(probePrice || 0);
  const probeLoan = Math.min(scenario.aipLoan, probePriceValue * scenario.maxLtv);
  const probeDeposit = Math.max(0, probePriceValue - probeLoan);
  const openFlags = listings.flatMap((item) =>
    item.evaluation ? item.evaluation.flags.filter((flag) => item.listing.flagStatus[flag.id] !== "accepted") : []
  );
  // Latest cached median for the default area; the market page has the full charts.
  const latestMedian = market?.median?.filter((point) => point.value != null).at(-1) ?? null;
  return (
    <section className="grid gap-4 lg:grid-cols-[1.3fr_0.7fr]">
      <div className="panel">
        <div className="mb-4 flex items-center justify-between gap-3">
          <div>
            <h2 className="text-base font-semibold">{d.title}</h2>
            <p className="text-sm text-ink/70">{d.currentScenario}: {t.scenarios[scenario.key]}</p>
          </div>
          <button className="btn btn-primary" onClick={onNew}>
            <Plus size={18} /> {d.newViewing}
          </button>
        </div>
        <details className="group cursor-pointer rounded-lg border border-moss/25 bg-gradient-to-br from-moss/10 via-transparent to-transparent p-4 transition open:border-moss/50 hover:border-moss/40">
          <summary className="list-none [&::-webkit-details-marker]:hidden">
            <div className="flex items-start justify-between gap-2">
              <div>
                <div className="label">{d.comfortablePrice}</div>
                <div className="mt-1 bg-gradient-to-r from-ink to-moss bg-clip-text text-4xl font-bold tracking-tight text-transparent sm:text-5xl">
                  {money.format(budget.comfortablePrice)}
                </div>
              </div>
              <span className="rounded-full border border-ink/15 px-2 py-0.5 text-xs font-bold text-ink/50 group-open:border-moss group-open:bg-moss group-open:text-abyss">?</span>
            </div>
          </summary>
          <div className="mt-3 rounded-md bg-abyss/40 p-3 text-sm leading-6 text-ink/70">
            {d.comfortableDetail(money.format(budget.absoluteLimit), money.format(scenario.stretchAmount), money.format(budget.comfortablePrice))}
          </div>
        </details>
        <div className="mt-3 grid gap-3 sm:grid-cols-3">
          <ExplainedMetric
            label={d.loanLimit}
            value={money.format(budget.loanLimit)}
            detail={d.loanLimitDetail(money.format(scenario.aipLoan), percent.format(scenario.maxLtv), money.format(budget.loanLimit))}
          />
          <ExplainedMetric
            label={d.cashLimit}
            value={money.format(budget.cashLimit)}
            detail={d.cashLimitDetail(money.format(scenario.savings), money.format(transactionCosts), money.format(scenario.targetCashBuffer), percent.format(1 - scenario.maxLtv), percent.format(scenario.stampDutyRate), money.format(budget.cashLimit))}
          />
          <ExplainedMetric
            label={d.absoluteLimit}
            value={money.format(budget.absoluteLimit)}
            detail={d.absoluteLimitDetail(money.format(budget.loanLimit), money.format(budget.cashLimit), money.format(budget.absoluteLimit))}
          />
        </div>
        <details open className="mt-4 rounded-md bg-white/5 p-3">
          <summary className="cursor-pointer text-base font-semibold">{d.probeCalcTitle}</summary>
          <div className="mt-3 grid gap-3 sm:grid-cols-[1fr_1fr_1fr]">
            <NumberField label={d.probePriceLabel} value={probePrice} onChange={setProbePrice} />
            <ExplainedMetric
              label={d.remainingCashForecast}
              value={money.format(probeBudget.remainingCashAtPrice)}
              detail={d.remainingCashDetail(money.format(scenario.savings), money.format(transactionCosts), money.format(probePriceValue * scenario.stampDutyRate), money.format(probeDeposit), money.format(probeBudget.remainingCashAtPrice), money.format(probeLoan))}
            />
            <ExplainedMetric
              label={d.budgetStatus}
              value={t.budgetStatus[probeBudget.status]}
              detail={d.budgetStatusDetail(money.format(budget.comfortablePrice), t.budgetStatus[scenario.key === "stretch" ? "Stretch" : "Within limit"], money.format(budget.absoluteLimit))}
            />
          </div>
          <p className="mt-3 text-xs text-ink/50">{d.cashNote}</p>
        </details>
      </div>
      <aside className="panel">
        <h2 className="text-base font-semibold">{d.recentStatus}</h2>
        <div className="mt-4 grid gap-2">
          <button type="button" className="metric flex flex-wrap items-baseline justify-between gap-x-3 gap-y-0.5 text-left" onClick={onOpenShortlist}>
            <span className="label">{d.viewings}</span>
            <span className="text-lg font-bold">{d.countListings(listings.length)}</span>
          </button>
          <button type="button" className="metric flex flex-wrap items-baseline justify-between gap-x-3 gap-y-0.5 text-left" onClick={onOpenFlags}>
            <span className="label">{d.openFlags}</span>
            <span className={`text-lg font-bold ${openFlags.length > 0 ? "text-clay" : ""}`}>{d.countFlags(openFlags.length)}</span>
          </button>
          <button type="button" className="metric flex flex-wrap items-baseline justify-between gap-x-3 gap-y-0.5 text-left" onClick={onOpenMarket}>
            <span className="label">{d.marketCard(market?.area && market.area !== "-" ? market.area : t.places.allIreland)}</span>
            <span className="text-lg font-bold">{latestMedian?.value != null ? `${money.format(latestMedian.value)} (${latestMedian.month})` : d.marketCardEmpty}</span>
          </button>
        </div>
      </aside>
    </section>
  );
}
