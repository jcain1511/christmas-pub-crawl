import { useCallback, useEffect, useState } from "react";
import { webSheetWidth } from "./Sheet";
import { ActivityIndicator, Modal, Pressable, ScrollView, StyleSheet, Text, View } from "react-native";
import { Alert } from "./dialog";
import { computeSchedule, duration, formatHHMM, mins, parseHHMM, toTimeline, type Connection, type Plan } from "../engine/schedule";
import { changeTrain, getTrainOptions, type TrainOption } from "./api";
import { trainsBetween } from "./builder/builderApi";
import { C } from "./theme";

type TrainConn = Extract<Connection, { kind: "train" }>;

/** How long you'd get in the pub before and after this leg, if it used a different train. */
export function pubTimesWith(plan: Plan, legIndex: number, o: TrainOption) {
  const leg = plan.connections[legIndex];
  if (leg.kind !== "train") return null;
  const ref = leg.train.scheduledDep;
  const dep = toTimeline(parseHHMM(o.dep)!, ref);
  const arr = toTimeline(parseHHMM(o.arr!)!, dep);
  const live = (t: string | null, near: number) => (t ? toTimeline(parseHHMM(t)!, near) : null);
  const swapped: Plan = {
    ...plan,
    connections: plan.connections.map((c, i) =>
      i === legIndex && c.kind === "train"
        ? {
            ...c,
            train: {
              ...c.train,
              scheduledDep: dep,
              scheduledArr: arr,
              expectedDep: live(o.expectedDep, dep),
              expectedArr: live(o.expectedArr, arr),
              cancelled: o.cancelled,
            },
          }
        : c
    ),
  };
  const s = computeSchedule(swapped);
  const now = computeSchedule(plan);
  const at = (k: number) =>
    // (The last stop has no train to catch, so its time isn't fixed.)
    plan.nodes[k]?.type === "pub" && plan.connections[k] != null && s.nodes[k].stayMinutes != null
      ? { name: pubName(plan, k), stay: s.nodes[k].stayMinutes!, was: now.nodes[k].stayMinutes }
      : null;
  return { before: at(legIndex), after: at(legIndex + 1) };
}

function pubName(plan: Plan, k: number) {
  const n = plan.nodes[k];
  return n.name.startsWith("Pub to choose") ? `The pub in ${n.town ?? "town"}` : n.name;
}

function describeStay(p: { name: string; stay: number; was: number | null }) {
  const diff = p.was != null ? p.stay - p.was : 0;
  const change = diff === 0 ? "" : diff > 0 ? ` (+${mins(diff)})` : ` (−${mins(-diff)})`;
  return `${p.name}: ${p.stay <= 0 ? "no time!" : duration(p.stay)}${change}`;
}

/**
 * Admin only: pick a different train for one leg. Lists trains from the same
 * station that also call at the next stop, leaving within an hour either side
 * of the planned train. Choosing one updates everyone's timetable.
 */
/** Has this train (HH:MM today) already left? */
function trainGone(dep: string): boolean {
  const d = new Date();
  return parseHHMM(dep)! < d.getHours() * 60 + d.getMinutes() - 1;
}

export function TrainPicker(props: {
  crawlId: string;
  conn: TrainConn;
  plan: Plan;
  legIndex: number;
  names: Record<string, string>;
  onClose: () => void;
  onChanged: () => void;
  /** More than 2 hours before the train: offer the timetable for this date (no live running yet). */
  timetableDate?: string;
  /** When live running starts showing for this train, e.g. "12:56". */
  liveFrom?: string;
}) {
  const { crawlId, conn, plan, legIndex, names, onClose, onChanged, timetableDate, liveFrom } = props;
  const t = conn.train;
  const from = names[t.fromCrs] ?? t.fromCrs;
  const to = names[t.toCrs] ?? t.toCrs;
  const current = formatHHMM(t.scheduledDep);
  const original =
    t.originalDep != null && t.originalArr != null
      ? { dep: formatHHMM(t.originalDep), arr: formatHHMM(t.originalArr) }
      : null;

  const [options, setOptions] = useState<TrainOption[] | null>(null);
  // On the day: timetabled trains beyond the live board's 2 hours, so there's always a later option to see.
  const [later, setLater] = useState<TrainOption[]>([]);
  const [note, setNote] = useState<string | null>(null);
  // The server has live times for the whole day (staff feed), however far ahead.
  const [fullDay, setFullDay] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const load = useCallback(async () => {
    setError(null);
    setOptions(null);
    setLater([]);
    try {
      if (timetableDate) {
        // With the full-day (staff) feed on the server, live times reach this far ahead too.
        try {
          const r = await getTrainOptions({ crawlId, from: t.fromCrs, to: t.toCrs, dep: current });
          if (r.fullDay) {
            setFullDay(true);
            setOptions(r.options);
            setNote(null);
            return;
          }
        } catch {
          // Use the timetable below.
        }
        const all = await trainsBetween(t.fromCrs, t.toCrs, timetableDate);
        const d = new Date();
        const now = d.getHours() * 60 + d.getMinutes();
        const base = parseHHMM(current)!;
        setOptions(
          all
            .filter((o) => Math.abs(o.dep - base) <= 90)
            .map((o) => ({
              dep: formatHHMM(o.dep),
              arr: formatHHMM(o.arr),
              expectedDep: null,
              expectedArr: null,
              delayMin: null,
              cancelled: false,
              status: null,
              platform: null,
              destination: o.dest,
              operator: null,
              minsAway: o.dep - now,
            }))
        );
        setNote("Timetable times. Delays, cancellations and platforms show from 2 hours before each train.");
        return;
      }
      // If the planned train has already gone (e.g. running late in the pub), look ahead from now
      // instead: everything up to 2½ hours from now, rather than around a train that's left.
      const d0 = new Date();
      const now0 = d0.getHours() * 60 + d0.getMinutes();
      const anchor = trainGone(current) ? now0 + 60 : parseHHMM(current)!;
      const r = await getTrainOptions({ crawlId, from: t.fromCrs, to: t.toCrs, dep: formatHHMM(anchor) });
      setOptions(r.options);
      setNote(r.note);
      setFullDay(!!r.fullDay);
      if (r.fullDay) return; // every train in the window already has live times
      // Later trains from the timetable: past the end of the live board, within the same window.
      try {
        const today = new Date().toLocaleDateString("en-CA", { timeZone: "Europe/London" });
        const d = new Date();
        const now = d.getHours() * 60 + d.getMinutes();
        const base = anchor;
        const lastLive = Math.max(now + 120, ...r.options.map((o) => parseHHMM(o.dep) ?? 0));
        const all = await trainsBetween(t.fromCrs, t.toCrs, today);
        setLater(
          all
            .filter((o) => o.dep > lastLive && o.dep - base <= 90)
            .map((o) => ({
              dep: formatHHMM(o.dep),
              arr: formatHHMM(o.arr),
              expectedDep: null,
              expectedArr: null,
              delayMin: null,
              cancelled: false,
              status: null,
              platform: null,
              destination: o.dest,
              operator: null,
              minsAway: o.dep - now,
            }))
        );
      } catch {
        // Fine without them: the live list still shows.
      }
    } catch (e) {
      setError(e instanceof Error ? e.message : "Couldn't get live trains.");
    }
  }, [crawlId, t.fromCrs, t.toCrs, current, timetableDate, liveFrom]);

  useEffect(() => {
    load();
  }, [load]);

  const choose = (dep: string, arr: string, label: string, times?: ReturnType<typeof pubTimesWith>) =>
    Alert.alert(
      `Switch to the ${dep}?`,
      [
        label,
        times?.before || times?.after ? "\nTime in the pubs:" : "",
        times?.before ? `🍺 ${describeStay(times.before)}` : "",
        times?.after ? `🍺 ${describeStay(times.after)}` : "",
        "\nEveryone's timetable and alerts will update.",
      ]
        .filter(Boolean)
        .join("\n"),
      [
      { text: "Cancel", style: "cancel" },
      {
        text: "Switch",
        onPress: async () => {
          setSaving(true);
          try {
            await changeTrain(conn.train.connectionId!, { dep, arr }, original ?? { dep: current, arr: formatHHMM(t.scheduledArr) });
            onChanged();
            onClose();
          } catch {
            Alert.alert("Not saved", "Couldn't change the train. Check your signal and try again.");
          } finally {
            setSaving(false);
          }
        },
      },
    ]
    );

  const originalCancelled = !!original && !!options?.some((o) => o.dep === original.dep && o.cancelled);
  // On the day, once the original has left there's nothing to go back to.
  const originalGone =
    !!original && !timetableDate && parseHHMM(original.dep)! < new Date().getHours() * 60 + new Date().getMinutes() - 1;

  // The train you're on now, pinned at the top. From the list if it's there; otherwise from the plan.
  const listed = options?.find((o) => o.dep === current) ?? later.find((o) => o.dep === current);
  const currentOpt: TrainOption = listed ?? {
    dep: current,
    arr: formatHHMM(t.scheduledArr),
    expectedDep: t.expectedDep != null ? formatHHMM(t.expectedDep) : null,
    expectedArr: null,
    delayMin: t.expectedDep != null ? t.expectedDep - t.scheduledDep : null,
    cancelled: !!t.cancelled,
    status: null,
    platform: t.platform ?? null,
    destination: null,
    operator: null,
    minsAway: -1,
  };
  const currentNotLive = listed
    ? options?.includes(listed)
      ? !!timetableDate && !fullDay
      : true // from the not-live-yet list
    : t.expectedDep == null && !t.cancelled;

  const row = (o: TrainOption, notLive: boolean) => {
    const isCurrent = o.dep === current;
    const isOriginal = original?.dep === o.dep;
    const late = !o.cancelled && (o.delayMin ?? 0) > 0;
    const disabled = o.cancelled || isCurrent || saving || !o.arr;
    const times = o.arr && !o.cancelled ? pubTimesWith(plan, legIndex, o) : null;
    return (
      <Pressable
        key={o.dep + (o.destination ?? "")}
        disabled={disabled}
        onPress={() =>
          choose(
                        o.dep,
                        o.arr!,
                        `${from} ${o.dep} → ${to} ${o.arr}${o.platform ? ` · Platform ${o.platform}` : ""}` +
                          (notLive && !timetableDate
                            ? "\n\n⚠️ Not on the live board yet, so we can't see if it's running. Check National Rail before you rely on it."
                            : ""),
                        times
                      )
        }
        style={({ pressed }) => [styles.row, isCurrent && styles.rowCurrent, pressed && { opacity: 0.6 }, o.cancelled && { opacity: 0.5 }]}
      >
        <View style={{ width: 64 }}>
          <Text style={[styles.time, o.cancelled && styles.struck, late && styles.struckSoft]}>{o.dep}</Text>
          {late && <Text style={styles.late}>{o.expectedDep}</Text>}
        </View>
        <View style={{ flex: 1 }}>
          <Text style={styles.rowMain}>
            Arrives {to} {o.expectedArr && o.expectedArr !== o.arr ? `${o.expectedArr} (due ${o.arr})` : o.arr ?? "?"}
          </Text>
          <Text style={styles.rowSub}>
            {o.destination ? `To ${o.destination}` : ""}
            {o.platform ? ` · Platform ${o.platform}` : ""}
            {!o.cancelled && o.minsAway >= 0 ? ` · in ${o.minsAway >= 60 ? duration(o.minsAway) : mins(o.minsAway)}` : ""}
          </Text>
          {times && (times.before || times.after) && (
            <Text style={styles.pubs}>
              🍺 {[times.before, times.after].filter(Boolean).map((p) => (p!.stay <= 0 ? "no time!" : duration(p!.stay))).join(" · then ")}
            </Text>
          )}
          {(isCurrent || isOriginal) && (
            <Text style={styles.tag}>{isCurrent ? "✓ Current plan" : "Original plan"}</Text>
          )}
        </View>
        {notLive ? (
          <View style={[styles.chip, styles.later]}>
            <Text style={[styles.chipText, styles.laterText]}>Timetable</Text>
          </View>
        ) : (
          <View style={[styles.chip, o.cancelled ? styles.red : late ? styles.amber : styles.green]}>
            <Text style={styles.chipText}>{o.cancelled ? "Cancelled" : late ? `+${mins(o.delayMin!)}` : "On time"}</Text>
          </View>
        )}
      </Pressable>
    );
  };

  return (
    <Modal animationType="slide" transparent visible onRequestClose={onClose}>
      <View style={styles.backdrop}>
        <View style={[styles.sheet, webSheetWidth]}>
          <View style={styles.head}>
            <View style={{ flex: 1 }}>
              <Text style={styles.title}>🔁 Change train</Text>
              <Text style={styles.sub}>
                {from} → {to} · now the {current}
              </Text>
            </View>
            <Pressable onPress={onClose} hitSlop={12} accessibilityLabel="Close">
              <Text style={styles.close}>✕</Text>
            </Pressable>
          </View>
          <Text style={styles.help}>
            {!timetableDate && trainGone(current)
              ? `The ${current} has gone, so here are trains that also stop at ${to} in the next 2½ hours.`
              : `Trains that also stop at ${to}, within an hour and a half either side.`}
          </Text>

          {original && originalCancelled ? (
            <View style={[styles.undo, styles.undoGone]}>
              <Text style={[styles.undoText, styles.undoGoneText]}>✕ The original {original.dep} is cancelled</Text>
            </View>
          ) : original && !originalGone && (
            <Pressable
              style={styles.undo}
              disabled={saving}
              onPress={() =>
                choose(
                  original.dep,
                  original.arr,
                  `Back to the original plan: ${from} → ${to}.`,
                  pubTimesWith(plan, legIndex, {
                    dep: original.dep, arr: original.arr, expectedDep: null, expectedArr: null, delayMin: null,
                    cancelled: false, status: null, platform: null, destination: null, operator: null, minsAway: 0,
                  })
                )
              }
            >
              <Text style={styles.undoText}>↩ Back to the original {original.dep}</Text>
            </Pressable>
          )}

          <ScrollView style={{ maxHeight: 440 }} contentContainerStyle={{ paddingBottom: 8 }}>
            {error ? (
              <View style={styles.centre}>
                <Text style={styles.error}>{error}</Text>
                <Pressable onPress={load} style={styles.retry}>
                  <Text style={styles.retryText}>Try again</Text>
                </Pressable>
              </View>
            ) : !options ? (
              <View style={styles.centre}>
                <ActivityIndicator color={C.red} />
                <Text style={styles.muted}>Checking live trains…</Text>
              </View>
            ) : options.length === 0 && later.length === 0 ? (
              <View style={styles.centre}>
                <Text style={styles.muted}>No other trains to {to} within an hour and a half.</Text>
              </View>
            ) : (
              <>
                <Text style={styles.sectionHead}>Your train now</Text>
                {row(currentOpt, currentNotLive)}
                <Text style={styles.sectionHead}>Other trains</Text>
                {options.filter((o) => o.dep !== current).map((o) => row(o, !!timetableDate && !fullDay))}
              </>
            )}
            {!timetableDate && later.length > 0 && (
              <>
                <Text style={styles.laterHead}>Later trains · not live yet</Text>
                <Text style={styles.laterSub}>
                  Timetable times only. We can't see delays or cancellations for these until 2 hours before, so check they're running
                  before you choose one.
                </Text>
                {later.filter((o) => o.dep !== current).map((o) => row(o, true))}
              </>
            )}
            {note && !(later.length > 0 && note.startsWith("Live times only cover")) && <Text style={styles.note}>{note}</Text>}
          </ScrollView>
        </View>
      </View>
    </Modal>
  );
}

const tabular = { fontVariant: ["tabular-nums" as const] };

const styles = StyleSheet.create({
  backdrop: { flex: 1, backgroundColor: "rgba(0,0,0,0.45)", justifyContent: "flex-end" },
  sheet: { backgroundColor: C.bg, borderTopLeftRadius: 20, borderTopRightRadius: 20, padding: 18, paddingBottom: 34 },
  head: { flexDirection: "row", alignItems: "flex-start" },
  title: { fontSize: 20, fontWeight: "800", color: C.red },
  sub: { color: C.ink, marginTop: 2, ...tabular },
  close: { fontSize: 20, color: C.muted, padding: 4 },
  help: { color: C.muted, fontSize: 12, marginTop: 8, marginBottom: 10 },
  sectionHead: { color: C.muted, fontWeight: "800", fontSize: 12, letterSpacing: 0.6, textTransform: "uppercase", marginTop: 6, marginBottom: 6 },
  laterHead: { color: C.ink, fontWeight: "800", fontSize: 15, marginTop: 14, marginBottom: 2 },
  laterSub: { color: C.muted, fontSize: 12, marginBottom: 8, lineHeight: 17 },
  undo: { backgroundColor: C.goldSoft, borderRadius: 10, padding: 12, marginBottom: 10 },
  undoGone: { backgroundColor: "#F6E3E1" },
  undoGoneText: { color: C.red },
  undoText: { color: C.ink, fontWeight: "700", textAlign: "center" },
  centre: { alignItems: "center", padding: 24, gap: 10 },
  muted: { color: C.muted, textAlign: "center" },
  error: { color: C.bad, textAlign: "center" },
  retry: { backgroundColor: C.green, borderRadius: 8, paddingHorizontal: 14, paddingVertical: 8 },
  retryText: { color: "#fff", fontWeight: "700" },
  row: { flexDirection: "row", alignItems: "center", gap: 10, backgroundColor: C.card, borderRadius: 12, padding: 12, marginBottom: 8, borderWidth: 2, borderColor: "transparent" },
  rowCurrent: { borderColor: C.green },
  time: { fontSize: 20, fontWeight: "800", color: C.ink, ...tabular },
  struck: { textDecorationLine: "line-through", color: C.bad },
  struckSoft: { textDecorationLine: "line-through", color: C.muted, fontSize: 15 },
  late: { fontSize: 18, fontWeight: "800", color: C.amber, ...tabular },
  rowMain: { color: C.ink, fontWeight: "600", ...tabular },
  rowSub: { color: C.muted, fontSize: 12, marginTop: 2, ...tabular },
  pubs: { color: C.green, fontSize: 12, marginTop: 3, fontWeight: "700", ...tabular },
  tag: { color: C.green, fontSize: 11, fontWeight: "800", marginTop: 3 },
  chip: { borderRadius: 999, paddingHorizontal: 8, paddingVertical: 3 },
  chipText: { fontSize: 11, fontWeight: "700", color: "#fff" },
  later: { backgroundColor: "#E9EFF4" },
  laterText: { color: C.muted },
  green: { backgroundColor: C.green },
  amber: { backgroundColor: C.amber },
  red: { backgroundColor: C.bad },
  note: { color: C.muted, fontSize: 12, textAlign: "center", marginTop: 6 },
});
