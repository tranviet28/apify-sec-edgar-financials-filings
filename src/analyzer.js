import { SecEdgarClient } from "./sec-client.js";
import { parseXbrlFinancials } from "./xbrl-parser.js";

function buildFilingUrl(cik10, accessionNumber, primaryDocument) {
  const cikNum = String(Number(cik10));
  const accClean = String(accessionNumber || "").replace(/-/g, "");
  if (!accClean) return null;
  if (primaryDocument) {
    return `https://www.sec.gov/Archives/edgar/data/${cikNum}/${accClean}/${primaryDocument}`;
  }
  return `https://www.sec.gov/Archives/edgar/data/${cikNum}/${accClean}/${accessionNumber}-index.htm`;
}

export function extractRecentFilings(submissions, cik10, { formTypes = [], maxFilings = 10 } = {}) {
  const recent = submissions?.filings?.recent;
  if (!recent || !Array.isArray(recent.form)) return [];

  const filterSet = new Set(
    (Array.isArray(formTypes) ? formTypes : [])
      .map((f) => String(f || "").trim().toUpperCase())
      .filter(Boolean),
  );

  const out = [];
  const total = recent.form.length;
  for (let i = 0; i < total; i += 1) {
    const form = String(recent.form[i] || "").trim().toUpperCase();
    if (filterSet.size > 0 && !filterSet.has(form)) continue;

    const accessionNumber = recent.accessionNumber?.[i] || null;
    const primaryDocument = recent.primaryDocument?.[i] || null;
    const filingDate = recent.filingDate?.[i] || null;
    const reportDate = recent.reportDate?.[i] || null;
    const description = recent.primaryDocDescription?.[i] || recent.items?.[i] || null;

    out.push({
      form,
      filingDate,
      reportDate: reportDate || null,
      accessionNumber,
      primaryDocument,
      description: Array.isArray(description) ? description.join(", ") : description,
      documentUrl: buildFilingUrl(cik10, accessionNumber, primaryDocument),
    });

    if (out.length >= maxFilings) break;
  }
  return out;
}

export async function runSecEdgarPipeline(options = {}) {
  const {
    mode = "company_intel",
    tickers = ["NVDA", "AAPL", "MSFT"],
    formTypes = ["10-K", "10-Q", "8-K", "4"],
    maxFilingsPerCompany = 10,
    includeXbrlFinancials = true,
    fetchImpl = fetch,
    minIntervalMs = 220,
    onResult = null,
  } = options;

  const client = new SecEdgarClient({ fetchImpl, minIntervalMs });
  const uniqueInputs = [];
  const seen = new Set();
  for (const raw of Array.isArray(tickers) ? tickers : []) {
    const k = String(raw || "").trim().toUpperCase();
    if (!k || seen.has(k)) continue;
    seen.add(k);
    uniqueInputs.push(k);
  }

  const results = [];
  const emit = async (rec) => {
    results.push(rec);
    if (typeof onResult === "function") await onResult(rec);
  };

  for (const rawInput of uniqueInputs) {
    try {
      const resolved = await client.resolveToCik(rawInput);
      const submissions = await client.getSubmissions(resolved.cik);
      const primaryTicker = resolved.ticker || submissions?.tickers?.[0] || rawInput;
      const companyName = submissions?.name || resolved.title || primaryTicker;
      const filings = extractRecentFilings(submissions, resolved.cik, {
        formTypes,
        maxFilings: Math.max(1, Math.min(50, Number(maxFilingsPerCompany) || 10)),
      });

      if (mode === "filings_only") {
        for (const f of filings) {
          await emit({
            ticker: primaryTicker,
            cik: resolved.cik,
            companyName,
            sicDescription: submissions?.sicDescription || null,
            exchanges: Array.isArray(submissions?.exchanges) ? submissions.exchanges : [],
            ...f,
            status: "ok",
            extractedAt: new Date().toISOString(),
          });
        }
        continue;
      }

      let xbrl = {};
      if (includeXbrlFinancials) {
        try {
          const facts = await client.getCompanyFacts(resolved.cik);
          xbrl = parseXbrlFinancials(facts);
        } catch {
          xbrl = {};
        }
      }

      const allRecent10K = extractRecentFilings(submissions, resolved.cik, { formTypes: ["10-K", "20-F"], maxFilings: 1 })[0];
      const allRecent8K = extractRecentFilings(submissions, resolved.cik, { formTypes: ["8-K", "6-K"], maxFilings: 1 })[0];

      await emit({
        ticker: primaryTicker,
        cik: resolved.cik,
        companyName,
        sic: submissions?.sic || null,
        sicDescription: submissions?.sicDescription || null,
        exchanges: Array.isArray(submissions?.exchanges) ? submissions.exchanges : [],
        fiscalYearEnd: submissions?.fiscalYearEnd || null,
        stateOfIncorporation: submissions?.stateOfIncorporation || null,
        ...xbrl,
        recentFilingsCount: filings.length,
        latest10KDate: allRecent10K?.filingDate || null,
        latest10KUrl: allRecent10K?.documentUrl || null,
        latest8KDate: allRecent8K?.filingDate || null,
        latest8KUrl: allRecent8K?.documentUrl || null,
        recentFilings: filings,
        status: "ok",
        extractedAt: new Date().toISOString(),
      });
    } catch (err) {
      await emit({
        input: rawInput,
        ticker: rawInput,
        status: "error",
        error: err.message,
        extractedAt: new Date().toISOString(),
      });
    }
  }

  return results;
}
