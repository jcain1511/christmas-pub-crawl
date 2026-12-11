/**
 * The end-of-day round-up: how the day added up (hours in the pub, on trains,
 * walking), worked out from the plan's timings. Pure, so it's easy to test.
 */
import type { Connection, Plan } from "../engine/schedule";

/** "Planned with …" at the bottom of the round-up; empty for none. */
export const APP_NAME = "Chugalong";

export interface RoundUp {
  pubs: { name: string; town: string | null }[];
  skipped: number;
  towns: number;
  pubMinutes: number;
  trainMinutes: number;
  trains: number;
  walkMinutes: number;
}

interface Timings {
  nodes: { arrive: number | null; leave: number | null }[];
  connections: { dep?: number | null; arr?: number | null }[];
}

export function roundUp(plan: Plan, schedule: Timings, done: Record<string, boolean>, skipped: Record<string, boolean>): RoundUp {
  // How far the day got: up to the last stop ticked off (or the end, if every pub's done).
  const pubIdx = plan.nodes.map((n, i) => (n.type === "pub" ? i : -1)).filter((i) => i >= 0);
  const allDone = pubIdx.every((i) => done[plan.nodes[i].id]);
  let reached = -1;
  plan.nodes.forEach((n, i) => {
    if (done[n.id]) reached = i;
  });
  if (allDone) reached = plan.nodes.length - 1;

  const pubs: RoundUp["pubs"] = [];
  let pubMinutes = 0;
  let skippedCount = 0;
  for (const i of pubIdx) {
    const n = plan.nodes[i];
    if (!done[n.id]) continue;
    if (skipped[n.id]) {
      skippedCount++;
      continue;
    }
    pubs.push({ name: n.name, town: n.town ?? null });
    const t = schedule.nodes[i];
    if (t?.arrive != null && t.leave != null) pubMinutes += Math.max(0, t.leave - t.arrive);
  }

  let trainMinutes = 0;
  let trains = 0;
  let walkMinutes = 0;
  plan.connections.forEach((c: Connection, i) => {
    if (i >= reached) return; // not travelled (yet)
    if (c.kind === "walk") {
      walkMinutes += c.minutes;
      return;
    }
    walkMinutes += (c.walkToStation ?? 0) + (c.walkFromStation ?? 0);
    const t = schedule.connections[i];
    const dep = t?.dep ?? c.train.scheduledDep;
    const arr = t?.arr ?? c.train.scheduledArr;
    if (!c.train.cancelled) {
      trains++;
      trainMinutes += Math.max(0, (arr - dep + 1440) % 1440);
    }
  });

  return {
    pubs,
    skipped: skippedCount,
    towns: new Set(pubs.map((p) => p.town).filter(Boolean)).size,
    pubMinutes,
    trainMinutes,
    trains,
    walkMinutes,
  };
}

/** "3h 20m", "45m", "2h". */
export function hoursMins(m: number): string {
  const h = Math.floor(m / 60);
  const r = Math.round(m % 60);
  if (!h) return `${r}m`;
  return r ? `${h}h ${r}m` : `${h}h`;
}

/** The round-up as a message, for WhatsApp and the like. */
export function roundUpText(name: string, date: string, r: RoundUp): string {
  const lines = [
    `🍻 ${name} · ${date}`,
    `${r.pubs.length} ${r.pubs.length === 1 ? "pub" : "pubs"}${r.towns > 1 ? ` in ${r.towns} towns` : ""}`,
    `🍺 ${hoursMins(r.pubMinutes)} in the pub`,
    `🚆 ${hoursMins(r.trainMinutes)} on ${r.trains} ${r.trains === 1 ? "train" : "trains"}`,
    `🚶 ${hoursMins(r.walkMinutes)} walking`,
    "",
    `Calling at: ${r.pubs.map((p) => (p.town ? `${p.town} (${p.name})` : p.name)).join(" · ")}`,
    ...(APP_NAME ? ["", `Planned with ${APP_NAME}`] : []),
  ];
  return lines.join("\n");
}
