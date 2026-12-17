import { Actor, log } from "apify";
import { runSecEdgarPipeline } from "./analyzer.js";

await Actor.init();

try {
  const input = (await Actor.getInput()) || {};
  const mode = input.mode === "filings_only" ? "filings_only" : "company_intel";
  const tickers =
    Array.isArray(input.tickers) && input.tickers.length > 0
      ? input.tickers
      : ["NVDA", "AAPL", "MSFT"];
  const formTypes = Array.isArray(input.formTypes) ? input.formTypes : ["10-K", "10-Q", "8-K", "4"];

  log.info("Starting SEC EDGAR Financials & Filings Intelligence", {
    mode,
    tickerCount: tickers.length,
    formTypes,
    includeXbrlFinancials: input.includeXbrlFinancials !== false,
  });

  let okCount = 0;
  let errorCount = 0;

  await runSecEdgarPipeline({
    mode,
    tickers,
    formTypes,
    maxFilingsPerCompany: input.maxFilingsPerCompany ?? 10,
    includeXbrlFinancials: input.includeXbrlFinancials !== false,
    onResult: async (record) => {
      if (record.status === "ok") {
        okCount += 1;
        // Fair Pay-Per-Event billing: charge only for verified SEC records
        await Actor.pushData(record, "sec-record-extracted");
      } else {
        errorCount += 1;
        log.warning("Skipped unknown ticker or SEC lookup error (not billed)", {
          input: record.input,
          error: record.error,
        });
      }
    },
  });

  const summary = {
    mode,
    requestedTickers: tickers.length,
    recordsExtracted: okCount,
    failedLookups: errorCount,
    completedAt: new Date().toISOString(),
  };

  await Actor.setValue("SUMMARY", summary);
  log.info("SEC EDGAR extraction completed", summary);
} finally {
  await Actor.exit();
}
