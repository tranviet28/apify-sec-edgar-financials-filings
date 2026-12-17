const ANNUAL_FORMS = new Set(["10-K", "10-K/A", "20-F", "20-F/A", "40-F"]);
const QUARTERLY_FORMS = new Set(["10-Q", "10-Q/A"]);

const METRIC_TAGS = {
  revenue: [
    "RevenueFromContractWithCustomerExcludingAssessedTax",
    "Revenues",
    "SalesRevenueNet",
    "RevenueFromContractWithCustomerIncludingAssessedTax",
    "SalesRevenueGoodsNet",
  ],
  netIncome: ["NetIncomeLoss", "ProfitLoss"],
  operatingIncome: ["OperatingIncomeLoss"],
  grossProfit: ["GrossProfit"],
  dilutedEps: ["EarningsPerShareDiluted"],
  cash: [
    "CashAndCashEquivalentsAtCarryingValue",
    "CashCashEquivalentsRestrictedCashAndRestrictedCashEquivalents",
  ],
  assets: ["Assets"],
  liabilities: ["Liabilities"],
  equity: ["StockholdersEquity", "StockholdersEquityIncludingPortionAttributableToNoncontrollingInterest"],
};

function daySpan(startStr, endStr) {
  if (!startStr || !endStr) return null;
  const s = Date.parse(startStr);
  const e = Date.parse(endStr);
  if (!Number.isFinite(s) || !Number.isFinite(e)) return null;
  return Math.round((e - s) / 86400000);
}

function getFactUnits(usGaap, tagNames, preferredUnits) {
  const combined = [];
  for (let priority = 0; priority < tagNames.length; priority += 1) {
    const tag = tagNames[priority];
    const unitsObj = usGaap?.[tag]?.units;
    if (!unitsObj) continue;
    for (const u of preferredUnits) {
      if (Array.isArray(unitsObj[u])) {
        for (const item of unitsObj[u]) {
          combined.push({ ...item, _tag: tag, _priority: priority });
        }
      }
    }
  }
  return combined;
}

/**
 * Extracts annual series sorted newest-first, deduplicating comparative restatements by period end date.
 */
function extractAnnualSeries(usGaap, tagNames, { isFlow = true, preferredUnits = ["USD"] } = {}) {
  const facts = getFactUnits(usGaap, tagNames, preferredUnits);
  const byEndYear = new Map();

  for (const f of facts) {
    if (!ANNUAL_FORMS.has(String(f.form || ""))) continue;
    if (typeof f.val !== "number" || !Number.isFinite(f.val) || !f.end) continue;

    if (isFlow) {
      const span = daySpan(f.start, f.end);
      // Annual income-statement periods span ~330-385 days; skip 3-month Q4 breakouts
      if (span === null || span < 300 || span > 400) continue;
    }

    const endKey = String(f.end).slice(0, 7); // YYYY-MM avoids 52/53-week minor date jitter across comparative filings
    const existing = byEndYear.get(endKey);
    const filed = String(f.filed || "");
    if (
      !existing ||
      filed > existing.filed ||
      (filed === existing.filed && f._priority < existing._priority)
    ) {
      byEndYear.set(endKey, {
        val: f.val,
        end: f.end,
        start: f.start || null,
        fy: f.fy || null,
        fp: f.fp || "FY",
        filed,
        tag: f._tag,
        _priority: f._priority,
      });
    }
  }

  return [...byEndYear.values()].sort((a, b) => String(b.end).localeCompare(String(a.end)));
}

function extractLatestQuarterly(usGaap, tagNames, { isFlow = true, preferredUnits = ["USD"] } = {}) {
  const facts = getFactUnits(usGaap, tagNames, preferredUnits);
  let best = null;
  for (const f of facts) {
    if (!QUARTERLY_FORMS.has(String(f.form || ""))) continue;
    if (typeof f.val !== "number" || !Number.isFinite(f.val) || !f.end) continue;
    if (isFlow) {
      const span = daySpan(f.start, f.end);
      // Single quarter (~75-105 days), exclude YTD 6-month / 9-month cumulative periods
      if (span === null || span < 70 || span > 110) continue;
    }
    const filed = String(f.filed || "");
    if (
      !best ||
      String(f.end) > String(best.end) ||
      (f.end === best.end && filed > best.filed) ||
      (f.end === best.end && filed === best.filed && f._priority < best._priority)
    ) {
      best = { val: f.val, end: f.end, fp: f.fp || null, filed, tag: f._tag, _priority: f._priority };
    }
  }
  return best;
}

function pctChange(curr, prev) {
  if (typeof curr !== "number" || typeof prev !== "number" || prev === 0) return null;
  return Number((((curr - prev) / Math.abs(prev)) * 100).toFixed(2));
}

/**
 * Parses SEC EDGAR CompanyFacts JSON into normalized US-GAAP financial KPIs.
 */
export function parseXbrlFinancials(companyFacts) {
  const usGaap = companyFacts?.facts?.["us-gaap"] || {};

  const revSeries = extractAnnualSeries(usGaap, METRIC_TAGS.revenue, { isFlow: true });
  const niSeries = extractAnnualSeries(usGaap, METRIC_TAGS.netIncome, { isFlow: true });
  const opSeries = extractAnnualSeries(usGaap, METRIC_TAGS.operatingIncome, { isFlow: true });
  const gpSeries = extractAnnualSeries(usGaap, METRIC_TAGS.grossProfit, { isFlow: true });
  const epsSeries = extractAnnualSeries(usGaap, METRIC_TAGS.dilutedEps, {
    isFlow: true,
    preferredUnits: ["USD/shares"],
  });

  const cashSeries = extractAnnualSeries(usGaap, METRIC_TAGS.cash, { isFlow: false });
  const assetsSeries = extractAnnualSeries(usGaap, METRIC_TAGS.assets, { isFlow: false });
  const liabSeries = extractAnnualSeries(usGaap, METRIC_TAGS.liabilities, { isFlow: false });
  const eqSeries = extractAnnualSeries(usGaap, METRIC_TAGS.equity, { isFlow: false });

  const latestQRev = extractLatestQuarterly(usGaap, METRIC_TAGS.revenue, { isFlow: true });
  const latestQNi = extractLatestQuarterly(usGaap, METRIC_TAGS.netIncome, { isFlow: true });

  const latestRev = revSeries[0] || null;
  const priorRev = revSeries[1] || null;
  const latestNi = niSeries[0] || null;
  const priorNi = niSeries[1] || null;

  const annualRevenueUsd = latestRev ? latestRev.val : null;
  const annualNetIncomeUsd = latestNi ? latestNi.val : null;
  const netProfitMarginPct =
    annualRevenueUsd && annualNetIncomeUsd !== null
      ? Number(((annualNetIncomeUsd / annualRevenueUsd) * 100).toFixed(2))
      : null;

  const totalAssetsUsd = assetsSeries[0]?.val ?? null;
  const totalLiabilitiesUsd = liabSeries[0]?.val ?? null;
  const liabilitiesToAssetsPct =
    totalAssetsUsd && totalLiabilitiesUsd !== null
      ? Number(((totalLiabilitiesUsd / totalAssetsUsd) * 100).toFixed(2))
      : null;

  return {
    latestAnnualPeriod: latestRev?.end || latestNi?.end || assetsSeries[0]?.end || null,
    annualRevenueUsd,
    priorAnnualRevenueUsd: priorRev ? priorRev.val : null,
    revenueYoYPct: pctChange(annualRevenueUsd, priorRev?.val),
    annualGrossProfitUsd: gpSeries[0]?.val ?? null,
    annualOperatingIncomeUsd: opSeries[0]?.val ?? null,
    annualNetIncomeUsd,
    priorAnnualNetIncomeUsd: priorNi ? priorNi.val : null,
    netIncomeYoYPct: pctChange(annualNetIncomeUsd, priorNi?.val),
    netProfitMarginPct,
    dilutedEpsUsd: epsSeries[0]?.val ?? null,
    cashAndEquivalentsUsd: cashSeries[0]?.val ?? null,
    totalAssetsUsd,
    totalLiabilitiesUsd,
    stockholdersEquityUsd: eqSeries[0]?.val ?? null,
    liabilitiesToAssetsPct,
    latestQuarterPeriod: latestQRev?.end || latestQNi?.end || null,
    latestQuarterRevenueUsd: latestQRev?.val ?? null,
    latestQuarterNetIncomeUsd: latestQNi?.val ?? null,
  };
}
