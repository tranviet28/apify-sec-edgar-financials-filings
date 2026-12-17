import { runSecEdgarPipeline } from "./analyzer.js";

const args = process.argv.slice(2);
const tIdx = args.indexOf("--tickers");
const mIdx = args.indexOf("--mode");
const tickers =
  tIdx >= 0 && args[tIdx + 1]
    ? args[tIdx + 1].split(",").map((s) => s.trim()).filter(Boolean)
    : ["NVDA", "AAPL", "MSFT"];
const mode = mIdx >= 0 && args[mIdx + 1] ? args[mIdx + 1] : "company_intel";

const fmtB = (n) => (typeof n === "number" ? `$${(n / 1e9).toFixed(2)}B` : "n/a");

const rows = await runSecEdgarPipeline({ mode, tickers, maxFilingsPerCompany: 5 });
for (const r of rows) {
  if (r.status !== "ok") {
    console.log(`[ERR] ${r.input} -> ${r.error}`);
  } else if (mode === "filings_only") {
    console.log(`[OK] ${r.ticker} | Form ${r.form} | ${r.filingDate} | ${r.documentUrl}`);
  } else {
    console.log(
      `[OK] ${r.ticker} (${r.companyName}) | FY ${r.latestAnnualPeriod} | Rev=${fmtB(r.annualRevenueUsd)} (${r.revenueYoYPct ?? "n/a"}% YoY) | NetInc=${fmtB(r.annualNetIncomeUsd)} (Margin=${r.netProfitMarginPct ?? "n/a"}%) | EPS=$${r.dilutedEpsUsd ?? "n/a"} | Cash=${fmtB(r.cashAndEquivalentsUsd)} | Filings=${r.recentFilingsCount}`,
    );
  }
}
