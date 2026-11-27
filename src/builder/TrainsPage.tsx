import { useEffect, useMemo, useState } from "react";
import { ActivityIndicator, Modal, Pressable, ScrollView, StyleSheet, Text, View } from "react-native";
import { duration, mins } from "../../engine/schedule";
import { C } from "../theme";
import { timetableStatus, trainsBetween, type Draft } from "./builderApi";
import type { ChosenTrain, Leg } from "./legs";
import { TRAIN_WINDOW_DAYS, hhmm, planTour, trainsOpenOn, type PlannedLeg, type TrainOption } from "./planner";
import { Button, ui } from "./ui";

/**
 * Page 2: the trains. Suggests a train for every journey from the planned
 * timetable (first one you can make; the last one home by your finish
 * time), shows the time in each pub, and lets you swap any train.
 */

const BUFFER = 5; // minutes on the platform before a train

const prettyDate = (iso: string) =>
  new Date(`${iso}T12:00:00`).toLocaleDateString("en-GB", { weekday: "long", day: "numeric", month: "long" });

export function TrainsPage(props: {
  legs: Leg[];
  draft: Draft;
  locked: boolean;
  onTrains: (trains: Record<string, ChosenTrain>) => void;
}) {
  const { legs, draft, locked, onTrains } = props;
  const [options, setOptions] = useState<Record<string, TrainOption[]>>({});
  const [error, setError] = useState<string | null>(null);
  const [validTo, setValidTo] = useState<string | null | undefined>(undefined);
  const [swap, setSwap] = useState<PlannedLeg | null>(null);

  // Load the day's trains for every journey (once per pair of stations).
  const londonToday = new Date().toLocaleDateString("en-CA", { timeZone: "Europe/London" });
  const opensOn = trainsOpenOn(draft.date);
  const tooFar = opensOn > londonToday;
  const pairs = useMemo(
    () => (tooFar ? [] : [...new Set(legs.filter((l) => l.kind === "train").map((l) => `${l.fromCrs}>${l.toCrs}`))]),
    [legs, tooFar]
  );
  useEffect(() => {
    let live = true;
    setError(null);
    timetableStatus().then((s) => live && setValidTo(s.validTo));
    Promise.all(pairs.map(async (p) => [p, await trainsBetween(p.split(">")[0], p.split(">")[1], draft.date)] as const))
      .then((rows) => live && setOptions(Object.fromEntries(rows)))
      .catch((e) => live && setError(e instanceof Error ? e.message : "Couldn't load the trains."));
    return () => {
      live = false;
    };
  }, [pairs.join(","), draft.date]);

  const loaded = !tooFar && pairs.every((p) => options[p]);
  const plan = useMemo(
    () =>
      loaded
        ? planTour({
            legs,
            stops: draft.stops.map((s) => ({ key: s.key, pubName: s.pubName, walkFrom: s.walkFrom, walkTo: s.walkTo, stay: s.stay })),
            startTime: draft.startTime,
            finishBy: draft.finishBy,
            buffer: BUFFER,
            chosen: draft.trains,
            options,
          })
        : null,
    [loaded, legs, draft, options]
  );

  if (!draft.startCrs || draft.stops.length === 0) {
    return <Text style={[ui.hint, { textAlign: "center", marginTop: 20 }]}>Add your start and some pubs first (page 1), then the trains show here.</Text>;
  }

  if (tooFar) {
    const trains = legs.filter((l) => l.kind === "train");
    return (
      <>
        <View style={styles.warn}>
          <Text style={styles.warnText}>
            🗓 You'll be able to choose the trains from {prettyDate(opensOn)}, {TRAIN_WINDOW_DAYS / 7} weeks before the tour. We'll
            suggest the best ones for you then.
          </Text>
        </View>
        <Text style={ui.hint}>The journeys so far:</Text>
        {trains.map((l) => (
          <Row
            key={l.key}
            icon={l.home ? "🏠" : "🚆"}
            title={`${l.fromName} → ${l.toName}`}
            sub={l.home ? `Home, around your finish time (${draft.finishBy})` : l.fromPub ? `After ${l.fromPub}` : `From ${draft.startTime}`}
          />
        ))}
      </>
    );
  }

  const beyond = validTo && draft.date > validTo;
  const unsaved = plan?.legs.some((p) => p.train && !p.chosen);
  const keepAll = () => {
    const next: Record<string, ChosenTrain> = { ...draft.trains };
    for (const p of plan?.legs ?? []) if (p.train && p.leg.kind === "train") next[p.leg.key] = { dep: hhmm(p.train.dep), arr: hhmm(p.train.arr) };
    onTrains(next);
  };
  const stopByPub = new Map(draft.stops.map((s) => [s.pubName, s]));
  const timesFor = (pub?: string) => (pub ? plan?.stops.find((x) => x.key === stopByPub.get(pub)?.key) : undefined);

  return (
    <>
      <Text style={ui.hint}>
        Trains for {prettyDate(draft.date)}, with {BUFFER} mins on the platform before each. Tap a train to change it.
      </Text>
      {beyond && (
        <View style={styles.warn}>
          <Text style={styles.warnText}>
            The timetable only goes up to {prettyDate(validTo!)} at the moment. It updates overnight, so check back tomorrow.
          </Text>
        </View>
      )}
      {error && <Text style={ui.error}>{error}</Text>}
      {!plan && !error && <ActivityIndicator color={C.red} style={{ marginVertical: 20 }} />}

      {plan && (
        <>
          <Row icon="🚉" title={`Start at ${legs[0]?.fromName ?? ""}`} sub={`From ${draft.startTime}`} />
          {plan.legs.map((p, i) => {
            const pubTimes = timesFor(p.leg.toPub);
            return (
              <View key={p.leg.key + i}>
                {p.leg.kind === "walk" ? (
                  <Row icon="🚶" title={`Walk to ${p.leg.toPub}`} sub="Same town, no train needed" />
                ) : (
                  <Pressable disabled={locked} onPress={() => setSwap(p)} style={({ pressed }) => [styles.train, p.leg.home && styles.home, pressed && { opacity: 0.7 }]}>
                    <View style={styles.rowBetween}>
                      <Text style={styles.trainTitle}>
                        {p.leg.home ? "🏠 " : p.train?.isBus ? "🚌 " : "🚆 "}
                        {p.leg.fromName} → {p.leg.toName}
                      </Text>
                      {!locked && <Text style={styles.change}>Change</Text>}
                    </View>
                    {p.train ? (
                      <>
                        <Text style={styles.trainTimes}>
                          {hhmm(p.train.dep)} → {hhmm(p.train.arr)}
                          <Text style={styles.trainMeta}>
                            {"  "}
                            {mins(p.train.arr - p.train.dep)}
                            {p.train.dest ? ` · to ${p.train.dest}` : ""}
                            {p.train.isBus ? " · replacement bus" : ""}
                          </Text>
                        </Text>
                        <Text style={[styles.badge, p.chosen ? styles.badgeChosen : styles.badgeSuggested]}>
                          {p.chosen ? "Your choice" : "Suggested"}
                        </Text>
                        {p.tooEarly && <Text style={ui.error}>This leaves before you could get there. Pick a later one.</Text>}
                        {p.late && <Text style={styles.warnText}>No train home by {draft.finishBy}, so this is the first one after.</Text>}
                      </>
                    ) : (
                      <Text style={ui.error}>No train found for this journey on this day.</Text>
                    )}
                  </Pressable>
                )}
                {p.leg.toPub && (
                  <Row
                    icon="🍺"
                    title={p.leg.toPub}
                    sub={
                      pubTimes?.arrive != null
                        ? pubTimes.leave != null
                          ? `${hhmm(pubTimes.arrive)} – ${hhmm(pubTimes.leave)} · ${duration(pubTimes.pubTime ?? 0)} in the pub`
                          : `From ${hhmm(pubTimes.arrive)} · till the end`
                        : undefined
                    }
                    tight={pubTimes?.pubTime != null && pubTimes.pubTime < 20}
                  />
                )}
              </View>
            );
          })}
          {plan.homeBy != null && <Row icon="🏁" title={`Back at ${legs[0]?.fromName}`} sub={`By ${hhmm(plan.homeBy)}`} />}

          {!locked && unsaved && <Button label="Keep these trains" kind="green" onPress={keepAll} />}
          {!locked && Object.keys(draft.trains).length > 0 && (
            <Button label="Suggest them all again" kind="ghost" onPress={() => onTrains({})} />
          )}
          <Text style={styles.credit}>Timetable: Network Rail (Open Government Licence)</Text>
        </>
      )}

      {swap && swap.leg.kind === "train" && (
        <SwapSheet
          planned={swap}
          options={options[`${swap.leg.fromCrs}>${swap.leg.toCrs}`] ?? []}
          walkTo={swap.leg.fromPub ? (stopByPub.get(swap.leg.fromPub)?.walkTo ?? 0) : 0}
          arrivedAt={swap.leg.fromPub ? (timesFor(swap.leg.fromPub)?.arrive ?? null) : null}
          onClose={() => setSwap(null)}
          onPick={(t) => {
            const next = { ...draft.trains };
            if (t) next[swap.leg.key] = { dep: hhmm(t.dep), arr: hhmm(t.arr) };
            else delete next[swap.leg.key];
            onTrains(next);
            setSwap(null);
          }}
        />
      )}
    </>
  );
}

function Row(props: { icon: string; title: string; sub?: string; tight?: boolean }) {
  return (
    <View style={styles.row}>
      <Text style={styles.rowIcon}>{props.icon}</Text>
      <View style={{ flex: 1 }}>
        <Text style={styles.rowTitle}>{props.title}</Text>
        {props.sub ? <Text style={[ui.muted, props.tight && { color: C.amber, fontWeight: "700" }]}>{props.sub}</Text> : null}
      </View>
    </View>
  );
}

function SwapSheet(props: {
  planned: PlannedLeg;
  options: TrainOption[];
  walkTo: number;
  arrivedAt: number | null;
  onPick: (t: TrainOption | null) => void;
  onClose: () => void;
}) {
  const { planned, options, walkTo, arrivedAt } = props;
  const around = planned.train?.dep ?? planned.readyAt;
  const shown = options.filter((t) => t.dep >= around - 120 && t.dep <= around + 180);
  return (
    <Modal animationType="slide" presentationStyle="pageSheet" visible onRequestClose={props.onClose}>
      <View style={[ui.screen, { padding: 18 }]}>
        <View style={styles.rowBetween}>
          <Text style={styles.sheetTitle}>
            {planned.leg.fromName} → {planned.leg.toName}
          </Text>
          <Pressable onPress={props.onClose} hitSlop={12}>
            <Text style={styles.close}>✕</Text>
          </Pressable>
        </View>
        <Text style={[ui.hint, { marginVertical: 10 }]}>
          {planned.leg.fromPub && arrivedAt != null
            ? `You'd get to ${planned.leg.fromPub} at ${hhmm(arrivedAt)}. Each train shows your time there.`
            : `Ready to leave from ${hhmm(planned.readyAt)}.`}
        </Text>
        <ScrollView>
          {shown.map((t) => {
            const pubTime = arrivedAt != null ? t.dep - BUFFER - walkTo - arrivedAt : null;
            const cant = t.dep < planned.readyAt && !planned.leg.fromPub ? true : pubTime != null && pubTime < 0;
            const current = planned.train && t.dep === planned.train.dep;
            return (
              <Pressable
                key={t.uid + t.dep}
                disabled={cant}
                onPress={() => props.onPick(t)}
                style={({ pressed }) => [styles.option, current && styles.optionOn, cant && { opacity: 0.4 }, pressed && { opacity: 0.6 }]}
              >
                <View style={{ flex: 1 }}>
                  <Text style={styles.trainTimes}>
                    {hhmm(t.dep)} → {hhmm(t.arr)}
                    <Text style={styles.trainMeta}>
                      {"  "}
                      {mins(t.arr - t.dep)}
                      {t.isBus ? " · bus" : ""}
                    </Text>
                  </Text>
                  {t.dest ? <Text style={ui.muted}>to {t.dest}</Text> : null}
                </View>
                {pubTime != null && (
                  <Text style={[styles.pubTime, pubTime < 20 && { color: C.amber }]}>{cant ? "Too soon" : `🍺 ${duration(pubTime)}`}</Text>
                )}
              </Pressable>
            );
          })}
          {shown.length === 0 && <Text style={[ui.hint, { textAlign: "center", padding: 16 }]}>No other trains around this time.</Text>}
          {planned.chosen && <Button label="Go back to the suggested train" kind="ghost" onPress={() => props.onPick(null)} />}
          <View style={{ height: 30 }} />
        </ScrollView>
      </View>
    </Modal>
  );
}

const tabular = { fontVariant: ["tabular-nums" as const] };

const styles = StyleSheet.create({
  rowBetween: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 10 },
  row: { flexDirection: "row", gap: 10, paddingVertical: 4, paddingHorizontal: 4 },
  rowIcon: { fontSize: 18, width: 26, textAlign: "center" },
  rowTitle: { color: C.ink, fontWeight: "800", fontSize: 15 },
  train: { backgroundColor: C.card, borderRadius: 14, padding: 14, marginVertical: 4, borderLeftWidth: 4, borderLeftColor: C.green },
  home: { borderLeftColor: C.gold },
  trainTitle: { color: C.ink, fontWeight: "800", fontSize: 15, flexShrink: 1 },
  trainTimes: { color: C.ink, fontWeight: "900", fontSize: 18, marginTop: 4, ...tabular },
  trainMeta: { color: C.muted, fontWeight: "500", fontSize: 13 },
  change: { color: C.red, fontWeight: "800" },
  badge: { alignSelf: "flex-start", fontSize: 11, fontWeight: "800", paddingHorizontal: 8, paddingVertical: 3, borderRadius: 8, overflow: "hidden", marginTop: 6 },
  badgeChosen: { backgroundColor: C.greenSoft, color: C.green },
  badgeSuggested: { backgroundColor: C.goldSoft, color: C.amber },
  warn: { backgroundColor: C.goldSoft, borderRadius: 12, padding: 12 },
  warnText: { color: C.amber, fontWeight: "600" },
  credit: { color: C.muted, fontSize: 10, textAlign: "center", marginTop: 6 },
  sheetTitle: { fontSize: 20, fontWeight: "800", color: C.red, flex: 1 },
  close: { fontSize: 20, color: C.muted, padding: 4 },
  option: { flexDirection: "row", alignItems: "center", gap: 10, backgroundColor: C.card, borderRadius: 12, padding: 14, marginBottom: 8, borderWidth: 2, borderColor: "transparent" },
  optionOn: { borderColor: C.green },
  pubTime: { color: C.green, fontWeight: "800", ...tabular },
});
