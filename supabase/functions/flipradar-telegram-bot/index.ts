import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

const HOOK_PATH_SECRET = "frtg_9c6d3e7a1b4f8d2c5e0a7b9f3d6c1e8a";
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), {
  status, headers: { "content-type": "application/json", "cache-control": "no-store" }
});
function adminKey(): string | null {
  const legacy = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  if (legacy) return legacy;
  try { return JSON.parse(Deno.env.get("SUPABASE_SECRET_KEYS") ?? "{}").default ?? null; } catch { return null; }
}
const norm = (v: unknown) => String(v ?? "").trim().toLocaleLowerCase("it-IT");
const arr = (v: unknown) => Array.isArray(v) ? v.map(norm).filter(Boolean) : [];
function money(s: string): number | null {
  const m = s.match(/(?:€\s*([0-9][0-9., ]*)|([0-9][0-9., ]*)\s*€)/i);
  if (!m) return null;
  let v = (m[1] ?? m[2]).trim().replace(/\s/g, "");
  if (v.includes(",")) v = v.replace(/\./g, "").replace(",", ".");
  else if ((v.match(/\./g) ?? []).length > 1) v = v.replace(/\./g, "");
  const n = Number(v);
  return Number.isFinite(n) && n >= 0 ? n : null;
}
function extract(text: string) {
  const matches = text.match(/https?:\/\/[^\s<>]+/gi) ?? [];
  const urls = [...new Set(matches.map(x => x.replace(/[),.!?]+$/, "")))].filter(x => {
    try { const u = new URL(x); return ["vinted.it","www.vinted.it"].includes(u.hostname.toLowerCase()) && /^\/items\/\d+/.test(u.pathname); } catch { return false; }
  });
  const lines = text.split(/\r?\n/).map(x => x.trim()).filter(Boolean);
  const title = lines.find(x => !/^https?:\/\//i.test(x) && !/(?:€\s*\d|\d[\d., ]*\s*€)/.test(x) &&
    !/^(vinted|visualizza|vedi annuncio|scopri|acquista|nuovo annuncio)/i.test(x) && x.length > 2);
  return urls.map(url => {
    const id = new URL(url).pathname.match(/^\/items\/(\d+)/)?.[1] ?? null;
    return { url, id, title: (title ?? (id ? "Annuncio Vinted " + id : "Annuncio Vinted")).slice(0, 500), price: money(text) };
  }).filter(x => x.id && x.price !== null);
}
async function digest(s: string) {
  const d = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(s));
  return Array.from(new Uint8Array(d), b => b.toString(16).padStart(2, "0")).join("");
}
async function processListing(admin: any, userId: string, item: {url:string;id:string;title:string;price:number}) {
  const { data: source } = await admin.from("marketplace_sources").select("id")
    .eq("user_id", userId).eq("code", "vinted_notifications").maybeSingle();
  if (!source) {
    await admin.from("marketplace_sources").insert({ user_id: userId, code: "vinted_notifications",
      display_name: "Vinted via Telegram", access_method: "import", is_enabled: false,
      notes: "Annunci ricevuti tramite messaggi/notifiche inoltrati dall'utente su Telegram; nessuno scraping." });
  }
  const row = { user_id: userId, source_code: "vinted_notifications", external_id: item.id,
    url: item.url, title: item.title, price: item.price, currency: "EUR", status: "active",
    last_seen_at: new Date().toISOString(), raw_data: { imported_by: "flipradar_telegram", channel: "telegram" } };
  const { data: listing, error } = await admin.from("listings")
    .upsert(row, { onConflict: "user_id,source_code,external_id" }).select("id,title,price,url").single();
  if (error || !listing) throw new Error("salvataggio_annuncio_fallito");
  const { data: comps } = await admin.from("price_observations").select("observed_price")
    .eq("user_id", userId).eq("observation_type", "sold_confirmed")
    .ilike("product_label", item.title).order("observed_at", { ascending: false }).limit(30);
  let profit: number | null = null, roi: number | null = null, score: number | null = null;
  if (comps && comps.length >= 3) {
    const ps = comps.map((x: any) => Number(x.observed_price)).filter((x: number) => Number.isFinite(x) && x > 0).sort((a: number,b: number) => a-b);
    if (ps.length >= 3) {
      const mid = Math.floor(ps.length/2), median = ps.length%2 ? ps[mid] : (ps[mid-1]+ps[mid])/2;
      profit = median * .90 - item.price - 5;
      roi = item.price + 5 > 0 ? profit/(item.price+5)*100 : 0;
      score = Math.max(0, Math.min(100, Math.round(Math.max(0,Math.min(70,roi*.7)) + Math.max(0,Math.min(30,profit/Math.max(median,1)*100)))));
      await admin.from("listings").update({ estimated_resale_price: Number(median.toFixed(2)),
        estimated_net_profit: Number(profit.toFixed(2)), estimated_roi: Number(roi.toFixed(2)),
        opportunity_score: score, analysis_status: "analyzed" }).eq("id", listing.id);
    }
  }
  const { data: searches } = await admin.from("searches").select("*").eq("user_id", userId)
    .eq("is_active", true).eq("notify_enabled", true);
  const { data: telegram } = await admin.from("telegram_connections").select("chat_id")
    .eq("user_id", userId).eq("is_enabled", true).maybeSingle();
  const telegramToken = Deno.env.get("TELEGRAM_BOT_TOKEN");
  const content = norm(item.title);
  let alertCount = 0;
  for (const s of searches ?? []) {
    const kws = norm(s.keywords).split(/\s+/).filter((x: string) => x.length > 1);
    if (kws.length && !kws.every((w: string) => content.includes(w))) continue;
    if (s.brand && !content.includes(norm(s.brand))) continue;
    if (s.model && !content.includes(norm(s.model))) continue;
    if (arr(s.include_terms).length && !arr(s.include_terms).some((w: string) => content.includes(w))) continue;
    if (arr(s.exclude_terms).some((w: string) => content.includes(w))) continue;
    if (Number(s.max_price) > 0 && item.price > Number(s.max_price)) continue;
    if (item.price < Number(s.min_price ?? 0)) continue;
    if ((Number(s.min_net_profit) > 0 || Number(s.min_roi) > 0) && profit === null) continue;
    if (profit !== null && profit < Number(s.min_net_profit ?? 0)) continue;
    if (roi !== null && roi < Number(s.min_roi ?? 0)) continue;
    const { error: alertError } = await admin.from("user_alerts").insert({
      user_id: userId, listing_id: listing.id, search_id: s.id, alert_type: "new_listing",
      title: "Nuovo annuncio per: " + s.name,
      message: item.title + " — " + item.price.toFixed(2) + " EUR" +
        (profit === null ? " · margine non verificabile" : " · utile stimato " + profit.toFixed(2) + " EUR"),
      score
    });
    if (!alertError) {
      alertCount++;
      if (telegram?.chat_id && telegramToken) {
        const alertText = "🔔 FLIPRADAR — Nuova occasione\n" + item.title.slice(0, 220) +
          "\nPrezzo: " + item.price.toFixed(2) + " €" +
          (profit === null ? "" : "\nUtile netto stimato: " + profit.toFixed(2) + " € · ROI: " + Number(roi).toFixed(1) + "%") +
          "\nRicerca: " + String(s.name ?? "La tua ricerca").slice(0, 100) +
          "\n" + item.url;
        try {
          await fetch("https://api.telegram.org/bot" + telegramToken + "/sendMessage", {
            method: "POST", headers: { "content-type": "application/json" },
            body: JSON.stringify({ chat_id: telegram.chat_id, text: alertText, disable_web_page_preview: false })
          });
        } catch { /* Telegram delivery must not block listing import */ }
      }
    }
  }
  return { profit, roi, score, alertCount };
}
function reply(chatId: number | string, text: string) {
  return json({ method: "sendMessage", chat_id: chatId, text, disable_web_page_preview: true,
    reply_markup: { keyboard: [[{text:"📡 Nuova ricerca"},{text:"🔎 Le mie ricerche"}],
      [{text:"💎 Occasioni"},{text:"📊 Statistiche"}],[{text:"❓ Aiuto"}]], resize_keyboard: true,
      is_persistent: true } });
}
Deno.serve(async (req: Request) => {
  if (req.method !== "POST") return json({ ok: true });
  const path = new URL(req.url).pathname;
  if (!path.endsWith("/" + HOOK_PATH_SECRET)) return json({ error: "not_found" }, 404);
  const url = Deno.env.get("SUPABASE_URL"), key = adminKey();
  if (!url || !key) return json({ ok: true });
  let update: any;
  try { update = await req.json(); } catch { return json({ ok: true }); }
  const msg = update?.message ?? update?.edited_message;
  const chatId = msg?.chat?.id;
  if (!chatId) return json({ ok: true });
  const text = String(msg.text ?? msg.caption ?? "").trim();
  const admin = createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false } });
  if (/^\/start(?:@\w+)?(?:\s|$)/i.test(text)) {
    const code = text.split(/\s+/)[1]?.trim().toUpperCase();
    if (!code) return reply(chatId, "Ciao! Per collegare FLIPRADAR, invia il codice monouso ricevuto durante la configurazione: /start CODICE. Dopo il collegamento potrai gestire tutto da Telegram.");
    const hash = await digest(code);
    const { data: link } = await admin.from("telegram_link_codes").select("user_id,expires_at,consumed_at")
      .eq("code_hash", hash).maybeSingle();
    if (!link || link.consumed_at || new Date(link.expires_at).getTime() < Date.now())
      return reply(chatId, "Codice non valido o scaduto. Generane uno nuovo da FLIPRADAR.");
    const { error } = await admin.from("telegram_connections").upsert({
      user_id: link.user_id, chat_id: String(chatId), telegram_username: msg.from?.username ?? null,
      linked_at: new Date().toISOString(), is_enabled: true
    }, { onConflict: "user_id" });
    if (error) return reply(chatId, "Non sono riuscito a collegare questo account. Se Telegram è già collegato a un altro profilo, scollegalo prima.");
    await admin.from("telegram_link_codes").update({ consumed_at: new Date().toISOString() }).eq("code_hash", hash);
    return reply(chatId, "FLIPRADAR collegato correttamente! Inoltrami una notifica o un messaggio Vinted con link e prezzo. Comandi: /occasioni, /ricerche, /help");
  }
  const { data: connection } = await admin.from("telegram_connections").select("user_id")
    .eq("chat_id", String(chatId)).eq("is_enabled", true).maybeSingle();
  if (!connection) return reply(chatId, "Prima collega Telegram a FLIPRADAR: invia il codice monouso con /start CODICE. Dopo il primo collegamento non servirà più il sito.");

  // Procedura guidata Telegram per creare una ricerca senza comandi con parametri.
  if (text === "📡 Nuova ricerca") {
    await admin.from("telegram_bot_states").upsert({chat_id:String(chatId),user_id:connection.user_id,step:"category",payload:{},updated_at:new Date().toISOString()},{onConflict:"chat_id"});
    return json({method:"sendMessage",chat_id,text:"🧭 NUOVA RICERCA\\n\\nScegli una categoria scrivendone il nome:\\n🎮 Gaming\\n👟 Sneakers\\n👕 Abbigliamento\\n👜 Borse e accessori\\n📱 Elettronica\\n⌚ Orologi\\n🏠 Casa\\n📦 Altro\\n\\nPer interrompere: /annulla",reply_markup:{remove_keyboard:true}});
  }
  if (/^\\/annulla(?:@\\w+)?$/i.test(text)) {
    await admin.from("telegram_bot_states").delete().eq("chat_id",String(chatId));
    return reply(chatId,"Procedura annullata. Quando vuoi, premi 📡 Nuova ricerca.");
  }
  const {data: wizardState} = await admin.from("telegram_bot_states").select("step,payload").eq("chat_id",String(chatId)).eq("user_id",connection.user_id).maybeSingle();
  if (wizardState && !/^\\/(help|aiuto|menu|ricerche|occasioni|statistiche|stop)(?:@\\w+)?$/i.test(text)) {
    const payload = wizardState.payload ?? {};
    if (wizardState.step === "category") {
      payload.category = text.slice(0,80);
      await admin.from("telegram_bot_states").update({step:"product",payload,updated_at:new Date().toISOString()}).eq("chat_id",String(chatId));
      return reply(chatId,"Perfetto. Quale prodotto, marca o modello vuoi cercare?\\nEsempio: Nintendo Switch OLED, Nike Dunk, giacca The North Face.");
    }
    if (wizardState.step === "product") {
      if (text.length < 2) return reply(chatId,"Scrivi il nome del prodotto o modello (almeno 2 caratteri).");
      payload.keywords = text.slice(0,180);
      await admin.from("telegram_bot_states").update({step:"max_price",payload,updated_at:new Date().toISOString()}).eq("chat_id",String(chatId));
      return reply(chatId,"Qual è il prezzo massimo che vuoi pagare?\\nScrivi solo l'importo in euro, ad esempio 150.");
    }
    if (wizardState.step === "max_price") {
      const n = Number(text.replace(",",".").replace(/[^0-9.]/g,""));
      if (!Number.isFinite(n) || n <= 0 || n > 100000) return reply(chatId,"Importo non valido. Scrivi un numero, ad esempio 150.");
      payload.max_price = n;
      await admin.from("telegram_bot_states").update({step:"min_profit",payload,updated_at:new Date().toISOString()}).eq("chat_id",String(chatId));
      return reply(chatId,"Qual è l'utile netto minimo che desideri ottenere?\\nScrivi un importo in euro, ad esempio 30. Se non hai una soglia, scrivi 0.");
    }
    if (wizardState.step === "min_profit") {
      const n = Number(text.replace(",",".").replace(/[^0-9.]/g,""));
      if (!Number.isFinite(n) || n < 0 || n > 100000) return reply(chatId,"Importo non valido. Scrivi un numero, ad esempio 30, oppure 0.");
      payload.min_net_profit = n;
      await admin.from("telegram_bot_states").update({step:"exclude_terms",payload,updated_at:new Date().toISOString()}).eq("chat_id",String(chatId));
      return reply(chatId,"Vuoi escludere parole o prodotti? Scrivili separati da virgole. Se non vuoi escludere nulla, scrivi: no");
    }
    if (wizardState.step === "exclude_terms") {
      payload.exclude_terms = /^(no|nessuna|niente)$/i.test(text) ? [] : text.split(",").map((x:string)=>x.trim()).filter(Boolean).slice(0,20);
      const {data:created,error} = await admin.from("searches").insert({
        user_id:connection.user_id,name:String(payload.keywords).slice(0,80),keywords:payload.keywords,
        category:payload.category,max_price:payload.max_price,min_net_profit:payload.min_net_profit,
        min_roi:0,exclude_terms:payload.exclude_terms,is_active:true,notify_enabled:true
      }).select("id,name").single();
      await admin.from("telegram_bot_states").delete().eq("chat_id",String(chatId));
      if (error || !created) return reply(chatId,"Non sono riuscito a salvare la ricerca. Riprova premendo 📡 Nuova ricerca.");
      return reply(chatId,"✅ RICERCA CREATA\\n\\nCategoria: "+payload.category+"\\nProdotto: "+created.name+"\\nPrezzo massimo: "+Number(payload.max_price).toFixed(2)+" €\\nUtile minimo: "+Number(payload.min_net_profit).toFixed(2)+" €\\nEsclusioni: "+(payload.exclude_terms.length?payload.exclude_terms.join(", "):"nessuna")+"\\n\\nLa ricerca è salvata. Gli avvisi dipendono dagli annunci Vinted che importi o inoltri al bot.");
    }
  }

  if (/^\/(help|aiuto|menu)(?:@\w+)?$/i.test(text) || ["❓ Aiuto","/menu"].includes(text))
    return reply(chatId, "FLIPRADAR — comandi Telegram\n\n/nuova PAROLE | PREZZO_MAX | UTILE_MIN\nEsempio: /nuova Nintendo Switch OLED | 150 | 30\n/ricerche — elenco ricerche e relativi codici\n/pausa CODICE — sospendi una ricerca\n/attiva CODICE — riattiva una ricerca\n/elimina CODICE — elimina una ricerca\n/occasioni — migliori annunci importati\n/statistiche — riepilogo archivio\n/stop — scollega Telegram\n\nPer ricevere alert Vinted inoltra al bot una notifica con titolo, prezzo e link dell'annuncio. La ricerca diretta automatica del catalogo Vinted non è attiva: utilizziamo annunci e notifiche che ricevi o altre fonti autorizzate.");
  if (/^\/stop(?:@\w+)?$/i.test(text)) {
    await admin.from("telegram_connections").delete().eq("user_id", connection.user_id);
    return reply(chatId, "Telegram scollegato da FLIPRADAR.");
  }
  if (text === "❓ Aiuto") return reply(chatId, "Comandi: /nuova PAROLE | PREZZO_MAX | UTILE_MIN; /ricerche; /pausa CODICE; /attiva CODICE; /elimina CODICE; /occasioni; /statistiche. Inoltra anche notifiche Vinted con titolo, prezzo e link.");
  if (text === "📡 Nuova ricerca") return reply(chatId, "Per creare una ricerca invia:\n/nuova Nintendo Switch OLED | 150 | 30\nDove 150 è il prezzo massimo in euro e 30 l'utile minimo richiesto.");
  if (text === "🔎 Le mie ricerche") return reply(chatId, "Usa /ricerche per vedere le tue ricerche e i codici di gestione.");
  if (text === "💎 Occasioni") return reply(chatId, "Usa /occasioni per vedere le migliori occasioni già importate.");
  if (text === "📊 Statistiche" || /^\/statistiche(?:@\w+)?$/i.test(text)) {
    const [{ count: searchCount }, { count: listingCount }, { count: alertCount }] = await Promise.all([
      admin.from("searches").select("id",{count:"exact",head:true}).eq("user_id",connection.user_id).eq("is_active",true),
      admin.from("listings").select("id",{count:"exact",head:true}).eq("user_id",connection.user_id).eq("source_code","vinted_notifications"),
      admin.from("user_alerts").select("id",{count:"exact",head:true}).eq("user_id",connection.user_id)
    ]);
    return reply(chatId, "📊 FLIPRADAR — riepilogo\nRicerche attive: " + (searchCount ?? 0) + "\nAnnunci Vinted importati: " + (listingCount ?? 0) + "\nAvvisi registrati: " + (alertCount ?? 0));
  }
  const createMatch = text.match(/^\/nuova(?:@\w+)?\s+(.+)$/is);
  if (createMatch) {
    const parts = createMatch[1].split("|").map((x:string)=>x.trim());
    if (parts.length < 3 || !parts[0]) return reply(chatId, "Formato non valido. Usa:\n/nuova Nintendo Switch OLED | 150 | 30");
    const max = Number(parts[1].replace(",","."));
    const minProfit = Number(parts[2].replace(",","."));
    if (!Number.isFinite(max) || max <= 0 || !Number.isFinite(minProfit) || minProfit < 0)
      return reply(chatId, "Prezzi non validi. Inserisci importi numerici in euro, ad esempio: /nuova PS5 | 250 | 40");
    const keywords = parts[0].slice(0,180);
    const { data: created, error } = await admin.from("searches").insert({
      user_id: connection.user_id, name: keywords.slice(0,80), keywords, category:"Gaming",
      max_price:max, min_net_profit:minProfit, min_roi:0, is_active:true, notify_enabled:true
    }).select("id,name").single();
    if (error || !created) return reply(chatId, "Non sono riuscito a salvare la ricerca. Riprova tra poco.");
    return reply(chatId, "✅ Ricerca creata!\n" + created.name + "\nPrezzo massimo: " + max.toFixed(2) + " €\nUtile minimo: " + minProfit.toFixed(2) + " €\nCodice: " + created.id.slice(0,8) + "\n\nNota: riceverai alert quando un annuncio acquisito corrisponde ai filtri.");
  }
  const manageMatch = text.match(/^\/(pausa|attiva|elimina)(?:@\w+)?\s+([a-f0-9-]{4,36})$/i);
  if (manageMatch) {
    const action = manageMatch[1].toLowerCase(), prefix = manageMatch[2];
    const { data: allSearches } = await admin.from("searches").select("id,name,is_active").eq("user_id",connection.user_id);
    const matches = (allSearches ?? []).filter((x:any)=>String(x.id).toLowerCase().startsWith(prefix.toLowerCase()));
    if (!matches.length) return reply(chatId, "Non trovo una ricerca con quel codice. Usa /ricerche.");
    if (matches.length > 1) return reply(chatId, "Codice non univoco. Copia un codice più lungo da /ricerche.");
    const target = matches[0];
    if (action === "elimina") {
      const { error } = await admin.from("searches").delete().eq("id",target.id).eq("user_id",connection.user_id);
      return reply(chatId, error ? "Eliminazione non riuscita." : "🗑 Ricerca eliminata: " + target.name);
    }
    const { error } = await admin.from("searches").update({is_active:action === "attiva",notify_enabled:true}).eq("id",target.id).eq("user_id",connection.user_id);
    return reply(chatId, error ? "Aggiornamento non riuscito." : (action === "attiva" ? "▶️ Ricerca riattivata: " : "⏸ Ricerca sospesa: ") + target.name);
  }
  if (/^\/ricerche(?:@\w+)?$/i.test(text)) {
    const { data } = await admin.from("searches").select("id,name,is_active").eq("user_id", connection.user_id).eq("is_active", true).limit(20);
    return reply(chatId, data?.length ? "Ricerche attive:\n" + data.map((x: any) => "• " + x.name + " [" + String(x.id).slice(0,8) + "]").join("\n") + "\n\nGestisci con /pausa CODICE, /attiva CODICE o /elimina CODICE." : "Non hai ancora ricerche attive. Creane una con /nuova PAROLE | PREZZO_MAX | UTILE_MIN.");
  }
  if (/^\/occasioni(?:@\w+)?$/i.test(text)) {
    const { data } = await admin.from("listings").select("title,price,estimated_net_profit,opportunity_score,url")
      .eq("user_id", connection.user_id).eq("source_code", "vinted_notifications")
      .order("opportunity_score", { ascending: false, nullsFirst: false }).limit(5);
    return reply(chatId, data?.length ? "Ultime occasioni Vinted importate:\n" + data.map((x: any) =>
      "• " + x.title + " — " + Number(x.price).toFixed(2) + " €" +
      (x.estimated_net_profit == null ? "" : " · utile " + Number(x.estimated_net_profit).toFixed(2) + " €") +
      (x.opportunity_score == null ? "" : " · score " + Math.round(Number(x.opportunity_score))) + "\n" + x.url).join("\n\n")
      : "Non ci sono ancora annunci Vinted importati.");
  }
  const items = extract(text);
  if (!items.length) return reply(chatId, "Non ho trovato un annuncio completo. Inoltra un messaggio che contenga link Vinted (/items/...), titolo e prezzo in euro.");
  let imported = 0, alerts = 0, best: string[] = [];
  for (const item of items) {
    try {
      const result = await processListing(admin, connection.user_id, item as any);
      imported++; alerts += result.alertCount;
      best.push(item.title + " — " + item.price.toFixed(2) + " €" +
        (result.profit === null ? " · comparabili insufficienti" : " · utile stimato " + result.profit.toFixed(2) + " € · ROI " + Number(result.roi).toFixed(1) + "% · score " + result.score));
    } catch { /* one bad record must not block other forwarded links */ }
  }
  if (!imported) return reply(chatId, "Non sono riuscito a salvare gli annunci. Riprova con il messaggio originale inoltrato da Vinted.");
  return reply(chatId, "Importazione completata: " + imported + " annuncio/i. Avvisi generati: " + alerts + ".\n\n" + best.join("\n"));
});