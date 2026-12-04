// Staff version of the National Rail departure board (Rail Data Marketplace).
// =========================================================================
// Unlike the public board (next 2 hours only), this one answers for any time
// of day, so cancellations decided early (staff shortages, planned buses…)
// show up hours ahead. It returns full date-times and a different layout, so
// this turns each service into the SAME shape the public board gives us
// (std "20:48", etd "On time" / "20:51" / "Cancelled", subsequentCallingPoints…),
// and the rest of our code doesn't need to know which board it came from.
//
// Secret: RAIL_DATA_STAFF_API_KEY (the product's consumer key). If it isn't
// set, staffKey() is null and callers stay on the public board.

const STAFF_URL =
  "https://api1.raildata.org.uk/1010-live-arrival-and-departure-boards---staff-version1_0/LDBSVWS/api/20220120/GetArrDepBoardWithDetails";

type Json = Record<string, unknown>;

export function staffKey(): string | null {
  return Deno.env.get("RAIL_DATA_STAFF_API_KEY") || null;
}

/** "2026-12-04" + minutes from midnight (UK time) → "20261204T204800" (can run into the next day). */
export function boardTime(londonDate: string, minutes: number): string {
  const [y, m, d] = londonDate.split("-").map(Number);
  const t = new Date(Date.UTC(y, m - 1, d, 0, Math.floor(minutes)));
  const p = (n: number) => String(n).padStart(2, "0");
  return `${t.getUTCFullYear()}${p(t.getUTCMonth() + 1)}${p(t.getUTCDate())}T${p(t.getUTCHours())}${p(t.getUTCMinutes())}00`;
}

/**
 * Departures from `crs` starting at `startMin` (UK minutes today) for `windowMin` minutes,
 * in the public board's shape. Optionally only trains that go on to call at `filterTo`.
 */
export async function fetchStaffBoard(
  apiKey: string,
  crs: string,
  londonDate: string,
  startMin: number,
  windowMin: number,
  filterTo?: string
): Promise<Json[]> {
  const params = new URLSearchParams({
    numRows: "149",
    timeWindow: String(Math.max(1, Math.min(1440, Math.round(windowMin)))),
    services: "P",
  });
  if (filterTo) {
    params.set("filterCRS", filterTo.toUpperCase());
    params.set("filterType", "to");
  }
  const url = `${STAFF_URL}/${crs.toUpperCase()}/${boardTime(londonDate, startMin)}?${params}`;
  const res = await fetch(url, { headers: { "x-apikey": apiKey, Accept: "application/json" } });
  const body = await res.text();
  if (!res.ok) throw new Error(`Rail Data (staff) ${res.status}: ${body.slice(0, 200)}`);
  const data = JSON.parse(body);
  const raw = data?.trainServices ?? [];
  return (Array.isArray(raw) ? raw : [raw]).filter((s: Json) => s?.std).map(toPublicShape);
}

/** "2026-12-04T20:48:00" → "20:48" */
function hm(v: unknown): string | null {
  const m = String(v ?? "").match(/T(\d{2}):(\d{2})/);
  return m ? `${m[1]}:${m[2]}` : null;
}

/** A forecast next to its planned time, worded like the public board. */
function forecast(planned: string | null, expected: string | null, cancelled: boolean, delayed: boolean): string {
  if (cancelled) return "Cancelled";
  if (delayed) return "Delayed";
  if (!expected || expected === planned) return "On time";
  return expected;
}

/** Convert one staff-board service to the public board's layout. */
export function toPublicShape(s: Json): Json {
  const std = hm(s.std);
  const cancelled = s.isCancelled === true;
  const etd = forecast(std, hm(s.etd) ?? hm(s.atd), cancelled, s.departureType === "Delayed");

  const points: Json[] = [];
  for (const raw of (s.subsequentLocations as Json[] | undefined) ?? []) {
    const l = raw as Json;
    if (!l?.crs || l.isPass === true || l.isOperational === true) continue;
    const st = hm(l.sta) ?? hm(l.std);
    const at = hm(l.ata);
    const lc = l.isCancelled === true;
    points.push({
      crs: String(l.crs),
      locationName: l.locationName ?? null,
      st,
      et: at ? null : forecast(st, hm(l.eta) ?? hm(l.etd), lc, l.arrivalType === "Delayed"),
      at,
      isCancelled: lc,
    });
  }

  const dest = Array.isArray(s.destination) ? (s.destination as Json[])[0] : (s.destination as Json | undefined);
  const reason = (r: unknown) => (r && typeof r === "object" ? ((r as Json).value ?? (r as Json).Value ?? null) : r ?? null);
  return {
    serviceID: s.rid ?? s.uid ?? null,
    std,
    etd,
    platform: s.platformIsHidden ? null : s.platform ?? null,
    operator: s.operator ?? null,
    isCancelled: cancelled,
    cancelReason: reason(s.cancelReason),
    delayReason: reason(s.delayReason),
    destination: { location: [{ locationName: dest?.locationName ?? null, crs: dest?.crs ?? null }] },
    subsequentCallingPoints: [{ callingPoint: points }],
  };
}
