/**
 * Nightly timetable import (runs in GitHub Actions).
 *
 * 1. Downloads Network Rail's daily SCHEDULE extract (all operators) and the
 *    CORPUS location list, using NR_USERNAME / NR_PASSWORD.
 * 2. Keeps passenger trains that call at 2+ South East stations in the next
 *    4 weeks, with only their public calls at those stations.
 * 3. Replaces the timetable tables in one go, using TIMETABLE_DB_URL (a
 *    login that can only write the timetable).
 *
 * No packages needed: Node's own fetch, gunzip and readline, plus psql.
 */
import { createReadStream, createWriteStream, readFileSync, writeFileSync } from "node:fs";
import { createGunzip } from "node:zlib";
import { createInterface } from "node:readline";
import { pipeline } from "node:stream/promises";
import { Readable } from "node:stream";
import { execFileSync } from "node:child_process";

const BASE = "https://publicdatafeeds.networkrail.co.uk/ntrod";
const SCHEDULE_URL = `${BASE}/CifFileAuthenticate?type=CIF_ALL_FULL_DAILY&day=toc-full`;
const CORPUS_URL = `${BASE}/SupportingFileAuthenticate?type=CORPUS`;
const DAYS_AHEAD = 29; // trains can be chosen 4 weeks before a tour (+1 day so the last day is whole)
const WORK = process.env.RUNNER_TEMP ?? "/tmp";

const { NR_USERNAME, NR_PASSWORD, TIMETABLE_DB_URL } = process.env;
if ((!NR_USERNAME || !NR_PASSWORD) && !process.env.LOCAL_SCHEDULE) throw new Error("NR_USERNAME / NR_PASSWORD secrets are missing");
const auth = "Basic " + Buffer.from(`${NR_USERNAME}:${NR_PASSWORD}`).toString("base64");

const SE = new Set(JSON.parse(readFileSync(new URL("./stations.json", import.meta.url), "utf8")));

async function download(url, file) {
  const res = await fetch(url, { headers: { Authorization: auth }, redirect: "follow" });
  if (!res.ok) throw new Error(`Download failed ${res.status} ${res.statusText} for ${url.split("?")[1]}`);
  await pipeline(Readable.fromWeb(res.body), createWriteStream(file));
  console.log(`Downloaded ${url.split("?")[1]}`);
}

/** Read a .gz file line by line (works whether or not it's actually gzipped). */
function lines(file) {
  const head = readFileSync(file).subarray(0, 2);
  const gz = head[0] === 0x1f && head[1] === 0x8b;
  const input = createReadStream(file);
  return createInterface({ input: gz ? input.pipe(createGunzip()) : input, crlfDelay: Infinity });
}

const iso = (d) => d.toISOString().slice(0, 10);
const today = new Date();
const from = iso(today);
const to = iso(new Date(today.getTime() + DAYS_AHEAD * 86400000));

/** "1432" or "1432H" → minutes. */
function minutes(t) {
  if (!t || !/^\d{4}/.test(t)) return null;
  const m = Number(t.slice(0, 2)) * 60 + Number(t.slice(2, 4));
  return m;
}

const titleCase = (s) =>
  s
    .toLowerCase()
    .replace(/\b([a-z])/g, (c) => c.toUpperCase())
    .replace(/\bSt\b/g, "St")
    .trim();

async function main() {
  const schedFile = `${WORK}/schedule.json.gz`;
  const corpusFile = `${WORK}/corpus.json.gz`;
  // (LOCAL_* lets the script be tested with sample files instead of downloading.)
  const corpusPath = process.env.LOCAL_CORPUS ?? corpusFile;
  const schedPath = process.env.LOCAL_SCHEDULE ?? schedFile;
  if (!process.env.LOCAL_CORPUS) await download(CORPUS_URL, corpusFile);
  if (!process.env.LOCAL_SCHEDULE) await download(SCHEDULE_URL, schedFile);

  // TIPLOC → CRS and names.
  let corpusText = "";
  for await (const l of lines(corpusPath)) corpusText += l;
  const corpus = JSON.parse(corpusText).TIPLOCDATA;
  const crsOf = new Map();
  const nameOf = new Map();
  for (const c of corpus) {
    if (!c.TIPLOC?.trim()) continue;
    const crs = c["3ALPHA"]?.trim();
    if (crs) crsOf.set(c.TIPLOC.trim(), crs);
    if (c.NLCDESC?.trim()) nameOf.set(c.TIPLOC.trim(), titleCase(c.NLCDESC));
  }
  console.log(`CORPUS: ${crsOf.size} locations with station codes`);

  // Pass 1: every schedule in the date window, cut down to its South East calls.
  const all = [];
  const keepUid = new Set();
  let read = 0;
  for await (const line of lines(schedPath)) {
    if (!line.startsWith('{"JsonScheduleV1"')) continue;
    read++;
    const s = JSON.parse(line).JsonScheduleV1;
    if (s.transaction_type && s.transaction_type !== "Create") continue;
    const start = s.schedule_start_date;
    const end = s.schedule_end_date;
    if (end < from || start > to) continue;
    const seg = s.schedule_segment ?? {};
    const locs = seg.schedule_location ?? [];
    const calls = [];
    let last = -1;
    let dayAdd = 0;
    for (const l of locs) {
      const crs = crsOf.get(l.tiploc_code?.trim());
      let arr = l.location_type === "LO" ? null : minutes(l.public_arrival);
      let dep = l.location_type === "LT" ? null : minutes(l.public_departure);
      // Keep times running forward past midnight.
      const fix = (m) => {
        if (m == null) return null;
        let v = m + dayAdd;
        if (v < last - 60) {
          dayAdd += 1440;
          v += 1440;
        }
        last = Math.max(last, v);
        return v;
      };
      arr = fix(arr);
      dep = fix(dep);
      if (!crs || !SE.has(crs) || (arr == null && dep == null)) continue;
      calls.push({ crs, arr, dep });
    }
    const lastLoc = locs[locs.length - 1];
    const rec = {
      uid: s.CIF_train_uid,
      stp: s.CIF_stp_indicator,
      start,
      end,
      days: s.schedule_days_runs,
      toc: s.atoc_code ?? "",
      isBus: s.train_status === "B" || s.train_status === "5" || ["BR", "BS"].includes(seg.CIF_train_category),
      dest: lastLoc ? (nameOf.get(lastLoc.tiploc_code?.trim()) ?? "") : "",
      calls,
    };
    all.push(rec);
    if (calls.length >= 2) keepUid.add(rec.uid);
  }
  console.log(`Read ${read} schedules; ${all.length} in the next ${DAYS_AHEAD} days; ${keepUid.size} trains call at 2+ South East stations`);

  // Pass 2: keep every schedule of those trains (so overlays and cancellations still apply).
  const esc = (v) => (v == null ? "" : /[",\n]/.test(String(v)) ? `"${String(v).replace(/"/g, '""')}"` : String(v));
  const svcRows = [];
  const callRows = [];
  let id = 0;
  for (const r of all) {
    if (!keepUid.has(r.uid)) continue;
    id++;
    svcRows.push([id, r.uid, r.stp, r.start, r.end, r.days, r.toc, r.isBus, r.dest].map(esc).join(","));
    r.calls.forEach((c, i) => callRows.push([id, i, c.crs, c.arr, c.dep].map(esc).join(",")));
  }
  writeFileSync(`${WORK}/services.csv`, svcRows.join("\n") + "\n");
  writeFileSync(`${WORK}/calls.csv`, callRows.join("\n") + "\n");
  console.log(`Writing ${svcRows.length} schedules and ${callRows.length} calls`);

  if (!TIMETABLE_DB_URL) {
    console.log("TIMETABLE_DB_URL not set: stopping before loading (dry run).");
    return;
  }
  if (svcRows.length < 500) throw new Error("Suspiciously few trains, so not replacing the timetable");

  // Replace everything in one transaction: the app sees the old timetable until it's done.
  const sql = `
-- COPY can't write straight into tables with row-level security, so load into
-- temporary copies first, then insert (which the loader's policies allow).
create temp table svc_load (like timetable.services) on commit drop;
create temp table calls_load (like timetable.calls) on commit drop;
\\copy svc_load (id, uid, stp, start_date, end_date, days, toc, is_bus, dest) from '${WORK}/services.csv' with (format csv)
\\copy calls_load (service_id, seq, crs, arr_min, dep_min) from '${WORK}/calls.csv' with (format csv)
truncate timetable.calls, timetable.services;
insert into timetable.services (id, uid, stp, start_date, end_date, days, toc, is_bus, dest)
  select id, uid, stp, start_date, end_date, days, toc, is_bus, dest from svc_load;
insert into timetable.calls (service_id, seq, crs, arr_min, dep_min)
  select service_id, seq, crs, arr_min, dep_min from calls_load;
delete from timetable.meta where key in ('loaded', 'valid_to');
insert into timetable.meta (key, value) values ('loaded', '${new Date().toISOString()}'), ('valid_to', '${to}');
`;
  writeFileSync(`${WORK}/load.sql`, sql);
  execFileSync("psql", [TIMETABLE_DB_URL, "-v", "ON_ERROR_STOP=1", "-1", "-q", "-f", `${WORK}/load.sql`], { stdio: "inherit" });
  console.log("Timetable loaded ✔");
}

main().catch((e) => {
  console.error(e.message ?? e);
  process.exit(1);
});
