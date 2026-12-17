import assert from "node:assert/strict";
import test from "node:test";
import { normalizeTickerOrCik, padCik } from "../src/sec-client.js";
import { parseXbrlFinancials } from "../src/xbrl-parser.js";
import { runSecEdgarPipeline } from "../src/analyzer.js";

test("normalizeTickerOrCik handles stock tickers, $ prefixes, raw CIKs, and rejects invalid inputs", () => {
  assert.deepEqual(normalizeTickerOrCik(" $nvda "), { kind: "ticker", value: "NVDA", raw: "$NVDA" });
  assert.deepEqual(normalizeTickerOrCik("BRK.B"), { kind: "ticker", value: "BRK.B", raw: "BRK.B" });
  assert.deepEqual(normalizeTickerOrCik("320193"), { kind: "cik", value: "0000320193", raw: "320193" });
  assert.equal(normalizeTickerOrCik("bad ticker!!"), null);
  assert.equal(padCik("1045810"), "0001045810");
});

test("parseXbrlFinancials extracts annual GAAP metrics, skips Q4 short spans, and computes YoY growth & margin", () => {
  const facts = {
    facts: {
      "us-gaap": {
        Revenues: {
          units: {
            USD: [
              // Short Q4 span inside a 10-K must be ignored
              { form: "10-K", start: "2024-11-01", end: "2025-01-26", filed: "2025-02-26", val: 35000000000 },
              // Full annual FY2024 & FY2025
              { form: "10-K", start: "2023-01-30", end: "2024-01-28", filed: "2024-02-21", val: 60000000000 },
              { form: "10-K", start: "2024-01-29", end: "2025-01-26", filed: "2025-02-26", val: 120000000000 },
              // Quarterly 10-Q
              { form: "10-Q", start: "2025-01-27", end: "2025-04-27", filed: "2025-05-28", val: 40000000000 },
            ],
          },
        },
        NetIncomeLoss: {
          units: {
            USD: [
              { form: "10-K", start: "2023-01-30", end: "2024-01-28", filed: "2024-02-21", val: 30000000000 },
              { form: "10-K", start: "2024-01-29", end: "2025-01-26", filed: "2025-02-26", val: 60000000000 },
            ],
          },
        },
        EarningsPerShareDiluted: {
          units: {
            "USD/shares": [
              { form: "10-K", start: "2024-01-29", end: "2025-01-26", filed: "2025-02-26", val: 2.94 },
            ],
          },
        },
        Assets: {
          units: {
            USD: [{ form: "10-K", end: "2025-01-26", filed: "2025-02-26", val: 100000000000 }],
          },
        },
        Liabilities: {
          units: {
            USD: [{ form: "10-K", end: "2025-01-26", filed: "2025-02-26", val: 25000000000 }],
          },
        },
      },
    },
  };

  const out = parseXbrlFinancials(facts);
  assert.equal(out.latestAnnualPeriod, "2025-01-26");
  assert.equal(out.annualRevenueUsd, 120000000000);
  assert.equal(out.revenueYoYPct, 100);
  assert.equal(out.annualNetIncomeUsd, 60000000000);
  assert.equal(out.netProfitMarginPct, 50);
  assert.equal(out.dilutedEpsUsd, 2.94);
  assert.equal(out.liabilitiesToAssetsPct, 25);
  assert.equal(out.latestQuarterRevenueUsd, 40000000000);
});

test("runSecEdgarPipeline supports company_intel & filings_only modes and isolates unknown tickers", async () => {
  const mockFetch = async (url) => {
    const u = String(url);
    if (u.includes("company_tickers.json")) {
      return new Response(JSON.stringify({ "0": { cik_str: 1045810, ticker: "NVDA", title: "NVIDIA CORP" } }), { status: 200 });
    }
    if (u.includes("CIK0001045810.json") && u.includes("submissions")) {
      return new Response(
        JSON.stringify({
          name: "NVIDIA CORP",
          sic: "3674",
          sicDescription: "Semiconductors & Related Devices",
          tickers: ["NVDA"],
          exchanges: ["Nasdaq"],
          fiscalYearEnd: "0126",
          filings: {
            recent: {
              form: ["10-K", "8-K", "4", "S-8"],
              filingDate: ["2025-02-26", "2025-03-01", "2025-03-05", "2025-03-06"],
              reportDate: ["2025-01-26", "2025-03-01", "2025-03-05", ""],
              accessionNumber: ["0001045810-25-000023", "0001045810-25-000030", "0001045810-25-000035", "0001045810-25-000040"],
              primaryDocument: ["nvda-20250126.htm", "nvda-8k.htm", "form4.xml", "s8.htm"],
              primaryDocDescription: ["10-K", "8-K", "FORM 4", "S-8"],
            },
          },
        }),
        { status: 200 },
      );
    }
    return new Response(
      JSON.stringify({
        facts: {
          "us-gaap": {
            Revenues: {
              units: {
                USD: [{ form: "10-K", start: "2024-01-29", end: "2025-01-26", filed: "2025-02-26", val: 130000000000 }],
              },
            },
          },
        },
      }),
      { status: 200 },
    );
  };

  const snap = await runSecEdgarPipeline({
    mode: "company_intel",
    tickers: ["NVDA", "nvda", "FAKE999"],
    formTypes: ["10-K", "8-K", "4"],
    fetchImpl: mockFetch,
    minIntervalMs: 0,
  });

  assert.equal(snap.length, 2);
  const ok = snap.find((x) => x.status === "ok");
  const err = snap.find((x) => x.status === "error");
  assert.ok(ok);
  assert.equal(ok.companyName, "NVIDIA CORP");
  assert.equal(ok.annualRevenueUsd, 130000000000);
  assert.equal(ok.recentFilingsCount, 3);
  assert.equal(ok.latest10KUrl, "https://www.sec.gov/Archives/edgar/data/1045810/000104581025000023/nvda-20250126.htm");
  assert.ok(err);
  assert.match(err.error, /not found/i);

  const feed = await runSecEdgarPipeline({
    mode: "filings_only",
    tickers: ["NVDA"],
    formTypes: ["8-K", "4"],
    fetchImpl: mockFetch,
    minIntervalMs: 0,
  });
  assert.equal(feed.length, 2);
  assert.equal(feed[0].form, "8-K");
  assert.equal(feed[1].form, "4");
});
