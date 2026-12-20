import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

type IncomingListing = {
  source_code: string;
  external_id?: string | null;
  url: string;
  title: string;
  description?: string | null;
  price: number;
  currency?: string;
  condition?: string | null;
  location?: string | null;
  image_url?: string | null;
  published_at?: string | null;
  product_label?: string;
};

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};
const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, "content-type": "application/json", "cache-control": "no-store" },
  });

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  if (req.method !== "POST") return json({ error: "method_not_allowed" }, 405);

  const authHeader = req.headers.get("Authorization");
  if (!authHeader) return json({ error: "missing_authorization" }, 401);

  const supabaseUrl = Deno.env.get("SUPABASE_URL");
  const anonKey = Deno.env.get("SUPABASE_ANON_KEY");
  if (!supabaseUrl || !anonKey) return json({ error: "server_not_configured" }, 500);

  const supabase = createClient(supabaseUrl, anonKey, {
    global: { headers: { Authorization: authHeader } },
    auth: { persistSession: false, autoRefreshToken: false },
  });

  const { data: userData, error: userError } = await supabase.auth.getUser();
  if (userError || !userData.user) return json({ error: "unauthorized" }, 401);

  let payload: { items?: IncomingListing[] };
  try { payload = await req.json(); } catch { return json({ error: "invalid_json" }, 400); }

  const items = payload.items;
  if (!Array.isArray(items) || items.length < 1 || items.length > 100) {
    return json({ error: "items_must_contain_1_to_100_records" }, 400);
  }

  const saved = [];
  const rejected = [];

  for (let i = 0; i < items.length; i++) {
    const item = items[i];
    if (!item || typeof item.source_code !== "string" ||
        typeof item.url !== "string" || !/^https?:\/\//i.test(item.url) ||
        typeof item.title !== "string" || !item.title.trim() ||
        typeof item.price !== "number" || !Number.isFinite(item.price) || item.price < 0) {
      rejected.push({ index: i, reason: "invalid_required_fields" });
      continue;
    }

    const row = {
      user_id: userData.user.id,
      source_code: item.source_code.trim().toLowerCase().slice(0, 40),
      external_id: item.external_id ?? null,
      url: item.url,
      title: item.title.trim().slice(0, 500),
      description: item.description ?? null,
      price: item.price,
      currency: item.currency ?? "EUR",
      condition: item.condition ?? null,
      location: item.location ?? null,
      image_url: item.image_url ?? null,
      published_at: item.published_at ?? null,
      status: "active",
      last_seen_at: new Date().toISOString(),
      raw_data: { imported_by: "flipradar_ingest", product_label: item.product_label ?? null },
    };

    let write;
    if (row.external_id) {
      write = await supabase.from("listings")
        .upsert(row, { onConflict: "user_id,source_code,external_id" })
        .select("id,title,price,source_code,url")
        .single();
    } else {
      write = await supabase.from("listings")
        .insert(row)
        .select("id,title,price,source_code,url")
        .single();
    }

    if (write.error || !write.data) {
      rejected.push({ index: i, reason: write.error?.message ?? "save_failed" });
      continue;
    }

    let analysis: Record<string, unknown> = { status: "insufficient_data" };
    const label = (item.product_label ?? item.title).trim();
    const { data: comps, error: compError } = await supabase
      .from("price_observations")
      .select("observed_price")
      .eq("user_id", userData.user.id)
      .eq("observation_type", "sold_confirmed")
      .ilike("product_label", label)
      .order("observed_at", { ascending: false })
      .limit(30);

    if (!compError && comps && comps.length >= 3) {
      const prices = comps.map((x: { observed_price: number }) => Number(x.observed_price))
        .filter((x: number) => Number.isFinite(x) && x > 0).sort((a: number,b: number) => a-b);
      if (prices.length >= 3) {
        const mid = Math.floor(prices.length / 2);
        const median = prices.length % 2 ? prices[mid] : (prices[mid-1] + prices[mid]) / 2;
        const estimatedProfit = median * 0.90 - Number(item.price) - 5;
        const roi = estimatedProfit / (Number(item.price) + 5) * 100;
        const score = Math.max(0, Math.min(100, Math.round(
          Math.max(0, Math.min(70, roi * 0.7)) +
          Math.max(0, Math.min(30, estimatedProfit / Math.max(median, 1) * 100))
        )));
        const update = await supabase.from("listings").update({
          estimated_resale_price: Number(median.toFixed(2)),
          estimated_net_profit: Number(estimatedProfit.toFixed(2)),
          estimated_roi: Number(roi.toFixed(2)),
          opportunity_score: score,
          analysis_status: "analyzed",
        }).eq("id", write.data.id);
        if (!update.error) analysis = {
          status: "analyzed", estimated_resale_price: Number(median.toFixed(2)),
          estimated_net_profit: Number(estimatedProfit.toFixed(2)),
          estimated_roi: Number(roi.toFixed(2)), opportunity_score: score,
          sold_comparables: prices.length,
        };
      }
    }
    saved.push({ ...write.data, analysis });
  }
  return json({ saved_count: saved.length, rejected_count: rejected.length, saved, rejected });
});
