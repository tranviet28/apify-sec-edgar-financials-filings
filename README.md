# SEC EDGAR Financials, 10-K/8-K & Insider Filings Intelligence

Extract official, audit-grade **US SEC EDGAR** financial statements (US-GAAP XBRL) and live **10-K, 10-Q, 8-K, and Form 4 insider trading filings** for over **10,000 US public companies** — directly from official SEC JSON APIs with zero proxy burn, zero scraping fragility, and built-in SEC rate-limit pacing.

Built for **AI Financial Agents (Apify MCP Server / Claude / LangGraph / CrewAI)**, quant analysts, equity researchers, and FinTech data pipelines.

## Key Capabilities

1. **Ticker & CIK Resolution (10,000+ US Companies)**: Pass stock tickers (`NVDA`, `AAPL`, `MSFT`, `TSLA`, `BRK.B`) or raw 10-digit SEC CIKs.
2. **Audited US-GAAP XBRL Financial KPIs**:
   - Latest Annual & Prior Annual **Revenue**, **Gross Profit**, **Operating Income**, **Net Income**, **Diluted EPS**
   - Automatic **YoY Revenue Growth %**, **YoY Net Income Growth %**, **Net Profit Margin %**, **Liabilities-to-Assets %**
   - Latest Balance Sheet **Cash & Equivalents**, **Total Assets**, **Total Liabilities**, **Stockholders' Equity**
   - Latest **10-Q Single-Quarter** Revenue & Net Income (automatically filters out Q4 stub spans & cumulative YTD confusion)
3. **Direct SEC Archive Document Links**: Instant clickable URLs for `10-K`, `10-Q`, `8-K` material events, `Form 4` insider buys/sells, `13F-HR`, `DEF 14A`, and `S-1`.
4. **Two Output Modes**:
   - `company_intel`: 1 rich company record per ticker (profile + GAAP XBRL KPIs + recent filings array).
   - `filings_only`: 1 flat record per SEC filing (ideal for scheduled 8-K / Form 4 insider alert monitors).

## Fair Pay-Per-Event Pricing

Billed via **`sec-record-extracted`** (`$6.00 / 1,000 records`, with Store discounts down to `$4.20 / 1,000`). Unknown tickers or failed lookups are logged and never charged.

## Example Output (`company_intel`)

```json
{
  "ticker": "NVDA",
  "cik": "0001045810",
  "companyName": "NVIDIA CORP",
  "sicDescription": "Semiconductors & Related Devices",
  "latestAnnualPeriod": "2026-01-25",
  "annualRevenueUsd": 130497000000,
  "revenueYoYPct": 114.2,
  "annualNetIncomeUsd": 72880000000,
  "netProfitMarginPct": 55.85,
  "dilutedEpsUsd": 2.94,
  "latest10KUrl": "https://www.sec.gov/Archives/edgar/data/1045810/...",
  "status": "ok"
}
```
