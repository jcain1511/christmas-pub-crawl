// Counts our calls to the rail data feeds and emails Jodie when they get close
// to causing trouble (see record_rail_usage in the database for the thresholds).
// Each kind of warning is emailed at most once a day.
//
// Secrets (Edge Functions → Secrets), both needed for the email:
//   RESEND_API_KEY — from resend.com
//   ALERT_EMAIL    — where the warnings go (the address the Resend account uses)
// Without them the counting still happens; there's just no email.

const RAIL_HOST = "api1.raildata.org.uk";

let counts = { requests: 0, errors: 0, rateLimited: 0 };
let patched = false;

/** Start counting rail data calls for this run (wraps fetch once per server instance). */
export function startRailCount() {
  counts = { requests: 0, errors: 0, rateLimited: 0 };
  if (patched) return;
  patched = true;
  const original = globalThis.fetch;
  globalThis.fetch = async (input: Request | URL | string, init?: RequestInit) => {
    const url = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
    if (!url.includes(RAIL_HOST)) return original(input, init);
    counts.requests++;
    try {
      const res = await original(input, init);
      if (res.status === 429) counts.rateLimited++;
      if (!res.ok) counts.errors++;
      return res;
    } catch (e) {
      counts.errors++;
      throw e;
    }
  };
}

const WHY: Record<string, string> = {
  rate_limited: "The rail data feed has started refusing some requests (\"too many requests\").",
  errors: "There have been 10 or more failed requests to the rail data feed today.",
  daily_volume: "Over 50,000 requests to the rail data feed today.",
  busy_minute: "Over 600 requests in a single minute (10 a second).",
};

/** Save this run's counts and email any warnings that have just become due. Never throws. */
// deno-lint-ignore no-explicit-any
export async function finishRailCount(db: any, source: string): Promise<void> {
  try {
    if (counts.requests === 0) return;
    const { data, error } = await db.rpc("record_rail_usage", {
      p_requests: counts.requests,
      p_errors: counts.errors,
      p_rate_limited: counts.rateLimited,
    });
    if (error) throw new Error(error.message);
    const row = Array.isArray(data) ? data[0] : data;
    const due: string[] = row?.due ?? [];
    if (!due.length) return;

    const key = Deno.env.get("RESEND_API_KEY");
    const to = Deno.env.get("ALERT_EMAIL");
    if (!key || !to) {
      console.warn("Rail usage warning (no email set up):", due, row);
      return;
    }
    const lines = [
      ...due.map((d) => `• ${WHY[d] ?? d}`),
      "",
      `Today so far: ${row.requests} requests, ${row.errors} failed, ${row.rate_limited} refused as "too many".`,
      `Busiest single run: ${row.peak_run} requests. (Reported by ${source}.)`,
      "",
      "The app keeps working: near trains fall back to the public board and later ones keep their last status.",
      "If this keeps happening, it's time to switch to checking stations rather than tours (see the notes in live-trains).",
    ];
    await fetch("https://api.resend.com/emails", {
      method: "POST",
      headers: { Authorization: `Bearer ${key}`, "Content-Type": "application/json" },
      body: JSON.stringify({
        from: "Pub Crawl alerts <onboarding@resend.dev>",
        to: [to],
        subject: `🚆 Rail data warning: ${due.map((d) => d.replace("_", " ")).join(", ")}`,
        text: lines.join("\n"),
      }),
    });
  } catch (e) {
    console.error("Rail usage reporting failed:", e instanceof Error ? e.message : e);
  }
}
