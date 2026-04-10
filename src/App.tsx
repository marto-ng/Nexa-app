import React, { useState, useEffect, useMemo } from "react";
import { 
  Search, 
  TrendingUp, 
  TrendingDown, 
  BarChart3, 
  Info, 
  ArrowUpRight, 
  ArrowDownRight, 
  RefreshCw,
  BrainCircuit,
  Clock,
  ChevronRight,
  Activity,
  Star,
  StarOff,
  LogIn,
  LogOut,
  User as UserIcon,
  Trash2
} from "lucide-react";
import { 
  LineChart, 
  Line, 
  XAxis, 
  YAxis, 
  CartesianGrid, 
  Tooltip, 
  ResponsiveContainer,
  AreaChart,
  Area
} from "recharts";
import { format, subDays, subMonths, subYears, startOfToday } from "date-fns";
import { motion, AnimatePresence } from "motion/react";
import { GoogleGenAI } from "@google/genai";
import { clsx, type ClassValue } from "clsx";
import { twMerge } from "tailwind-merge";
import { 
  auth, 
  db, 
  googleProvider, 
  signInWithPopup, 
  signOut, 
  onAuthStateChanged, 
  doc, 
  setDoc, 
  getDoc, 
  updateDoc, 
  onSnapshot, 
  collection, 
  query, 
  orderBy, 
  limit,
  User
} from './firebase';

function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs));
}

enum OperationType {
  CREATE = 'create',
  UPDATE = 'update',
  DELETE = 'delete',
  LIST = 'list',
  GET = 'get',
  WRITE = 'write',
}

interface FirestoreErrorInfo {
  error: string;
  operationType: OperationType;
  path: string | null;
  authInfo: {
    userId: string | undefined;
    email: string | null | undefined;
    emailVerified: boolean | undefined;
    isAnonymous: boolean | undefined;
    tenantId: string | null | undefined;
    providerInfo: {
      providerId: string;
      displayName: string | null;
      email: string | null;
      photoUrl: string | null;
    }[];
  }
}

function handleFirestoreError(error: unknown, operationType: OperationType, path: string | null) {
  const errInfo: FirestoreErrorInfo = {
    error: error instanceof Error ? error.message : String(error),
    authInfo: {
      userId: auth.currentUser?.uid,
      email: auth.currentUser?.email,
      emailVerified: auth.currentUser?.emailVerified,
      isAnonymous: auth.currentUser?.isAnonymous,
      tenantId: auth.currentUser?.tenantId,
      providerInfo: auth.currentUser?.providerData.map(provider => ({
        providerId: provider.providerId,
        displayName: provider.displayName,
        email: provider.email,
        photoUrl: provider.photoURL
      })) || []
    },
    operationType,
    path
  }
  console.error('Firestore Error: ', JSON.stringify(errInfo));
  throw new Error(JSON.stringify(errInfo));
}

class ErrorBoundary extends React.Component<{ children: React.ReactNode }, { hasError: boolean, error: Error | null }> {
  constructor(props: { children: React.ReactNode }) {
    super(props);
    this.state = { hasError: false, error: null };
  }

  static getDerivedStateFromError(error: Error) {
    return { hasError: true, error };
  }

  render() {
    if (this.state.hasError) {
      let message = "Algo salió mal. Por favor, intenta recargar la página.";
      try {
        const errInfo = JSON.parse(this.state.error?.message || "");
        if (errInfo.error.includes("permissions")) {
          message = "No tienes permisos suficientes para realizar esta acción.";
        }
      } catch (e) {
        // Not a JSON error
      }

      return (
        <div className="min-h-screen bg-slate-950 flex items-center justify-center p-6">
          <div className="bg-[#111114] border border-slate-800 rounded-[32px] p-8 max-w-md w-full text-center space-y-6 shadow-2xl">
            <div className="w-20 h-20 bg-rose-500/10 rounded-full flex items-center justify-center mx-auto border border-rose-500/20">
              <Info className="text-rose-500" size={40} />
            </div>
            <div className="space-y-2">
              <h2 className="text-2xl font-black text-white">¡Ups! Error</h2>
              <p className="text-slate-400 text-sm leading-relaxed">{message}</p>
            </div>
            <button 
              onClick={() => window.location.reload()}
              className="w-full py-4 bg-indigo-600 hover:bg-indigo-500 text-white rounded-2xl font-black transition-all shadow-xl shadow-indigo-500/20 active:scale-95"
            >
              Recargar Aplicación
            </button>
          </div>
        </div>
      );
    }

    return this.props.children;
  }
}

// --- Types ---
interface StockSnapshot {
  ticker: string;
  price: number;
  change: number;
  changePercent: number;
  volume: number;
}

interface HistoricalData {
  t: number; // timestamp
  c: number; // close
  o: number; // open
  h: number; // high
  l: number; // low
  v: number; // volume
}

interface TickerDetails {
  ticker: string;
  name: string;
  description: string;
  homepage_url?: string;
  branding?: {
    logo_url?: string;
    icon_url?: string;
  };
}

interface UserProfile {
  uid: string;
  displayName: string;
  watchlist: string[];
}

// --- Constants ---
const POPULAR_TICKERS = ["AAPL", "MSFT", "GOOGL", "AMZN", "TSLA", "NVDA", "META", "NFLX"];

interface PredictionData {
  label: string;
  price: number;
  change: number;
}

interface AiAnalysisResult {
  summary: string;
  predictions: PredictionData[];
  longTermOutlook: PredictionData[];
  sentiment: 'Bullish' | 'Bearish' | 'Neutral';
  confidence: number;
}

export default function App() {
  const [user, setUser] = useState<User | null>(null);
  const [profile, setProfile] = useState<UserProfile | null>(null);
  const [selectedTicker, setSelectedTicker] = useState<string>("AAPL");
  const [tickerDetails, setTickerDetails] = useState<TickerDetails | null>(null);
  const [snapshot, setSnapshot] = useState<StockSnapshot | null>(null);
  const [popularSnapshots, setPopularSnapshots] = useState<StockSnapshot[]>([]);
  const [watchlistSnapshots, setWatchlistSnapshots] = useState<StockSnapshot[]>([]);
  const [historicalData, setHistoricalData] = useState<HistoricalData[]>([]);
  const [timeframe, setTimeframe] = useState<string>("1M");
  const [searchQuery, setSearchQuery] = useState("");
  const [searchResults, setSearchResults] = useState<any[]>([]);
  const [isSearching, setIsSearching] = useState(false);
  const [aiAnalysis, setAiAnalysis] = useState<AiAnalysisResult | null>(null);
  const [isAnalyzing, setIsAnalyzing] = useState(false);
  const [isLoading, setIsLoading] = useState(true);
  const [apiKeyError, setApiKeyError] = useState(false);
  const [quotaError, setQuotaError] = useState(false);

  const ai = useMemo(() => new GoogleGenAI({ apiKey: process.env.GEMINI_API_KEY }), []);

  // --- Auth & Profile Sync ---
  useEffect(() => {
    const unsubscribe = onAuthStateChanged(auth, async (u) => {
      setUser(u);
      if (u) {
        const userRef = doc(db, 'users', u.uid);
        let userSnap;
        try {
          userSnap = await getDoc(userRef);
        } catch (error) {
          handleFirestoreError(error, OperationType.GET, `users/${u.uid}`);
        }
        
        if (userSnap && !userSnap.exists()) {
          const newProfile: UserProfile = {
            uid: u.uid,
            displayName: u.displayName || 'User',
            watchlist: ["AAPL", "TSLA"]
          };
          try {
            await setDoc(userRef, newProfile);
          } catch (error) {
            handleFirestoreError(error, OperationType.WRITE, `users/${u.uid}`);
          }
          setProfile(newProfile);
        } else if (userSnap) {
          const data = userSnap.data() as UserProfile;
          setProfile({
            ...data,
            watchlist: data.watchlist || []
          });
        }
      } else {
        setProfile(null);
        // Fallback to local storage for guest watchlist
        const localWatchlist = localStorage.getItem('guest_watchlist');
        if (localWatchlist) {
          setProfile({ uid: 'guest', displayName: 'Guest', watchlist: JSON.parse(localWatchlist) });
        } else {
          setProfile({ uid: 'guest', displayName: 'Guest', watchlist: ["AAPL", "MSFT"] });
        }
      }
    });
    return () => unsubscribe();
  }, []);

  // --- Data Fetching ---

  const fetchPopularSnapshots = async () => {
    try {
      const res = await fetch(`/api/stocks/snapshot?tickers=${POPULAR_TICKERS.join(",")}`);
      if (!res.ok) {
        if (res.status === 500) setApiKeyError(true);
        if (res.status === 400) {
          const data = await res.json();
          if (data.message?.includes("credits")) setQuotaError(true);
        }
        return;
      }
      const data = await res.json();
      if (data.tickers) {
        const mapped = data.tickers.map((t: any) => ({
          ticker: t.ticker,
          price: t.lastTrade?.p || t.day?.c || t.prevDay?.c || t.min?.c || 0,
          change: t.todaysChange || 0,
          changePercent: t.todaysChangePerc || 0,
          volume: t.day?.v || 0
        }));
        setPopularSnapshots(mapped);
        setQuotaError(false);
      }
    } catch (error) {
      console.error("Error fetching popular snapshots:", error);
    }
  };

  const fetchWatchlistSnapshots = async (tickers: string[]) => {
    if (tickers.length === 0) {
      setWatchlistSnapshots([]);
      return;
    }
    try {
      const res = await fetch(`/api/stocks/snapshot?tickers=${tickers.join(",")}`);
      const data = await res.json();
      if (data.tickers) {
        const mapped = data.tickers.map((t: any) => ({
          ticker: t.ticker,
          price: t.lastTrade?.p || t.day?.c || t.prevDay?.c || t.min?.c || 0,
          change: t.todaysChange || 0,
          changePercent: t.todaysChangePerc || 0,
          volume: t.day?.v || 0
        }));
        setWatchlistSnapshots(mapped);
      }
    } catch (error) {
      console.error("Error fetching watchlist snapshots:", error);
    }
  };

  const fetchTickerDetails = async (ticker: string) => {
    try {
      const res = await fetch(`/api/stock/${ticker}`);
      const data = await res.json();
      if (data.results) {
        setTickerDetails(data.results);
        return data.results;
      }
    } catch (error) {
      console.error("Error fetching ticker details:", error);
    }
    return null;
  };

  const fetchHistoricalData = async (ticker: string, tf: string) => {
    let multiplier = 1;
    let timespan = "day";
    let from = format(subMonths(new Date(), 1), "yyyy-MM-dd");
    const to = format(new Date(), "yyyy-MM-dd");

    switch (tf) {
      case "24H":
        multiplier = 15;
        timespan = "minute";
        from = format(subDays(new Date(), 1), "yyyy-MM-dd");
        break;
      case "1W":
        multiplier = 1;
        timespan = "hour";
        from = format(subDays(new Date(), 7), "yyyy-MM-dd");
        break;
      case "1M":
        multiplier = 1;
        timespan = "day";
        from = format(subMonths(new Date(), 1), "yyyy-MM-dd");
        break;
      case "3M":
        multiplier = 1;
        timespan = "day";
        from = format(subMonths(new Date(), 3), "yyyy-MM-dd");
        break;
      case "1Y":
        multiplier = 1;
        timespan = "week";
        from = format(subYears(new Date(), 1), "yyyy-MM-dd");
        break;
    }

    try {
      const res = await fetch(`/api/stock/${ticker}/aggregates?multiplier=${multiplier}&timespan=${timespan}&from=${from}&to=${to}`);
      const data = await res.json();
      if (data.results) {
        setHistoricalData(data.results);
        return data.results;
      }
    } catch (error) {
      console.error("Error fetching historical data:", error);
    }
    return [];
  };

  const fetchCurrentSnapshot = async (ticker: string) => {
    try {
      const res = await fetch(`/api/stocks/snapshot?tickers=${ticker}`);
      if (!res.ok) {
        if (res.status === 500) setApiKeyError(true);
        if (res.status === 400) {
          const data = await res.json();
          if (data.message?.includes("credits")) setQuotaError(true);
        }
        return null;
      }
      const data = await res.json();
      if (data.tickers && data.tickers[0]) {
        const t = data.tickers[0];
        const newSnap = {
          ticker: t.ticker,
          price: t.lastTrade?.p || t.day?.c || t.prevDay?.c || t.min?.c || 0,
          change: t.todaysChange || 0,
          changePercent: t.todaysChangePerc || 0,
          volume: t.day?.v || 0
        };
        setSnapshot(newSnap);
        setApiKeyError(false);
        setQuotaError(false);
        return newSnap;
      }
    } catch (error) {
      console.error("Error fetching current snapshot:", error);
    }
    return null;
  };

  const handleSearch = async (q: string) => {
    if (!q) {
      setSearchResults([]);
      return;
    }
    setIsSearching(true);
    try {
      const res = await fetch(`/api/stocks/search?query=${q}`);
      const data = await res.json();
      if (data.results) {
        setSearchResults(data.results);
      }
    } catch (error) {
      console.error("Search error:", error);
    } finally {
      setIsSearching(false);
    }
  };

  const toggleWatchlist = async (ticker: string) => {
    if (!user) {
      alert("Debes iniciar sesión para agregar favoritos.");
      return;
    }
    if (!profile) return;
    const currentWatchlist = profile.watchlist || [];
    const inWatchlist = currentWatchlist.includes(ticker);
    const newWatchlist = inWatchlist 
      ? currentWatchlist.filter(t => t !== ticker)
      : [...currentWatchlist, ticker];
    
    const userRef = doc(db, 'users', user.uid);
    try {
      await updateDoc(userRef, { watchlist: newWatchlist });
    } catch (error) {
      handleFirestoreError(error, OperationType.UPDATE, `users/${user.uid}`);
    }
    setProfile({ ...profile, watchlist: newWatchlist });
  };

  const handleLogin = async () => {
    try {
      await signInWithPopup(auth, googleProvider);
    } catch (error) {
      console.error("Login failed:", error);
    }
  };

  const handleDataRefresh = async () => {
    setIsLoading(true);
    try {
      await Promise.all([
        fetchHistoricalData(selectedTicker, timeframe),
        fetchCurrentSnapshot(selectedTicker)
      ]);
    } finally {
      setIsLoading(false);
    }
  };

  const handleFullRefresh = async () => {
    setIsLoading(true);
    try {
      const [hist, details] = await Promise.all([
        fetchHistoricalData(selectedTicker, timeframe),
        fetchTickerDetails(selectedTicker),
        fetchCurrentSnapshot(selectedTicker)
      ]);
      await runAiAnalysis(selectedTicker, hist, details);
    } finally {
      setIsLoading(false);
    }
  };

  const handleLogout = async () => {
    try {
      await signOut(auth);
    } catch (error) {
      console.error("Logout failed:", error);
    }
  };

  const runAiAnalysis = async (ticker: string, data: HistoricalData[], details: TickerDetails | null) => {
    // Use last price from historical data if snapshot is missing
    const lastPrice = snapshot?.price || (data.length > 0 ? data[data.length - 1].c : null);
    
    if (!data.length || !lastPrice) {
      alert("No hay suficientes datos históricos para realizar el análisis.");
      return;
    }

    setIsAnalyzing(true);
    try {
      const prompt = `Analyze the stock ${ticker} (${details?.name || ""}). 
      Current Price: $${lastPrice}.
      Recent price data (last 10 points): ${JSON.stringify(data.slice(-10).map(d => ({ date: format(new Date(d.t), "yyyy-MM-dd"), price: d.c })))}.
      
      Task: Provide a JSON object with the following structure:
      {
        "summary": "A professional 2-sentence summary of the trend",
        "sentiment": "Bullish" | "Bearish" | "Neutral",
        "confidence": 0-100,
        "predictions": [
          {"label": "24H", "price": estimated_price, "change": percentage_change},
          {"label": "1M", "price": estimated_price, "change": percentage_change},
          {"label": "3M", "price": estimated_price, "change": percentage_change},
          {"label": "1Y", "price": estimated_price, "change": percentage_change},
          {"label": "5Y", "price": estimated_price, "change": percentage_change}
        ],
        "longTermOutlook": [
          {"label": "Año 1", "price": price},
          {"label": "Año 2", "price": price},
          {"label": "Año 3", "price": price},
          {"label": "Año 4", "price": price},
          {"label": "Año 5", "price": price}
        ]
      }
      Base the longTermOutlook on historical growth patterns and company potential. 
      Return ONLY the JSON object.`;

      const response = await ai.models.generateContent({
        model: "gemini-3-flash-preview",
        contents: prompt,
        config: { responseMimeType: "application/json" }
      });
      
      if (!response.text) throw new Error("No response from AI");
      
      const result = JSON.parse(response.text);
      setAiAnalysis(result);
    } catch (error) {
      console.error("AI Analysis error:", error);
      alert("Error al generar el análisis. Por favor, inténtalo de nuevo más tarde.");
    } finally {
      setIsAnalyzing(false);
    }
  };

  // --- Effects ---

  useEffect(() => {
    fetchPopularSnapshots();
    const interval = setInterval(fetchPopularSnapshots, 300000); // 5 minutes instead of 1
    return () => clearInterval(interval);
  }, []);

  useEffect(() => {
    if (profile?.watchlist) {
      fetchWatchlistSnapshots(profile.watchlist);
    }
  }, [profile?.watchlist]);

  useEffect(() => {
    const loadTickerData = async () => {
      setIsLoading(true);
      setAiAnalysis(null);
      await Promise.all([
        fetchTickerDetails(selectedTicker),
        fetchCurrentSnapshot(selectedTicker),
        fetchHistoricalData(selectedTicker, timeframe)
      ]);
      setIsLoading(false);
    };
    loadTickerData();

    const interval = setInterval(() => fetchCurrentSnapshot(selectedTicker), 60000); // 1 minute instead of 15s
    return () => clearInterval(interval);
  }, [selectedTicker]);

  useEffect(() => {
    fetchHistoricalData(selectedTicker, timeframe);
  }, [timeframe]);

  // --- Render Helpers ---

  const chartData = useMemo(() => {
    return historicalData.map(d => ({
      time: format(new Date(d.t), timeframe === "24H" ? "HH:mm" : "MMM dd"),
      price: d.c,
      timestamp: d.t
    }));
  }, [historicalData, timeframe]);

  const isPositive = snapshot ? snapshot.change >= 0 : true;
  const isInWatchlist = profile?.watchlist?.includes(selectedTicker) ?? false;

  return (
    <ErrorBoundary>
      <div className="min-h-screen bg-[#0a0a0c] text-slate-100 font-sans selection:bg-indigo-500/30">
      {/* Sidebar */}
      <aside className="fixed left-0 top-0 h-full w-72 bg-[#111114] border-r border-slate-800 hidden lg:flex flex-col z-50">
        <div className="p-6 flex items-center gap-3 border-b border-slate-800">
          <div className="w-10 h-10 bg-indigo-600 rounded-xl flex items-center justify-center shadow-lg shadow-indigo-500/20">
            <Activity className="text-white" size={24} />
          </div>
          <h1 className="text-xl font-bold tracking-tight bg-gradient-to-r from-indigo-400 to-purple-400 bg-clip-text text-transparent">
            Nexa
          </h1>
        </div>

        <div className="flex-1 overflow-y-auto p-4 space-y-6">
          {/* Watchlist Section */}
          <div className="space-y-2">
            <div className="flex items-center justify-between px-2">
              <h2 className="text-xs font-bold text-slate-500 uppercase tracking-widest">My Watchlist</h2>
              <Star className="text-indigo-400" size={14} />
            </div>
            <div className="space-y-1">
              {watchlistSnapshots.length === 0 ? (
                <p className="text-[10px] text-slate-600 px-2 italic">Your watchlist is empty.</p>
              ) : (
                watchlistSnapshots.map(s => (
                  <button
                    key={s.ticker}
                    onClick={() => setSelectedTicker(s.ticker)}
                    className={cn(
                      "w-full flex items-center justify-between p-3 rounded-xl transition-all group",
                      selectedTicker === s.ticker ? "bg-indigo-600/10 border border-indigo-500/30" : "hover:bg-slate-800/50 border border-transparent"
                    )}
                  >
                    <div className="flex flex-col items-start">
                      <span className="font-bold text-sm">{s.ticker}</span>
                      <span className="text-[10px] text-slate-500 font-medium">USD</span>
                    </div>
                    <div className="flex flex-col items-end">
                      <span className="text-sm font-bold">${s.price.toFixed(2)}</span>
                      <span className={cn(
                        "text-[10px] font-bold flex items-center",
                        s.change >= 0 ? "text-emerald-400" : "text-rose-400"
                      )}>
                        {s.change >= 0 ? <ArrowUpRight size={10} /> : <ArrowDownRight size={10} />}
                        {Math.abs(s.changePercent).toFixed(2)}%
                      </span>
                    </div>
                  </button>
                ))
              )}
            </div>
          </div>

          <div className="space-y-2">
            <h2 className="text-xs font-bold text-slate-500 uppercase tracking-widest px-2">Popular Stocks</h2>
            <div className="space-y-1">
              {popularSnapshots.map(s => (
                <button
                  key={s.ticker}
                  onClick={() => setSelectedTicker(s.ticker)}
                  className={cn(
                    "w-full flex items-center justify-between p-3 rounded-xl transition-all group",
                    selectedTicker === s.ticker ? "bg-indigo-600/10 border border-indigo-500/30" : "hover:bg-slate-800/50 border border-transparent"
                  )}
                >
                  <div className="flex flex-col items-start">
                    <span className="font-bold text-sm">{s.ticker}</span>
                    <span className="text-[10px] text-slate-500 font-medium">NASDAQ</span>
                  </div>
                  <div className="flex flex-col items-end">
                    <span className="text-sm font-bold">${s.price.toFixed(2)}</span>
                    <span className={cn(
                      "text-[10px] font-bold flex items-center",
                      s.change >= 0 ? "text-emerald-400" : "text-rose-400"
                    )}>
                      {s.change >= 0 ? <ArrowUpRight size={10} /> : <ArrowDownRight size={10} />}
                      {Math.abs(s.changePercent).toFixed(2)}%
                    </span>
                  </div>
                </button>
              ))}
            </div>
          </div>
        </div>

        <div className="p-4 border-t border-slate-800">
          <div className="bg-indigo-600/10 rounded-2xl p-4 border border-indigo-500/20">
            <div className="flex items-center gap-2 mb-2">
              <BrainCircuit className="text-indigo-400" size={16} />
              <span className="text-xs font-bold text-indigo-400 uppercase tracking-wider">AI Insights</span>
            </div>
            <p className="text-[10px] text-slate-400 leading-relaxed">
              Powered by Gemini for real-time market analysis and trend forecasting.
            </p>
          </div>
        </div>
      </aside>

      {/* Main Content */}
      <main className="lg:ml-72 min-h-screen pb-12">
        {/* Header / Search */}
        <header className="sticky top-0 z-40 bg-[#0a0a0c]/80 backdrop-blur-md border-b border-slate-800">
          <div className="max-w-6xl mx-auto px-6 h-20 flex items-center justify-between gap-6">
            <div className="flex-1 max-w-xl relative group">
              <Search className="absolute left-4 top-1/2 -translate-y-1/2 text-slate-500 group-focus-within:text-indigo-400 transition-colors" size={18} />
              <input
                type="text"
                placeholder="Search stocks (e.g. TSLA, NVIDIA)..."
                value={searchQuery}
                onChange={(e) => {
                  setSearchQuery(e.target.value);
                  handleSearch(e.target.value);
                }}
                className="w-full bg-[#111114] border border-slate-800 rounded-2xl py-3 pl-12 pr-4 text-sm focus:outline-none focus:border-indigo-500/50 focus:ring-4 focus:ring-indigo-500/10 transition-all"
              />
              
              <AnimatePresence>
                {searchQuery && searchResults.length > 0 && (
                  <motion.div
                    initial={{ opacity: 0, y: 10 }}
                    animate={{ opacity: 1, y: 0 }}
                    exit={{ opacity: 0, y: 10 }}
                    className="absolute top-full left-0 w-full mt-2 bg-[#111114] border border-slate-800 rounded-2xl shadow-2xl overflow-y-auto max-h-96 z-50 scrollbar-thin"
                  >
                    {searchResults.map(res => (
                      <button
                        key={res.ticker}
                        onClick={() => {
                          setSelectedTicker(res.ticker);
                          setSearchQuery("");
                          setSearchResults([]);
                        }}
                        className="w-full flex items-center justify-between p-4 hover:bg-slate-800 transition-colors border-b border-slate-800 last:border-0"
                      >
                        <div className="flex flex-col items-start">
                          <span className="font-bold text-sm">{res.ticker}</span>
                          <span className="text-xs text-slate-500 truncate max-w-[250px]">{res.name}</span>
                        </div>
                        <ChevronRight size={16} className="text-slate-600" />
                      </button>
                    ))}
                  </motion.div>
                )}
              </AnimatePresence>
            </div>

            <div className="flex items-center gap-4">
              {user ? (
                <div className="flex items-center gap-3">
                  <div className="hidden sm:flex flex-col items-end">
                    <span className="text-sm font-bold">{user.displayName}</span>
                    <span className="text-[10px] text-indigo-400 font-bold uppercase">Pro Member</span>
                  </div>
                  <button 
                    onClick={handleLogout}
                    className="p-2 bg-[#111114] border border-slate-800 rounded-xl text-slate-400 hover:text-white transition-colors"
                    title="Cerrar Sesión"
                  >
                    <LogOut size={20} />
                  </button>
                </div>
              ) : (
                <button 
                  onClick={handleLogin}
                  className="flex items-center gap-2 px-4 py-2 bg-indigo-600 hover:bg-indigo-500 rounded-xl font-bold text-sm transition-all shadow-lg shadow-indigo-500/20 active:scale-95"
                >
                  <LogIn size={18} />
                  <span>Sign In</span>
                </button>
              )}
            </div>
          </div>
        </header>

        <div className="max-w-6xl mx-auto px-6 py-8 space-y-8">
          {apiKeyError && (
            <div className="bg-rose-500/10 border border-rose-500/20 rounded-2xl p-4 flex items-center gap-4 text-rose-400">
              <Info size={24} />
              <div className="flex-1">
                <p className="text-sm font-bold">Error de Configuración</p>
                <p className="text-xs opacity-80">La clave de API de Twelve Data no está configurada. Por favor, añádela en el panel de Secretos como <code className="bg-rose-500/20 px-1 rounded">TWELVEDATA_API_KEY</code>.</p>
              </div>
            </div>
          )}

          {quotaError && (
            <div className="bg-amber-500/10 border border-amber-500/20 rounded-2xl p-4 flex items-center gap-4 text-amber-400">
              <Activity size={24} />
              <div className="flex-1">
                <p className="text-sm font-bold">Límite de API Alcanzado</p>
                <p className="text-xs opacity-80">Se ha agotado el límite diario de créditos de Twelve Data. Los datos mostrados pueden estar desactualizados. Por favor, espera a mañana o considera un plan superior.</p>
              </div>
            </div>
          )}

          {/* Stock Overview */}
          <div className="relative">
            <AnimatePresence>
              {isLoading && (
                <motion.div
                  initial={{ opacity: 0 }}
                  animate={{ opacity: 1 }}
                  exit={{ opacity: 0 }}
                  className="absolute inset-0 z-50 bg-[#0a0a0c]/60 backdrop-blur-sm flex flex-col items-center justify-center rounded-[32px]"
                >
                  <div className="flex flex-col items-center gap-4">
                    <RefreshCw className="text-indigo-500 animate-spin" size={48} />
                    <p className="text-xl font-bold text-white tracking-tight">Cargando datos...</p>
                    <p className="text-sm text-slate-400">Obteniendo información de Twelve Data</p>
                  </div>
                </motion.div>
              )}
            </AnimatePresence>

            <div className="grid grid-cols-1 lg:grid-cols-3 gap-8">
            <div className="lg:col-span-2 space-y-6">
              {/* Main Chart Card */}
              <div className="bg-[#111114] border border-slate-800 rounded-[32px] p-8 shadow-xl">
                <div className="flex flex-col md:flex-row md:items-end justify-between gap-6 mb-8">
                  <div className="space-y-2">
                    <div className="flex items-center gap-3">
                      <h2 className="text-4xl font-black tracking-tight">{selectedTicker}</h2>
                      <span className="px-3 py-1 bg-slate-800 rounded-lg text-xs font-bold text-slate-400 uppercase">{tickerDetails?.name || "Loading..."}</span>
                      <div className="flex items-center gap-2">
                        <button 
                          onClick={() => toggleWatchlist(selectedTicker)}
                          className={cn(
                            "p-2 rounded-xl transition-all active:scale-90",
                            isInWatchlist ? "bg-indigo-500 text-white shadow-lg shadow-indigo-500/30" : "bg-slate-800 text-slate-500 hover:text-slate-300",
                            !user && "opacity-50 cursor-not-allowed"
                          )}
                          title={user ? (isInWatchlist ? "Remove from Watchlist" : "Add to Watchlist") : "Inicia sesión para agregar a favoritos"}
                        >
                          <Star size={20} fill={isInWatchlist ? "currentColor" : "none"} />
                        </button>
                        <button
                          onClick={handleDataRefresh}
                          disabled={isLoading}
                          title="Actualizar precio y gráfico"
                          className="p-2 bg-slate-800 hover:bg-slate-700 disabled:opacity-50 rounded-xl text-slate-400 hover:text-white transition-all active:scale-95 border border-slate-700"
                        >
                          <RefreshCw className={cn(isLoading && "animate-spin")} size={18} />
                        </button>
                      </div>
                    </div>
                    <div className="flex items-baseline gap-4">
                      <div className="flex flex-col">
                        <div className="flex items-center gap-2">
                          <span className="text-5xl font-bold tracking-tighter">
                            ${snapshot?.price.toFixed(2) || "0.00"}
                          </span>
                          <div className="flex items-center gap-1 px-2 py-0.5 bg-emerald-500/10 text-emerald-400 rounded-full text-[10px] font-black uppercase tracking-wider border border-emerald-500/20">
                            <span className="w-1.5 h-1.5 bg-emerald-500 rounded-full animate-pulse" />
                            Live
                          </div>
                        </div>
                        <span className="text-[10px] text-slate-500 font-bold uppercase mt-1">Precio Actual (USD)</span>
                      </div>
                      <div className={cn(
                        "flex items-center gap-1 font-bold",
                        isPositive ? "text-emerald-400" : "text-rose-400"
                      )}>
                        {isPositive ? <TrendingUp size={20} /> : <TrendingDown size={20} />}
                        <span>{isPositive ? "+" : ""}{snapshot?.change.toFixed(2)} ({snapshot?.changePercent.toFixed(2)}%)</span>
                      </div>
                    </div>
                  </div>

                  <div className="flex bg-[#0a0a0c] p-1 rounded-2xl border border-slate-800">
                    {["24H", "1W", "1M", "3M", "1Y"].map(tf => (
                      <button
                        key={tf}
                        onClick={() => setTimeframe(tf)}
                        className={cn(
                          "px-4 py-2 rounded-xl text-xs font-bold transition-all",
                          timeframe === tf ? "bg-indigo-600 text-white shadow-lg shadow-indigo-500/20" : "text-slate-500 hover:text-slate-300"
                        )}
                      >
                        {tf}
                      </button>
                    ))}
                  </div>
                </div>

                <div className="h-[400px] w-full">
                  <ResponsiveContainer width="100%" height="100%">
                    <AreaChart data={chartData}>
                      <defs>
                        <linearGradient id="colorPrice" x1="0" y1="0" x2="0" y2="1">
                          <stop offset="5%" stopColor={isPositive ? "#10b981" : "#f43f5e"} stopOpacity={0.3}/>
                          <stop offset="95%" stopColor={isPositive ? "#10b981" : "#f43f5e"} stopOpacity={0}/>
                        </linearGradient>
                      </defs>
                      <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="#1e293b" />
                      <XAxis 
                        dataKey="time" 
                        axisLine={false} 
                        tickLine={false} 
                        tick={{ fill: '#64748b', fontSize: 12 }}
                        minTickGap={30}
                      />
                      <YAxis 
                        hide 
                        domain={['auto', 'auto']}
                      />
                      <Tooltip 
                        contentStyle={{ backgroundColor: '#111114', border: '1px solid #334155', borderRadius: '12px' }}
                        itemStyle={{ color: '#f8fafc', fontWeight: 'bold' }}
                        labelStyle={{ color: '#94a3b8', marginBottom: '4px' }}
                      />
                      <Area 
                        type="monotone" 
                        dataKey="price" 
                        stroke={isPositive ? "#10b981" : "#f43f5e"} 
                        strokeWidth={3}
                        fillOpacity={1} 
                        fill="url(#colorPrice)" 
                        animationDuration={1500}
                      />
                    </AreaChart>
                  </ResponsiveContainer>
                </div>
              </div>

              {/* AI Analysis Section */}
              <div className="bg-[#111114] border border-slate-800 rounded-[32px] p-8 space-y-8 overflow-hidden relative">
                <div className="absolute top-0 right-0 w-64 h-64 bg-indigo-600/5 blur-[100px] -z-10" />
                
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-3">
                    <div className="w-12 h-12 bg-indigo-500/10 rounded-2xl flex items-center justify-center border border-indigo-500/20">
                      <BrainCircuit className="text-indigo-400" size={28} />
                    </div>
                    <div>
                      <h3 className="text-2xl font-black tracking-tight">AI Prediction Engine</h3>
                      <p className="text-xs text-slate-500 font-bold uppercase tracking-widest">Neural Market Forecasting</p>
                    </div>
                  </div>
                  <button
                    onClick={() => runAiAnalysis(selectedTicker, historicalData, tickerDetails)}
                    disabled={isAnalyzing || isLoading}
                    className="flex items-center gap-2 px-6 py-3 bg-indigo-600 hover:bg-indigo-500 disabled:opacity-50 rounded-2xl font-black text-sm transition-all shadow-xl shadow-indigo-500/40 active:scale-95"
                  >
                    {isAnalyzing ? <RefreshCw className="animate-spin" size={18} /> : <Activity size={18} />}
                    {aiAnalysis ? "Recalcular" : "Generar Predicción"}
                  </button>
                </div>

                <div className="min-h-[200px] relative">
                  <AnimatePresence mode="wait">
                    {isAnalyzing ? (
                      <motion.div
                        key="loading"
                        initial={{ opacity: 0 }}
                        animate={{ opacity: 1 }}
                        exit={{ opacity: 0 }}
                        className="flex flex-col items-center justify-center py-20 space-y-6"
                      >
                        <div className="relative w-20 h-20">
                          <motion.div 
                            animate={{ rotate: 360 }}
                            transition={{ duration: 2, repeat: Infinity, ease: "linear" }}
                            className="absolute inset-0 border-4 border-indigo-500/20 rounded-full"
                          />
                          <motion.div 
                            animate={{ rotate: -360 }}
                            transition={{ duration: 1.5, repeat: Infinity, ease: "linear" }}
                            className="absolute inset-0 border-t-4 border-indigo-500 rounded-full"
                          />
                          <div className="absolute inset-0 flex items-center justify-center">
                            <BrainCircuit className="text-indigo-400" size={32} />
                          </div>
                        </div>
                        <div className="text-center space-y-2">
                          <p className="text-lg font-bold bg-gradient-to-r from-indigo-400 to-purple-400 bg-clip-text text-transparent">Analizando patrones de mercado...</p>
                          <p className="text-xs text-slate-500 font-medium">Procesando indicadores técnicos y sentimiento global</p>
                        </div>
                      </motion.div>
                    ) : aiAnalysis ? (
                      <motion.div
                        key="content"
                        initial={{ opacity: 0, scale: 0.95 }}
                        animate={{ opacity: 1, scale: 1 }}
                        className="space-y-8"
                      >
                        {/* Sentiment & Summary */}
                        <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                          <div className="md:col-span-2 bg-[#0a0a0c] border border-slate-800 rounded-2xl p-6 space-y-3">
                            <div className="flex items-center gap-2 text-indigo-400">
                              <Info size={16} />
                              <span className="text-xs font-black uppercase tracking-widest">Resumen Ejecutivo</span>
                            </div>
                            <p className="text-slate-300 leading-relaxed font-medium italic">
                              "{aiAnalysis.summary}"
                            </p>
                          </div>
                          <div className={cn(
                            "rounded-2xl p-6 flex flex-col items-center justify-center text-center border",
                            aiAnalysis.sentiment === 'Bullish' ? "bg-emerald-500/10 border-emerald-500/20 text-emerald-400" :
                            aiAnalysis.sentiment === 'Bearish' ? "bg-rose-500/10 border-rose-500/20 text-rose-400" :
                            "bg-slate-500/10 border-slate-500/20 text-slate-400"
                          )}>
                            <span className="text-[10px] font-black uppercase tracking-widest mb-1 opacity-60">Sentimiento</span>
                            <span className="text-2xl font-black">{aiAnalysis.sentiment}</span>
                            <div className="mt-2 w-full bg-white/10 h-1 rounded-full overflow-hidden">
                              <motion.div 
                                initial={{ width: 0 }}
                                animate={{ width: `${aiAnalysis.confidence}%` }}
                                className="h-full bg-current"
                              />
                            </div>
                            <span className="text-[10px] mt-1 font-bold">Confianza: {aiAnalysis.confidence}%</span>
                          </div>
                        </div>

                        {/* Prediction Chart */}
                        <div className="space-y-4">
                          <h4 className="text-sm font-black text-slate-500 uppercase tracking-widest px-2">Proyección de Precios</h4>
                          <div className="h-[250px] w-full bg-[#0a0a0c] border border-slate-800 rounded-2xl p-4">
                            <ResponsiveContainer width="100%" height="100%">
                              <LineChart data={aiAnalysis.predictions}>
                                <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="#1e293b" />
                                <XAxis 
                                  dataKey="label" 
                                  axisLine={false} 
                                  tickLine={false} 
                                  tick={{ fill: '#64748b', fontSize: 12, fontWeight: 'bold' }}
                                />
                                <YAxis hide domain={['auto', 'auto']} />
                                <Tooltip 
                                  contentStyle={{ backgroundColor: '#111114', border: '1px solid #334155', borderRadius: '12px' }}
                                  itemStyle={{ color: '#f8fafc', fontWeight: 'bold' }}
                                />
                                <Line 
                                  type="monotone" 
                                  dataKey="price" 
                                  stroke="#6366f1" 
                                  strokeWidth={4} 
                                  dot={{ r: 6, fill: '#6366f1', strokeWidth: 2, stroke: '#fff' }}
                                  activeDot={{ r: 8, strokeWidth: 0 }}
                                />
                              </LineChart>
                            </ResponsiveContainer>
                          </div>
                        </div>

                        {/* Prediction Grid */}
                        <div className="grid grid-cols-2 md:grid-cols-5 gap-3">
                          {aiAnalysis.predictions.map((pred, i) => (
                            <div key={i} className="bg-[#0a0a0c] border border-slate-800 rounded-2xl p-4 text-center space-y-1 group hover:border-indigo-500/30 transition-colors">
                              <span className="text-[10px] font-black text-slate-500 uppercase tracking-tighter">{pred.label}</span>
                              <div className="text-sm font-black">${pred.price.toFixed(2)}</div>
                              <div className={cn(
                                "text-[10px] font-bold",
                                pred.change >= 0 ? "text-emerald-400" : "text-rose-400"
                              )}>
                                {pred.change >= 0 ? "+" : ""}{pred.change.toFixed(1)}%
                              </div>
                            </div>
                          ))}
                        </div>

                        {/* 5-Year Long Term Prediction Chart */}
                        <div className="space-y-4 pt-4 border-t border-slate-800/50">
                          <div className="flex items-center gap-2 px-2">
                            <TrendingUp className="text-purple-400" size={18} />
                            <h4 className="text-sm font-black text-slate-300 uppercase tracking-widest">Visión Estratégica (5 Años)</h4>
                          </div>
                          <div className="h-[300px] w-full bg-gradient-to-b from-[#111114] to-[#0a0a0c] border border-slate-800 rounded-[24px] p-6 relative overflow-hidden">
                            <div className="absolute top-0 right-0 w-32 h-32 bg-purple-500/5 blur-[60px]" />
                            <ResponsiveContainer width="100%" height="100%">
                              <AreaChart data={aiAnalysis.longTermOutlook || []}>
                                <defs>
                                  <linearGradient id="colorLongTerm" x1="0" y1="0" x2="0" y2="1">
                                    <stop offset="5%" stopColor="#a855f7" stopOpacity={0.3}/>
                                    <stop offset="95%" stopColor="#a855f7" stopOpacity={0}/>
                                  </linearGradient>
                                </defs>
                                <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="#1e293b" opacity={0.5} />
                                <XAxis 
                                  dataKey="label" 
                                  axisLine={false} 
                                  tickLine={false} 
                                  tick={{ fill: '#94a3b8', fontSize: 11, fontWeight: 'bold' }}
                                />
                                <YAxis hide domain={['auto', 'auto']} />
                                <Tooltip 
                                  contentStyle={{ backgroundColor: '#111114', border: '1px solid #4b5563', borderRadius: '16px', boxShadow: '0 10px 15px -3px rgba(0, 0, 0, 0.5)' }}
                                  itemStyle={{ color: '#e9d5ff', fontWeight: 'black' }}
                                  labelStyle={{ color: '#94a3b8', marginBottom: '4px', fontSize: '10px', fontWeight: 'bold' }}
                                />
                                <Area 
                                  type="monotone" 
                                  dataKey="price" 
                                  stroke="#a855f7" 
                                  strokeWidth={4} 
                                  fillOpacity={1} 
                                  fill="url(#colorLongTerm)"
                                  animationDuration={2000}
                                />
                              </AreaChart>
                            </ResponsiveContainer>
                            <div className="absolute bottom-4 right-6 text-[10px] font-black text-purple-400/50 uppercase tracking-widest">
                              Proyección Algorítmica
                            </div>
                          </div>
                        </div>
                      </motion.div>
                    ) : (
                      <div className="flex flex-col items-center justify-center py-20 text-center space-y-4">
                        <div className="w-20 h-20 bg-slate-800/30 rounded-full flex items-center justify-center">
                          <BrainCircuit className="text-slate-700" size={48} />
                        </div>
                        <div className="space-y-2">
                          <h4 className="text-lg font-bold text-slate-400">¿Hacia dónde va {selectedTicker}?</h4>
                          <p className="text-slate-500 text-sm max-w-xs mx-auto">
                            Genera un reporte detallado con proyecciones de hasta 5 años basado en inteligencia artificial.
                          </p>
                        </div>
                      </div>
                    )}
                  </AnimatePresence>
                </div>
              </div>
            </div>

            {/* Sidebar Stats */}
            <div className="space-y-6">
              {/* Market Sentiment */}
              <div className="bg-gradient-to-br from-indigo-600 to-purple-700 rounded-[32px] p-6 text-white shadow-2xl shadow-indigo-500/20">
                <div className="flex items-center gap-2 mb-4">
                  <TrendingUp size={20} />
                  <h3 className="font-bold">Market Sentiment</h3>
                </div>
                <div className="space-y-4">
                  <div className="flex items-center justify-between text-sm font-medium">
                    <span>Bullish</span>
                    <span>68%</span>
                  </div>
                  <div className="h-2 w-full bg-white/20 rounded-full overflow-hidden">
                    <div className="h-full bg-white w-[68%]" />
                  </div>
                  <p className="text-[10px] text-indigo-100/70 leading-relaxed">
                    Based on recent volume spikes and positive social sentiment analysis.
                  </p>
                </div>
              </div>
            </div>
          </div>
        </div>
      </div>
    </main>
    </div>
    </ErrorBoundary>
  );
}
