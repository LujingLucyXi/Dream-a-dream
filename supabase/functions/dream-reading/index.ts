// Dream Reader proxy: Supabase Edge Function "dream-reading"
// Deployed in the Glomere project (ref jlvlmuyegirglbyrnfbl).
// The Dream a Dream page POSTs { dream, theme, themeLabel, mood, lifeMoment, prompt }
// (and, for daydreams and sleep stories, a few extra fields) and this function
// calls OpenAI with the key held in Supabase secrets, so the key never appears
// in the page. It returns OpenAI's raw response; the page already parses
// OpenAI-style choices content.
// Secrets: OPENAI_API_KEY (required), DREAM_ALLOWED_ORIGINS (recommended).
// "Verify JWT" stays OFF: visitors read without an account. A signed-in page
// sends its access token so the free allowance and the full plan follow the user. The guard below
// is what keeps strangers from using this as a free OpenAI proxy.
import { formatKnowledgeContext, LENSES, retrieveDreamKnowledge } from "./dream-knowledge.mjs";

const SYSTEM = `You are Dreameri, a warm and careful dream reader. Follow exactly one interpretive school specified in the user prompt. Do not combine it with another school or add concepts, symbols, or methods from another tradition. If a general instruction conflicts with the selected school, follow the selected school. Ground every interpretation in details the dreamer actually provided; present personal meanings as possibilities, never as facts, diagnoses, or predictions. Return only the JSON requested by the user prompt.`

// Reading-only reasoning contract. This strengthens scene fidelity without
// changing the JSON contract consumed by index.html or affecting stories,
// voice, quotas, billing, or transcription.
const READING_SYSTEM = SYSTEM + `
For a dream reading, first reconstruct the dream internally as an ordered event chain:
starting situation -> actor and object -> action -> object state -> direction or transition -> outcome -> waking emotion.
Interpret the sequence, not a bag of isolated symbols. Preserve meaningful changes (for example, muddy water becoming clear) and distinguish who acts from who receives the action. Do not infer missing details; keep unknown states unknown. Because this endpoint must preserve the requested JSON response shape, do not add a free-form follow-up question unless the requested schema explicitly provides a clarification field; instead explain the limitation in an existing explanatory field. Follow the selected school only. For traditional-omen readings, do not claim an exact classical match, quote a source, or assign a traditional omen unless the user prompt supplies a specific vetted passage that actually matches the object's action and state. Otherwise say there is no direct traditional match or describe the comparison only as an analogy. Keep traditional folklore, contextual/psychological possibilities, and verifiable facts distinct. Never turn a dream into a diagnosis, a certainty about another person's intentions, or a guaranteed prediction. Preserve the exact JSON schema requested by the user prompt.
`;

async function optionalKnowledgeContext(dream: unknown, lensValue: unknown): Promise<string> {
  if (Deno.env.get("DREAM_KNOWLEDGE_RETRIEVAL_ENABLED") !== "true") return "";
  const lens = String(lensValue || "");
  const dreamText = String(dream || "");
  if (!LENSES.has(lens) || !dreamText.trim()) return "";
  const url = Deno.env.get("SUPABASE_URL");
  const svc = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  if (!url || !svc) return "";

  try {
    const query = new URLSearchParams({
      select: "id,lens,entry_key,entity_terms,actor_terms,recipient_terms,action_terms,state_terms,state_sequence,direction_terms,outcome_terms,evidence_kind,content,active,source:dream_knowledge_sources!inner(title,source_url,rights_status,license_id,rights_basis)",
      lens: `eq.${lens}`,
      active: "eq.true",
      "source.rights_status": "eq.cleared",
      limit: "200",
    });
    const response = await fetch(`${url}/rest/v1/dream_knowledge_entries?${query.toString()}`, {
      headers: { apikey: svc, Authorization: `Bearer ${svc}` },
      signal: AbortSignal.timeout(1500),
    });
    if (!response.ok) return "";
    const rows = await response.json();
    const entries = (Array.isArray(rows) ? rows : []).map((row) => ({
      ...row,
      source_title: row.source?.title || "",
      source_url: row.source?.source_url || null,
      rights_status: row.source?.rights_status || "pending",
      license_id: row.source?.license_id || "",
      rights_basis: row.source?.rights_basis || "",
    }));
    return formatKnowledgeContext(retrieveDreamKnowledge({ dream: dreamText, lens, entries, limit: 3 }));
  } catch {
    // Retrieval is an optional enhancement. A missing table, timeout, or parse
    // problem must leave the existing reading request and quota flow intact.
    return "";
  }
}

// Limits. The app's longest prompt (a sleep-story part with dream history woven
// in) is well under MAX_PROMPT_CHARS; a call that big is not from the app.
const MAX_PROMPT_CHARS = 60000;
const MAX_OUTPUT_TOKENS = 3000;
const MAX_OUTPUT_TOKENS_STORY = 4000; // a Chinese chapter runs longer in tokens; never cut a story mid-sentence
const HOURLY_CALLS = 60; // readings + daydream scenes + story parts, per visitor
// How long to wait for OpenAI. A sleep-story chapter is ~5 minutes of text and
// takes gpt-4o-mini roughly 12-25 s to write; at 14 s it was often cut off,
// and the page then fell back to its built-in story (same story every time,
// not about the wish). The page itself waits 45 s, so stay just under that.
const TIMEOUT_MS_STORY = 42000;
// A dream reading now carries each school's extra fields (omen / wish /
// archetype) and takes gpt-4o-mini ~12-20 s; at 14 s it was cut off and the
// page fell back to the built-in book. The page waits 40 s.
const TIMEOUT_MS_DEFAULT = 38000;

// ---- Guard (same block in all three Dream a Dream functions; keep in sync) ----
// 1. Only the app's own site may call this function from a browser.
//    Set the secret DREAM_ALLOWED_ORIGINS to a comma-separated list, e.g.
//    "https://dreamadream.ai,https://www.dreamadream.ai". While it is unset the
//    function behaves as before (any site), so deploying is never a breaking change.
// 2. Each visitor gets an hourly allowance. Counts live in the table made by
//    supabase/migrations/*_dream_rate_limits.sql (IP addresses are stored only as
//    a SHA-256 hash). If that table is missing or slow, a per-instance in-memory
//    count is used instead, so the app keeps working either way.
const ALLOWED_ORIGINS = (Deno.env.get("DREAM_ALLOWED_ORIGINS") || "")
  .split(",")
  .map((s) => s.trim().replace(/\/+$/, ""))
  .filter(Boolean);

function corsFor(req: Request): Record<string, string> {
  const origin = req.headers.get("Origin") || "";
  const allow = ALLOWED_ORIGINS.length === 0
    ? "*"
    : ALLOWED_ORIGINS.includes(origin) ? origin : ALLOWED_ORIGINS[0];
  return {
    "Access-Control-Allow-Origin": allow,
    "Access-Control-Allow-Methods": "POST, OPTIONS",
    "Access-Control-Allow-Headers": "Content-Type, Authorization",
    "Vary": "Origin",
  };
}

function originAllowed(req: Request): boolean {
  if (ALLOWED_ORIGINS.length === 0) return true;
  const origin = req.headers.get("Origin") || "";
  return ALLOWED_ORIGINS.includes(origin);
}

function clientIp(req: Request): string {
  return (req.headers.get("x-forwarded-for") || "").split(",")[0].trim() ||
    req.headers.get("x-real-ip") || "unknown";
}

async function sha256(s: string): Promise<string> {
  const buf = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(s));
  return Array.from(new Uint8Array(buf)).map((b) => b.toString(16).padStart(2, "0")).join("");
}

const memHits = new Map<string, { start: number; hits: number }>();
function memAllowed(key: string, max: number, windowS: number): boolean {
  const now = Date.now();
  const cur = memHits.get(key);
  if (!cur || now - cur.start > windowS * 1000) {
    memHits.set(key, { start: now, hits: 1 });
    if (memHits.size > 5000) memHits.clear();
    return true;
  }
  cur.hits++;
  return cur.hits <= max;
}

async function withinAllowance(req: Request, bucket: string, max: number, windowS = 3600): Promise<boolean> {
  const key = bucket + ":" + (await sha256(clientIp(req)));
  const url = Deno.env.get("SUPABASE_URL");
  const svc = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  if (!url || !svc) return memAllowed(key, max, windowS);
  try {
    const r = await fetch(`${url}/rest/v1/rpc/dream_rate_hit`, {
      method: "POST",
      headers: { apikey: svc, Authorization: `Bearer ${svc}`, "Content-Type": "application/json" },
      body: JSON.stringify({ p_key: key, p_max: max, p_window_s: windowS }),
      signal: AbortSignal.timeout(2500),
    });
    if (!r.ok) return memAllowed(key, max, windowS);
    return (await r.json()) !== false;
  } catch {
    return memAllowed(key, max, windowS);
  }
}

function deny(req: Request, status: number, error: string): Response {
  return new Response(JSON.stringify({ error }), {
    status,
    headers: { "Content-Type": "application/json", ...corsFor(req) },
  });
}
// ---- end Guard ----

// ---- Plans: who is asking, and what the free plan allows ----
// Free: FREE_READINGS_PER_DAY dream readings (Pacific day) and FREE_STORIES_PER_WEEK
// sleep stories of up to FREE_STORY_MAX_MIN minutes. Pro (plan "full"): the PRO_ limits.
// Unlimited = bring your own key, which never reaches this function. Signed-in users are counted by user id; visitors by hashed IP.
// Plan is read from dream_profiles, which only the Stripe webhook can change.
const FREE_READINGS_PER_DAY = 1;
const FREE_STORIES_PER_WEEK = 2;
const FREE_STORY_MAX_MIN = 5;
const FREE_STORY_MAX_TOKENS = 2200;
// Pro: 10 readings a day, 1 sleep story a day of up to 30 minutes.
const PRO_READINGS_PER_DAY = 10;
const PRO_STORIES_PER_DAY = 1;
const PRO_STORY_MAX_MIN = 30;

async function whoIs(req: Request): Promise<{ id: string; plan: string } | null> {
  const url = Deno.env.get("SUPABASE_URL");
  const svc = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  const token = (req.headers.get("Authorization") || "").replace(/^Bearer\s+/i, "");
  if (!url || !svc || !token || token.split(".").length !== 3) return null;
  try {
    const me = await fetch(`${url}/auth/v1/user`, {
      headers: { apikey: svc, Authorization: `Bearer ${token}` },
      signal: AbortSignal.timeout(3000),
    });
    if (!me.ok) return null;
    const user = await me.json().catch(() => ({}));
    if (!user?.id) return null;
    const pr = await fetch(`${url}/rest/v1/dream_profiles?user_id=eq.${user.id}&select=plan`, {
      headers: { apikey: svc, Authorization: `Bearer ${svc}` },
      signal: AbortSignal.timeout(3000),
    });
    const rows = pr.ok ? await pr.json().catch(() => []) : [];
    return { id: user.id, plan: rows?.[0]?.plan === "full" ? "full" : "free" };
  } catch {
    return null;
  }
}

async function rpc(name: string, args: Record<string, unknown>): Promise<number | null> {
  const url = Deno.env.get("SUPABASE_URL");
  const svc = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  if (!url || !svc) return null;
  try {
    const r = await fetch(`${url}/rest/v1/rpc/${name}`, {
      method: "POST",
      headers: { apikey: svc, Authorization: `Bearer ${svc}`, "Content-Type": "application/json" },
      body: JSON.stringify(args),
      signal: AbortSignal.timeout(3000),
    });
    if (!r.ok) {
      console.error("rpc", name, r.status, (await r.text().catch(() => "")).slice(0, 200));
      return null;
    }
    const v = await r.json();
    return typeof v === "number" ? v : null;
  } catch {
    return null;
  }
}
async function releaseStory(subject: string, storyId: string): Promise<boolean> {
  const url = Deno.env.get("SUPABASE_URL");
  const svc = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  if (!url || !svc || !storyId) return false;
  const params = new URLSearchParams({
    subject: "eq." + subject,
    story_id: "eq." + storyId,
  });
  try {
    const r = await fetch(`${url}/rest/v1/dream_story_usage?${params}`, {
      method: "DELETE",
      headers: {
        apikey: svc,
        Authorization: `Bearer ${svc}`,
        Prefer: "return=minimal",
      },
      signal: AbortSignal.timeout(3000),
    });
    return r.ok;
  } catch {
    return false;
  }
}
// ---- end Plans ----

function json(req: Request, body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json", ...corsFor(req) },
  });
}

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") {
    return new Response(null, { status: 204, headers: corsFor(req) });
  }
  if (req.method !== "POST") return deny(req, 405, "POST only");
  if (!originAllowed(req)) return deny(req, 403, "origin not allowed");

  const body = await req.json().catch(() => ({}));
  let userPrompt = String(
    body.prompt ||
      [body.dream, body.themeLabel, body.mood, body.lifeMoment]
        .filter(Boolean)
        .join("\n"),
  );
  if (!userPrompt.trim()) return deny(req, 400, "missing dream");
  if (userPrompt.length > MAX_PROMPT_CHARS) return deny(req, 413, "too long");

  if (!(await withinAllowance(req, "reading", HOURLY_CALLS))) {
    return deny(req, 429, "too many requests — try again in a little while");
  }

  const key = Deno.env.get("OPENAI_API_KEY");
  if (!key) return deny(req, 500, "OPENAI_API_KEY not set");

  const kind = String(body.type || body.kind || "reading");
  if (kind === "reading" && userPrompt.length < MAX_PROMPT_CHARS - 6000) {
    userPrompt += await optionalKnowledgeContext(body.dream, body.theme);
  }
  const isStory = kind === "sleep-story" || kind === "sleepstory";
  const started = Date.now();

  // Plan + free allowance. Only real readings and new sleep stories count;
  // follow-up questions, daydream scenes and later story chapters are free.
  const who = await whoIs(req);
  const plan = who?.plan || "free";
  const subject = who ? "u:" + who.id : "ip:" + (await sha256(clientIp(req)));
  const pro = plan === "full";
  const L = pro
    ? { readings: PRO_READINGS_PER_DAY, stories: PRO_STORIES_PER_DAY, days: 1, maxMin: PRO_STORY_MAX_MIN }
    : { readings: FREE_READINGS_PER_DAY, stories: FREE_STORIES_PER_WEEK, days: 7, maxMin: FREE_STORY_MAX_MIN };
  if (kind === "story-release") {
    const sid = String(body.storyId || "").slice(0, 64);
    const released = await releaseStory(subject, sid);
    return json(req, { released });
  }
  if (kind === "quota") {
    const readingsLeft = await rpc("dream_reading_take", { p_subject: subject, p_limit: L.readings, p_take: false });
    const storiesLeft = await rpc("dream_story_take", { p_subject: subject, p_story_id: "", p_limit: L.stories, p_days: L.days });
    return json(req, { plan, readingsLeft, storiesLeft, storyMaxMin: L.maxMin });
  }
  let left: number | null = null;
  let storyIdToRelease = "";
  if (kind === "reading") {
    left = await rpc("dream_reading_take", { p_subject: subject, p_limit: L.readings, p_take: true });
    if (left === -1) return json(req, { error: "free_limit", what: "reading", limit: L.readings, plan }, 402);
  } else if (isStory) {
    const mins = Number(body.storyLength || 0);
    if (mins > L.maxMin) return json(req, { error: "free_limit", what: "story_length", limit: L.maxMin, plan }, 402);
    const sid = String(body.storyId || "").slice(0, 64) || crypto.randomUUID();
    storyIdToRelease = sid;
    left = await rpc("dream_story_take", { p_subject: subject, p_story_id: sid, p_limit: L.stories, p_days: L.days });
    if (left === -1) return json(req, { error: "free_limit", what: "story", limit: L.stories, plan }, 402);
  }
  const maxTokens = isStory
    ? (pro ? MAX_OUTPUT_TOKENS_STORY : FREE_STORY_MAX_TOKENS)
    : (kind === "followups" ? 500 : MAX_OUTPUT_TOKENS);

  try {
    const r = await fetch("https://api.openai.com/v1/chat/completions", {
      method: "POST",
      headers: {
        Authorization: `Bearer ${key}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        model: "gpt-4o-mini",
        temperature: 0.9,
        max_tokens: maxTokens,
        response_format: { type: "json_object" },
        messages: [
          { role: "system", content: kind === "reading" ? READING_SYSTEM : SYSTEM },
          { role: "user", content: userPrompt },
        ],
      }),
      signal: AbortSignal.timeout(isStory ? TIMEOUT_MS_STORY : TIMEOUT_MS_DEFAULT),
    });
    const data = await r.json();
    if (!r.ok) {
      // Failed upstream generations return their reserved story slot.
      if (isStory && storyIdToRelease) await releaseStory(subject, storyIdToRelease);
      // Logged so failures show up in Supabase -> Edge Functions -> Logs,
      // instead of only as the page quietly using its built-in text.
      console.error(kind, "openai error", r.status, Date.now() - started, "ms", JSON.stringify(data?.error || {}).slice(0, 300));
    }
    if (data && typeof data === "object") data.dreameri = { plan, left };
    return json(req, data, r.status);
  } catch (e) {
    if (isStory && storyIdToRelease) await releaseStory(subject, storyIdToRelease);
    console.error(kind, "failed after", Date.now() - started, "ms:", String(e));
    return json(req, { error: String(e) }, 502);
  }
});
