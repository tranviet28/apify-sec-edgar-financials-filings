const SEC_TICKERS_URL = "https://www.sec.gov/files/company_tickers.json";
const SEC_SUBMISSIONS_BASE = "https://data.sec.gov/submissions/";
const SEC_FACTS_BASE = "https://data.sec.gov/api/xbrl/companyfacts/";
const DEFAULT_USER_AGENT = "ApifySecEdgarIntel/1.0 (https://apify.com/henry.tran; support@apify.com)";

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

export function padCik(cik) {
  const digits = String(cik || "").replace(/\D/g, "");
  if (!digits || digits.length > 10) return null;
  return digits.padStart(10, "0");
}

export function normalizeTickerOrCik(raw) {
  const s = String(raw || "").trim().toUpperCase();
  if (!s) return null;
  if (/^\d{1,10}$/.test(s)) {
    return { kind: "cik", value: padCik(s), raw: s };
  }
  const cleanTicker = s.replace(/^\$/, "").replace(/\s+/g, "");
  if (!/^[A-Z0-9.-]{1,12}$/.test(cleanTicker)) return null;
  return { kind: "ticker", value: cleanTicker, raw: s };
}

/**
 * SEC-policy compliant rate-paced JSON client (<= 5 req/sec + descriptive User-Agent).
 */
export class SecEdgarClient {
  constructor({ fetchImpl = fetch, userAgent = DEFAULT_USER_AGENT, minIntervalMs = 220, timeoutMs = 15000 } = {}) {
    this.fetchImpl = fetchImpl;
    this.userAgent = userAgent;
    this.minIntervalMs = minIntervalMs;
    this.timeoutMs = timeoutMs;
    this.lastRequestAt = 0;
    this.tickerMap = null;
  }

  async fetchJson(url) {
    const now = Date.now();
    const wait = this.minIntervalMs - (now - this.lastRequestAt);
    if (wait > 0) await sleep(wait);
    this.lastRequestAt = Date.now();

    let attempt = 0;
    while (attempt < 3) {
      attempt += 1;
      const res = await this.fetchImpl(url, {
        headers: {
          "User-Agent": this.userAgent,
          Accept: "application/json",
        },
        signal: AbortSignal.timeout(this.timeoutMs),
      });
      if (res.status === 429 && attempt < 3) {
        await sleep(800 * attempt);
        continue;
      }
      if (!res.ok) {
        throw new Error(`SEC HTTP ${res.status} for ${url}`);
      }
      return await res.json();
    }
    throw new Error(`SEC request failed after retries: ${url}`);
  }

  async loadTickerMap() {
    if (this.tickerMap) return this.tickerMap;
    const raw = await this.fetchJson(SEC_TICKERS_URL);
    const map = new Map();
    for (const entry of Object.values(raw || {})) {
      if (!entry?.ticker || entry?.cik_str == null) continue;
      const t = String(entry.ticker).toUpperCase();
      map.set(t, {
        ticker: t,
        cik: padCik(entry.cik_str),
        title: entry.title || t,
      });
    }
    this.tickerMap = map;
    return map;
  }

  async resolveToCik(rawInput) {
    const norm = normalizeTickerOrCik(rawInput);
    if (!norm) throw new Error(`Invalid ticker or CIK: ${rawInput}`);
    if (norm.kind === "cik") {
      return { ticker: null, cik: norm.value, title: null };
    }
    const map = await this.loadTickerMap();
    const hit = map.get(norm.value) || map.get(norm.value.replace(/\./g, "-"));
    if (!hit) throw new Error(`Ticker not found in SEC EDGAR registry: ${norm.value}`);
    return hit;
  }

  async getSubmissions(cik10) {
    return await this.fetchJson(`${SEC_SUBMISSIONS_BASE}CIK${cik10}.json`);
  }

  async getCompanyFacts(cik10) {
    return await this.fetchJson(`${SEC_FACTS_BASE}CIK${cik10}.json`);
  }
}
