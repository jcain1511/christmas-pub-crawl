import { GET_THE_APP, inviteMessage } from "../shareText";
import { Sheet } from "../Sheet";
import { useEffect, useMemo, useState } from "react";
import { ActivityIndicator, KeyboardAvoidingView, Platform, Pressable, ScrollView, Share, StyleSheet, Text, TextInput, View, Linking } from "react-native";
import { Alert } from "../dialog";
import { StatusBar } from "expo-status-bar";
import AsyncStorage from "@react-native-async-storage/async-storage";
import { duration, mins } from "../../engine/schedule";
import { PubPicker } from "../PubPicker";
import { C } from "../theme";
import {
  deleteTour,
  loadDraft,
  newKey,
  peopleLabel,
  saveDraft,
  tourOrganisers,
  tourPeople,
  tourPeopleList,
  amTester,
  makeDailyTest,
  type Draft,
  type DraftStop,
  type Organiser,
  type Person,
} from "./builderApi";
import { keepValidTrains, tourLegs } from "./legs";
import { TRAIN_WINDOW_DAYS, trainsOpenOn } from "./planner";
import { TrainsPage, placeOf, stationOf, walkUrl } from "./TrainsPage";
import { reverseDraft } from "./reverse";
import { previewTourData } from "./tourRows";
import { TourScreen } from "../TourScreen";
import { REGIONS, REGION_STATIONS, findStation, townsOf, type RegionStation, type Town } from "./regionStations";
import { Button, Header, Section, Stepper, ui } from "./ui";

/**
 * Build or edit a tour: date, where and when, and the pubs in order.
 * Trains come next, once the planned-timetable data is connected.
 * Tours can be changed freely until their date; after that they're kept as a memory.
 */

const londonToday = () => new Date().toLocaleDateString("en-CA", { timeZone: "Europe/London" });
const toMin = (hhmm: string) => Number(hhmm.slice(0, 2)) * 60 + Number(hhmm.slice(3, 5));
const toHHMM = (m: number) => `${String(Math.floor(m / 60) % 24).padStart(2, "0")}:${String(m % 60).padStart(2, "0")}`;
const prettyDate = (iso: string) =>
  new Date(`${iso}T12:00:00`).toLocaleDateString("en-GB", { weekday: "long", day: "numeric", month: "long", year: "numeric" });

function blank(): Draft {
  return { id: null, name: "", date: "", region: "south-east", startAtPub: true, startCrs: null, endCrs: null, startTime: "11:00", finishBy: "23:00", buffer: 5, pickups: [], stops: [], trains: {}, isOwner: true };
}

/**
 * Starting at the first pub: the tour "starts" at that pub's station, and
 * there's no walk in from the station (everyone just meets at the pub).
 * Pubs that are no longer first get their walk from the station back.
 */
function withStart(d: Draft): Draft {
  if (!d.startAtPub) return d;
  const stops = d.stops.map((s, i) =>
    i === 0 ? (s.walkFrom === 0 ? s : { ...s, walkFrom: 0 }) : s.walkFrom === 0 && s.walkTo > 0 ? { ...s, walkFrom: s.walkTo } : s
  );
  return { ...d, stops, startCrs: stops[0]?.crs ?? null };
}

export function TourEditor({
  id,
  onBack,
  onOpenTour,
  initialPage = "stops",
  web,
}: {
  id: string | null;
  /**
   * The website builder: no account yet, so the tour is kept in the browser
   * and "Save" moves on to the email + payment step instead.
   */
  web?: { storageKey: string; onCheckout: (d: Draft) => void };
  onBack: () => void;
  /** Open the tour-day view (the live tour screen) for this tour. */
  onOpenTour: (id: string) => void;
  initialPage?: "stops" | "trains" | "share" | "preview";
}) {
  const [draft, setDraft] = useState<Draft | null>(id || web ? null : blank());
  // Website: pick up where they left off (kept in this browser), then keep it as they go.
  useEffect(() => {
    if (!web) return;
    AsyncStorage.getItem(web.storageKey)
      .then((j) => setDraft(j ? { ...blank(), ...(JSON.parse(j) as Draft), id: null, isOwner: true } : blank()))
      .catch(() => setDraft(blank()));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  useEffect(() => {
    if (web && draft) AsyncStorage.setItem(web.storageKey, JSON.stringify(draft)).catch(() => {});
  }, [web, draft]);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [dirty, setDirty] = useState(false);
  const [saving, setSaving] = useState(false);
  const [picking, setPicking] = useState<null | "start" | "stop" | "finish">(null);
  // Changing the first pub (when the tour starts there) rather than adding another.
  const [replaceFirst, setReplaceFirst] = useState(false);
  const [pubFor, setPubFor] = useState<Town | null>(null);
  const [calendar, setCalendar] = useState(false);

  const [people, setPeople] = useState<{ total: number; with_account: number } | null>(null);
  const [organisers, setOrganisers] = useState<Organiser[]>([]);
  const [peopleList, setPeopleList] = useState<Person[]>([]);
  const [page, setPage] = useState<"stops" | "trains" | "share" | "preview">(initialPage);
  const [tester, setTester] = useState(false);
  useEffect(() => {
    if (!web) amTester().then(setTester);
  }, []);

  useEffect(() => {
    if (!id) return;
    loadDraft(id).then((d) => {
      setDraft(d);
      if (d.date && d.date < londonToday()) setPage("preview");
    }, (e) => setLoadError(e instanceof Error ? e.message : "Couldn't open the tour."));
    tourPeople(id).then(setPeople);
    tourOrganisers(id).then(setOrganisers);
    tourPeopleList(id).then(setPeopleList);
  }, [id]);

  const stations = REGION_STATIONS[draft?.region ?? "south-east"];
  const towns = useMemo(() => townsOf(stations), [stations]);
  const locked = !!draft?.id && !!draft.date && draft.date < londonToday();
  // Once the tour's under way (a pub ticked off), what's happened can't change.
  const started = !!draft?.stops.some((s) => s.doneAt);

  const update = (patch: Partial<Draft>) => {
    setDraft((d) => (d ? withStart({ ...d, ...patch }) : d));
    setDirty(true);
  };
  const updateStop = (key: string, patch: Partial<DraftStop>) =>
    update({ stops: draft!.stops.map((s) => (s.key === key ? { ...s, ...patch } : s)) });

  /**
   * Any change to the stops' order or stations goes through here: trains for
   * journeys that no longer exist are cleared, after a warning.
   */
  const changeStops = (stops: DraftStop[], startCrs: string | null = draft!.startCrs, endCrs: string | null = draft!.endCrs) => {
    const startSt = startCrs ? findStation(startCrs) : undefined;
    const endSt = endCrs ? findStation(endCrs) : undefined;
    const legs = tourLegs(
      startSt ? { crs: startSt.crs, stationName: startSt.name } : null,
      stops,
      endSt ? { crs: endSt.crs, stationName: endSt.name } : null
    );
    // Trains for going the other way are kept too (for reversing back).
    const backLegs = tourLegs(
      (endSt ?? startSt) ? { crs: (endSt ?? startSt)!.crs, stationName: (endSt ?? startSt)!.name } : null,
      [...stops].reverse(),
      endSt && startSt ? { crs: startSt.crs, stationName: startSt.name } : null
    );
    const { kept, dropped } = keepValidTrains(draft!.trains, [...legs, ...backLegs]);
    // A new start station means different stations along the way.
    const apply = () => update({ stops, startCrs, endCrs, trains: kept, pickups: startCrs === draft!.startCrs ? draft!.pickups : [] });
    if (!dropped) return apply();
    Alert.alert(
      "This changes the train journeys",
      `${dropped} ${dropped === 1 ? "train" : "trains"} you'd chosen won't fit the new order and will need choosing again.`,
      [
        { text: "Cancel", style: "cancel" },
        { text: "Change it", style: "destructive", onPress: apply },
      ]
    );
  };
  // Shown on the Trains page after reversing, until the trains are kept.
  const [reverseNote, setReverseNote] = useState<string | null>(null);
  // The tour as it was before reversing (until saved), for "Cancel reversal".
  const [preReverse, setPreReverse] = useState<{ draft: Draft; dirty: boolean } | null>(null);
  const cancelReversal = () => {
    if (!preReverse) return;
    setDraft(preReverse.draft);
    setDirty(preReverse.dirty);
    setPreReverse(null);
    setReverseNote(null);
  };

  /** The tour the other way round (before it starts), optionally an hour later. */
  const reverse = () => {
    // Reversing back before saving: that's just cancelling.
    if (preReverse) return cancelReversal();
    const go = (laterBy: number) => {
      setPreReverse({ draft: draft!, dirty });
      setDraft((d) => (d ? reverseDraft(d, laterBy) : d));
      setDirty(true);
      setReverseNote(
        laterBy
          ? "Reversed and starting an hour later. Check the last few trains: if the last one home doesn't fit, shorten a stop or skip a pub. Then Keep these trains and Save."
          : "Reversed! Check the trains below, then Keep these trains and Save. Nothing changes for the group until you save."
      );
      setPage("trains");
    };
    Alert.alert(
      "Do the tour the other way round?",
      "The pubs go in reverse order and the trains are picked again, as close to your planned times as possible." +
        (draft!.pickups.length ? " Pick-ups along the way will be cleared." : "") +
        " Nothing changes for the group until you save.",
      [
        { text: "Cancel", style: "cancel" },
        { text: "Reverse + start an hour later", onPress: () => go(60) },
        { text: "Reverse", onPress: () => go(0) },
      ]
    );
  };

  const moveStop = (i: number, by: -1 | 1) => {
    if (draft!.stops[i].doneAt || draft!.stops[i + by]?.doneAt) return;
    const next = [...draft!.stops];
    [next[i], next[i + by]] = [next[i + by], next[i]];
    changeStops(next);
  };

  // A rough check before trains exist: does the pub time fit the day?
  const fit = useMemo(() => {
    if (!draft) return null;
    const window = (toMin(draft.finishBy) - toMin(draft.startTime) + 1440) % 1440;
    const inPubs = draft.stops.reduce((t, s) => t + s.stay, 0);
    const walking = draft.stops.reduce((t, s) => t + s.walkFrom + s.walkTo, 0);
    return { window, inPubs, walking, left: window - inPubs - walking };
  }, [draft]);

  const save = async () => {
    if (!draft) return;
    setSaving(true);
    try {
      const saved = await saveDraft(draft);
      setDraft(saved);
      setDirty(false);
      // Saved: the reversal is the tour now (reversing again brings back the old trains).
      setPreReverse(null);
      setReverseNote(null);
    } catch (e) {
      Alert.alert("Not saved", e instanceof Error ? e.message : "Try again.");
    } finally {
      setSaving(false);
    }
  };

  const back = () => {
    if (!dirty || web) return onBack();
    Alert.alert("Leave without saving?", "Your changes to this tour will be lost.", [
      { text: "Keep editing", style: "cancel" },
      { text: "Leave", style: "destructive", onPress: onBack },
    ]);
  };

  const remove = () =>
    Alert.alert("Delete this tour?", "This can't be undone. Anyone with the code will lose it too.", [
      { text: "Cancel", style: "cancel" },
      {
        text: "Delete",
        style: "destructive",
        onPress: async () => {
          try {
            await deleteTour(draft!.id!);
            onBack();
          } catch (e) {
            Alert.alert("Not deleted", e instanceof Error ? e.message : "Try again.");
          }
        },
      },
    ]);

  if (!draft) {
    return (
      <View style={ui.screen}>
        <Header title="Tour" onBack={onBack} />
        <View style={{ padding: 24, alignItems: "center", gap: 10 }}>
          {loadError ? <Text style={ui.error}>{loadError}</Text> : <ActivityIndicator color={C.red} />}
        </View>
      </View>
    );
  }

  const start = draft.startCrs ? findStation(draft.startCrs) : undefined;
  const previewData = page === "preview" && draft.date ? previewTourData(draft, (crs) => findStation(crs)?.name ?? crs) : null;
  const finish = draft.endCrs ? findStation(draft.endCrs) : undefined;
  const legs = tourLegs(
    start ? { crs: start.crs, stationName: start.name } : null,
    draft.stops,
    finish ? { crs: finish.crs, stationName: finish.name } : null
  );
  // Is the train out of this pub chosen? Then the trains decide the time there.
  const trainOutChosen = (pubName: string) =>
    legs.some((l) => l.kind === "train" && l.fromPub === pubName && !!draft.trains[l.key]);

  return (
    <KeyboardAvoidingView style={ui.screen} behavior={Platform.OS === "ios" ? "padding" : undefined}>
      <StatusBar style="light" />
      <Header title={draft.id ? draft.name || "Your tour" : "New tour"} sub={locked ? "This tour has happened 🍻" : "Build your crawl"} onBack={back} />
      <View style={styles.tabs}>
        {(
          locked
            ? ([["preview", "The day"]] as const)
            : ([
                ["stops", "1 · Stops"],
                ["trains", "2 · Trains"],
                ...(web ? [] : ([["share", "3 · People"]] as const)),
                ["preview", web ? "3 · Preview" : "4 · Preview"],
              ] as const)
        ).map(([k, label]) => (
          <Pressable key={k} onPress={() => setPage(k)} style={[styles.tab, page === k && styles.tabOn]}>
            <Text style={[styles.tabText, page === k && styles.tabTextOn]}>{label}</Text>
          </Pressable>
        ))}
      </View>
      {page === "preview" && previewData ? (
        <TourScreen crawlId={draft.id ?? "preview"} role="member" onLeave={() => {}} preview={previewData} />
      ) : (
      <ScrollView contentContainerStyle={ui.body} keyboardShouldPersistTaps="handled">
        {page === "preview" && (
          <View style={styles.banner}>
            <Text style={styles.bannerText}>
              👀 The preview shows the tour exactly as everyone will see it on the day. Choose the date, add your pubs and keep the trains (page 2) to see it.
            </Text>
          </View>
        )}
        {started && !locked && page === "stops" && (
          <View style={styles.banner}>
            <Text style={styles.bannerText}>
              🍻 The tour's under way, so the start and the pubs already ticked off are locked. You can still change what's to come.
            </Text>
          </View>
        )}
        {locked && (
          <View style={styles.banner}>
            <Text style={styles.bannerText}>This tour's date has passed, so it's kept as it was. Build a new one for your next crawl!</Text>
          </View>
        )}

        {page === "stops" && (
          <>
        <Section title="Name">
          <TextInput
            value={draft.name}
            onChangeText={(t) => update({ name: t })}
            placeholder="e.g. Spoons by the Sea"
            placeholderTextColor={C.muted}
            editable={!locked}
            style={ui.input}
          />
        </Section>

        <Section title="Date">
          <Pressable disabled={locked || started} onPress={() => setCalendar(true)} style={[ui.card, styles.rowBetween]}>
            <Text style={[styles.value, !draft.date && styles.placeEmpty]}>📅 {draft.date ? prettyDate(draft.date) : "Choose a date"}</Text>
            {!locked && <Text style={styles.change}>{draft.date ? "Change" : "Choose"}</Text>}
          </Pressable>
          {!draft.date && <Text style={ui.hint}>Today or any day after. The trains are planned for this date.</Text>}
          {!locked && !!draft.date && trainsOpenOn(draft.date) > londonToday() && (
            <Text style={ui.hint}>
              Plan your pubs now. You can choose the trains from {prettyDate(trainsOpenOn(draft.date))} ({TRAIN_WINDOW_DAYS / 7} weeks
              before).
            </Text>
          )}
        </Section>

        <Section title="Area">
          <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.areas}>
            {REGIONS.map((r) => {
              const on = draft.region === r.id;
              return (
                <Pressable
                  key={r.id}
                  onPress={() => update({ region: r.id })}
                  style={[styles.area, on && styles.areaOn]}
                  accessibilityRole="radio"
                  accessibilityState={{ selected: on }}
                >
                  <Text style={[styles.areaName, on && styles.areaNameOn]} numberOfLines={1}>
                    {r.name}
                  </Text>
                  <Text style={[styles.areaSub, on && styles.areaSubOn]} numberOfLines={2}>
                    {r.sub.replace(" & ", " and ")}
                  </Text>
                </Pressable>
              );
            })}
          </ScrollView>
          <Text style={ui.hint}>More areas coming.</Text>
        </Section>

        <Section title="Start and finish">
          <View style={styles.places}>
            <View style={[ui.card, styles.place]}>
              <Text style={styles.placeLabel}>{draft.startAtPub ? "🍺 Start" : "🚉 Start"}</Text>
              {draft.startAtPub ? (
                <Pressable
                  disabled={locked || started}
                  onPress={() => {
                    setReplaceFirst(!!draft.stops[0]);
                    setPicking("stop");
                  }}
                >
                  <Text style={[styles.placeName, !draft.stops[0] && styles.placeEmpty]} numberOfLines={2}>
                    {draft.stops[0] ? draft.stops[0].pubName : "Your first pub"}
                  </Text>
                  {!locked && !started && <Text style={styles.change}>{draft.stops[0] ? "Change" : "Choose"}</Text>}
                </Pressable>
              ) : (
                <Pressable disabled={locked || started} onPress={() => setPicking("start")}>
                  <Text style={[styles.placeName, !start && styles.placeEmpty]} numberOfLines={2}>
                    {start ? start.name : "Choose a station"}
                  </Text>
                  {!locked && <Text style={styles.change}>{start ? "Change" : "Choose"}</Text>}
                </Pressable>
              )}
              <Pressable
                disabled={locked || started}
                onPress={() =>
                  draft.startAtPub
                    ? update({
                        startAtPub: false,
                        stops: draft.stops.map((s, i) => (i === 0 ? { ...s, walkFrom: s.walkTo } : s)),
                      })
                    : update({ startAtPub: true })
                }
                style={styles.tickRow}
                accessibilityRole="checkbox"
                accessibilityState={{ checked: !draft.startAtPub }}
                hitSlop={6}
              >
                <View style={[styles.box, !draft.startAtPub && styles.boxOn]}>
                  {!draft.startAtPub && <Text style={styles.boxTick}>✓</Text>}
                </View>
                <Text style={styles.tickText}>Start at a station</Text>
              </Pressable>
            </View>
            <View style={[ui.card, styles.place]}>
              <Text style={styles.placeLabel}>🏁 Finish</Text>
              <Pressable disabled={locked || !finish} onPress={() => setPicking("finish")}>
                <Text style={[styles.placeName, !finish && styles.placeEmpty]} numberOfLines={2}>
                  {finish ? finish.name : draft.startAtPub && draft.stops[0] ? `Back to ${draft.stops[0].stationName}` : "Back at the start"}
                </Text>
              </Pressable>
              <Pressable
                disabled={locked}
                onPress={() => (draft.endCrs ? changeStops(draft.stops, draft.startCrs, null) : setPicking("finish"))}
                style={styles.tickRow}
                accessibilityRole="checkbox"
                accessibilityState={{ checked: !!draft.endCrs }}
                hitSlop={6}
              >
                <View style={[styles.box, draft.endCrs && styles.boxOn]}>{draft.endCrs && <Text style={styles.boxTick}>✓</Text>}</View>
                <Text style={styles.tickText}>Somewhere different</Text>
              </Pressable>
            </View>
          </View>
          <Stepper
            label={draft.startAtPub ? "Meet at the first pub" : "Start from"}
            value={draft.startTime}
            disabled={locked || started}
            onMinus={() => update({ startTime: toHHMM((toMin(draft.startTime) + 1440 - 15) % 1440) })}
            onPlus={() => update({ startTime: toHHMM((toMin(draft.startTime) + 15) % 1440) })}
          />
          <Stepper
            label="Finish by"
            value={draft.finishBy}
            disabled={locked}
            onMinus={() => update({ finishBy: toHHMM((toMin(draft.finishBy) + 1440 - 15) % 1440) })}
            onPlus={() => update({ finishBy: toHHMM((toMin(draft.finishBy) + 15) % 1440) })}
          />
        </Section>

        <Section title="Station buffer" hint="Time on the platform before each train, so nobody misses it. Pub times allow for this.">
          <Stepper
            label="🚉 Be at the station"
            value={draft.buffer === 0 ? "On time" : `${mins(draft.buffer)} early`}
            disabled={locked}
            onMinus={() => update({ buffer: Math.max(0, draft.buffer - 1) })}
            onPlus={() => update({ buffer: Math.min(20, draft.buffer + 1) })}
          />
        </Section>

        <Section title={`Pubs (${draft.stops.length})`} hint="In the order you'll visit them.">
          {draft.stops.map((s, i) => (
            <View key={s.key} style={[ui.card, s.doneAt && styles.doneCard]}>
              <View style={styles.rowBetween}>
                <View style={{ flex: 1 }}>
                  <Text style={styles.stopName}>
                    {i + 1}. {s.pubName}
                  </Text>
                  <Text style={ui.muted}>
                    🚉 {s.stationName} station
                  </Text>
                </View>
                {!locked && !s.doneAt && (
                  <View style={styles.moveCol}>
                    <Pressable disabled={i === 0} onPress={() => moveStop(i, -1)} hitSlop={6}>
                      <Text style={[styles.move, i === 0 && styles.moveOff]}>▲</Text>
                    </Pressable>
                    <Pressable disabled={i === draft.stops.length - 1} onPress={() => moveStop(i, 1)} hitSlop={6}>
                      <Text style={[styles.move, i === draft.stops.length - 1 && styles.moveOff]}>▼</Text>
                    </Pressable>
                  </View>
                )}
              </View>
              {!s.doneAt && (
              <View style={{ marginTop: 8, gap: 6 }}>
                {/* One walk each way: there and back are to the same station. */}
                <Stepper
                  label="🚶 Walk each way"
                  value={mins(s.walkTo)}
                  disabled={locked || !!s.doneAt}
                  onMinus={() => {
                    const m = Math.max(1, s.walkTo - 1);
                    updateStop(s.key, { walkFrom: m, walkTo: m });
                  }}
                  onPlus={() => {
                    const m = Math.min(60, s.walkTo + 1);
                    updateStop(s.key, { walkFrom: m, walkTo: m });
                  }}
                />
                <Pressable
                  onPress={() => Linking.openURL(walkUrl(stationOf(s.stationName), placeOf(s))).catch(() => {})}
                  style={styles.walkLink}
                  hitSlop={6}
                  accessibilityRole="link"
                >
                  <Text style={styles.walkLinkText}>🗺️ Walking route: {s.stationName} station ↔ {s.pubName} ›</Text>
                </Pressable>
                {trainOutChosen(s.pubName) ? (
                  // Once the train out is chosen, that sets the time here.
                  <Pressable onPress={() => setPage("trains")} style={styles.setByTrains}>
                    <Text style={styles.setByTrainsText}>🍺 Time in the pub is set by the train you've chosen</Text>
                    <Text style={styles.change}>Trains ›</Text>
                  </Pressable>
                ) : (
                  <>
                    <Stepper
                      label="🍺 Time in the pub"
                      value={duration(s.stay)}
                      disabled={locked || !!s.doneAt}
                      onMinus={() => updateStop(s.key, { stay: Math.max(10, s.stay - 10) })}
                      onPlus={() => updateStop(s.key, { stay: Math.min(240, s.stay + 10) })}
                    />
                    <Text style={styles.stayNote}>The trains will get you as close to this as they can, and never more than 10 mins under.</Text>
                  </>
                )}
              </View>
              )}
              {s.doneAt && <Text style={styles.doneTag}>✅ Done</Text>}
              {!locked && !s.doneAt && (
                <Pressable
                  onPress={() =>
                    Alert.alert("Remove this pub?", s.pubName, [
                      { text: "Cancel", style: "cancel" },
                      { text: "Remove", style: "destructive", onPress: () => changeStops(draft.stops.filter((x) => x.key !== s.key)) },
                    ])
                  }
                  hitSlop={6}
                >
                  <Text style={styles.remove}>Remove</Text>
                </Pressable>
              )}
            </View>
          ))}
          {!locked && <Button label="＋  Add a pub" kind="ghost" onPress={() => setPicking("stop")} />}
          {!locked && !started && draft.stops.length >= 2 && (
            <Pressable onPress={reverse} hitSlop={8} style={{ alignSelf: "center", paddingVertical: 6, alignItems: "center" }}>
              <Text style={styles.change}>{preReverse ? "↩︎ Cancel reversal" : "🔄 Reverse the tour"}</Text>
              {!preReverse && <Text style={styles.reverseHint}>Trains going wrong? Do it the other way round.</Text>}
            </Pressable>
          )}
        </Section>

        {fit && draft.stops.length > 0 && (
          <View style={[ui.card, fit.left < 0 && styles.overCard]}>
            <Text style={styles.value}>
              ⏱ {duration(fit.inPubs)} in pubs + {duration(fit.walking)} walking, out of {duration(fit.window)}
            </Text>
            <Text style={[ui.hint, { marginTop: 4 }]}>
              {fit.left < 0
                ? `That's ${duration(-fit.left)} over before any trains. Remove a pub or shorten some stays.`
                : `${duration(fit.left)} left for trains and waiting.`}
            </Text>
          </View>
        )}

          </>
        )}

        {page === "trains" && (
          <>
          {reverseNote && (
            <View style={styles.banner}>
              <Text style={styles.bannerText}>🔄 {reverseNote}</Text>
            </View>
          )}
          <TrainsPage
            legs={legs}
            draft={draft}
            locked={locked}
            dirty={dirty}
            doneStops={new Set(draft.stops.filter((x) => x.doneAt).map((x) => x.pubName))}
            onTrains={(trains) => {
              update({ trains });
              setReverseNote(null);
            }}
            onPickups={(pickups) => update({ pickups })}
            onOpenTour={draft.id ? () => onOpenTour(draft.id!) : undefined}
          />
          </>
        )}

        {page === "share" && (
          <>
            <SharePage draft={draft} people={people} peopleList={peopleList} organisers={organisers} />
            {tester && draft.id && draft.ready && (
              <Section title="🧪 Testing (only you see this)">
                <Button
                  label="Make a daily test copy"
                  kind="ghost"
                  onPress={async () => {
                    try {
                      await makeDailyTest(draft.id!);
                      Alert.alert(
                        "Test copy made",
                        `"${draft.name} (daily test)" is in My tours. It moves to today every night, with ticks and train changes reset, so you can test alerts daily.`
                      );
                    } catch (e) {
                      Alert.alert("Not made", e instanceof Error ? e.message : "Try again.");
                    }
                  }}
                />
              </Section>
            )}
          </>
        )}

        {!locked && !web && (page === "stops" || page === "trains") && (
          <Button label={draft.id ? "Save changes" : "Save tour"} onPress={save} busy={saving} disabled={!dirty && !!draft.id} />
        )}
        {web && (page === "stops" || page === "trains" || page === "preview") && (
          <Button
            label="Save & get your tour code  →"
            onPress={() => web.onCheckout(draft)}
            disabled={!draft.date || !draft.startCrs || draft.stops.length === 0}
          />
        )}
        {web && (!draft.date || draft.stops.length === 0) && (
          <Text style={[ui.hint, { textAlign: "center" }]}>
            {!draft.date && draft.stops.length === 0
              ? "Choose a date and add a pub to carry on."
              : !draft.date
                ? "Choose the date of your tour to carry on."
                : "Add a pub to carry on."}
          </Text>
        )}
        {!locked && preReverse && (page === "stops" || page === "trains") && (
          <Button label="↩︎  Cancel reversal" kind="ghost" onPress={cancelReversal} />
        )}
        {!locked && draft.id && draft.isOwner && page === "stops" && <Button label="Delete this tour" kind="danger" onPress={remove} />}
        {!draft.id && page === "stops" && (draft.stops.length > 0 || !!draft.date || !!draft.name) && (
          <Button
            label="Start again"
            kind="ghost"
            onPress={() =>
              Alert.alert("Start again?", "This clears everything on this tour so you can start from scratch.", [
                { text: "Keep it", style: "cancel" },
                {
                  text: "Start again",
                  style: "destructive",
                  onPress: () => {
                    setDraft(blank());
                    setDirty(false);
                  },
                },
              ])
            }
          />
        )}
      </ScrollView>
      )}

      {picking && (
        <StationSearch
          title={
            picking === "start"
              ? "Where does the tour start?"
              : picking === "finish"
                ? "Where does the tour finish?"
                : draft.stops.length === 0 || replaceFirst
                  ? "Which town is your first pub in?"
                  : "Which town is the next pub in?"
          }
          towns={picking === "stop" ? towns : undefined}
          onPickTown={(t) => {
            setPubFor(t);
            setPicking(null);
          }}
          stations={stations}
          near={
            (picking === "stop" && !replaceFirst) || picking === "finish"
              ? findStation(draft.stops.length ? draft.stops[draft.stops.length - 1].crs : draft.startCrs ?? "")
              : undefined
          }
          onClose={() => {
            setPicking(null);
            setReplaceFirst(false);
          }}
          onPick={(st) => {
            if (picking === "start") changeStops(draft.stops, st.crs);
            else if (picking === "finish") changeStops(draft.stops, draft.startCrs, st.crs === draft.startCrs ? null : st.crs);
            else setPubFor({ name: st.name, stations: [st], lat: st.lat, lng: st.lng });
            setPicking(null);
          }}
        />
      )}

      {pubFor && (
        <PubPicker
          nodeId={null}
          currentName=""
          town={undefined}
          stationCrs={pubFor.stations[0].crs}
          stationName={pubFor.name}
          stationPos={pubFor}
          townStations={pubFor.stations}
          inboundConnId={null}
          outboundConnId={null}
          currentWalkFrom={5}
          currentWalkTo={5}
          onClose={() => {
            setPubFor(null);
            setReplaceFirst(false);
          }}
          onChanged={() => {}}
          onPick={(p) => {
            const stop: DraftStop = {
                  key: newKey(),
                  venueId: null,
                  crs: p.nearCrs ?? pubFor.stations[0].crs,
                  stationName: p.nearName ?? pubFor.stations[0].name,
                  pubName: p.name,
                  street: p.street,
                  lat: p.lat,
                  lng: p.lng,
                  osmId: p.osmId,
                  walkFrom: p.walkFrom,
                  walkTo: p.walkTo,
                  stay: draft.stops[0] && replaceFirst ? draft.stops[0].stay : 60,
            };
            changeStops(replaceFirst && draft.stops[0] ? [stop, ...draft.stops.slice(1)] : [...draft.stops, stop]);
            setReplaceFirst(false);
          }}
        />
      )}

      {calendar && (
        <CalendarSheet
          value={draft.date}
          min={londonToday()}
          max={oneYearOn(londonToday())}
          onClose={() => setCalendar(false)}
          onPick={(d) => {
            setCalendar(false);
            if (d === draft.date) return;
            // Trains belong to a date: a new date needs them choosing again.
            if (Object.keys(draft.trains).length === 0) return update({ date: d });
            Alert.alert("Change the date?", "The trains you've chosen are for the old date, so they'll need choosing again.", [
              { text: "Cancel", style: "cancel" },
              { text: "Change it", style: "destructive", onPress: () => update({ date: d, trains: {} }) },
            ]);
          }}
        />
      )}
    </KeyboardAvoidingView>
  );
}

/* ------------------------------------------------------------------ */

function SharePage({
  draft,
  people,
  peopleList,
  organisers,
}: {
  draft: Draft;
  people: { total: number; with_account: number } | null;
  peopleList: Person[];
  organisers: Organiser[];
}) {
  if (!draft.id) {
    return <Text style={[ui.hint, { textAlign: "center", marginTop: 20 }]}>Save the tour first, then you can share it.</Text>;
  }
  const invite = (kind: "group" | "organiser") =>
    Share.share({
      message:
        kind === "group"
          ? inviteMessage(draft.name, prettyDate(draft.date), draft.shareCode)
          : `Help me organise "${draft.name}" 🍺🚆\nGet the app and sign in, then enter this organiser code: ${draft.adminCode}\n\n${GET_THE_APP}`,
    });
  return (
    <>
      <Section title="Group code" hint="For everyone coming. No account needed.">
        <View style={[ui.card, styles.rowBetween]}>
          <Text selectable style={styles.code}>
            {draft.shareCode}
          </Text>
          <Button label="Share / copy" kind="green" onPress={() => invite("group")} />
        </View>
      </Section>

      {people && (
        <Section title="Who's coming">
          <View style={ui.card}>
            <Text style={styles.value}>
              👥 {peopleLabel(people.total)}
            </Text>
            <Text style={[ui.hint, { marginTop: 4 }]}>
              {people.total <= 1 ? "Share the group code and everyone who joins shows up here." : "Everyone who's joined:"}
            </Text>
            {peopleList.some((p) => p.left_at) && (
              <Text style={[ui.hint, { marginTop: 10 }]}>
                👋 Left:{" "}
                {peopleList
                  .filter((p) => p.left_at)
                  .map((p) => p.name)
                  .join(", ")}
              </Text>
            )}
            {people.total > 1 && (
              <View style={styles.names}>
                {peopleList
                  .filter((p) => !p.is_you && !p.left_at)
                  .map((p, i) => (
                    <Text key={i} style={styles.nameChip}>
                      {p.role === "admin" ? "🤝 " : "🍺 "}
                      {p.name}
                    </Text>
                  ))}
              </View>
            )}
          </View>
        </Section>
      )}

      <Section title={`Organisers (${organisers.length})`}>
        <View style={ui.card}>
          {organisers.map((o, i) => (
            <Text key={i} style={[styles.value, { marginBottom: 4 }]}>
              {o.is_owner ? "👑 " : "🤝 "}
              {o.name}
              {o.is_you ? " (you)" : ""}
            </Text>
          ))}
        </View>
      </Section>

      {draft.adminCode && (
        <Section
          title="Add a co-organiser"
          hint="They can change the tour and tick pubs off on the day. They'll need to sign in to an account before using this code, so you can see who's helping."
        >
          <View style={[ui.card, styles.rowBetween]}>
            <Text selectable style={[styles.code, { color: C.muted }]}>
              {draft.adminCode}
            </Text>
            <Button label="Invite" kind="ghost" onPress={() => invite("organiser")} />
          </View>
        </Section>
      )}
    </>
  );
}

/* ------------------------------------------------------------------ */

/** Straight-line km between two places (stations or towns). */
function km(a: { lat: number; lng: number }, b: { lat: number; lng: number }) {
  const rad = (d: number) => (d * Math.PI) / 180;
  const h =
    Math.sin(rad(b.lat - a.lat) / 2) ** 2 + Math.cos(rad(a.lat)) * Math.cos(rad(b.lat)) * Math.sin(rad(b.lng - a.lng) / 2) ** 2;
  return 2 * 6371 * Math.asin(Math.sqrt(h));
}

function StationSearch(props: {
  title: string;
  stations: RegionStation[];
  /** Sort nearest to this station first (the previous stop). */
  near?: RegionStation;
  /** Looking for a pub: search towns (not stations), and show nothing until they type (unless there's a nearby list). */
  towns?: Town[];
  onPickTown?: (t: Town) => void;
  onPick: (s: RegionStation) => void;
  onClose: () => void;
}) {
  const [q, setQ] = useState("");
  const byTown = !!props.towns;
  const shown = useMemo(() => {
    const f = q.trim().toLowerCase();
    const list = props.stations
      .filter((s) => !f || s.name.toLowerCase().includes(f) || s.crs.toLowerCase() === f)
      .map((s) => ({ ...s, km: props.near ? km(props.near, s) : null }));
    if (props.near) list.sort((a, b) => a.km! - b.km!);
    return list;
  }, [q, props.stations, props.near]);
  const shownTowns = useMemo(() => {
    if (!props.towns) return [];
    const f = q.trim().toLowerCase();
    const list = props.towns
      .filter((t) => !f || t.name.toLowerCase().includes(f) || t.stations.some((s) => s.name.toLowerCase().includes(f)))
      .map((t) => ({ ...t, km: props.near ? km(props.near, t) : null }));
    if (props.near) list.sort((a, b) => a.km! - b.km!);
    return list;
  }, [q, props.towns, props.near]);
  const showList = !byTown || !!props.near || q.trim().length >= 2;
  const distance = (d: number | null, fallback: string) =>
    d != null ? (d < 0.5 ? "same town" : `${d.toFixed(d < 10 ? 1 : 0)} km`) : fallback;
  return (
    <Sheet onClose={props.onClose}>
      <View style={[ui.screen, { padding: 18 }]}>
        <View style={styles.rowBetween}>
          <Text style={styles.sheetTitle}>{props.title}</Text>
          <Pressable onPress={props.onClose} hitSlop={12}>
            <Text style={styles.close}>✕</Text>
          </Pressable>
        </View>
        <TextInput
          value={q}
          onChangeText={setQ}
          placeholder={byTown ? "Type a town, e.g. Canterbury" : "Search stations"}
          placeholderTextColor={C.muted}
          autoCorrect={false}
          autoFocus={byTown}
          style={[ui.input, { marginVertical: 12 }]}
        />
        {props.near && !q.trim() && <Text style={[ui.hint, { marginBottom: 8 }]}>Nearest to {props.near.name} first</Text>}
        {byTown && !props.near && !q.trim() && (
          <Text style={[ui.hint, { marginBottom: 8 }]}>Then pick the pub from a map and a list. We'll work out the nearest station.</Text>
        )}
        <ScrollView keyboardShouldPersistTaps="handled">
          {showList &&
            (byTown
              ? shownTowns.map((t) => (
                  <Pressable
                    key={t.name}
                    onPress={() => props.onPickTown?.(t)}
                    style={({ pressed }) => [styles.stationRow, pressed && { opacity: 0.6 }]}
                  >
                    <View style={{ flex: 1 }}>
                      <Text style={styles.value}>📍 {t.name}</Text>
                      {t.stations.length > 1 && <Text style={ui.muted}>{t.stations.map((s) => s.name).join(" · ")}</Text>}
                    </View>
                    <Text style={ui.muted}>{distance(t.km, "")}</Text>
                  </Pressable>
                ))
              : shown.map((s) => (
                  <Pressable key={s.crs} onPress={() => props.onPick(s)} style={({ pressed }) => [styles.stationRow, pressed && { opacity: 0.6 }]}>
                    <Text style={styles.value}>🚉 {s.name}</Text>
                    <Text style={ui.muted}>{s.km != null ? (s.km < 0.5 ? "same station" : `${s.km.toFixed(s.km < 10 ? 1 : 0)} km`) : s.crs}</Text>
                  </Pressable>
                )))}
          {showList && (byTown ? shownTowns.length === 0 : shown.length === 0) && (
            <Text style={[ui.hint, { textAlign: "center", padding: 16 }]}>
              {byTown ? "No towns match. For now we only know towns with a railway station." : "No stations match."}
            </Text>
          )}
          <Text style={styles.credit}>Station data: Trainline EU / uk-railway-stations (ODbL)</Text>
        </ScrollView>
      </View>
    </Sheet>
  );
}

/* ------------------------------------------------------------------ */

/** Tours can be planned up to a year ahead (trains are chosen nearer the time). */
function oneYearOn(day: string): string {
  const d = new Date(`${day}T12:00:00Z`);
  d.setUTCFullYear(d.getUTCFullYear() + 1);
  return d.toISOString().slice(0, 10);
}

function CalendarSheet(props: { value: string; min: string; max?: string; onPick: (d: string) => void; onClose: () => void }) {
  const [month, setMonth] = useState(() => {
    const d = new Date(`${props.value || props.min}T12:00:00`);
    return new Date(d.getFullYear(), d.getMonth(), 1);
  });
  const iso = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
  const days = useMemo(() => {
    const first = (month.getDay() + 6) % 7; // Monday first
    const count = new Date(month.getFullYear(), month.getMonth() + 1, 0).getDate();
    const cells: (Date | null)[] = Array(first).fill(null);
    for (let i = 1; i <= count; i++) cells.push(new Date(month.getFullYear(), month.getMonth(), i));
    while (cells.length % 7) cells.push(null);
    return cells;
  }, [month]);
  const shift = (by: number) => setMonth(new Date(month.getFullYear(), month.getMonth() + by, 1));

  return (
    <Sheet onClose={props.onClose}>
      <View style={[ui.screen, { padding: 18 }]}>
        <View style={styles.rowBetween}>
          <Text style={styles.sheetTitle}>When's the tour?</Text>
          <Pressable onPress={props.onClose} hitSlop={12}>
            <Text style={styles.close}>✕</Text>
          </Pressable>
        </View>
        <View style={[styles.rowBetween, { marginVertical: 16 }]}>
          <Pressable onPress={() => shift(-1)} hitSlop={12}>
            <Text style={styles.monthArrow}>‹</Text>
          </Pressable>
          <Text style={styles.value}>{month.toLocaleDateString("en-GB", { month: "long", year: "numeric" })}</Text>
          <Pressable onPress={() => shift(1)} hitSlop={12}>
            <Text style={styles.monthArrow}>›</Text>
          </Pressable>
        </View>
        <View style={styles.grid}>
          {["M", "T", "W", "T", "F", "S", "S"].map((d, i) => (
            <Text key={i} style={[styles.cell, styles.dayHead]}>
              {d}
            </Text>
          ))}
          {days.map((d, i) => {
            if (!d) return <View key={i} style={styles.cell} />;
            const v = iso(d);
            const off = v < props.min || (!!props.max && v > props.max);
            const on = v === props.value;
            return (
              <Pressable key={i} disabled={off} onPress={() => props.onPick(v)} style={styles.cell}>
                <View style={[styles.dayCircle, on && styles.cellOn]}>
                  <Text style={[styles.dayNum, off && { color: C.line }, on && { color: "#fff" }]}>{d.getDate()}</Text>
                </View>
              </Pressable>
            );
          })}
        </View>
      </View>
    </Sheet>
  );
}

const styles = StyleSheet.create({
  walkLink: { paddingVertical: 4, paddingLeft: 2 },
  walkLinkText: { color: C.red, fontWeight: "700", fontSize: 14 },
  banner: { backgroundColor: C.goldSoft, borderRadius: 12, padding: 12 },
  tabs: { flexDirection: "row", backgroundColor: C.redDark, paddingHorizontal: 8, paddingVertical: 8, gap: 4 },
  tab: { flex: 1, paddingVertical: 9, borderRadius: 10, alignItems: "center" },
  tabOn: { backgroundColor: C.bg },
  tabText: { color: C.headerSoft, fontWeight: "800", fontSize: 13 },
  tabTextOn: { color: C.red },
  homeCard: { borderWidth: 2, borderColor: C.gold },
  doneTag: { color: C.green, fontWeight: "800", marginTop: 8, textAlign: "right" },
  doneCard: { opacity: 0.55 },
  reverseHint: { color: C.muted, fontSize: 12, marginTop: 2 },
  stayNote: { color: C.muted, fontSize: 12, marginTop: -2, paddingHorizontal: 4 },
  setByTrains: { flexDirection: "row", alignItems: "center", gap: 10, backgroundColor: C.card, borderRadius: 12, padding: 12 },
  setByTrainsText: { flex: 1, color: C.muted, fontWeight: "600" },
  tickRow: { flexDirection: "row", alignItems: "center", gap: 6, marginTop: 6 },
  places: { flexDirection: "row", gap: 10 },
  place: { flex: 1, gap: 4 },
  placeLabel: { color: C.muted, fontSize: 12, fontWeight: "800", textTransform: "uppercase", letterSpacing: 0.5 },
  placeName: { color: C.ink, fontWeight: "800", fontSize: 16 },
  placeEmpty: { color: C.muted, fontWeight: "600" },
  box: { width: 16, height: 16, borderRadius: 4, borderWidth: 1.5, borderColor: C.muted, alignItems: "center", justifyContent: "center", backgroundColor: "#fff" },
  boxOn: { backgroundColor: C.red, borderColor: C.red },
  boxTick: { color: "#fff", fontWeight: "900", fontSize: 10, lineHeight: 12 },
  tickText: { color: C.muted, fontSize: 13, fontWeight: "600" },
  names: { flexDirection: "row", flexWrap: "wrap", gap: 6, marginTop: 8 },
  nameChip: { backgroundColor: C.greenSoft, color: C.green, fontWeight: "700", paddingHorizontal: 10, paddingVertical: 5, borderRadius: 14, overflow: "hidden" },
  trainStatus: { marginTop: 8, color: C.amber, fontWeight: "700" },
  trainChosen: { color: C.green },
  code: { fontSize: 22, fontWeight: "900", letterSpacing: 2, color: C.ink, ...ui.tabular },
  bannerText: { color: C.ink },
  rowBetween: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 10 },
  value: { color: C.ink, fontWeight: "700", fontSize: 15, flexShrink: 1 },
  change: { color: C.red, fontWeight: "800" },
  chips: { flexDirection: "row", flexWrap: "wrap", gap: 8 },
  chip: { borderRadius: 20, paddingHorizontal: 14, paddingVertical: 8, backgroundColor: C.card, borderWidth: 1.5, borderColor: C.line },
  chipOn: { backgroundColor: C.red, borderColor: C.red },
  areas: { gap: 8, paddingRight: 8 },
  area: { width: 112, borderRadius: 12, paddingHorizontal: 12, paddingVertical: 10, backgroundColor: C.card, borderWidth: 1.5, borderColor: C.line },
  areaOn: { backgroundColor: C.red, borderColor: C.red },
  areaName: { color: C.ink, fontWeight: "800", fontSize: 15 },
  areaNameOn: { color: C.yellow },
  areaSub: { color: C.muted, fontSize: 12, marginTop: 2, lineHeight: 16 },
  areaSubOn: { color: C.headerSoft },
  chipText: { color: C.ink, fontWeight: "700" },
  chipTextOn: { color: "#fff" },
  stopName: { fontSize: 17, fontWeight: "800", color: C.ink },
  moveCol: { gap: 6 },
  move: { color: C.red, fontSize: 18 },
  moveOff: { color: C.line },
  remove: { color: C.bad, fontWeight: "700", marginTop: 8, textAlign: "right" },
  overCard: { borderWidth: 2, borderColor: C.bad },
  soon: { backgroundColor: C.greenSoft },
  sheetTitle: { fontSize: 20, fontWeight: "800", color: C.red, flex: 1 },
  close: { fontSize: 20, color: C.muted, padding: 4 },
  stationRow: { flexDirection: "row", justifyContent: "space-between", alignItems: "center", backgroundColor: C.card, borderRadius: 12, padding: 14, marginBottom: 8 },
  credit: { color: C.muted, fontSize: 10, textAlign: "center", marginTop: 6, marginBottom: 30 },
  monthArrow: { fontSize: 30, color: C.red, paddingHorizontal: 12 },
  grid: { flexDirection: "row", flexWrap: "wrap" },
  cell: { width: `${100 / 7}%`, aspectRatio: 1, alignItems: "center", justifyContent: "center" },
  dayCircle: { width: 40, height: 40, borderRadius: 20, alignItems: "center", justifyContent: "center" },
  cellOn: { backgroundColor: C.red },
  dayHead: { color: C.muted, fontWeight: "800", textAlign: "center", aspectRatio: undefined, height: 28 },
  dayNum: { color: C.ink, fontWeight: "700", fontSize: 16 },
});
