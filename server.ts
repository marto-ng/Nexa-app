import express from "express";
import { createServer as createViteServer } from "vite";
import path from "path";
import { fileURLToPath } from "url";
import dotenv from "dotenv";
import fetch from "node-fetch";

dotenv.config();

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

// --- Simple Cache Implementation ---
const cache = new Map<string, { data: any; timestamp: number }>();
const CACHE_TTL = 5 * 60 * 1000; // 5 minutes

function getFromCache(key: string) {
  const cached = cache.get(key);
  if (cached && Date.now() - cached.timestamp < CACHE_TTL) {
    return cached.data;
  }
  return null;
}

function setToCache(key: string, data: any) {
  cache.set(key, { data, timestamp: Date.now() });
}

async function startServer() {
  const app = express();
  const PORT = 3000;

  app.use(express.json());

  const TWELVEDATA_API_KEY = process.env.TWELVEDATA_API_KEY;

  // --- API Routes ---

  // Proxy for Twelve Data Ticker Details (Profile + Logo)
  app.get("/api/stock/:ticker", async (req, res) => {
    if (!TWELVEDATA_API_KEY) {
      return res.status(500).json({ error: "TWELVEDATA_API_KEY is not set" });
    }
    const { ticker } = req.params;
    const cacheKey = `profile_${ticker}`;
    const cached = getFromCache(cacheKey);
    if (cached) return res.json({ results: cached });

    try {
      const [profileRes, logoRes] = await Promise.all([
        fetch(`https://api.twelvedata.com/profile?symbol=${ticker}&apikey=${TWELVEDATA_API_KEY}`),
        fetch(`https://api.twelvedata.com/logo?symbol=${ticker}&apikey=${TWELVEDATA_API_KEY}`)
      ]);
      
      const profileData = (await profileRes.json()) as any;
      const logoData = (await logoRes.json()) as any;

      if (profileData.status === "error") {
        console.error("Profile API Error:", profileData.message);
        return res.status(400).json(profileData);
      }

      // Map to Polygon-like structure for frontend compatibility
      const results = {
        ticker: profileData.symbol || ticker,
        name: profileData.name || ticker,
        description: profileData.description || "",
        homepage_url: profileData.website || "",
        branding: {
          logo_url: logoData.url || logoData.logo || ""
        }
      };

      setToCache(cacheKey, results);
      res.json({ results });
    } catch (error) {
      console.error("Ticker details error:", error);
      res.status(500).json({ error: "Failed to fetch ticker details" });
    }
  });

  // Proxy for Twelve Data Time Series (Historical Data)
  app.get("/api/stock/:ticker/aggregates", async (req, res) => {
    if (!TWELVEDATA_API_KEY) {
      return res.status(500).json({ error: "TWELVEDATA_API_KEY is not set" });
    }
    const { ticker } = req.params;
    const { multiplier, timespan, from, to } = req.query;
    const cacheKey = `aggregates_${ticker}_${multiplier}_${timespan}_${from}_${to}`;
    const cached = getFromCache(cacheKey);
    if (cached) return res.json({ results: cached });
    
    // Map Polygon timespan to Twelve Data interval
    let interval = "1day";
    if (timespan === "minute") interval = `${multiplier || 1}min`;
    else if (timespan === "hour") interval = "1h";
    else if (timespan === "day") interval = "1day";
    else if (timespan === "week") interval = "1week";
    else if (timespan === "month") interval = "1month";

    try {
      let url = `https://api.twelvedata.com/time_series?symbol=${ticker}&interval=${interval}&apikey=${TWELVEDATA_API_KEY}`;
      if (from) url += `&start_date=${from}`;
      if (to) url += `&end_date=${to}`;
      if (!from && !to) url += `&outputsize=5000`;

      const response = await fetch(url);
      const data = (await response.json()) as any;
      
      if (data.status !== "ok") {
        console.error("Time Series API Error:", data.message);
        return res.status(400).json(data);
      }

      if (!data.values || !Array.isArray(data.values)) {
        return res.json({ results: [] });
      }

      // Map to Polygon-like structure
      const results = data.values.map((v: any) => ({
        t: new Date(v.datetime).getTime(),
        c: parseFloat(v.close || 0),
        o: parseFloat(v.open || 0),
        h: parseFloat(v.high || 0),
        l: parseFloat(v.low || 0),
        v: parseInt(v.volume || 0)
      })).reverse(); // Polygon returns ascending order

      setToCache(cacheKey, results);
      res.json({ results });
    } catch (error) {
      console.error("Aggregates error:", error);
      res.status(500).json({ error: "Failed to fetch aggregates" });
    }
  });

  // Proxy for Twelve Data Quote (Real-time-ish prices)
  app.get("/api/stocks/snapshot", async (req, res) => {
    if (!TWELVEDATA_API_KEY) {
      return res.status(500).json({ error: "TWELVEDATA_API_KEY is not set" });
    }
    const { tickers } = req.query;
    const cacheKey = `snapshot_${tickers}`;
    const cached = getFromCache(cacheKey);
    if (cached) return res.json({ tickers: cached });

    try {
      const url = `https://api.twelvedata.com/quote?symbol=${tickers}&apikey=${TWELVEDATA_API_KEY}`;
      const response = await fetch(url);
      const data = (await response.json()) as any;

      if (data.status === "error") {
        console.error("Twelve Data API Error:", data.message);
        return res.status(400).json(data);
      }

      let tickersArray = [];
      
      const symbols = (tickers as string).split(",");
      const uniqueSymbols = Array.from(new Set(symbols));
      
      if (uniqueSymbols.length > 1) {
        tickersArray = uniqueSymbols.map(s => {
          const t = data[s];
          if (!t || t.status === "error") return null;
          return {
            ticker: t.symbol,
            todaysChange: parseFloat(t.change || 0),
            todaysChangePerc: parseFloat(t.percent_change || 0),
            lastTrade: { p: parseFloat(t.close || t.previous_close || 0) },
            day: { v: parseInt(t.volume || 0) }
          };
        }).filter(Boolean);
      } else {
        const t = data;
        if (t.symbol) {
          tickersArray = [{
            ticker: t.symbol,
            todaysChange: parseFloat(t.change || 0),
            todaysChangePerc: parseFloat(t.percent_change || 0),
            lastTrade: { p: parseFloat(t.close || t.previous_close || 0) },
            day: { v: parseInt(t.volume || 0) }
          }];
        }
      }

      setToCache(cacheKey, tickersArray);
      res.json({ tickers: tickersArray });
    } catch (error) {
      console.error("Snapshot error:", error);
      res.status(500).json({ error: "Failed to fetch snapshot" });
    }
  });

  // Search Tickers
  app.get("/api/stocks/search", async (req, res) => {
    if (!TWELVEDATA_API_KEY) {
      return res.status(500).json({ error: "TWELVEDATA_API_KEY is not set" });
    }
    const { query } = req.query;
    try {
      const url = `https://api.twelvedata.com/symbol_search?symbol=${query}&apikey=${TWELVEDATA_API_KEY}`;
      const response = await fetch(url);
      const data = (await response.json()) as any;
      
      // Map to Polygon-like structure and deduplicate by ticker
      const seenTickers = new Set();
      const results = [];
      
      for (const item of (data.data || [])) {
        if (!seenTickers.has(item.symbol)) {
          seenTickers.add(item.symbol);
          results.push({
            ticker: item.symbol,
            name: item.instrument_name
          });
        }
      }

      res.json({ results });
    } catch (error) {
      res.status(500).json({ error: "Failed to search tickers" });
    }
  });

  // --- Vite Middleware ---
  if (process.env.NODE_ENV !== "production") {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: "spa",
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.join(process.cwd(), "dist");
    app.use(express.static(distPath));
    app.get("*", (req, res) => {
      res.sendFile(path.join(distPath, "index.html"));
    });
  }

  app.listen(PORT, "0.0.0.0", () => {
    console.log(`Server running on http://localhost:${PORT}`);
  });
}

startServer();
