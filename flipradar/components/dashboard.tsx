"use client";

import { useEffect, useMemo, useState } from "react";
import { supabase } from "@/lib/supabase";
import {
  Activity, Bell, Boxes, ChartNoAxesCombined, ChevronDown, CircleHelp,
  Crosshair, Gamepad2, LayoutDashboard, Plus, Radar, Search, Settings2,
  SlidersHorizontal, Sparkles, Wallet, Zap, ArrowUpRight, Clock3, Menu,
  X, Play, Pause, Copy, Trash2, Pencil, ExternalLink, ShieldCheck, Send
} from "lucide-react";

type Listing = {
  id: string; title: string; price: number | null; source_code: string; url: string;
  condition: string | null; location: string | null; image_url: string | null;
  estimated_resale_price: number | null; estimated_net_profit: number | null;
  estimated_roi: number | null; opportunity_score: number | null; analysis_status: string;
  created_at: string;
};

type SearchItem = {
  id: string; name: string; query: string; category: string; maxPrice: number;
  minProfit: number; active: boolean; lastRun: string; count: number;
};

const initialSearches: SearchItem[] = [];

const nav = [
  { label: "Dashboard", icon: LayoutDashboard },
  { label: "Le mie ricerche", icon: Search },
  { label: "Tutte le occasioni", icon: Sparkles },
  { label: "Sniper Mode", icon: Crosshair },
  { label: "Analisi di mercato", icon: ChartNoAxesCombined },
  { label: "Calcolatore", icon: Wallet },
  { label: "Il mio magazzino", icon: Boxes },
  { label: "Notifiche", icon: Bell },
  { label: "Telegram", icon: Send },
  { label: "Impostazioni", icon: Settings2 }
];

function Stat({ label, value, detail, icon: Icon }: { label: string; value: string; detail: string; icon: React.ElementType }) {
  return <div className="stat-card">
    <div className="flex items-center justify-between"><span className="muted text-sm">{label}</span><span className="stat-icon"><Icon size={17}/></span></div>
    <div className="mt-4 text-2xl font-semibold tracking-tight">{value}</div>
    <div className="muted mt-1 text-xs">{detail}</div>
  </div>;
}

function parseCsv(input: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [], cell = "", quoted = false;
  const text = input.replace(/^\uFEFF/, "");
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (ch === '"') {
      if (quoted && text[i + 1] === '"') { cell += '"'; i++; }
      else quoted = !quoted;
    } else if (ch === "," && !quoted) { row.push(cell.trim()); cell = ""; }
    else if ((ch === "\n" || ch === "\r") && !quoted) {
      if (ch === "\r" && text[i + 1] === "\n") i++;
      row.push(cell.trim());
      if (row.some(value => value !== "")) rows.push(row);
      row = []; cell = "";
    } else cell += ch;
  }
  row.push(cell.trim());
  if (row.some(value => value !== "")) rows.push(row);
  return rows;
}

function parseEuroPrice(value: string): number {
  const normalized = value.trim().replace(/[€\s]/g, "").replace(/\.(?=\d{3}(?:\D|$))/g, "").replace(",", ".");
  return normalized ? Number(normalized) : Number.NaN;
}

export default function Dashboard() {
  const [activeNav, setActiveNav] = useState("Dashboard");
  const [searches, setSearches] = useState(initialSearches);
  const [listings, setListings] = useState<Listing[]>([]);
  const [enabledSources, setEnabledSources] = useState(0);
  const [dataLoading, setDataLoading] = useState(false);
  const [userEmail, setUserEmail] = useState("");
  const [userPassword, setUserPassword] = useState("");
  const [authMode, setAuthMode] = useState<"signin" | "signup">("signin");
  const [signedIn, setSignedIn] = useState(false);
  const [authLoading, setAuthLoading] = useState(false);
  const [dbReady, setDbReady] = useState(false);
  const [showNew, setShowNew] = useState(false);
  const [mobileMenu, setMobileMenu] = useState(false);
  const [name, setName] = useState("");
  const [query, setQuery] = useState("");
  const [maxPrice, setMaxPrice] = useState("100");
  const [minProfit, setMinProfit] = useState("20");
  const [category, setCategory] = useState("Gaming");
  const [notice, setNotice] = useState("");
  const [filter, setFilter] = useState("");
  const [csvText, setCsvText] = useState("");
  const [importSource, setImportSource] = useState("manual");
  const [importing, setImporting] = useState(false);
  const [manualTitle, setManualTitle] = useState("");
  const [manualUrl, setManualUrl] = useState("");
  const [manualPrice, setManualPrice] = useState("");
  const [manualCondition, setManualCondition] = useState("Usato");
  const [manualLocation, setManualLocation] = useState("");
  const [telegramCode, setTelegramCode] = useState("");
  const [telegramLoading, setTelegramLoading] = useState(false);

  useEffect(() => {
    if (!supabase) return;
    let alive = true;
    supabase.auth.getSession().then(async ({ data }) => {
      if (!alive) return;
      setSignedIn(!!data.session);
      if (data.session) { await loadSearches(); await loadListings(); await loadSources(); }
    });
    const { data: listener } = supabase.auth.onAuthStateChange(async (_event, session) => {
      if (!alive) return;
      setSignedIn(!!session);
      if (session) { await loadSearches(); await loadListings(); await loadSources(); }
      else { setSearches([]); setListings([]); setEnabledSources(0); }
    });
    return () => { alive = false; listener.subscription.unsubscribe(); };
  }, []);

  async function loadSearches() {
    if (!supabase) return;
    const { data, error } = await supabase.from("searches").select("*").order("created_at", { ascending: false });
    if (error) { setNotice("Errore nel caricamento delle ricerche: " + error.message); return; }
    setSearches((data || []).map((r: any) => ({
      id: r.id, name: r.name, query: r.keywords, category: r.category || "Gaming",
      maxPrice: Number(r.max_price ?? 0), minProfit: Number(r.min_net_profit ?? 0),
      active: r.is_active, lastRun: r.last_run_at ? new Date(r.last_run_at).toLocaleString("it-IT") : "Mai eseguita",
      count: 0
    })));
    setDbReady(true);
  }

  async function loadListings() {
    if (!supabase) return;
    setDataLoading(true);
    const { data, error } = await supabase.from("listings")
      .select("id,title,price,source_code,url,condition,location,image_url,estimated_resale_price,estimated_net_profit,estimated_roi,opportunity_score,analysis_status,created_at")
      .eq("status", "active").order("created_at", { ascending: false }).limit(100);
    setDataLoading(false);
    if (error) { setNotice("Errore nel caricamento degli annunci: " + error.message); return; }
    setListings((data || []) as Listing[]);
  }

  async function loadSources() {
    if (!supabase) return;
    const { count, error } = await supabase.from("marketplace_sources")
      .select("id", { count: "exact", head: true }).eq("is_enabled", true);
    if (!error) setEnabledSources(count || 0);
  }

  async function signIn(e: React.FormEvent) {
    e.preventDefault();
    if (!supabase || !userEmail.trim() || !userPassword) return;
    setAuthLoading(true);
    const result = authMode === "signup"
      ? await supabase.auth.signUp({ email: userEmail.trim(), password: userPassword })
      : await supabase.auth.signInWithPassword({ email: userEmail.trim(), password: userPassword });
    setAuthLoading(false);
    if (result.error) {
      setNotice("Accesso non riuscito: " + result.error.message);
      return;
    }
    if (authMode === "signup" && !result.data.session) {
      setNotice("Registrazione inviata. Se la conferma email è ancora attiva su Supabase, dovrai confermare l'indirizzo prima di accedere. Disattiva prima la conferma email nelle impostazioni Auth.");
      return;
    }
    setNotice(authMode === "signup" ? "Account creato e accesso effettuato." : "Accesso effettuato.");
    setUserPassword("");
  }

  async function signOut() {
    if (!supabase) return;
    await supabase.auth.signOut();
    setSearches([]);
    setSignedIn(false);
  }

  const activeCount = searches.filter(s => s.active).length;
  const filtered = useMemo(() => searches.filter(s => `${s.name} ${s.query}`.toLowerCase().includes(filter.toLowerCase())), [searches, filter]);

  async function addSearch(e: React.FormEvent) {
    e.preventDefault();
    if (!query.trim()) return;
    const item: SearchItem = {
      id: crypto.randomUUID(), name: name.trim() || query.trim(), query: query.trim(),
      category, maxPrice: Number(maxPrice) || 0, minProfit: Number(minProfit) || 0,
      active: true, lastRun: "Mai eseguita", count: 0
    };
    if (supabase && signedIn) {
      const { data, error } = await supabase.from("searches").insert({
        name: item.name, keywords: item.query, category: item.category,
        max_price: item.maxPrice, min_net_profit: item.minProfit, is_active: true
      }).select().single();
      if (error) { setNotice("Salvataggio non riuscito: " + error.message); return; }
      item.id = data.id;
      setSearches(prev => [item, ...prev]);
      setNotice("Ricerca salvata nel database.");
    } else {
      setSearches(prev => [item, ...prev]);
      setNotice("Ricerca salvata solo in questa sessione. Configura Supabase e accedi per conservarla.");
    }
    setShowNew(false); setName(""); setQuery("");
  }

  async function toggle(id: string) {
    const next = searches.find(s => s.id === id);
    if (!next) return;
    const active = !next.active;
    if (supabase && signedIn) {
      const { error } = await supabase.from("searches").update({ is_active: active }).eq("id", id);
      if (error) { setNotice("Aggiornamento non riuscito: " + error.message); return; }
    }
    setSearches(prev => prev.map(s => s.id === id ? { ...s, active } : s));
  }

  async function remove(id: string) {
    if (supabase && signedIn) {
      const { error } = await supabase.from("searches").delete().eq("id", id);
      if (error) { setNotice("Eliminazione non riuscita: " + error.message); return; }
    }
    setSearches(prev => prev.filter(s => s.id !== id));
  }

  async function duplicate(s: SearchItem) {
    const copy = { ...s, id: crypto.randomUUID(), name: `${s.name} (copia)` };
    if (supabase && signedIn) {
      const { data, error } = await supabase.from("searches").insert({
        name: copy.name, keywords: copy.query, category: copy.category,
        max_price: copy.maxPrice, min_net_profit: copy.minProfit, is_active: copy.active
      }).select().single();
      if (error) { setNotice("Duplicazione non riuscita: " + error.message); return; }
      copy.id = data.id;
    }
    setSearches(prev => [copy, ...prev]);
    setNotice("Ricerca duplicata" + (signedIn ? " e salvata nel database." : " nella sessione corrente."));
  }

  function normalizeListing(row: Record<string, string>) {
    const price = parseEuroPrice(row.price || "");
    const url = (row.url || "").trim();
    const title = (row.title || "").trim();
    return {
      source_code: (row.source_code || importSource || "manual").trim().toLowerCase(),
      external_id: row.external_id?.trim() || null,
      url, title, price,
      currency: "EUR",
      condition: row.condition?.trim() || null,
      location: row.location?.trim() || null,
      image_url: row.image_url?.trim() || null,
      published_at: row.published_at?.trim() || null,
      product_label: row.product_label?.trim() || title,
      description: row.description?.trim() || null,
    };
  }

  async function submitListings(items: ReturnType<typeof normalizeListing>[]): Promise<boolean> {
    if (!supabase || !signedIn) { setNotice("Accedi prima di importare annunci nel tuo archivio."); return false; }
    if (!items.length) { setNotice("Non ci sono righe valide da importare."); return false; }
    if (items.length > 100) { setNotice("Puoi importare al massimo 100 annunci per volta."); return false; }
    const invalid = items.findIndex(x => !x.title || !/^https?:\/\//i.test(x.url) || !Number.isFinite(x.price) || x.price < 0 || !x.source_code);
    if (invalid >= 0) { setNotice(`Riga ${invalid + 1}: titolo, URL http/https, prezzo numerico e fonte sono obbligatori.`); return false; }
    setImporting(true);
    const { data, error } = await supabase.functions.invoke("flipradar-ingest-listings", { body: { items } });
    setImporting(false);
    if (error) { setNotice("Importazione non riuscita: " + error.message); return false; }
    const saved = Number(data?.saved_count || 0);
    const rejected = Number(data?.rejected_count || 0);
    await loadListings();
    setNotice(`Importazione completata: ${saved} annunci salvati${rejected ? `, ${rejected} righe rifiutate` : ""}. Le stime restano non disponibili finché non ci sono comparabili di vendita confermati.`);
    return saved > 0;
  }

  async function importCsv() {
    const rows = parseCsv(csvText);
    if (rows.length < 2) { setNotice("Il CSV deve contenere intestazioni e almeno una riga."); return; }
    const headers = rows[0].map(h => h.trim().toLowerCase());
    const required = ["title", "url", "price"];
    const missing = required.filter(h => !headers.includes(h));
    if (missing.length) { setNotice("Colonne mancanti nel CSV: " + missing.join(", ")); return; }
    const items = rows.slice(1).map(values => {
      const record: Record<string, string> = {};
      headers.forEach((header, i) => { record[header] = values[i] || ""; });
      return normalizeListing(record);
    });
    const ok = await submitListings(items);
    if (ok) setCsvText("");
  }

  async function importManualListing(e: React.FormEvent) {
    e.preventDefault();
    const ok = await submitListings([normalizeListing({
      source_code: importSource, title: manualTitle, url: manualUrl, price: manualPrice,
      condition: manualCondition, location: manualLocation,
    })]);
    if (ok) { setManualTitle(""); setManualUrl(""); setManualPrice(""); setManualLocation(""); }
  }

  async function generateTelegramCode() {
    if (!supabase || !signedIn) {
      setNotice("Accedi prima a FLIPRADAR per generare il codice di collegamento Telegram.");
      return;
    }
    setTelegramLoading(true);
    setTelegramCode("");
    const { data, error } = await supabase.functions.invoke("flipradar-telegram-link", { body: {} });
    setTelegramLoading(false);
    if (error || !data?.ok || !data?.code) {
      setNotice("Non è stato possibile generare il codice Telegram. Verifica di essere autenticato e che la funzione flipradar-telegram-link sia attiva.");
      return;
    }
    setTelegramCode(String(data.code));
    setNotice("Codice Telegram generato. Hai 15 minuti per usarlo.");
  }

  function runNow(s: SearchItem) {
    setNotice(enabledSources === 0
      ? `La ricerca "${s.name}" è salvata, ma non può ancora partire: non hai collegato una fonte annunci autorizzata. Nessuna scansione fittizia è stata registrata.`
      : `Sono presenti ${enabledSources} fonti abilitate, ma il connettore di acquisizione non è ancora configurato. La ricerca "${s.name}" non è stata avviata.`);
  }

  return <main className="min-h-screen bg-ink text-white">
    <aside className={`sidebar ${mobileMenu ? "sidebar-open" : ""}`}>
      <div className="brand"><div className="brand-mark"><Radar size={23}/></div><div><div className="brand-name">FLIPRADAR</div><div className="brand-sub">RESELLING INTELLIGENCE</div></div><button className="mobile-close" onClick={() => setMobileMenu(false)}><X size={19}/></button></div>
      <div className="workspace-label">WORKSPACE</div>
      <nav className="nav-list">
        {nav.map(({ label, icon: Icon }) => <button key={label} onClick={() => { setActiveNav(label); setMobileMenu(false); }} className={`nav-link ${activeNav === label ? "nav-active" : ""}`}><Icon size={18}/><span>{label}</span>{label === "Sniper Mode" && <span className="nav-dot"/>}</button>)}
      </nav>
      <div className="sidebar-bottom">
        <div className="source-status"><span className="status-dot"/> <span>{supabase ? (signedIn ? "Database connesso" : "Accesso richiesto") : "Workspace locale"}</span><span className="ml-auto text-[10px] text-slate-500">FASE 3</span></div>
        <div className="profile"><div className="avatar">F</div><div><div className="text-sm font-medium">{signedIn ? "Account collegato" : "Il mio account"}</div><div className="text-xs muted">{supabase ? (signedIn ? "Supabase Auth" : "Non autenticato") : "Configurazione locale"}</div></div>{signedIn && <button className="ml-auto text-xs muted" onClick={signOut}>Esci</button>}</div>
      </div>
    </aside>
    {mobileMenu && <button className="mobile-scrim" onClick={() => setMobileMenu(false)} aria-label="Chiudi menu"/>}
    <section className="main-area">
      <header className="topbar"><div className="flex items-center gap-3"><button className="mobile-open" onClick={() => setMobileMenu(true)}><Menu size={20}/></button><div className="breadcrumb">Workspace <span>/</span> <b>{activeNav}</b></div></div><div className="top-actions"><div className="live-pill"><span/> SISTEMA IN CONFIGURAZIONE</div><button className="icon-btn" title="Notifiche"><Bell size={18}/></button><div className="avatar small">F</div></div></header>
      <div className="content">
        <div className="page-heading"><div><div className="eyebrow"><span className="eyebrow-line"/> RESALE COMMAND CENTER</div><h1>{activeNav === "Dashboard" ? "Dashboard" : activeNav}</h1><p>Individua le occasioni. Valuta il margine. Muoviti prima degli altri.</p></div><button className="primary-btn" onClick={() => { setActiveNav("Le mie ricerche"); setShowNew(true); }}><Plus size={17}/> Nuova ricerca</button></div>
        {notice && <div className="notice"><ShieldCheck size={17}/><span>{notice}</span><button onClick={() => setNotice("")}><X size={16}/></button></div>}
        {!supabase && <div className="notice"><ShieldCheck size={17}/><span>Modalità locale: per salvare le ricerche in modo permanente configura le variabili Supabase e applica lo schema SQL incluso nel progetto.</span></div>}
        {supabase && !signedIn && <form className="auth-strip" onSubmit={signIn}><div><b>{authMode === "signup" ? "Crea il tuo account" : "Accedi a FLIPRADAR"}</b><span>Usa email e password. Nessun link email viene inviato per il login.</span></div><input type="email" required value={userEmail} onChange={e => setUserEmail(e.target.value)} placeholder="La tua email"/><input type="password" required minLength={8} autoComplete={authMode === "signup" ? "new-password" : "current-password"} value={userPassword} onChange={e => setUserPassword(e.target.value)} placeholder="Password (almeno 8 caratteri)"/><button className="secondary-btn" disabled={authLoading}>{authLoading ? "Attendi..." : authMode === "signup" ? "Crea account" : "Accedi"}</button><button type="button" className="text-xs underline" onClick={() => setAuthMode(authMode === "signup" ? "signin" : "signup")}>{authMode === "signup" ? "Hai già un account? Accedi" : "Non hai un account? Registrati"}</button></form>}
        {activeNav === "Telegram" && <section className="panel searches-panel import-panel">
          <div className="panel-head"><div><h2>Collega Telegram</h2><p>Ricevi su Telegram gli aggiornamenti e importa nel tuo archivio gli annunci Vinted che inoltri al bot.</p></div><span className="soft-tag"><Send size={13}/> INTEGRAZIONE TELEGRAM</span></div>
          {!signedIn ? <div className="no-results">Accedi prima a FLIPRADAR. Il collegamento Telegram richiede una sessione autenticata.</div> : <div className="import-content">
            <div className="no-results">1. Premi il pulsante per generare un codice temporaneo. 2. Apri @FlipraderBot su Telegram e invia <b>/start CODICE</b>. Il codice è monouso e scade dopo 15 minuti.</div>
            <button className="primary-btn" type="button" onClick={generateTelegramCode} disabled={telegramLoading}>{telegramLoading ? "Generazione..." : "Genera codice di collegamento"}</button>
            {telegramCode && <div className="notice"><div><b>Codice: {telegramCode}</b><p>Invialo al bot come: /start {telegramCode}</p></div><button type="button" className="secondary-btn" onClick={() => navigator.clipboard.writeText(`/start ${telegramCode}`)}>Copia comando</button></div>}
            <p className="muted text-sm">Nota: il bot non esegue ricerche automatiche nel catalogo Vinted. Puoi inoltrare al bot notifiche o messaggi Vinted che contengano link dell'annuncio, titolo e prezzo; verranno acquisiti secondo i controlli previsti dal backend.</p>
          </div>}
        </section>}
        <section className="panel searches-panel import-panel">
          <div className="panel-head"><div><h2>Importa annunci reali</h2><p>Inserisci manualmente i dati oppure carica un CSV. Non viene effettuato scraping automatico dei marketplace.</p></div><span className="soft-tag"><ShieldCheck size={13}/> IMPORT AUTORIZZATO</span></div>
          {!signedIn ? <div className="no-results">Accedi per importare annunci nel tuo archivio personale.</div> : <div className="import-content">
            <div className="import-source"><label>Codice fonte<input value={importSource} onChange={e => setImportSource(e.target.value.toLowerCase().replace(/[^a-z0-9_-]/g, "").slice(0,40))} placeholder="manual / vinted / ebay" /></label><p>Usa un codice descrittivo, ad esempio <b>manual</b>, <b>vinted</b> o <b>ebay</b>. Non attiva connessioni automatiche.</p></div>
            <form className="manual-import" onSubmit={importManualListing}>
              <div className="import-subtitle">Aggiungi un annuncio</div>
              <label>Titolo<input required value={manualTitle} onChange={e => setManualTitle(e.target.value)} placeholder="Nintendo Switch OLED con accessori" /></label>
              <label>URL annuncio<input required type="url" value={manualUrl} onChange={e => setManualUrl(e.target.value)} placeholder="https://..." /></label>
              <div className="form-two"><label>Prezzo (€)<input required type="number" min="0" step="0.01" value={manualPrice} onChange={e => setManualPrice(e.target.value)} placeholder="120" /></label><label>Condizione<select value={manualCondition} onChange={e => setManualCondition(e.target.value)}><option>Nuovo</option><option>Come nuovo</option><option>Usato</option><option>Da riparare</option><option>Non indicata</option></select></label></div>
              <label>Località (facoltativa)<input value={manualLocation} onChange={e => setManualLocation(e.target.value)} placeholder="Messina" /></label>
              <button className="primary-btn" type="submit" disabled={importing}>{importing ? "Importazione..." : "Importa annuncio"}</button>
            </form>
            <div className="csv-import"><div className="import-subtitle">Importa da CSV (max 100 righe per volta)</div><p>Colonne obbligatorie: <b>title, url, price</b>. Facoltative: source_code, external_id, condition, location, image_url, published_at, product_label, description.</p><input type="file" accept=".csv,text/csv" onChange={async e => { const file = e.target.files?.[0]; if (file) setCsvText(await file.text()); }} /><textarea value={csvText} onChange={e => setCsvText(e.target.value)} placeholder={`title,url,price,condition,location\nNintendo Switch OLED,https://example.com/annuncio,120,Usato,Messina`} rows={5}/><div className="csv-actions"><button className="secondary-btn" type="button" onClick={() => setCsvText('title,url,price,condition,location\nNintendo Switch OLED,https://example.com/annuncio,120,Usato,Messina')}>Carica esempio</button><button className="primary-btn" type="button" disabled={importing || !csvText.trim()} onClick={importCsv}>{importing ? "Importazione..." : "Importa CSV"}</button></div></div>
          </div>}
        </section>
        <div className="stats-grid">
          <Stat label="Annunci attivi" value={signedIn ? String(listings.length) : "—"} detail={signedIn ? "Annunci reali nel tuo archivio" : "Accedi per visualizzare i dati"} icon={Sparkles}/>
          <Stat label="Opportunità analizzate" value={signedIn ? String(listings.filter(x => x.analysis_status === "analyzed").length) : "—"} detail="Solo valutazioni con comparabili disponibili" icon={Wallet}/>
          <Stat label="Ricerche attive" value={String(activeCount)} detail={`${searches.length} configurazioni salvate`} icon={Search}/>
          <Stat label="Fonti abilitate" value={signedIn ? String(enabledSources) : "—"} detail="Connettori autorizzati" icon={Zap}/>
        </div>
        <div className="section-grid">
          <section className="panel opportunity-panel">
            <div className="panel-head"><div><h2>Radar opportunità</h2><p>Le occasioni migliori appariranno qui quando collegheremo le fonti.</p></div><span className="soft-tag"><Activity size={13}/> IN ATTESA DATI</span></div>
            <div className="empty-state"><div className="empty-icon"><Radar size={28}/></div><h3>Il radar è pronto a partire</h3><p>Non ci sono ancora annunci verificati. Configura le tue ricerche e collega una fonte dati autorizzata per iniziare lo scouting.</p><button className="secondary-btn" onClick={() => { setActiveNav("Le mie ricerche"); setShowNew(true); }}>Configura la prima ricerca <ArrowUpRight size={15}/></button></div>
          </section>
          <section className="panel sniper-panel"><div className="panel-head"><div><h2><Crosshair size={17}/> Sniper Mode</h2><p>Priorità alle occasioni urgenti.</p></div><span className="sniper-tag">SNIPER</span></div><div className="sniper-empty"><div className="sniper-ring"><Crosshair size={24}/></div><div className="font-medium">In ascolto</div><p>Nessun annuncio reale da analizzare.</p></div><div className="sniper-foot"><span>SOGLIA PUNTEGGIO</span><b>90 / 100</b></div></section>
        </div>
        <section className="panel searches-panel">
          <div className="panel-head searches-head"><div><h2>Annunci acquisiti</h2><p>Archivio personale: vengono mostrati soltanto annunci realmente importati.</p></div><button className="secondary-btn" onClick={loadListings} disabled={!signedIn || dataLoading}><Activity size={15}/>{dataLoading ? "Aggiornamento..." : "Aggiorna"}</button></div>
          {!signedIn ? <div className="no-results">Accedi per consultare gli annunci del tuo database.</div> : listings.length === 0 ? <div className="no-results">Nessun annuncio acquisito. Il database è pronto, ma devi ancora collegare una fonte autorizzata o importare annunci.</div> : <div className="search-list">{listings.map(item => <div className="search-row" key={item.id}>
            <div className="search-product-icon">{item.image_url ? <img src={item.image_url} alt="" className="h-10 w-10 rounded object-cover"/> : <Gamepad2 size={19}/>}</div>
            <div className="search-info"><div className="search-title">{item.title}</div><div className="search-meta">{item.source_code} <span>·</span> {item.condition || "Condizioni non indicate"} {item.location ? `· ${item.location}` : ""}</div></div>
            <div className="search-limit"><span>PREZZO ANNUNCIO</span><b>{item.price == null ? "—" : `${Number(item.price).toLocaleString("it-IT")} €`}</b></div>
            <div className="search-limit"><span>UTILE NETTO STIMATO</span><b className="green-text">{item.estimated_net_profit == null ? "Da analizzare" : `${Number(item.estimated_net_profit).toLocaleString("it-IT")} €`}</b></div>
            <div className="search-count"><b>{item.opportunity_score == null ? "—" : Math.round(Number(item.opportunity_score))}</b><span>score / 100</span></div>
            <div className="row-actions"><button title="Apri annuncio" onClick={() => window.open(item.url, "_blank", "noopener,noreferrer")}><ExternalLink size={15}/></button></div>
          </div>)}</div>}
          <div className="panel-foot"><span>{listings.length} annunci nell'archivio caricato</span><span className="muted">Dati personali da Supabase</span></div>
        </section>
        <section className="panel searches-panel">
          <div className="panel-head searches-head"><div><h2>Le mie ricerche</h2><p>Gestisci le parole chiave e i limiti di acquisto.</p></div><button className="secondary-btn" onClick={() => setShowNew(true)}><Plus size={15}/> Aggiungi</button></div>
          <div className="search-toolbar"><div className="search-input"><Search size={16}/><input value={filter} onChange={e => setFilter(e.target.value)} placeholder="Filtra le tue ricerche..."/></div><button className="filter-btn"><SlidersHorizontal size={15}/> Filtri</button></div>
          <div className="search-list">
            {filtered.map(s => <div className="search-row" key={s.id}><div className="search-product-icon"><Gamepad2 size={19}/></div><div className="search-info"><div className="search-title">{s.name} {!s.active && <span className="paused-tag">IN PAUSA</span>}</div><div className="search-meta">{s.category} <span>·</span> “{s.query}”</div></div><div className="search-limit"><span>PREZZO MAX</span><b>{s.maxPrice.toLocaleString("it-IT")} €</b></div><div className="search-limit"><span>MARGINE MIN.</span><b className="green-text">{s.minProfit.toLocaleString("it-IT")} €</b></div><div className="search-count"><b>{s.count}</b><span>occasioni</span></div><div className="row-actions"><button title="Ricerca ora" onClick={() => runNow(s)}><Play size={15}/></button><button title={s.active ? "Disattiva" : "Attiva"} onClick={() => toggle(s.id)}>{s.active ? <Pause size={15}/> : <Play size={15}/>}</button><button title="Duplica" onClick={() => duplicate(s)}><Copy size={15}/></button><button title="Elimina" onClick={() => remove(s.id)}><Trash2 size={15}/></button></div></div>)}
            {filtered.length === 0 && <div className="no-results">Nessuna ricerca corrispondente.</div>}
          </div>
          <div className="panel-foot"><span>{searches.length} ricerche configurate</span><span className="muted">{supabase && signedIn ? "Sincronizzazione Supabase attiva" : "Dati temporanei in questa sessione"}</span></div>
        </section>
        <div className="bottom-grid"><div className="panel mini-panel"><div className="mini-title"><Clock3 size={16}/> Ultima sincronizzazione</div><div className="mini-value">Mai eseguita</div><p>Il monitoraggio partirà dopo la configurazione delle fonti.</p></div><div className="panel mini-panel"><div className="mini-title"><CircleHelp size={16}/> Stato integrazioni</div><div className="integration-line"><span className="integration-bullet"/> Supabase <b>{signedIn ? "Connesso" : "Accesso richiesto"}</b></div><div className="integration-line"><span className="integration-bullet"/> Fonti annunci <b>{enabledSources ? `${enabledSources} abilitate` : "Nessuna abilitata"}</b></div><div className="integration-line"><span className="integration-bullet"/> Telegram <b>Opzionale</b></div></div></div>
        <footer>FLIPRADAR <span>·</span> RESALE INTELLIGENCE <span className="footer-right">FASE 3 — IMPORTAZIONE ANNUNCI</span></footer>
      </div>
    </section>
    {showNew && <div className="modal-backdrop" onMouseDown={e => { if (e.target === e.currentTarget) setShowNew(false); }}><form className="modal" onSubmit={addSearch}><div className="modal-head"><div><div className="eyebrow">CONFIGURAZIONE RADAR</div><h2>Nuova ricerca</h2></div><button type="button" className="icon-btn" onClick={() => setShowNew(false)}><X size={18}/></button></div><label>Nome ricerca<input value={name} onChange={e => setName(e.target.value)} placeholder="Es. Switch OLED sotto prezzo"/></label><label>Parole chiave *<input required value={query} onChange={e => setQuery(e.target.value)} placeholder="Es. Nintendo Switch OLED"/></label><label>Categoria<select value={category} onChange={e => setCategory(e.target.value)}><option>Gaming</option><option>Console</option><option>Videogiochi</option><option>Accessori</option><option>Retro gaming</option><option>Altro</option></select></label><div className="form-two"><label>Prezzo massimo (€)<input type="number" min="0" step="0.01" value={maxPrice} onChange={e => setMaxPrice(e.target.value)}/></label><label>Margine minimo (€)<input type="number" min="0" step="0.01" value={minProfit} onChange={e => setMinProfit(e.target.value)}/></label></div><div className="modal-note"><ShieldCheck size={16}/> {supabase && signedIn ? "La ricerca verrà salvata nel tuo database personale." : "Senza Supabase collegato, la ricerca resta disponibile solo in questa sessione."}</div><button className="primary-btn w-full justify-center" type="submit"><Plus size={16}/> Salva ricerca</button></form></div>}
  </main>;
}
