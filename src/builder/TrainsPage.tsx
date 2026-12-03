import { useEffect, useMemo, useState } from "react";
import { Sheet } from "../Sheet";
import { ActivityIndicator, Linking, Pressable, ScrollView, StyleSheet, Text, View } from "react-native";
import { duration, mins } from "../../engine/schedule";
import { C } from "../theme";
import { timetableStatus, trainsBetween, trainStops, type Draft, type DraftStop, type Pickup } from "./builderApi";
import { findStation } from "./regionStations";
import type { ChosenTrain, Leg } from "./legs";
import { MIN_PUB_MINUTES, TRAIN_WINDOW_DAYS, hhmm, planTour, trainsOpenOn, type PlannedLeg, type TrainOption } from "./planner";
import { Button, ui } from "./ui";
import { supabase } from "../supabase";
import { liveKey, type LiveRow } from "../planFromDb";

/**
 * Page 2: the trains. Suggests a train for every journey from the planned
 * timetable (first one you can make; the last one home by your finish
 * time), shows the time in each pub, and lets you swap any train.
 */


const prettyDate = (iso: string) =>
  new Date(`${iso}T12:00:00`).toLocaleDateString("en-GB", { weekday: "long", day: "numeric", month: "long" });

/** Google Maps walking directions between two places (pub positions when we have them). */
export function walkUrl(from: string, to: string) {
  return (
    "https://www.google.com/maps/dir/?api=1&travelmode=walking" +
    `&origin=${encodeURIComponent(from)}&destination=${encodeURIComponent(to)}`
  );
}
export const placeOf = (s: DraftStop) =>
  s.lat != null && s.lng != null ? `${s.lat},${s.lng}` : [s.pubName, s.street, s.stationName].filter(Boolean).join(", ");
export const stationOf = (name: string) => `${name} station`;

export function TrainsPage(props: {
  legs: Leg[];
  draft: Draft;
  locked: boolean;
  dirty: boolean;
  /** Pubs ticked off on the day: the trains to them have been and gone. */
  doneStops?: Set<string>;
  onTrains: (trains: Record<string, ChosenTrain>) => void;
  onPickups: (pickups: Pickup[]) => void;
  onOpenTour?: () => void;
}) {
  const { legs, draft, locked, onTrains } = props;
  const [options, setOptions] = useState<Record<string, TrainOption[]>>({});
  const [error, setError] = useState<string | null>(null);
  const [validTo, setValidTo] = useState<string | null | undefined>(undefined);
  const [swap, setSwap] = useState<PlannedLeg | null>(null);

  // On the tour day: live running for the chosen trains, and which have already gone.
  const [live, setLive] = useState<Map<string, LiveRow>>(new Map());
  const [nowMin, setNowMin] = useState<number | null>(null);
  useEffect(() => {
    const today = new Date().toLocaleDateString("en-CA", { timeZone: "Europe/London" });
    if (!draft.date || draft.date !== today) {
      setNowMin(draft.date && draft.date < today ? Infinity : null);
      return;
    }
    let on = true;
    const tick = async () => {
      const d = new Date();
      setNowMin(d.getHours() * 60 + d.getMinutes());
      const { data } = await supabase
        .from("service_cache")
        .select("service_key,found,delay_dep_min,delay_arr_min,cancelled,platform,status_text,fetched_at")
        .eq("service_date", draft.date);
      if (on && data) setLive(new Map((data as LiveRow[]).map((r) => [r.service_key, r])));
    };
    tick();
    const t = setInterval(tick, 60_000);
    return () => {
      on = false;
      clearInterval(t);
    };
  }, [draft.date]);
  const liveFor = (l: Leg) => {
    const t = draft.trains[l.key];
    return t ? live.get(liveKey(l.fromCrs, l.toCrs, t.dep)) : undefined;
  };
  const clockMin = (t: string) => Number(t.slice(0, 2)) * 60 + Number(t.slice(3, 5));
  // A chosen train is done with once it has (by its live estimate) arrived. Until then it can
  // still be changed, e.g. from on board if you've ended up on a different train.
  const arrived = (l: Leg) => {
    const t = draft.trains[l.key];
    if (!t || nowMin == null) return false;
    const r = liveFor(l);
    return clockMin(t.arr) + (r?.delay_arr_min ?? r?.delay_dep_min ?? 0) < nowMin;
  };

  // Load the day's trains for every journey (once per pair of stations).
  const londonToday = new Date().toLocaleDateString("en-CA", { timeZone: "Europe/London" });
  const opensOn = draft.date ? trainsOpenOn(draft.date) : "";
  const tooFar = !draft.date || opensOn > londonToday;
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
            stops: draft.stops.map((s) => ({
              key: s.key,
              pubName: s.pubName,
              lat: s.lat,
              lng: s.lng,
              walkFrom: s.walkFrom,
              walkTo: s.walkTo,
              stay: s.stay,
            })),
            startTime: draft.startTime,
            finishBy: draft.finishBy,
            buffer: draft.buffer,
            chosen: draft.trains,
            options,
          })
        : null,
    [loaded, legs, draft, options]
  );

  if (!draft.date) {
    return <Text style={[ui.hint, { textAlign: "center", marginTop: 20 }]}>Choose the date of your tour (page 1), then the trains show here.</Text>;
  }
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
        <View style={styles.timeline}>
          {trains.map((l, i) => (
            <Step key={l.key} time="–" dot={l.home ? "finish" : "train"} last={i === trains.length - 1} title={`${l.fromName} → ${l.toName}`}>
              <Text style={styles.pubSub}>
                {l.home
                  ? `${l.toCrs === draft.startCrs ? "Home" : "Last train"}, around your finish time (${draft.finishBy})`
                  : l.fromPub
                    ? `After ${l.fromPub}`
                    : `From ${draft.startTime}`}
              </Text>
            </Step>
          ))}
        </View>
      </>
    );
  }

  const beyond = validTo && draft.date > validTo;
  // Trains already caught: to a ticked-off pub, out of one (a tick means you've
  // left), or the first train once the tour's started.
  const done = props.doneStops ?? new Set<string>();
  const taken = (l: Leg) =>
    (!!l.toPub && done.has(l.toPub)) || (!l.fromPub && done.size > 0) || arrived(l);
  // The first pub, when it's at the starting station (walked to, no train).
  const firstAtStart = draft.stops[0] && draft.stops[0].crs === draft.startCrs ? draft.stops[0] : null;
  // The first train, from the start (where people can join along the way).
  const first = plan?.legs[0] && !plan.legs[0].leg.fromPub && !plan.legs[0].leg.home && plan.legs[0].train ? plan.legs[0] : null;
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
        Trains for {prettyDate(draft.date)}, with {mins(draft.buffer)} on the platform before each (change it on page 1). Tap a train to
        change it.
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
        <View style={styles.timeline}>
          {!(draft.startAtPub && firstAtStart) && (
            <Step time={draft.startTime} dot="start" title={`Start at ${legs[0]?.fromName ?? ""}`}>
              {plan.legs[0]?.train && !plan.legs[0].leg.fromPub && (
                <Text style={styles.pubSub}>🚉 On the platform by {hhmm(plan.legs[0].train.dep - draft.buffer)}</Text>
              )}
            </Step>
          )}
          {/* A first pub at the starting station: no train to it, just the walk. */}
          {firstAtStart && (
            <>
              <Step
                time={timesFor(firstAtStart.pubName)?.arrive != null ? hhmm(timesFor(firstAtStart.pubName)!.arrive!) : "–"}
                dot="pub"
                title={firstAtStart.pubName}
              >
                {timesFor(firstAtStart.pubName)?.arrive != null && (
                  <Text style={styles.pubSub}>
                    {timesFor(firstAtStart.pubName)!.leave != null
                      ? `🍺 ${duration(timesFor(firstAtStart.pubName)!.pubTime ?? 0)} here · leave ${hhmm(timesFor(firstAtStart.pubName)!.leave!)}`
                      : "🍺 Till the end"}
                  </Text>
                )}
                {draft.startAtPub ? (
                  <Text style={styles.walkNote}>🍺 Everyone meets here at {draft.startTime}</Text>
                ) : (
                  <Text style={styles.walkNote}>🚶 {mins(firstAtStart.walkFrom)} walk from {legs[0]?.fromName ?? ""} station</Text>
                )}
              </Step>
            </>
          )}
          {plan.legs.map((p, i) => {
            const fromStop = p.leg.fromPub ? stopByPub.get(p.leg.fromPub) : undefined;
            const toStop = p.leg.toPub ? stopByPub.get(p.leg.toPub) : undefined;
            const pubTimes = timesFor(p.leg.toPub);
            const isFinish = p.leg.home;
            return (
              <View key={p.leg.key + i}>
                {p.leg.kind === "walk" ? (
                  <Walk
                    text={`${mins(p.walkMinutes ?? 5)} walk to ${p.leg.toPub}`}
                    url={fromStop && toStop ? walkUrl(placeOf(fromStop), placeOf(toStop)) : undefined}
                  />
                ) : (
                  <>
                    <Step time={p.train ? hhmm(p.train.dep) : "–"} dot={isFinish ? "finish" : "train"}>
                      <Pressable
                        disabled={locked || taken(p.leg)}
                        onPress={() => setSwap(p)}
                        style={({ pressed }) => [styles.trainCard, (p.tooEarly || !p.train) && styles.trainCardBad, taken(p.leg) && styles.trainCardDone, pressed && { opacity: 0.7 }]}
                      >
                        <View style={styles.rowBetween}>
                          <Text style={styles.trainTitle} numberOfLines={1}>
                            {p.train?.isBus ? "🚌 " : "🚆 "}
                            {p.leg.fromName} → {p.leg.toName}
                          </Text>
                          {!locked && !taken(p.leg) ? (
                            <Text style={styles.change}>Change</Text>
                          ) : taken(p.leg) ? (
                            <Text style={styles.doneTag}>✓ Arrived</Text>
                          ) : null}
                        </View>
                        {p.train ? (
                          <Text style={styles.trainMeta}>
                            Arrives {hhmm(p.train.arr)} · {mins(p.train.arr - p.train.dep)}
                            {p.train.dest ? ` · to ${p.train.dest}` : ""}
                            {p.train.isBus ? " · replacement bus" : ""}
                          </Text>
                        ) : (
                          <Text style={ui.error}>No train found on this day.</Text>
                        )}
                        <View style={styles.tags}>
                          {p.train && (
                            <Text style={[styles.badge, p.chosen ? styles.badgeChosen : styles.badgeSuggested]}>
                              {p.chosen ? "Your choice" : "Suggested"}
                            </Text>
                          )}
                          {isFinish && <Text style={[styles.badge, styles.badgeHome]}>{p.leg.toCrs === draft.startCrs ? "Home" : "Last train"}</Text>}
                          {p.chosen && p.leg.kind === "train" && !taken(p.leg) && (() => {
                            const r = liveFor(p.leg);
                            if (!r || !r.found) return null;
                            const plat = r.platform ? ` · Plat ${r.platform}` : "";
                            if (r.cancelled) return <Text style={[styles.badge, styles.badgeBad]}>Cancelled</Text>;
                            const late = r.delay_dep_min ?? 0;
                            return late > 0 ? (
                              <Text style={[styles.badge, styles.badgeLate]}>+{late} min · leaves {hhmm(clockMin(draft.trains[p.leg.key].dep) + late)}{plat}</Text>
                            ) : (
                              <Text style={[styles.badge, styles.badgeChosen]}>On time{plat}</Text>
                            );
                          })()}
                        </View>
                        {p.tooEarly && <Text style={ui.error}>Leaves before you could get there. Pick a later one.</Text>}
                        {!p.tooEarly && p.leg.fromPub && !taken(p.leg) && (() => {
                          const t = timesFor(p.leg.fromPub)?.pubTime;
                          return t != null && t < 15 ? (
                            <Text style={styles.warnText}>⚠️ Only {mins(Math.max(0, t))} at {p.leg.fromPub} with this train.</Text>
                          ) : null;
                        })()}
                        {first === p && (
                          <Pickups
                            from={p.leg.fromCrs}
                            to={p.leg.toCrs}
                            date={draft.date}
                            dep={p.train!.dep}
                            chosen={draft.pickups}
                            locked={locked || taken(p.leg)}
                            onChange={props.onPickups}
                          />
                        )}
                        {p.late && <Text style={styles.warnText}>None by {draft.finishBy}, so this is the first after.</Text>}
                      </Pressable>
                    </Step>
                  </>
                )}
                {p.leg.toPub && (
                  <Step time={pubTimes?.arrive != null ? hhmm(pubTimes.arrive) : "–"} dot="pub" title={p.leg.toPub}>
                    {pubTimes?.arrive != null && (
                      <Text style={[styles.pubSub, pubTimes.pubTime != null && pubTimes.pubTime < 20 && styles.pubTight]}>
                        {pubTimes.leave != null
                          ? `🍺 ${duration(pubTimes.pubTime ?? 0)} here · leave ${hhmm(pubTimes.leave)}`
                          : "🍺 Till the end"}
                      </Text>
                    )}
                    {toStop && p.leg.kind !== "walk" && (
                      <Text style={styles.walkNote}>🚶 {mins(toStop.walkFrom)} walk from {p.leg.toName} station</Text>
                    )}
                  </Step>
                )}
              </View>
            );
          })}
          {plan.homeBy != null && (
            <Step
              time={hhmm(plan.homeBy)}
              dot="end"
              last
              title={`${legs[legs.length - 1]?.toCrs === draft.startCrs ? "Back at" : "Finish at"} ${legs[legs.length - 1]?.toName}`}
            />
          )}
        </View>
      )}

      {plan && (
        <>
          {!locked && unsaved && <Button label="Keep these trains" kind="green" onPress={keepAll} />}
          {!unsaved && !props.dirty && draft.ready && props.onOpenTour && (
            <View style={styles.ready}>
              <Text style={styles.readyText}>✅ Your tour is ready! Everyone with the code sees the tour-day view.</Text>
              <Button label="👀 Open the tour-day view" kind="green" onPress={props.onOpenTour} />
            </View>
          )}
          {!unsaved && props.dirty && <Text style={[ui.hint, { textAlign: "center" }]}>Save the tour to make it ready for the day.</Text>}
          {!locked && Object.keys(draft.trains).length > 0 && (
            <Pressable onPress={() => onTrains({})} hitSlop={8} style={{ alignSelf: "center" }}>
              <Text style={styles.resetLink}>Suggest them all again</Text>
            </Pressable>
          )}
          <Text style={styles.credit}>Timetable: Network Rail (Open Government Licence)</Text>
        </>
      )}

      {swap && swap.leg.kind === "train" && (
        <SwapSheet
          planned={swap}
          options={options[`${swap.leg.fromCrs}>${swap.leg.toCrs}`] ?? []}
          walkTo={swap.leg.fromPub ? (stopByPub.get(swap.leg.fromPub)?.walkTo ?? 0) : 0}
          aim={swap.leg.fromPub ? (stopByPub.get(swap.leg.fromPub)?.stay ?? null) : null}
          walkFrom={swap.leg.toPub ? (stopByPub.get(swap.leg.toPub)?.walkFrom ?? 0) : 0}
          nextLeave={swap.leg.toPub ? (timesFor(swap.leg.toPub)?.leave ?? null) : null}
          buffer={draft.buffer}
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

/** One point on the day's timeline: a time on the left, a dot on the line, details on the right. */
function Step(props: {
  time: string;
  dot: "start" | "train" | "pub" | "finish" | "end";
  title?: string;
  last?: boolean;
  children?: React.ReactNode;
}) {
  const dotStyle = {
    start: styles.dotStart,
    train: styles.dotTrain,
    pub: styles.dotPub,
    finish: styles.dotFinish,
    end: styles.dotStart,
  }[props.dot];
  return (
    <View style={styles.step}>
      <Text style={styles.stepTime}>{props.time}</Text>
      <View style={styles.rail}>
        <View style={[styles.dot, dotStyle]} />
        {!props.last && <View style={styles.line} />}
      </View>
      <View style={styles.stepBody}>
        {props.title ? <Text style={styles.stepTitle}>{props.title}</Text> : null}
        {props.children}
      </View>
    </View>
  );
}

/** A walk between steps: small and grey, with directions. */
function Walk(props: { text: string; url?: string }) {
  return (
    <View style={styles.step}>
      <View style={styles.stepTimeBlank} />
      <View style={styles.rail}>
        <View style={styles.line} />
      </View>
      <Pressable
        disabled={!props.url}
        onPress={() => props.url && Linking.openURL(props.url)}
        style={({ pressed }) => [styles.walk, pressed && { opacity: 0.6 }]}
      >
        <Text style={styles.walkText}>🚶 {props.text}</Text>
        {props.url && <Text style={styles.walkLink}>Directions ›</Text>}
      </Pressable>
    </View>
  );
}

/**
 * Pick-ups along the way: the stations the first train stops at before the
 * first pub. Tick where people join; their times follow the train chosen.
 */
function Pickups(props: {
  from: string;
  to: string;
  date: string;
  dep: number;
  chosen: Pickup[];
  locked: boolean;
  onChange: (p: Pickup[]) => void;
}) {
  const { from, to, date, dep, chosen, locked, onChange } = props;
  const [along, setAlong] = useState<{ crs: string; dep: number }[] | null>(null);
  useEffect(() => {
    let live = true;
    trainStops(from, to, date, dep).then((s) => live && setAlong(s));
    return () => {
      live = false;
    };
  }, [from, to, date, dep]);

  // A different train: keep the same pick-up stations, with this train's times.
  useEffect(() => {
    if (!along || chosen.length === 0) return;
    const next = chosen
      .map((p) => along.find((a) => a.crs === p.crs))
      .filter((a): a is { crs: string; dep: number } => !!a)
      .map((a) => ({ crs: a.crs, name: findStation(a.crs)?.name ?? a.crs, dep: hhmm(a.dep) }));
    if (JSON.stringify(next) !== JSON.stringify(chosen)) onChange(next);
  }, [along]);

  if (!along || along.length === 0) return null;
  const isOn = (crs: string) => chosen.some((p) => p.crs === crs);
  const toggle = (a: { crs: string; dep: number }) => {
    const next = isOn(a.crs)
      ? chosen.filter((p) => p.crs !== a.crs)
      : along.filter((x) => x.crs === a.crs || isOn(x.crs)).map((x) => ({ crs: x.crs, name: findStation(x.crs)?.name ?? x.crs, dep: hhmm(x.dep) }));
    onChange(next);
  };
  return (
    <View style={styles.pickups}>
      <Text style={styles.pickupsTitle}>Pick-ups along the way</Text>
      <Text style={styles.pickupsHint}>Tick anywhere people are joining this train.</Text>
      {along.map((a) => (
        <Pressable key={a.crs} disabled={locked} onPress={() => toggle(a)} style={styles.pickupRow} hitSlop={4}>
          <View style={[styles.box, isOn(a.crs) && styles.boxOn]}>{isOn(a.crs) && <Text style={styles.boxTick}>✓</Text>}</View>
          <Text style={[styles.pickupName, isOn(a.crs) && { color: C.ink, fontWeight: "800" }]}>{findStation(a.crs)?.name ?? a.crs}</Text>
          <Text style={styles.pickupTime}>{hhmm(a.dep)}</Text>
        </Pressable>
      ))}
    </View>
  );
}

/** "The Opera House" → "Opera House", trimmed so two fit side by side. */
const shortName = (name: string) => {
  const n = name.replace(/^the /i, "");
  return n.length > 16 ? `${n.slice(0, 15)}…` : n;
};

function SwapSheet(props: {
  planned: PlannedLeg;
  options: TrainOption[];
  walkTo: number;
  walkFrom: number;
  /** When you'd leave the next pub (its next train), null if it's the last. */
  nextLeave: number | null;
  buffer: number;
  arrivedAt: number | null;
  /** The time you were aiming for at the pub you're leaving. */
  aim: number | null;
  onPick: (t: TrainOption | null) => void;
  onClose: () => void;
}) {
  const { planned, options, walkTo, walkFrom, nextLeave, buffer, arrivedAt } = props;
  const toPub = planned.leg.toPub;
  const around = planned.train?.dep ?? planned.readyAt;
  const shown = options.filter((t) => t.dep >= around - 120 && t.dep <= around + 180);
  return (
    <Sheet onClose={props.onClose}>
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
            ? `Each train shows your time at ${planned.leg.fromPub}${toPub ? ` and at ${toPub}` : ""}.`
            : toPub
              ? `Each train shows your time at ${toPub}.`
              : `Ready to leave from ${hhmm(planned.readyAt)}.`}
        </Text>
        <ScrollView>
          {shown.map((t) => {
            const pubTime = arrivedAt != null ? t.dep - buffer - walkTo - arrivedAt : null;
            const nextTime = toPub ? (nextLeave != null ? nextLeave - (t.arr + walkFrom) : null) : undefined;
            const cant = t.dep < planned.readyAt && !planned.leg.fromPub ? true : pubTime != null && pubTime < MIN_PUB_MINUTES;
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
                <View style={{ alignItems: "flex-end", gap: 2 }}>
                  {pubTime != null && (
                    <Text style={[styles.pubTime, pubTime < 20 && { color: C.amber }]}>
                      {cant ? "Too soon" : `🍺 ${duration(pubTime)} at ${shortName(planned.leg.fromPub!)}`}
                    </Text>
                  )}
                  {!cant && pubTime != null && props.aim != null && pubTime < props.aim - 10 && (
                    <Text style={styles.underAim}>Less than your {duration(props.aim)} aim</Text>
                  )}
                  {!cant && nextTime !== undefined && (
                    <Text style={[styles.pubTimeNext, nextTime != null && nextTime < 20 && { color: C.amber }]}>
                      {nextTime == null
                        ? `then ${shortName(toPub!)} till the end`
                        : nextTime < 0
                          ? `misses the next train`
                          : `then ${duration(nextTime)} at ${shortName(toPub!)}`}
                    </Text>
                  )}
                </View>
              </Pressable>
            );
          })}
          {shown.length === 0 && <Text style={[ui.hint, { textAlign: "center", padding: 16 }]}>No other trains around this time.</Text>}
          {planned.chosen && <Button label="Go back to the suggested train" kind="ghost" onPress={() => props.onPick(null)} />}
          <View style={{ height: 30 }} />
        </ScrollView>
      </View>
    </Sheet>
  );
}

const tabular = { fontVariant: ["tabular-nums" as const] };

const styles = StyleSheet.create({
  walkNote: { color: C.muted, fontSize: 13, marginTop: 2 },
  underAim: { color: C.amber, fontSize: 12, fontWeight: "700" },
  rowBetween: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 10 },
  train: { backgroundColor: C.card, borderRadius: 14, padding: 14, marginVertical: 4, borderLeftWidth: 4, borderLeftColor: C.green },
  home: { borderLeftColor: C.gold },
  trainTitle: { color: C.ink, fontWeight: "800", fontSize: 15, flexShrink: 1 },
  trainTimes: { color: C.ink, fontWeight: "900", fontSize: 18, marginTop: 4, ...tabular },
  trainMeta: { color: C.muted, fontWeight: "500", fontSize: 13, marginTop: 2 },
  change: { color: C.red, fontWeight: "800" },
  badge: { alignSelf: "flex-start", fontSize: 11, fontWeight: "800", paddingHorizontal: 8, paddingVertical: 3, borderRadius: 8, overflow: "hidden" },
  badgeChosen: { backgroundColor: C.greenSoft, color: C.green },
  badgeSuggested: { backgroundColor: C.goldSoft, color: C.amber },
  warn: { backgroundColor: C.goldSoft, borderRadius: 12, padding: 12 },
  warnText: { color: C.amber, fontWeight: "600" },
  credit: { color: C.muted, fontSize: 10, textAlign: "center", marginTop: 6 },
  timeline: { marginTop: 4 },
  step: { flexDirection: "row", alignItems: "stretch" },
  stepTime: { width: 48, color: C.ink, fontWeight: "800", fontSize: 14, paddingTop: 1, ...tabular },
  stepTimeBlank: { width: 48 },
  rail: { width: 22, alignItems: "center" },
  line: { flex: 1, width: 2, backgroundColor: C.line, minHeight: 8 },
  dot: { width: 12, height: 12, borderRadius: 6, marginTop: 4, borderWidth: 2, borderColor: "#fff" },
  dotStart: { backgroundColor: C.ink },
  dotTrain: { backgroundColor: C.green },
  dotPub: { backgroundColor: C.red },
  dotFinish: { backgroundColor: C.gold },
  stepBody: { flex: 1, paddingBottom: 14, paddingLeft: 6 },
  stepTitle: { color: C.ink, fontWeight: "800", fontSize: 16 },
  pubSub: { color: C.muted, marginTop: 2, ...tabular },
  pubTight: { color: C.amber, fontWeight: "700" },
  trainCard: { backgroundColor: C.card, borderRadius: 12, padding: 12, marginTop: -2, borderWidth: 1.5, borderColor: C.line },
  trainCardBad: { borderColor: C.bad },
  trainCardDone: { opacity: 0.55 },
  badgeLate: { backgroundColor: C.goldSoft, color: C.amber },
  badgeBad: { backgroundColor: "#FDE4E4", color: C.bad },
  tags: { flexDirection: "row", flexWrap: "wrap", gap: 6, marginTop: 6 },
  badgeHome: { backgroundColor: C.goldSoft, color: C.amber },
  resetLink: { color: C.muted, fontWeight: "700", textDecorationLine: "underline" },
  walk: { flex: 1, flexDirection: "row", alignItems: "center", gap: 8, paddingVertical: 6, paddingLeft: 6 },
  walkText: { color: C.muted, flex: 1, fontSize: 13, ...tabular },
  walkLink: { color: C.green, fontWeight: "800" },
  ready: { backgroundColor: C.greenSoft, borderRadius: 14, padding: 14, gap: 10 },
  readyText: { color: C.green, fontWeight: "700" },
  sheetTitle: { fontSize: 20, fontWeight: "800", color: C.red, flex: 1 },
  close: { fontSize: 20, color: C.muted, padding: 4 },
  option: { flexDirection: "row", alignItems: "center", gap: 10, backgroundColor: C.card, borderRadius: 12, padding: 14, marginBottom: 8, borderWidth: 2, borderColor: "transparent" },
  optionOn: { borderColor: C.red },
  pubTime: { color: C.green, fontWeight: "800", ...tabular },
  pubTimeNext: { color: C.muted, fontWeight: "700", fontSize: 12, ...tabular },
  doneTag: { color: C.muted, fontWeight: "700", fontSize: 13 },
  pickups: { marginTop: 10, paddingTop: 10, borderTopWidth: 1, borderTopColor: C.line, gap: 4 },
  pickupsTitle: { color: C.ink, fontWeight: "800", fontSize: 13 },
  pickupsHint: { color: C.muted, fontSize: 12, marginBottom: 2 },
  pickupRow: { flexDirection: "row", alignItems: "center", gap: 8, paddingVertical: 3 },
  pickupName: { flex: 1, color: C.muted, fontWeight: "600" },
  pickupTime: { color: C.ink, fontWeight: "800", ...tabular },
  box: { width: 18, height: 18, borderRadius: 4, borderWidth: 1.5, borderColor: C.muted, alignItems: "center", justifyContent: "center", backgroundColor: "#fff" },
  boxOn: { backgroundColor: C.red, borderColor: C.red },
  boxTick: { color: "#fff", fontWeight: "900", fontSize: 11, lineHeight: 13 },
});
