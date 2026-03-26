const BIST30 = [
  "AKBNK","ARCLK","ASELS","BIMAS","EKGYO","EREGL","FROTO","GARAN",
  "GUBRF","HEKTS","ISCTR","KCHOL","KOZAA","KOZAL","KRDMD","MGROS",
  "ODAS","PETKM","PGSUS","SAHOL","SASA","SISE","TAVHL","TCELL",
  "THYAO","TKFEN","TOASO","TUPRS","VESTL","YKBNK"
];

// ── SOURCE 1: Bigpara (Hürriyet) — free, fast, Turkish ──
async function fetchBigpara() {
  try {
    const r = await fetch("https://bigpara.hurriyet.com.tr/api/v1/hisse/list", {
      headers: { "User-Agent": "Mozilla/5.0", "Accept": "application/json" }
    });
    if (!r.ok) return null;
    const j = await r.json();
    if (!j?.data) return null;
    const out = {};
    for (const item of j.data) {
      const code = item.kod || item.code;
      if (code && BIST30.includes(code)) {
        out[code] = {
          price: parseFloat(item.kapanis || item.son || 0),
          open: parseFloat(item.acilis || 0),
          high: parseFloat(item.yuksek || 0),
          low: parseFloat(item.dusuk || 0),
          volume: parseFloat(item.hacim || 0),
          change: parseFloat(item.yuzde || 0),
          prevClose: parseFloat(item.oncpikapanis || 0),
        };
      }
    }
    return Object.keys(out).length >= 10 ? out : null;
  } catch { return null; }
}

// ── SOURCE 2: Foreks/ParaGaranti public ──
async function fetchForeks() {
  try {
    const keys = BIST30.map(s => s + ".E.BIST").join(",");
    const r = await fetch(`https://web-paragaranti-pubsub.foreks.com/web-services/securities?keys=${keys}&fields=code,last,open,high,low,previousClose,dailyVolume,dailyChangePercentage`, {
      headers: { "User-Agent": "Mozilla/5.0", "Accept": "application/json" }
    });
    if (!r.ok) return null;
    const j = await r.json();
    if (!Array.isArray(j)) return null;
    const out = {};
    for (const item of j) {
      const code = (item.code || "").replace(".E.BIST", "");
      if (BIST30.includes(code) && item.last) {
        out[code] = {
          price: parseFloat(item.last), open: parseFloat(item.open || 0),
          high: parseFloat(item.high || 0), low: parseFloat(item.low || 0),
          volume: parseFloat(item.dailyVolume || 0),
          change: parseFloat(item.dailyChangePercentage || 0),
          prevClose: parseFloat(item.previousClose || 0),
        };
      }
    }
    return Object.keys(out).length >= 10 ? out : null;
  } catch { return null; }
}

// ── SOURCE 3: Yahoo Finance (15 min delayed fallback) ──
async function fetchYahoo(range = "1y") {
  const results = await Promise.allSettled(
    BIST30.map(async (sym) => {
      try {
        const r = await fetch(`https://query1.finance.yahoo.com/v8/finance/chart/${sym}.IS?range=${range}&interval=1d`, {
          headers: { "User-Agent": "Mozilla/5.0" }
        });
        if (!r.ok) return { sym, data: null };
        const j = await r.json();
        const ch = j?.chart?.result?.[0];
        if (!ch?.timestamp || !ch?.indicators?.quote?.[0]) return { sym, data: null };
        const ts = ch.timestamp, q = ch.indicators.quote[0], rows = [];
        for (let i = 0; i < ts.length; i++) {
          if (q.open[i] != null && q.close[i] != null)
            rows.push({ date: ts[i]*1000, o:+q.open[i].toFixed(2), h:+q.high[i].toFixed(2), l:+q.low[i].toFixed(2), c:+q.close[i].toFixed(2), v:q.volume?.[i]||0 });
        }
        return { sym, data: rows.length > 0 ? rows : null };
      } catch { return { sym, data: null }; }
    })
  );
  const stocks = {}; let ok = 0;
  for (const r of results) {
    if (r.status === "fulfilled" && r.value.data) { stocks[r.value.sym] = r.value.data; ok++; }
  }
  return { stocks, count: ok };
}

// ── MAIN HANDLER ──
export default async function handler(req, res) {
  res.setHeader("Access-Control-Allow-Origin", "*");
  res.setHeader("Cache-Control", "s-maxage=15, stale-while-revalidate=30");

  const mode = req.query.mode || "full";
  const start = Date.now();

  if (mode === "prices") {
    // Quick refresh — try Bigpara → Foreks → Yahoo (5d)
    let prices = await fetchBigpara();
    let source = prices ? "bigpara" : null;
    if (!prices) { prices = await fetchForeks(); source = prices ? "foreks" : null; }
    if (!prices) {
      const yh = await fetchYahoo("5d");
      const p = {};
      for (const [sym, rows] of Object.entries(yh.stocks)) {
        if (rows.length > 0) {
          const last = rows[rows.length-1], prev = rows.length > 1 ? rows[rows.length-2] : last;
          p[sym] = { price:last.c, open:last.o, high:last.h, low:last.l, volume:last.v, prevClose:prev.c, change:+((last.c-prev.c)/prev.c).toFixed(4) };
        }
      }
      prices = Object.keys(p).length > 0 ? p : null;
      source = prices ? "yahoo" : "none";
    }
    return res.status(200).json({ source, count: prices ? Object.keys(prices).length : 0, elapsed: Date.now()-start, prices: prices || {} });
  }

  // Full mode — history from Yahoo + live prices from Bigpara/Foreks
  const [yahooRes, bpRes, fkRes] = await Promise.allSettled([fetchYahoo("1y"), fetchBigpara(), fetchForeks()]);
  const history = yahooRes.status === "fulfilled" ? yahooRes.value : { stocks:{}, count:0 };
  const bp = bpRes.status === "fulfilled" ? bpRes.value : null;
  const fk = fkRes.status === "fulfilled" ? fkRes.value : null;
  const livePrices = bp || fk || null;
  const source = bp ? "bigpara+yahoo" : fk ? "foreks+yahoo" : "yahoo";

  // Patch last candle with live price
  if (livePrices) {
    for (const [sym, p] of Object.entries(livePrices)) {
      if (history.stocks[sym]?.length > 0 && p.price > 0) {
        const last = history.stocks[sym][history.stocks[sym].length-1];
        last.c = p.price;
        if (p.high > 0) last.h = Math.max(last.h, p.high);
        if (p.low > 0) last.l = Math.min(last.l, p.low);
        if (p.volume > 0) last.v = p.volume;
      }
    }
  }

  return res.status(200).json({ source, count: history.count, elapsed: Date.now()-start, stocks: history.stocks, livePrices: livePrices || {} });
}
