import { inviteMessage } from "./shareText";
import { DataCredits, LegalLinks } from "./Legal";
import AsyncStorage from "@react-native-async-storage/async-storage";
import { StatusBar } from "expo-status-bar";
import { useCallback, useEffect, useMemo, useRef, useState, type ComponentRef } from "react";
import { ActivityIndicator, Alert, Animated, AppState, Dimensions, Linking, Modal, PanResponder, Pressable, RefreshControl, ScrollView, Share, StyleSheet, Text, View } from "react-native";
import {
  computeSchedule,
  formatHHMM,
  duration,
  mins,
  withoutLive,
  type Connection,
  type ConnectionTiming,
  type NodeTiming,
  type Plan,
  type PlanNode,
} from "../engine/schedule";
import { loadTour, readCachedTour, NotJoinedError, setDone, setStationBuffer, watchTour, type Role } from "./api";
import { Celebration } from "./Celebration";
import { RoundUp } from "./RoundUp";
import { roundUp } from "./roundUp";
import { allowAlerts, describeScheduled, ensurePermission, getPlainSounds, registerForPush, sendTestAlert, setPlainSounds, syncLeaveAlerts } from "./notifications";
import { formatCrawlDate, planFromDb, type TourData } from "./planFromDb";
import { LoadingScreen } from "./LoadingScreen";
import { PubPicker } from "./PubPicker";
import { buildRoute, routeOrigin, placeName } from "./route";
import { RouteMap, RouteStrip } from "./RouteBoard";
import { TrainPicker } from "./TrainPicker";
import { C } from "./theme";

type TrainConn = Extract<Connection, { kind: "train" }>;

/**
 * The tour itself. Admins (admin code) get the ⚙️ settings and can tick off
 * pubs; everyone else sees the same timetable read-only. Changes save to the
 * database and show on everyone's phone.
 */
const SEEN_KEY = (id: string) => `mtp.seen.${id}`;

export function TourScreen({
  crawlId,
  role,
  onLeave: leaveApp,
  onBack,
  onChooseTrains,
  onSettings,
  preview,
}: {
  crawlId: string;
  role: Role;
  onLeave: () => void;
  /** Signed-in organisers: back to this tour's settings in the builder. */
  onSettings?: () => void;
  /**
   * Builder preview: show this tour as everyone will see it on the day,
   * from data supplied here (nothing loaded, no alerts, no ticking).
   */
  preview?: TourData;
  /** Signed-in accounts: back to My tours (without leaving). */
  onBack?: () => void;
  /** Signed-in organisers: open this tour's Trains page in the builder. */
  onChooseTrains?: () => void;
}) {
  // Leaving also clears this tour's alerts from the phone.
  const onLeave = leaveApp; // App clears alerts and tells the server

  // Opening a tour lets this phone schedule alerts again.
  useEffect(() => {
    if (!preview) allowAlerts();
  }, [crawlId, preview]);

  const [data, setData] = useState<TourData | null>(null);
  const [loadedAt, setLoadedAt] = useState<number | null>(null);
  const [offline, setOffline] = useState(false);
  const [updating, setUpdating] = useState(true); // fetching fresh data right now
  const [pulling, setPulling] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);

  const [previewAsMember, setPreviewAsMember] = useState(false);
  const isAdmin = role === "admin" && !previewAsMember && !preview;
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [showRoundUp, setShowRoundUp] = useState(false);
  // This phone's choice: the app's train sounds for alerts, or the phone's normal sound.
  const [plainSounds, setPlainSoundsState] = useState<boolean | null>(null);
  useEffect(() => {
    getPlainSounds().then(setPlainSoundsState);
  }, []);
  const [alertInfo, setAlertInfo] = useState<string | null>(null);
  const [pickingLeg, setPickingLeg] = useState<number | null>(null);
  const [pickingPub, setPickingPub] = useState<number | null>(null);
  const [showStart, setShowStart] = useState(false);
  const [showRouteMap, setShowRouteMap] = useState(false);

  /* ---- Jumping around the page ---------------------------------------- */
  const scroller = useRef<ComponentRef<typeof ScrollView>>(null);
  const blockY = useRef<Record<string, number>>({}); // node id → y of its block
  const legY = useRef<Record<number, number>>({}); // leg index → y within its block
  const autoScrolled = useRef(false);
  const scrollToY = (y: number) => scroller.current?.scrollTo({ y: Math.max(0, y - 12), animated: true });
  const nextIdRef = useRef<string | null>(null);
  const isAdminRef = useRef(isAdmin);
  isAdminRef.current = isAdmin;

  // Local overrides so taps feel instant; cleared when fresh data arrives.
  const [pendingDone, setPendingDone] = useState<Record<string, boolean>>({});
  const [pendingSkip, setPendingSkip] = useState<Record<string, boolean>>({});
  const [pendingBuffer, setPendingBuffer] = useState<number | null>(null);

  // Re-draw every 30 seconds, so things like "Leave NOW" appear on time without a refresh.
  const [, setClock] = useState(0);
  useEffect(() => {
    const t = setInterval(() => setClock((c) => c + 1), 30_000);
    return () => clearInterval(t);
  }, []);

  /* ---- Organisers: swipe right from the left edge to go back to My tours ---- */
  const swipeX = useRef(new Animated.Value(0)).current;
  const onBackRef = useRef(onBack);
  onBackRef.current = onBack;
  const edgeSwipe = useRef(
    PanResponder.create({
      onStartShouldSetPanResponder: () => true,
      onMoveShouldSetPanResponder: (_e, g) => g.dx > 6 && Math.abs(g.dx) > Math.abs(g.dy),
      onPanResponderMove: (_e, g) => swipeX.setValue(Math.max(0, g.dx)),
      onPanResponderRelease: (_e, g) => {
        const width = Dimensions.get("window").width;
        if (g.dx > width * 0.3 || (g.dx > 40 && g.vx > 0.5)) {
          Animated.timing(swipeX, { toValue: width, duration: 180, useNativeDriver: true }).start(() => onBackRef.current?.());
        } else {
          Animated.spring(swipeX, { toValue: 0, useNativeDriver: true, bounciness: 0 }).start();
        }
      },
      onPanResponderTerminate: () => Animated.spring(swipeX, { toValue: 0, useNativeDriver: true, bounciness: 0 }).start(),
    })
  ).current;

  // Test-only live data, on this phone only, until the real feed is connected.
  const [testDelay, setTestDelay] = useState(0);
  const [testCancel, setTestCancel] = useState(false);

  const loading = useRef(false);
  const gotFresh = useRef(false);
  const refresh = useCallback(async () => {
    if (preview) return;
    if (loading.current) return;
    loading.current = true;
    setUpdating(true);
    try {
      const r = await loadTour(crawlId);
      setData(r.data);
      setLoadedAt(r.at);
      setOffline(r.fromCache);
      if (!r.fromCache) gotFresh.current = true;
      setLoadError(null);
      setPendingDone({});
      setPendingBuffer(null);
    } catch (e) {
      if (e instanceof NotJoinedError) {
        onLeave();
        return;
      }
      setLoadError("Couldn't load the tour. Check your signal.");
    } finally {
      loading.current = false;
      setUpdating(false);
    }
  }, [crawlId, onLeave]);

  // Preview: the builder's data, updated as it changes.
  useEffect(() => {
    if (!preview) return;
    setData(preview);
    setUpdating(false);
  }, [preview]);

  useEffect(() => {
    if (preview) return;
    // Open straight away with the copy saved last time, then update it.
    let cancelled = false;
    readCachedTour(crawlId).then((cached) => {
      if (cancelled || !cached || gotFresh.current) return;
      setData((d) => d ?? cached.data);
      setLoadedAt((t) => t ?? cached.at);
      setOffline(true);
    });
    refresh();
    const stop = watchTour(crawlId, refresh);
    return () => {
      cancelled = true;
      stop();
    };
  }, [crawlId, refresh]);

  const pullToRefresh = useCallback(async () => {
    setPulling(true);
    await refresh();
    setPulling(false);
  }, [refresh]);

  // A tour still being built (no trains yet) can't be shown as a timetable.
  const built = useMemo(() => {
    if (!data || !data.connections?.length) return null;
    try {
      return planFromDb(data);
    } catch (e) {
      console.warn("Tour can't be shown yet", e);
      return null;
    }
  }, [data]);
  const notReady = !!data && !built;

  const plan: Plan | null = useMemo(() => {
    if (!built) return null;
    const p: Plan = {
      ...built.plan,
      stationBuffer: pendingBuffer ?? built.plan.stationBuffer,
      connections: built.plan.connections.map((c) => (c.kind === "train" ? { ...c, train: { ...c.train } } : c)),
    };
    const testIdx = p.connections.findIndex((c) => c.kind === "train" && c.train.fromCrs === "TBW");
    const leg = p.connections[testIdx];
    if (leg?.kind === "train") {
      if (testDelay) {
        leg.train.expectedDep = leg.train.scheduledDep + testDelay;
        leg.train.expectedArr = leg.train.scheduledArr + testDelay;
      }
      if (testCancel) leg.train.cancelled = true;
    }
    return p;
  }, [built, pendingBuffer, testDelay, testCancel]);

  const schedule = useMemo(() => (plan ? computeSchedule(plan) : null), [plan]);
  const planned = useMemo(() => (plan ? computeSchedule(withoutLive(plan)) : null), [plan]);
  const doneMap = useMemo(() => ({ ...(built?.done ?? {}), ...pendingDone }), [built, pendingDone]);
  const skippedMap = useMemo(() => ({ ...(built?.skipped ?? {}), ...pendingSkip }), [built, pendingSkip]);

  /* ---- Notifications ---------------------------------------------- */

  // Ask once for permission, and register for alerts from the server: everyone gets
  // "your train time has changed" (even with the app closed); organisers also get delays.
  useEffect(() => {
    if (preview) return;
    ensurePermission().then((ok) => {
      if (ok) registerForPush();
    });
  }, [role, preview]);

  // Everyone: 10-minute + leave-now alerts, re-scheduled whenever times or ticks change.
  const runSync = useCallback(
    async (force = false) => {
      if (preview || !data || !plan || !schedule || !built) return;
      await syncLeaveAlerts({
        tourId: crawlId,
        crawlDate: data.crawl.crawl_date,
        plan,
        schedule,
        done: doneMap,
        stationNames: built.stationNames,
        force,
      }).catch(() => {});
    },
    [crawlId, data, plan, schedule, built, doneMap]
  );
  useEffect(() => {
    runSync();
  }, [runSync]);

  /* ---- Celebration for stops ticked off since this phone last looked ---- */

  const [celebrate, setCelebrate] = useState<string[] | null>(null);
  useEffect(() => {
    if (!built || preview) return;
    const completed = built.plan.nodes.filter((n) => n.type === "pub" && built.done[n.id]);
    (async () => {
      const raw = await AsyncStorage.getItem(SEEN_KEY(crawlId)).catch(() => null);
      const seen = new Set<string>(raw ? JSON.parse(raw) : []);
      // Skipped pubs are ticked off too, but there's nothing to celebrate.
      const fresh = completed.filter((n) => !seen.has(n.id) && !built.skipped?.[n.id]);
      // Keep only stops that are still ticked (so an un-tick + re-tick celebrates again).
      await AsyncStorage.setItem(SEEN_KEY(crawlId), JSON.stringify(completed.map((n) => n.id))).catch(() => {});
      // Celebrations are for the group; admins do the ticking themselves.
      if (fresh.length && role !== "admin") {
        // Missed a few? Just celebrate the latest one, not a pile of them.
        const latest = fresh[fresh.length - 1];
        setCelebrate([latest.name.startsWith("Pub to choose") ? `The pub in ${latest.town ?? "town"}` : latest.name]);
      }
    })();
  }, [built, crawlId, role]);

  // Only jump to "up next" on the tour day itself; before then, open at the top like a plan.
  const isTourDayRef = useRef(false);
  isTourDayRef.current = !!data && (() => {
    const m = minutesNowOn(data.crawl.crawl_date);
    return m != null && m !== Infinity;
  })();

  // Coming back to the app: fetch the latest (ticks → celebration) and jump to "up next".
  useEffect(() => {
    const sub = AppState.addEventListener("change", (state) => {
      if (state !== "active" || preview) return;
      refresh();
      const id = nextIdRef.current;
      // Tour day: back to where the group is now (organisers too). Any other day: the top.
      if (isTourDayRef.current && id && blockY.current[id] != null) setTimeout(() => scrollToY(blockY.current[id]), 400);
      else if (!isTourDayRef.current) scroller.current?.scrollTo({ y: 0, animated: false });
    });
    return () => sub.remove();
  }, [refresh]);

  /** The admin's own ticks don't need a party on their own phone. */
  const markSeen = useCallback(
    async (nodeId: string, isDone: boolean) => {
      const raw = await AsyncStorage.getItem(SEEN_KEY(crawlId)).catch(() => null);
      const seen = new Set<string>(raw ? JSON.parse(raw) : []);
      if (isDone) seen.add(nodeId);
      else seen.delete(nodeId);
      await AsyncStorage.setItem(SEEN_KEY(crawlId), JSON.stringify([...seen])).catch(() => {});
    },
    [crawlId]
  );

  // No signal and nothing saved on this phone yet: keep trying every 10 seconds by itself.
  useEffect(() => {
    if (!loadError || data || preview) return;
    const t = setInterval(() => refresh(), 10_000);
    return () => clearInterval(t);
  }, [loadError, data, preview, refresh]);

  /* ---- Tick-offs without signal: kept on the phone and saved as soon as it can ---- */
  const queueKey = `mtp_pending_ticks_${crawlId}`;
  type Queued = Record<string, { done: boolean; skip: boolean }>;
  const [queued, setQueued] = useState<Queued>({});
  const saveQueue = useCallback(
    (q: Queued) => {
      setQueued(q);
      AsyncStorage.setItem(queueKey, JSON.stringify(q)).catch(() => {});
    },
    [queueKey]
  );
  const queuedRef = useRef(queued);
  queuedRef.current = queued;
  const flushing = useRef(false);
  const flushQueue = useCallback(async () => {
    if (flushing.current) return;
    flushing.current = true;
    try {
      for (const [nodeId, q] of Object.entries(queuedRef.current)) {
        try {
          await setDone(nodeId, q.done, q.skip);
          const { [nodeId]: _, ...rest } = queuedRef.current;
          queuedRef.current = rest;
          saveQueue(rest);
        } catch {
          break; // still no signal: try again shortly
        }
      }
    } finally {
      flushing.current = false;
    }
  }, [saveQueue]);
  // Anything waiting from before (e.g. the app was closed with no signal): show it ticked, and send it.
  useEffect(() => {
    if (preview) return;
    AsyncStorage.getItem(queueKey)
      .then((v) => {
        const q: Queued = v ? JSON.parse(v) : {};
        if (!Object.keys(q).length) return;
        setPendingDone((p) => ({ ...p, ...Object.fromEntries(Object.entries(q).map(([k, x]) => [k, x.done])) }));
        setPendingSkip((p) => ({ ...p, ...Object.fromEntries(Object.entries(q).map(([k, x]) => [k, x.done && x.skip])) }));
        queuedRef.current = q;
        setQueued(q);
        flushQueue();
      })
      .catch(() => {});
  }, [queueKey, preview, flushQueue]);
  // While anything's waiting: retry every 20 seconds, and whenever the app comes back.
  const waiting = Object.keys(queued).length;
  useEffect(() => {
    if (!waiting) return;
    const t = setInterval(flushQueue, 20_000);
    const sub = AppState.addEventListener("change", (s) => s === "active" && flushQueue());
    return () => {
      clearInterval(t);
      sub.remove();
    };
  }, [waiting, flushQueue]);

  if (notReady) {
    return (
      <View style={[styles.screen, styles.centre, { padding: 28 }]}>
        <StatusBar style="dark" />
        <Text style={{ fontSize: 44 }}>🚧🍺</Text>
        {role === "admin" ? (
          <>
            <Text style={[styles.loadText, { fontSize: 20, fontWeight: "800", marginTop: 10 }]}>Trains not chosen yet</Text>
            <Text style={[styles.loadText, { fontSize: 14, marginTop: 6, textAlign: "center" }]}>
              {onChooseTrains
                ? "Pick the trains between your pubs and the tour will be ready to use."
                : "Sign in to the account that built this tour to pick the trains."}
            </Text>
            {onChooseTrains && (
              <Pressable onPress={onChooseTrains} style={[styles.btn, { marginTop: 18 }]}>
                <Text style={styles.btnText}>🚆 Choose the trains</Text>
              </Pressable>
            )}
          </>
        ) : (
          <>
            <Text style={[styles.loadText, { fontSize: 20, fontWeight: "800", marginTop: 10 }]}>This tour isn't ready yet</Text>
            <Text style={[styles.loadText, { fontSize: 14, marginTop: 6, textAlign: "center" }]}>
              The organiser is still choosing the trains. Check back soon!
            </Text>
          </>
        )}
        <Pressable onPress={onBack ?? onLeave} style={{ marginTop: 16, padding: 8 }}>
          <Text style={styles.linkText}>‹ Back</Text>
        </Pressable>
      </View>
    );
  }

  if ((!data || !built || !plan || !schedule || !planned) && !loadError) {
    return <LoadingScreen />;
  }
  if (!data || !built || !plan || !schedule || !planned) {
    return (
      <View style={[styles.screen, styles.centre]}>
        <StatusBar style="dark" />
        {loadError ? (
          <>
            <ActivityIndicator color={C.red} />
            <Text style={[styles.loadText, { marginTop: 12 }]}>📶 No signal right now</Text>
            <Text style={[styles.loadText, { fontSize: 13, marginTop: 6 }]}>
              We'll keep trying and open the tour as soon as there's signal. You're still on the tour.
            </Text>
            <Pressable onPress={refresh} style={[styles.btn, { marginTop: 14 }]}>
              <Text style={styles.btnText}>Try now</Text>
            </Pressable>
            <Pressable onPress={onLeave} style={{ marginTop: 28 }}>
              <Text style={[styles.linkText, { fontSize: 13, opacity: 0.7 }]}>Use a different code</Text>
            </Pressable>
          </>
        ) : null}
      </View>
    );
  }

  const names = built.stationNames;
  const done = doneMap;
  const buffer = plan.stationBuffer;

  const hasLive = plan.connections.some((c) => c.kind === "train" && (c.train.expectedDep != null || c.train.cancelled));
  const pubIds = plan.nodes.filter((n) => n.type === "pub").map((n) => n.id);
  const doneCount = pubIds.filter((id) => done[id]).length;
  const skippedCount = pubIds.filter((id) => done[id] && skippedMap[id]).length;
  const nextId = pubIds.find((id) => !done[id]);
  nextIdRef.current = nextId ?? null;
  const route = buildRoute(plan, names, done);

  // Minutes since midnight on the tour day (null if the tour isn't today).
  // Trains that have already left can't be changed.
  const nowOnTourDay = minutesNowOn(data.crawl.crawl_date);
  const hasLeft = (dep: number | null | undefined) => nowOnTourDay != null && dep != null && dep <= nowOnTourDay;
  // The live board only shows about 2 hours ahead, so changing opens 2 hours before the train.
  const CHANGE_OPENS = 120;
  // A train can be changed until 10 minutes after it's due in (live estimate): a swap can be made
  // from on board, or saved late if there was no signal at the time.
  const CHANGE_GRACE = 10;
  const changeState = (dep: number | null | undefined, arr?: number | null): { open: true } | { open: false; note: string | null } => {
    if (dep == null || hasLeft((arr ?? dep) + CHANGE_GRACE)) return { open: false, note: null };
    if (nowOnTourDay == null) return { open: false, note: "🔁 Train changes open on the day" };
    // More than 2 hours out, changes use the timetable (the live board doesn't reach that far yet).
    return { open: true };
  };

  const toggleDone = async (nodeId: string, skip = false) => {
    const next = !done[nodeId];
    setPendingDone((p) => ({ ...p, [nodeId]: next }));
    setPendingSkip((p) => ({ ...p, [nodeId]: next && skip }));
    await markSeen(nodeId, next);
    try {
      await setDone(nodeId, next, skip);
    } catch {
      // No signal (or a blip): keep it ticked here and save it when the phone's back online.
      const q = { ...queuedRef.current, [nodeId]: { done: next, skip: next && skip } };
      queuedRef.current = q;
      saveQueue(q);
    }
  };

  /**
   * Organisers mark a pub done once it's time to leave (any time on test
   * tours). It's confirmed first and can't be undone, so the day keeps moving.
   */
  const tickFor = (i: number): { state: "done" | "open" | "closed" | "none"; note?: string } => {
    const node = plan?.nodes[i];
    if (!node || !schedule) return { state: "none" };
    if (done[node.id]) return { state: "done" };
    if (!isAdmin) return { state: "none" };
    if (data?.crawl.is_test) return { state: "open" };
    if (nowOnTourDay == null) return { state: "closed", note: "Mark pubs done on the day" };
    if (nowOnTourDay === Infinity) return { state: "none" };
    const t = schedule.nodes[i];
    const opensAt = t.leave ?? t.arrive;
    if (opensAt != null && nowOnTourDay < opensAt) return { state: "closed", note: `You can mark this done from ${formatHHMM(opensAt)}` };
    return { state: "open" };
  };

  const confirmDone = (nodeId: string, name: string) =>
    Alert.alert(`${name} complete?`, "Everyone will see it ticked off and head for the next stop. This can't be undone.", [
      { text: "Not yet", style: "cancel" },
      {
        text: "Complete",
        onPress: async () => {
          await toggleDone(nodeId);
          setCelebrate([name.startsWith("Pub to choose") ? "This pub" : name]);
        },
      },
    ]);

  /** No time left in a pub (train changes): the organiser can skip it, marked as missed. */
  const confirmSkip = (nodeId: string, name: string) =>
    Alert.alert(
      `Skip ${name.startsWith("Pub to choose") ? "this pub" : name}?`,
      "Everyone will see it marked as missed and head for the next stop. This can't be undone.",
      [
        { text: "Not yet", style: "cancel" },
        { text: "Skip it", style: "destructive", onPress: () => toggleDone(nodeId, true) },
      ]
    );

  const changeBuffer = async (value: number) => {
    const v = Math.max(0, Math.min(20, value));
    setPendingBuffer(v);
    try {
      await setStationBuffer(crawlId, v);
    } catch {
      setPendingBuffer(null);
      Alert.alert("Not saved", "Couldn't change the buffer. Check your signal and try again.");
    }
  };

  const clearTicks = () =>
    Alert.alert("Clear all ticks?", "This un-ticks every pub for everyone.", [
      { text: "Cancel", style: "cancel" },
      { text: "Clear", style: "destructive", onPress: () => pubIds.filter((id) => done[id]).forEach((id) => toggleDone(id)) },
    ]);

  const leave = () =>
    Alert.alert("Leave this tour?", "You'll need the code again to get back in.", [
      { text: "Cancel", style: "cancel" },
      { text: "Leave", style: "destructive", onPress: onLeave },
    ]);

  return (
    <Animated.View style={[styles.screen, { transform: [{ translateX: swipeX }] }]}>
      <StatusBar style="light" />
      {showRoundUp && (
        <RoundUp
          name={data.crawl.name.replace(/^🧪 TEST · /, "")}
          date={formatCrawlDate(data.crawl.crawl_date)}
          data={roundUp(plan, schedule, done, skippedMap)}
          onClose={() => setShowRoundUp(false)}
        />
      )}
      {pickingLeg != null && plan.connections[pickingLeg]?.kind === "train" && (
        <TrainPicker
          crawlId={crawlId}
          conn={plan.connections[pickingLeg] as TrainConn}
          plan={plan}
          legIndex={pickingLeg}
          names={names}
          onClose={() => setPickingLeg(null)}
          onChanged={refresh}
          {...(() => {
            const dep = schedule.connections[pickingLeg]?.dep;
            return nowOnTourDay != null && dep != null && dep - nowOnTourDay > CHANGE_OPENS + 90 // nothing in the ±90 min window is on the live board yet
              ? { timetableDate: data.crawl.crawl_date, liveFrom: formatHHMM(dep - CHANGE_OPENS) }
              : {};
          })()}
        />
      )}
      {pickingPub != null &&
        (() => {
          const k = pickingPub;
          const node = plan.nodes[k];
          const inC = plan.connections[k - 1];
          const outC = plan.connections[k];
          const crs = inC?.kind === "train" ? inC.train.toCrs : outC?.kind === "train" ? outC.train.fromCrs : null;
          if (!node || !crs) return null;
          return (
            <PubPicker
              nodeId={node.id}
              currentName={node.name}
              town={node.town}
              stationCrs={crs}
              stationName={names[crs] ?? crs}
              inboundConnId={inC?.kind === "train" ? inC.train.connectionId ?? null : null}
              outboundConnId={outC?.kind === "train" ? outC.train.connectionId ?? null : null}
              currentWalkFrom={inC?.kind === "train" ? inC.walkFromStation : 0}
              currentWalkTo={outC?.kind === "train" ? outC.walkToStation : 0}
              onClose={() => setPickingPub(null)}
              onChanged={refresh}
            />
          );
        })()}
      {showRouteMap && (
        <RouteMap
          stops={route}
          originCrs={routeOrigin(plan)}
          joinPoints={plan.connections.flatMap((c) => (c.kind === "train" ? c.alsoBoardAt ?? [] : []))}
          schedule={schedule}
          routeName={data.crawl.name.replace(/^🧪 TEST · /, "")}
          onClose={() => setShowRouteMap(false)}
        />
      )}
      {celebrate && (
        <Celebration
          pubs={celebrate}
          doneCount={doneCount}
          total={pubIds.length}
          onClose={() => setCelebrate(null)}
          onRoundUp={() => {
            setCelebrate(null);
            setShowRoundUp(true);
          }}
        />
      )}

      <Modal
        visible={isAdmin && settingsOpen}
        animationType="slide"
        presentationStyle="pageSheet"
        onRequestClose={() => setSettingsOpen(false)}
      >
        <View style={styles.sheetScreen}>
          <View style={styles.sheetHead}>
            <View style={{ flex: 1 }}>
              <Text style={styles.sheetTitle}>⚙️ Admin settings</Text>
              <Text style={styles.settingsNote}>Changes here update everyone's phone.</Text>
            </View>
            <Pressable onPress={() => setSettingsOpen(false)} hitSlop={12} accessibilityLabel="Close settings">
              <Text style={styles.sheetClose}>Done</Text>
            </Pressable>
          </View>
          <ScrollView contentContainerStyle={styles.sheetBody}>
            <View style={styles.shareCard}>
              <Text style={styles.shareLabel}>🎟️ Group code · for everyone on the tour</Text>
              <Text style={styles.shareCode} selectable>
                {data.crawl.share_code}
              </Text>
              <Text style={styles.shareNote}>They'll see the tour and get the alerts, but can't change anything.</Text>
              <Pressable
                style={({ pressed }) => [styles.shareBtn, pressed && { opacity: 0.7 }]}
                onPress={() =>
                  Share.share({
                    message: inviteMessage(data.crawl.name.replace(/^🧪 TEST · /, ""), formatCrawlDate(data.crawl.crawl_date), data.crawl.share_code),
                  }).catch(() => {})
                }
              >
                <Text style={styles.shareBtnText}>Share or copy the code</Text>
              </Pressable>
            </View>
            <View style={styles.settings}>
            <SettingRow label={`Station buffer: ${mins(buffer)}`}>
              <Btn label="−" onPress={() => changeBuffer(buffer - 1)} />
              <Btn label="+" onPress={() => changeBuffer(buffer + 1)} />
            </SettingRow>
            <SettingRow label="Preview the group view">
              <Btn
                label="Preview"
                onPress={() => {
                  setPreviewAsMember(true);
                  setSettingsOpen(false);
                }}
              />
            </SettingRow>
            <SettingRow label="Preview the group's celebration">
              <Btn
                label="Show"
                onPress={() => {
                  const doneNames = plan.nodes.filter((n) => n.type === "pub" && done[n.id] && !skippedMap[n.id]).map((n) => n.name);
                  const sample = doneNames.slice(-1);
                  setSettingsOpen(false);
                  setTimeout(() => setCelebrate(sample.length ? sample : [plan.nodes.find((n) => n.type === "pub")?.name ?? "The pub"]), 500);
                }}
              />
            </SettingRow>
            <SettingRow label={alertInfo ?? "Notifications on this phone"}>
              <Btn
                label="Check"
                onPress={async () => {
                  setAlertInfo("Checking…");
                  await runSync(true); // set the alerts up again from scratch
                  setAlertInfo(await describeScheduled(crawlId));
                }}
              />
              <Btn label="Test" onPress={() => sendTestAlert().then(setAlertInfo)} />
            </SettingRow>
            <SettingRow label="Clear all ticks">
              <Btn label="Clear" onPress={clearTicks} />
            </SettingRow>

            {data.crawl.is_test && (
              <>
                <Text style={styles.settingsSub}>Pretend trouble (test tour, this phone only)</Text>
                <SettingRow label={`Make the Tunbridge Wells train late: ${mins(testDelay)}`}>
                  <Btn label="+5" onPress={() => setTestDelay((d) => d + 5)} />
                  <Btn label="0" onPress={() => setTestDelay(0)} />
                </SettingRow>
                <SettingRow label="Pretend it's cancelled">
                  <Btn label={testCancel ? "Undo" : "Cancel"} onPress={() => setTestCancel((c) => !c)} />
                </SettingRow>
              </>
            )}
            </View>
          </ScrollView>
        </View>
      </Modal>

      <View style={[styles.header, preview && styles.headerPreview]}>
        <Text style={styles.snow}>❄️   ✨   ❄️   ✨   ❄️   ✨   ❄️</Text>
        <View style={styles.titleRow}>
          <View style={{ flex: 1 }}>
            <Text style={styles.title}>🎅 {data.crawl.name}</Text>
            <Text style={styles.subtitle}>{formatCrawlDate(data.crawl.crawl_date)} 🎄🍺</Text>
          </View>
          <View style={styles.headerButtons}>
            {!preview && data.crawl.share_code ? (
              <Pressable
                onPress={() =>
                  Share.share({
                    message: inviteMessage(data.crawl.name.replace(/^🧪 TEST · /, ""), formatCrawlDate(data.crawl.crawl_date), data.crawl.share_code),
                  })
                }
                hitSlop={8}
                style={[styles.cog, styles.headerShareBtn]}
                accessibilityLabel="Share the tour code"
              >
                <ShareIcon />
              </Pressable>
            ) : null}
            {isAdmin && (
              <Pressable
                // Organisers with an account: the tour's settings in the builder.
                // (Tours set up by code only keep the quick settings panel.)
                // Only builder-made tours open in the builder: hand-made ones (like
                // 12 December) have extras it doesn't know about, so they keep the panel.
                onPress={() => (onSettings && data.crawl.region ? onSettings() : setSettingsOpen((v) => !v))}
                hitSlop={12}
                style={[styles.cog, settingsOpen && styles.cogOpen]}
                accessibilityLabel="Tour settings"
              >
                <Text style={styles.cogText}>⚙️</Text>
              </Pressable>
            )}
          </View>
        </View>
        <View style={styles.headerRow}>
          <Text style={styles.progress}>
            🍺 {doneCount - skippedCount}/{pubIds.length} pubs done{skippedCount ? ` · ${skippedCount} skipped` : ""}
          </Text>
          <View style={styles.liveBadge}>
            <View style={[styles.dot, { backgroundColor: offline ? C.gold : hasLive ? "#7BD88F" : "#E8C7C7" }]} />
            <Text style={styles.liveText}>
              {offline
                ? updating
                  ? "Updating…"
                  : `No signal · saved ${formatClock(loadedAt)}`
                : hasLive
                ? "Live train times"
                : "Timetable · live on the day"}
            </Text>
          </View>
        </View>
      </View>

      {waiting > 0 && (
        <Pressable onPress={flushQueue} style={styles.queueBar}>
          <Text style={styles.queueText}>
            📶 {waiting === 1 ? "1 tick-off is" : `${waiting} tick-offs are`} waiting for signal · it'll save by itself (tap to retry)
          </Text>
        </Pressable>
      )}
      {data.crawl.is_test && (
        <View style={styles.testBar}>
          <Text style={styles.testText}>🧪 Test tour · runs as if today is the tour day · resets every night</Text>
        </View>
      )}

      {previewAsMember && (
        <Pressable onPress={() => setPreviewAsMember(false)} style={styles.previewBar}>
          <Text style={styles.previewText}>👀 Previewing the group view · tap to go back to admin</Text>
        </Pressable>
      )}

      <ScrollView
        ref={scroller}
        contentContainerStyle={styles.body}
        refreshControl={<RefreshControl refreshing={pulling} onRefresh={pullToRefresh} tintColor={C.red} title="Checking for updates…" />}
      >
        <RouteStrip stops={route} onShowMap={() => setShowRouteMap(true)} />

        {/* Every pub ticked off: the day's round-up, to look back on and share. */}
        {pubIds.length > 0 && doneCount >= pubIds.length && (
          <Pressable onPress={() => setShowRoundUp(true)} style={({ pressed }) => [styles.roundUpBtn, pressed && { opacity: 0.85 }]}>
            <Text style={styles.roundUpTitle}>🏆 Your day in numbers</Text>
            <Text style={styles.roundUpSub}>Hours in the pub, on trains and walking · share it ›</Text>
          </Pressable>
        )}

        {(() => {
          // Only the trains still to come. The next one gets a banner if it's
          // late or cancelled; later trains only show up here if they're cancelled.
          const upcoming = plan.connections
            .map((c, i) => ({ c, i, t: schedule.connections[i] }))
            .filter(({ c, t }) => c.kind === "train" && !hasLeft(t.dep));
          const next = upcoming[0];
          const later = upcoming.slice(1).filter(({ c }) => c.kind === "train" && c.train.cancelled);
          const missed = schedule.warnings.filter(
            (w) => (w.code === "MISSED_CONNECTION" || w.code === "LAST_TRAIN_AT_RISK") && upcoming.some((u) => u.i === w.connectionIndex)
          );
          const banners: { key: string; tone: "red" | "amber"; title: string; detail: string; leg: number | null }[] = [];
          if (next && next.c.kind === "train") {
            const tr = next.c.train;
            const leg = `${formatHHMM(tr.scheduledDep)} ${names[tr.fromCrs] ?? tr.fromCrs} → ${names[tr.toCrs] ?? tr.toCrs}`;
            const late = next.t.delayMinutes ?? 0;
            if (tr.cancelled) banners.push({ key: "next", tone: "red", title: "🚨 Next train cancelled", detail: leg, leg: next.i });
            else if (late > 0)
              banners.push({
                key: "next",
                tone: "amber",
                title: `🚆 Next train +${mins(late)}`,
                detail: `${leg} · now leaves ${formatHHMM(next.t.dep!)}`,
                leg: next.i,
              });
          }
          later.forEach(({ c, i }) => {
            if (c.kind !== "train") return;
            const tr = c.train;
            banners.push({
              key: `x${i}`,
              tone: "red",
              title: "🚨 Later train cancelled",
              detail: `${formatHHMM(tr.scheduledDep)} ${names[tr.fromCrs] ?? tr.fromCrs} → ${names[tr.toCrs] ?? tr.toCrs}`,
              leg: i,
            });
          });
          missed.forEach((w, k) =>
            banners.push({ key: `m${k}`, tone: "red", title: "🚨 Tight connection", detail: w.message, leg: w.connectionIndex ?? null })
          );
          if (!banners.length) return null;
          const card = (b: (typeof banners)[number], full: boolean) => (
            <Pressable
              key={b.key}
              onPress={() => {
                if (b.leg == null) return;
                const node = plan.nodes[b.leg];
                // Jump to the stop the train leaves from, so you see the stop and then its train.
                if (node && blockY.current[node.id] != null) scrollToY(blockY.current[node.id]);
              }}
              style={({ pressed }) => [
                styles.banner,
                b.tone === "red" ? styles.bannerRed : styles.bannerAmber,
                full && styles.bannerFull,
                pressed && { opacity: 0.7 },
              ]}
            >
              <Text style={styles.bannerTitle}>{b.title}</Text>
              <Text style={styles.bannerDetail} numberOfLines={2}>
                {b.detail}
              </Text>
              {b.leg != null && <Text style={styles.bannerLink}>See this train ›</Text>}
            </Pressable>
          );
          // One alert: a plain card. More than one: swipe sideways through them.
          return banners.length === 1 ? (
            <View style={styles.bannerSingle}>{card(banners[0], true)}</View>
          ) : (
            <ScrollView
              horizontal
              showsHorizontalScrollIndicator={false}
              style={styles.bannerStrip}
              contentContainerStyle={{ gap: 8, paddingRight: 8 }}
            >
              {banners.map((b) => card(b, false))}
            </ScrollView>
          );
        })()}

        {plan.nodes.map((node, i) => {
          const inbound = i > 0 ? plan.connections[i - 1] : undefined;
          const outbound = plan.connections[i];
          // The start collapses once you've left (or it's ticked), like a finished pub.
          const startDone = node.type === "origin" && (!!done[node.id] || hasLeft(schedule.connections[i]?.dep));
          const hideLeg = startDone && !showStart;
          return (
            <View
              key={node.id}
              onLayout={(e) => {
                blockY.current[node.id] = e.nativeEvent.layout.y;
                // On opening, on the tour day only: jump to where the group is now (organisers too).
                // Before the day it opens at the top, like a plan.
                if (node.id === nextId && !autoScrolled.current && isTourDayRef.current) {
                  autoScrolled.current = true;
                  const y = e.nativeEvent.layout.y;
                  setTimeout(() => scrollToY(y), 250);
                }
              }}
            >
              {node.type === "end" ? (
                <EndCard name={node.name} home={node.name === plan.nodes[0]?.name} arrive={schedule.nodes[i].arrive} />
              ) : node.type === "origin" ? (
                <OriginCard
                  node={node}
                  timing={schedule.nodes[i]}
                  plannedTiming={planned.nodes[i]}
                  leg={outbound?.kind === "train" ? outbound : undefined}
                  legTiming={schedule.connections[i]}
                  plannedLegTiming={planned.connections[i]}
                  names={names}
                  done={startDone}
                  expanded={showStart}
                  onExpand={() => setShowStart((v) => !v)}
                />
              ) : (
                <StopCard
                  node={node}
                  timing={schedule.nodes[i]}
                  plannedTiming={planned.nodes[i]}
                  inbound={inbound}
                  outbound={outbound}
                  prevNode={plan.nodes[i - 1]}
                  nextNode={plan.nodes[i + 1]}
                  names={names}
                  done={!!done[node.id]}
                  skipped={!!skippedMap[node.id]}
                  // From the leave time until the train goes (and until it's ticked off): "Leave NOW".
                  leaveNow={
                    !done[node.id] &&
                    nowOnTourDay != null &&
                    nowOnTourDay !== Infinity &&
                    schedule.nodes[i].leave != null &&
                    nowOnTourDay >= schedule.nodes[i].leave! &&
                    !(schedule.connections[i]?.dep != null && nowOnTourDay > schedule.connections[i].dep!)
                  }
                  canSkip={isAdmin && (data.crawl.is_test || (nowOnTourDay != null && nowOnTourDay !== Infinity))}
                  onSkip={() => confirmSkip(node.id, node.name)}
                  isNext={node.id === nextId}
                  canTick={isAdmin}
                  tick={tickFor(i)}
                  tight={done[node.id] ? undefined : schedule.warnings.find((w) => w.code === "TIGHT_STOP" && w.nodeId === node.id)?.message}
                  onMarkDone={() => confirmDone(node.id, node.name)}
                  // Test tours only: un-tick to try again.
                  onUndo={data.crawl.is_test ? () => toggleDone(node.id) : undefined}
                  onToggle={() => toggleDone(node.id)}
                  // Once the tour's over (the day after), it's a record: no changing pubs (test tours excepted).
                  onChoosePub={isAdmin && !done[node.id] && (nowOnTourDay !== Infinity || data.crawl.is_test) ? () => setPickingPub(i) : undefined}
                />
              )}
              {outbound?.kind === "train" && !hideLeg && (
                <View onLayout={(e) => (legY.current[i] = e.nativeEvent.layout.y)}>
                <TrainLeg
                  conn={outbound}
                  timing={schedule.connections[i]}
                  plannedTiming={planned.connections[i]}
                  names={names}
                  past={!!done[node.id]}
                  onChange={
                    isAdmin && !(plan.nodes[i + 1] && done[plan.nodes[i + 1].id]) && changeState(schedule.connections[i].dep, schedule.connections[i].arr).open && outbound.train.connectionId
                      ? () => setPickingLeg(i)
                      : undefined
                  }
                  changeNote={
                    isAdmin && !(plan.nodes[i + 1] && done[plan.nodes[i + 1].id])
                      ? (() => {
                          const st = changeState(schedule.connections[i].dep, schedule.connections[i].arr);
                          return st.open ? null : st.note;
                        })()
                      : null
                  }
                />
                </View>
              )}
            </View>
          );
        })}

        <Text style={styles.footer}>🎄 Merry Christmas · drink responsibly 🎅</Text>
        <DataCredits />
        {!preview && onBack && (
          <Pressable onPress={onBack} style={({ pressed }) => [styles.backBtn, pressed && { opacity: 0.7 }]}>
            <Text style={styles.backBtnText}>‹  My tours</Text>
          </Pressable>
        )}
        {/* Organisers go back to their tours; only people who joined with the code leave.
            (Code-only organisers, with no My tours, can still leave.) */}
        {!preview && plainSounds != null && (
          <Pressable
            onPress={async () => {
              const next = !plainSounds;
              await setPlainSounds(next);
              setPlainSoundsState(next);
              await runSync(true); // re-set this phone's alerts with the new sound
            }}
            style={styles.soundRow}
            accessibilityRole="button"
          >
            <Text style={styles.soundText}>🔔 Alert sounds: {plainSounds ? "your phone's normal sound" : "train sounds"}</Text>
            <Text style={styles.linkText}>{plainSounds ? "Use train sounds" : "Use normal sound"}</Text>
          </Pressable>
        )}
        {!preview && (role === "member" || !onBack) && (
          <Pressable onPress={leave} style={{ alignSelf: "center", padding: 8 }}>
            <Text style={styles.linkText}>Leave this tour</Text>
          </Pressable>
        )}
        <LegalLinks />
      </ScrollView>
      {/* Swipe right from the left edge: back to My tours (organisers with an account). */}
      {!preview && onBack && <View style={styles.edgeSwipe} {...edgeSwipe.panHandlers} />}
    </Animated.View>
  );
}

/* ------------------------------------------------------------------ */

function OriginCard(props: {
  node: PlanNode;
  timing: NodeTiming;
  plannedTiming: NodeTiming;
  leg?: TrainConn;
  legTiming?: ConnectionTiming;
  plannedLegTiming?: ConnectionTiming;
  names: Record<string, string>;
  done: boolean;
  expanded: boolean;
  onExpand: () => void;
}) {
  // Folds away by itself once the first train has left (live time when there is one).
  const { node, timing, plannedTiming, leg, legTiming, plannedLegTiming, names, done, expanded, onExpand } = props;
  // On the platform the station buffer before the first train (even if that's before the start time).
  const platformBy = plannedLegTiming?.atStation ?? plannedTiming.leave;
  const platformLive = legTiming?.atStation ?? timing.leave;
  if (done) {
    // Folded away once the first train has gone.
    return (
      <Pressable onPress={onExpand} style={({ pressed }) => [styles.card, styles.originCard, styles.doneCard, pressed && { opacity: 0.7 }]}>
        <View style={styles.cardTop}>
          <View style={{ flex: 1 }}>
            <Text style={styles.cardKicker}>🎄 START</Text>
            <Text style={styles.originDone}>✅ Left {node.name}</Text>
            {(legTiming?.dep != null || leg) && (
              <Text style={styles.meta}>
                {legTiming?.dep != null ? formatHHMM(legTiming.dep) : ""}
                {leg ? ` train to ${names[leg.train.toCrs] ?? leg.train.toCrs}` : ""}
              </Text>
            )}
          </View>
          <Text style={styles.originToggle}>{expanded ? "Hide ▴" : "Show ▾"}</Text>
        </View>
      </Pressable>
    );
  }
  return (
    <View style={[styles.card, styles.originCard]}>
      <View style={styles.cardTop}>
        <View style={{ flex: 1 }}>
          <Text style={styles.cardKicker}>🎄 START</Text>
          <Text style={styles.pubName}>{node.name}</Text>
          {platformBy != null && (
            <Text style={styles.meta}>
              On the platform by {formatHHMM(platformBy)}
              {platformLive != null && platformLive !== platformBy && (
                <Text style={styles.legExpectedInline}> · expected {formatHHMM(platformLive)}</Text>
              )}
            </Text>
          )}
        </View>
      </View>
    </View>
  );
}

function StopCard(props: {
  node: PlanNode;
  timing: NodeTiming;
  plannedTiming: NodeTiming;
  inbound?: Connection;
  outbound?: Connection;
  prevNode?: PlanNode;
  nextNode?: PlanNode;
  names: Record<string, string>;
  done: boolean;
  /** Ticked off as missed. */
  skipped?: boolean;
  /** It's time to go: show "NOW" instead of the leave time. */
  leaveNow?: boolean;
  /** Organiser on the day: can skip a pub that's left with no time. */
  canSkip?: boolean;
  onSkip?: () => void;
  isNext: boolean;
  canTick: boolean;
  tick: { state: "done" | "open" | "closed" | "none"; note?: string };
  /** Set when a train change or delay leaves very little time here. */
  tight?: string;
  onMarkDone: () => void;
  onUndo?: () => void;
  onToggle: () => void;
  onChoosePub?: () => void;
}) {
  const { node, timing, plannedTiming, inbound, outbound, prevNode, nextNode, names, done, isNext, tick, onMarkDone, onUndo, onChoosePub } = props;
  const arrivalMoved = timing.arrive != null && plannedTiming.arrive != null && timing.arrive !== plannedTiming.arrive;
  const leaveMoved = timing.leave != null && plannedTiming.leave != null && timing.leave !== plannedTiming.leave;
  const toChoose = !node.mapQuery;
  const skipped = done && !!props.skipped;
  // A train change has left no time here: it needs changes, or skipping.
  const noTime = !done && !!outbound && timing.stayMinutes != null && timing.stayMinutes <= 0;
  // The town this stop is in (from its station), shown as the card's heading.
  const stationCrs =
    inbound?.kind === "train" ? inbound.train.toCrs : outbound?.kind === "train" ? outbound.train.fromCrs : null;
  const place = stationCrs ? placeName(names[stationCrs] ?? stationCrs) : null;

  const fromStation = inbound?.kind === "train" ? inbound : undefined;
  const toStation = outbound?.kind === "train" ? outbound : undefined;
  // The last stop has no train to catch: stay as long as you like.
  // (A tour ending with the train home has an "end" stop after it instead.)
  const lastStop = !outbound;
  // Walks with no train: from the start station, or on to the next pub.
  const walkIn = inbound?.kind === "walk" && prevNode?.type === "origin" ? inbound : undefined;
  const walkOn = outbound?.kind === "walk" && nextNode?.type === "pub" ? outbound : undefined;

  return (
    <View style={[styles.card, isNext && styles.nextCard, done && styles.doneCard, skipped && styles.skippedCard]}>
      <View style={styles.cardTop}>
        <View style={styles.cardTopName}>
          {isNext && <Text style={styles.nextKicker}>⭐ UP NEXT</Text>}
          {place && <Text style={styles.placeName}>{place}</Text>}
          <Text style={[styles.pubName, place && styles.pubNameUnder, toChoose && styles.toChoose, skipped && styles.skippedName]}>🍺 {node.name}</Text>
          {skipped && <Text style={styles.skippedNote}>⏭ Skipped · missed this one</Text>}
        </View>
        {lastStop ? (
          <View style={styles.stayPill}>
            <Text style={[styles.stayNum, styles.stayNumLong]}>Till the end</Text>
            <Text style={styles.stayUnit}>🎄 no train to catch</Text>
          </View>
        ) : timing.stayMinutes != null && timing.stayMinutes <= 0 && !done ? (
          <View style={[styles.stayPill, styles.stayPillBad]}>
            <Text style={[styles.stayNum, styles.stayNumLong, styles.stayBad]}>Changes needed</Text>
            <Text style={[styles.stayUnit, styles.stayBad]}>⚠️ no time here</Text>
          </View>
        ) : timing.stayMinutes != null && !skipped && (
          <View style={styles.stayPill}>
            {timing.stayMinutes >= 60 ? (
              <>
                <Text style={[styles.stayNum, styles.stayNumLong]}>{duration(timing.stayMinutes)}</Text>
                <Text style={styles.stayUnit}>here</Text>
              </>
            ) : (
              <>
                <Text style={styles.stayNum}>{timing.stayMinutes}</Text>
                <Text style={styles.stayUnit}>{timing.stayMinutes === 1 ? "min" : "mins"} here</Text>
              </>
            )}
          </View>
        )}
        {done && (
          <Pressable disabled={!onUndo} onPress={onUndo} hitSlop={10} style={[styles.tick, styles.tickOn, skipped && styles.tickSkipped]} accessibilityLabel={skipped ? "Skipped" : "Done"}>
            <Text style={[styles.tickMark, { color: "#fff" }]}>{skipped ? "✕" : "✓"}</Text>
          </Pressable>
        )}
      </View>

      {node.town && <Text style={styles.town}>{node.town}</Text>}

      {noTime && props.canSkip && props.onSkip ? (
        <Pressable onPress={props.onSkip} style={({ pressed }) => [styles.markDone, styles.skipBtn, pressed && { opacity: 0.8 }]}>
          <Text style={styles.markDoneText}>⏭  Skip this pub</Text>
        </Pressable>
      ) : tick.state === "open" && (
        <Pressable onPress={onMarkDone} style={({ pressed }) => [styles.markDone, pressed && { opacity: 0.8 }]}>
          <Text style={styles.markDoneText}>✅  Pub complete</Text>
        </Pressable>
      )}
      {tick.state === "closed" && tick.note && !(noTime && props.canSkip) && <Text style={styles.markDoneNote}>🔒 {tick.note}</Text>}
      {!done && !lastStop && timing.stayMinutes != null && timing.stayMinutes <= 0 && (
        <Text style={styles.noTimeNote}>
          ⚠️ Changes needed: you'd get here too late for a drink before the next train. Skip this pub, or change the train
          before or after it.
        </Text>
      )}
      {props.tight && !lastStop && (timing.stayMinutes ?? 1) > 0 && <Text style={styles.tightNote}>⚠️ {props.tight} Tight, so keep an eye on the time.</Text>}

      {!done && (
        <>
          <View style={styles.timesRow}>
            <TimeBlock label="Expected arrival" value={timing.arrive} was={arrivalMoved ? plannedTiming.arrive : null} />
            {lastStop ? (
              <View style={{ flex: 1 }}>
                <Text style={styles.timeLabel}>Leave</Text>
                <Text style={styles.lastLeave}>Whenever you like 🎅</Text>
              </View>
            ) : (
              props.leaveNow ? (
                <View style={{ flex: 1 }}>
                  <Text style={styles.timeLabel}>Leave</Text>
                  <Text style={styles.leaveNowText}>NOW</Text>
                </View>
              ) : (
                <TimeBlock label="Expected leave" value={timing.leave} was={leaveMoved ? plannedTiming.leave : null} />
              )
            )}
          </View>

          {fromStation && fromStation.walkFromStation > 0 && (
            <WalkLink
              label="Walk from the station"
              minutes={fromStation.walkFromStation}
              station={names[fromStation.train.toCrs] ?? fromStation.train.toCrs}
              url={mapsUrl(names[fromStation.train.toCrs], node, "to")}
              search={toChoose}
            />
          )}
          {walkIn && (
            <WalkLink
              label="Walk from the station"
              minutes={walkIn.minutes}
              station={prevNode!.name}
              url={mapsUrl(prevNode!.name, node, "to")}
              search={toChoose}
            />
          )}
          {walkOn && nextNode && (
            <WalkLink
              label="Walk to the next pub"
              minutes={walkOn.minutes}
              station={nextNode.name}
              url={
                node.mapQuery && nextNode.mapQuery
                  ? "https://www.google.com/maps/dir/?api=1&travelmode=walking" +
                    `&origin=${encodeURIComponent(node.mapQuery)}&destination=${encodeURIComponent(nextNode.mapQuery)}`
                  : `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(nextNode.mapQuery ?? nextNode.name)}`
              }
              search={false}
            />
          )}
          {toStation && toStation.walkToStation > 0 && (
            <WalkLink
              label="Walk back to the station"
              minutes={toStation.walkToStation}
              station={names[toStation.train.fromCrs] ?? toStation.train.fromCrs}
              url={mapsUrl(names[toStation.train.fromCrs], node, "from")}
              search={toChoose}
            />
          )}
          {onChoosePub && (
            <Pressable onPress={onChoosePub} hitSlop={8} style={({ pressed }) => [styles.choosePub, toChoose && styles.choosePubMain, pressed && { opacity: 0.6 }]}>
              <Text style={[styles.choosePubText, toChoose && { color: "#fff" }]}>{toChoose ? "📍 Choose the pub" : "📍 Change pub"}</Text>
            </Pressable>
          )}
        </>
      )}
      {done && <Text style={styles.doneText}>🍺 Done! Cheers!</Text>}
    </View>
  );
}

function TimeBlock({ label, value, was }: { label: string; value: number | null; was: number | null }) {
  return (
    <View style={{ flex: 1 }}>
      <Text style={styles.timeLabel}>{label}</Text>
      <Text style={[styles.time, was != null && styles.timeChanged]}>{formatHHMM(value)}</Text>
      {was != null && <Text style={styles.was}>was {formatHHMM(was)}</Text>}
    </View>
  );
}

/** iPhone-style share icon (a box with an arrow out of the top), drawn with plain shapes. */
function ShareIcon() {
  return (
    <View style={{ width: 20, height: 22, alignItems: "center" }}>
      <View style={styles.shareBox} />
      <View style={styles.shareGap} />
      <View style={styles.shareArrowStem} />
      <View style={styles.shareArrowHead} />
    </View>
  );
}

/** The end of a tour with a train home: back where you started. */
function EndCard({ name, home, arrive }: { name: string; home: boolean; arrive: number | null }) {
  return (
    <View style={[styles.card, styles.endCard]}>
      <Text style={styles.pubName}>
        🏁 {home ? "Back at" : "Finish at"} {name}
      </Text>
      {arrive != null && <Text style={styles.town}>Arriving {formatHHMM(arrive)} · well done, team! 🎉</Text>}
    </View>
  );
}

function WalkLink(props: { label: string; minutes: number; station: string; url: string; search: boolean }) {
  return (
    <Pressable
      onPress={() => Linking.openURL(props.url)}
      style={({ pressed }) => [styles.walk, pressed && { opacity: 0.6 }]}
      accessibilityRole="link"
    >
      <View style={styles.walkText}>
        <Text style={styles.walkLabel}>
          🚶 {props.label}: <Text style={styles.walkMin}>{mins(props.minutes)}</Text>
        </Text>
        <Text style={styles.walkStation}>{props.station}</Text>
      </View>
      <Text style={styles.walkMap}>{props.search ? "Find pubs ›" : "Directions ›"}</Text>
    </Pressable>
  );
}

function TrainLeg({
  conn,
  timing,
  names,
  past,
  onChange,
  changeNote,
  plannedTiming,
}: {
  conn: TrainConn;
  timing: ConnectionTiming;
  plannedTiming?: ConnectionTiming;
  names: Record<string, string>;
  past: boolean;
  onChange?: () => void;
  changeNote?: string | null;
}) {
  const t = conn.train;
  const live = t.expectedDep != null || t.cancelled;
  const status = t.cancelled
    ? { text: "Cancelled", style: styles.chipRed }
    : !live
    ? // No live times for it yet (e.g. just after a train change, until the next check a minute
      // later): no pill, rather than a guess.
      past
      ? { text: "Planned", style: styles.chipGrey }
      : null
    : timing.delayMinutes
    ? { text: `+${mins(timing.delayMinutes)}`, style: styles.chipAmber }
    : { text: "On time", style: styles.chipGreen };

  return (
    <View style={[styles.leg, past && { opacity: 0.45 }]}>
      <View style={styles.legTop}>
        <View style={{ flex: 1 }}>
          <Text style={[styles.legTimes, t.cancelled && styles.cancelled]}>
            🚆 {formatHHMM(t.scheduledDep)} <Text style={styles.legArrow}>→</Text> {formatHHMM(t.scheduledArr)}
            <Text style={styles.legDuration}>  · {duration((t.scheduledArr - t.scheduledDep + 1440) % 1440)}</Text>
          </Text>
          <Text style={[styles.legRoute, t.cancelled && styles.cancelled]}>
            {names[t.fromCrs] ?? t.fromCrs} to {names[t.toCrs] ?? t.toCrs}
          </Text>
        </View>
        {status && (
          <View style={[styles.chip, status.style]}>
            <Text style={styles.chipText}>{status.text}</Text>
          </View>
        )}
      </View>
      {!t.cancelled && (timing.dep !== t.scheduledDep || timing.arr !== t.scheduledArr) && (
        <Text style={styles.legExpected}>
          Expected {formatHHMM(timing.dep)} → {formatHHMM(timing.arr)}
          {timing.delayMinutes ? ` (+${mins(timing.delayMinutes)})` : ""}
        </Text>
      )}
      <Text style={styles.legSub}>
        At the station by {formatHHMM(plannedTiming?.atStation ?? timing.atStation)}
        {plannedTiming?.atStation != null && timing.atStation != null && timing.atStation !== plannedTiming.atStation && !t.cancelled && (
          <Text style={styles.legExpectedInline}> · expected {formatHHMM(timing.atStation)}</Text>
        )}
        {t.platform ? ` · Platform ${t.platform}` : ""}
      </Text>
      {t.liveCheckedAt && <Text style={styles.legLive}>● Live · checked {formatClock(Date.parse(t.liveCheckedAt))}</Text>}
      {t.originalDep != null && (
        <Text style={styles.legChanged}>🔁 Changed train · was the {formatHHMM(t.originalDep)}</Text>
      )}
      {onChange && (
        <Pressable onPress={onChange} hitSlop={8} style={({ pressed }) => [styles.changeBtn, pressed && { opacity: 0.6 }]}>
          <Text style={styles.changeText}>🔁 Change train</Text>
        </Pressable>
      )}
      {!!conn.alsoBoardAt?.length && (
        <View style={styles.joinBox}>
          <Text style={styles.joinKicker}>JOINING ON THE WAY?</Text>
          {conn.alsoBoardAt.map((b) => {
            const late = b.expectedDep != null && b.expectedDep > b.dep ? b.expectedDep - b.dep : 0;
            return (
              <View key={b.crs} style={styles.joinRow}>
                <Text style={styles.joinName}>{b.name}</Text>
                {b.cancelledHere ? (
                  <Text style={[styles.joinLive, { color: C.red }]}>Cancelled · </Text>
                ) : late > 0 ? (
                  <Text style={[styles.joinLive, { color: C.amber }]}>
                    exp {formatHHMM(b.expectedDep!)} (+{mins(late)}) ·{" "}
                  </Text>
                ) : b.liveStatus ? (
                  <Text style={[styles.joinLive, { color: b.expectedDep != null ? C.green : C.amber }]}>
                    {b.expectedDep != null ? "On time" : b.liveStatus} ·{" "}
                  </Text>
                ) : null}
                <Text style={[styles.joinTime, b.cancelledHere && styles.joinStruck]}>{formatHHMM(b.dep)}</Text>
              </View>
            );
          })}
        </View>
      )}
      {!onChange && changeNote && <Text style={styles.changeNote}>{changeNote}</Text>}
    </View>
  );
}

function SettingRow({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <View style={styles.row}>
      <Text style={styles.label}>{label}</Text>
      {children}
    </View>
  );
}

function Btn({ label, onPress }: { label: string; onPress: () => void }) {
  return (
    <Pressable onPress={onPress} style={({ pressed }) => [styles.btn, pressed && { opacity: 0.6 }]}>
      <Text style={styles.btnText}>{label}</Text>
    </Pressable>
  );
}

/** Minutes since midnight now, if `crawlDate` ("2026-12-12") is today; otherwise null (future) or Infinity (past). */
function minutesNowOn(crawlDate: string): number | null {
  const now = new Date();
  const [y, m, d] = crawlDate.split("-").map(Number);
  const tourDay = new Date(y, m - 1, d).getTime();
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
  if (tourDay > today) return null; // tour is in the future: everything can change
  if (tourDay < today) return Infinity; // tour is over
  return now.getHours() * 60 + now.getMinutes();
}

function formatClock(ms: number | null): string {
  if (ms == null) return "earlier";
  const d = new Date(ms);
  return `${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`;
}

/** Google Maps walking directions between a station and a pub (or a pub search if not chosen yet). */
function mapsUrl(stationName: string | undefined, node: PlanNode, direction: "to" | "from"): string {
  const station = `${stationName ?? ""} station`;
  if (!node.mapQuery) {
    return `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(`pubs near ${station}`)}`;
  }
  const [origin, destination] = direction === "to" ? [station, node.mapQuery] : [node.mapQuery, station];
  return (
    "https://www.google.com/maps/dir/?api=1&travelmode=walking" +
    `&origin=${encodeURIComponent(origin)}&destination=${encodeURIComponent(destination)}`
  );
}

/* ------------------------------------------------------------------ */

const tabular = { fontVariant: ["tabular-nums" as const] };

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: C.bg },
  endCard: { alignItems: "center", paddingVertical: 18 },
  markDone: { backgroundColor: C.green, borderRadius: 12, paddingVertical: 12, alignItems: "center", marginTop: 10 },
  markDoneText: { color: "#fff", fontWeight: "900", fontSize: 16 },
  markDoneNote: { color: C.muted, fontSize: 13, marginTop: 8 },
  tightNote: { color: C.amber, fontWeight: "700", fontSize: 14, marginTop: 8 },
  centre: { alignItems: "center", justifyContent: "center", padding: 24 },
  loadText: { color: C.muted, marginTop: 14, fontSize: 16, textAlign: "center" },
  linkText: { color: C.muted, textDecorationLine: "underline" },

  headerPreview: { paddingTop: 14 },
  header: { backgroundColor: C.red, paddingTop: 52, paddingBottom: 16, paddingHorizontal: 20, borderBottomWidth: 6, borderBottomColor: C.green },
  snow: { color: "#F6D7D7", fontSize: 12, textAlign: "center", marginBottom: 8, opacity: 0.8 },
  titleRow: { flexDirection: "row", alignItems: "center", gap: 12 },
  title: { color: "#fff", fontSize: 23, fontWeight: "800" },
  subtitle: { color: "#F6D7D7", marginTop: 3 },
  cog: { width: 42, height: 42, borderRadius: 21, backgroundColor: C.redDark, alignItems: "center", justifyContent: "center" },
  cogOpen: { backgroundColor: C.green },
  cogText: { fontSize: 20 },
  headerButtons: { flexDirection: "row", alignItems: "center", gap: 8 },
  headerShareBtn: {},
  shareArrowHead: { position: "absolute", top: 1, width: 8, height: 8, borderLeftWidth: 2, borderTopWidth: 2, borderColor: "#fff", transform: [{ rotate: "45deg" }] },
  shareArrowStem: { position: "absolute", top: 1, width: 2, height: 12, backgroundColor: "#fff" },
  shareBox: { position: "absolute", bottom: 0, width: 16, height: 12, borderWidth: 2, borderColor: "#fff", borderRadius: 3 },
  shareGap: { position: "absolute", bottom: 8, width: 6, height: 4, backgroundColor: C.redDark },
  backBtn: { alignSelf: "center", backgroundColor: C.card, borderRadius: 22, paddingHorizontal: 22, paddingVertical: 11, marginTop: 8, borderWidth: 1.5, borderColor: C.line },
  backBtnText: { color: C.ink, fontWeight: "800", fontSize: 15 },
  headerRow: { flexDirection: "row", flexWrap: "wrap", justifyContent: "space-between", alignItems: "center", rowGap: 6, columnGap: 12, marginTop: 14 },
  progress: { color: "#fff", fontWeight: "700" },
  liveBadge: { flexDirection: "row", alignItems: "center", gap: 6, flexShrink: 1 },
  dot: { width: 8, height: 8, borderRadius: 4 },
  liveText: { color: "#F6D7D7", fontSize: 12, flexShrink: 1 },

  queueBar: { backgroundColor: "#FFF1D6", paddingVertical: 8, paddingHorizontal: 16 },
  queueText: { color: "#7A4B00", fontWeight: "700", fontSize: 13, textAlign: "center" },
  testBar: { backgroundColor: "#E8E2F7", paddingVertical: 8, paddingHorizontal: 16 },
  testText: { color: "#3F2E7A", fontWeight: "700", textAlign: "center", fontSize: 13 },
  previewBar: { backgroundColor: C.goldSoft, paddingVertical: 10, paddingHorizontal: 16 },
  previewText: { color: C.ink, fontWeight: "600", textAlign: "center" },

  body: { padding: 16, paddingBottom: 48 },

  settings: { backgroundColor: C.greenSoft, borderRadius: 14, padding: 12, marginBottom: 12 },
  shareCard: { backgroundColor: C.red, borderRadius: 16, padding: 16, marginBottom: 14, alignItems: "center" },
  shareLabel: { color: "#F6D7D7", fontWeight: "700", fontSize: 13 },
  shareCode: { color: "#fff", fontSize: 36, fontWeight: "900", letterSpacing: 4, marginTop: 4, ...tabular },
  shareNote: { color: "#F6D7D7", fontSize: 12, textAlign: "center", marginTop: 4 },
  shareBtn: { backgroundColor: C.gold, borderRadius: 999, paddingHorizontal: 18, paddingVertical: 10, marginTop: 12 },
  shareBtnText: { color: C.ink, fontWeight: "800" },
  sheetScreen: { flex: 1, backgroundColor: C.bg },
  sheetHead: { flexDirection: "row", alignItems: "flex-start", paddingHorizontal: 18, paddingTop: 18, paddingBottom: 8 },
  sheetTitle: { fontSize: 20, fontWeight: "800", color: C.green },
  sheetClose: { color: C.red, fontWeight: "800", fontSize: 16, padding: 4 },
  sheetBody: { paddingHorizontal: 14, paddingBottom: 40 },
  settingsTitle: { fontSize: 16, fontWeight: "800", color: C.green, marginLeft: 4 },
  settingsNote: { fontSize: 12, color: C.muted, marginLeft: 4, marginBottom: 8 },
  settingsSub: { fontSize: 12, fontWeight: "700", color: C.muted, marginTop: 8, marginBottom: 6, marginLeft: 4 },

  warning: { borderRadius: 10, padding: 12, marginBottom: 8 },
  major: { backgroundColor: "#F9DEDC" },
  amber: { backgroundColor: "#FBEBD0" },
  info: { backgroundColor: C.greenSoft },
  warningText: { color: C.ink, fontWeight: "600" },
  choosePub: { alignSelf: "flex-start", marginTop: 10, borderWidth: 1.5, borderColor: C.red, borderRadius: 999, paddingHorizontal: 12, paddingVertical: 6 },
  choosePubMain: { backgroundColor: C.red },
  choosePubText: { color: C.red, fontWeight: "800", fontSize: 13 },
  bannerSingle: { marginBottom: 12 },
  bannerLink: { color: C.red, fontWeight: "800", fontSize: 12, marginTop: 4 },
  originDone: { color: C.ink, fontWeight: "700", marginTop: 2, ...tabular },
  originToggle: { color: C.green, fontWeight: "800", fontSize: 13 },
  originUntick: { color: C.muted, fontSize: 12, textDecorationLine: "underline" },
  bannerStrip: { marginBottom: 12, flexGrow: 0 },
  banner: { width: 280, borderRadius: 14, paddingVertical: 10, paddingHorizontal: 14, borderLeftWidth: 5 },
  bannerFull: { width: undefined, minWidth: "100%" },
  bannerAmber: { backgroundColor: "#FFF3D6", borderLeftColor: C.amber },
  bannerRed: { backgroundColor: "#FBE3E3", borderLeftColor: C.red },
  bannerTitle: { fontWeight: "800", color: C.ink, fontSize: 15 },
  bannerDetail: { color: C.ink, marginTop: 2, fontSize: 13, ...tabular },

  card: { backgroundColor: C.card, borderRadius: 14, padding: 16, marginTop: 4, borderWidth: 2, borderColor: "transparent" },
  originCard: { backgroundColor: C.greenSoft },
  nextCard: { borderColor: C.gold, backgroundColor: "#FFFDF6" },
  roundUpBtn: { backgroundColor: C.goldSoft, borderColor: C.gold, borderWidth: 2, borderRadius: 16, padding: 14, marginBottom: 12 },
  roundUpTitle: { color: C.ink, fontWeight: "900", fontSize: 17 },
  roundUpSub: { color: C.muted, marginTop: 2 },
  soundRow: { alignSelf: "center", alignItems: "center", padding: 8, gap: 2 },
  soundText: { color: C.muted, fontSize: 13 },
  edgeSwipe: { position: "absolute", left: 0, top: 0, bottom: 0, width: 22 },
  doneCard: { opacity: 0.55 },
  skippedCard: { opacity: 0.75, backgroundColor: "#FBEAE8", borderColor: "#E9B8B2", borderWidth: 1 },
  skippedName: { color: "#B3362C", textDecorationLine: "line-through" },
  skippedNote: { color: "#B3362C", fontWeight: "800", fontSize: 13, marginTop: 4 },
  tickSkipped: { backgroundColor: "#B3362C", borderColor: "#B3362C" },
  skipBtn: { backgroundColor: "#B3362C" },
  cardKicker: { fontSize: 11, fontWeight: "800", color: C.green, letterSpacing: 1 },
  nextKicker: { fontSize: 11, fontWeight: "800", color: C.amber, letterSpacing: 1, marginBottom: 2 },
  // With large text the time pill drops under the name rather than squeezing it.
  cardTop: { flexDirection: "row", flexWrap: "wrap", alignItems: "flex-start", columnGap: 10, rowGap: 8 },
  cardTopName: { flexGrow: 1, flexShrink: 1, flexBasis: 170 },
  pubName: { fontSize: 18, fontWeight: "700", color: C.ink },
  placeName: { fontSize: 21, fontWeight: "800", color: C.ink, marginBottom: 2 },
  pubNameUnder: { fontSize: 17, fontWeight: "600" },
  toChoose: { fontStyle: "italic", color: C.muted },
  town: { color: C.muted, marginTop: 1, marginLeft: 26 },
  meta: { color: C.muted, marginTop: 4, ...tabular },

  stayPill: { backgroundColor: C.greenSoft, borderRadius: 10, paddingHorizontal: 10, paddingVertical: 4, alignItems: "center" },
  stayNum: { fontSize: 20, fontWeight: "800", color: C.green, ...tabular },
  stayNumLong: { fontSize: 16 },
  stayPillBad: { backgroundColor: "#F8E1DE" },
  stayBad: { color: "#B3362C" },
  noTimeNote: { color: "#B3362C", fontWeight: "700", fontSize: 14, marginTop: 8, lineHeight: 20 },
  stayUnit: { fontSize: 10, color: C.green, marginTop: -2 },

  tick: { width: 34, height: 34, borderRadius: 17, borderWidth: 2, borderColor: C.line, alignItems: "center", justifyContent: "center" },
  tickOn: { backgroundColor: C.green, borderColor: C.green },
  tickMark: { fontSize: 16, fontWeight: "800", color: C.line },
  doneText: { color: C.green, fontWeight: "700", marginTop: 6 },

  timesRow: { flexDirection: "row", marginTop: 12, marginBottom: 6 },
  timeLabel: { fontSize: 11, color: C.muted, textTransform: "uppercase", letterSpacing: 0.5 },
  time: { fontSize: 22, fontWeight: "700", color: C.ink, ...tabular },
  leaveNowText: { fontSize: 22, fontWeight: "900", color: "#B3362C", letterSpacing: 1 },
  timeChanged: { color: C.amber },
  was: { fontSize: 12, color: C.muted, textDecorationLine: "line-through", ...tabular },

  walk: { flexDirection: "row", flexWrap: "wrap", alignItems: "center", paddingVertical: 9, borderTopWidth: 1, borderTopColor: C.line, columnGap: 8, rowGap: 4 },
  walkText: { flexGrow: 1, flexShrink: 1, flexBasis: 180 },
  walkLabel: { color: C.ink },
  walkMin: { fontWeight: "800", ...tabular },
  walkStation: { color: C.muted, fontSize: 12, marginTop: 1, marginLeft: 22 },
  walkMap: { color: C.red, fontWeight: "800" },

  leg: { marginLeft: 20, paddingLeft: 16, paddingVertical: 12, borderLeftWidth: 3, borderLeftColor: C.green, borderStyle: "dashed" },
  legTop: { flexDirection: "row", alignItems: "flex-start", gap: 8 },
  legTimes: { color: C.ink, fontSize: 17, fontWeight: "800", ...tabular },
  legArrow: { color: C.muted, fontWeight: "400" },
  legDuration: { color: C.muted, fontSize: 14, fontWeight: "600" },
  legRoute: { color: C.ink, fontSize: 14, marginTop: 2 },
  legText: { color: C.ink, flex: 1 },
  legTime: { fontWeight: "700", ...tabular },
  legSub: { color: C.muted, fontSize: 12, marginTop: 3, ...tabular },
  legLive: { color: C.green, fontSize: 11, marginTop: 3, fontWeight: "700", ...tabular },
  cancelled: { color: C.red, textDecorationLine: "line-through" },
  legChanged: { color: C.amber, fontSize: 12, marginTop: 3, fontWeight: "700", ...tabular },
  changeBtn: { alignSelf: "flex-start", marginTop: 8, borderWidth: 1.5, borderColor: C.red, borderRadius: 999, paddingHorizontal: 12, paddingVertical: 5 },
  changeText: { color: C.red, fontWeight: "800", fontSize: 12 },
  lastLeave: { fontSize: 18, fontWeight: "800", color: C.green, marginTop: 2 },
  legExpected: { color: C.amber, fontSize: 12, fontWeight: "800", marginTop: 3, ...tabular },
  legExpectedInline: { color: C.amber, fontWeight: "800" },
  joinBox: { marginTop: 10, backgroundColor: C.card, borderRadius: 12, paddingHorizontal: 12, paddingVertical: 8, borderWidth: 1, borderColor: C.line },
  joinKicker: { color: C.muted, fontSize: 10, fontWeight: "800", letterSpacing: 1.2, marginBottom: 2 },
  joinRow: { flexDirection: "row", alignItems: "baseline", paddingVertical: 3 },
  joinName: { flex: 1, color: C.ink, fontSize: 13 },
  joinTime: { color: C.ink, fontSize: 13, fontWeight: "700", ...tabular },
  joinStruck: { textDecorationLine: "line-through" },
  joinLive: { fontSize: 12, fontWeight: "800", ...tabular },
  changeNote: { color: C.muted, fontSize: 11, marginTop: 6, fontStyle: "italic", ...tabular },
  chip: { borderRadius: 999, paddingHorizontal: 8, paddingVertical: 3 },
  chipText: { fontSize: 11, fontWeight: "700", color: "#fff" },
  chipGrey: { backgroundColor: "#9C9387" },
  chipGreen: { backgroundColor: C.green },
  chipAmber: { backgroundColor: C.amber },
  chipRed: { backgroundColor: C.red },

  row: { flexDirection: "row", alignItems: "center", backgroundColor: C.card, borderRadius: 12, padding: 12, marginBottom: 8, gap: 8 },
  label: { flex: 1, color: C.ink },
  btn: { backgroundColor: C.green, borderRadius: 8, paddingHorizontal: 14, paddingVertical: 8, minWidth: 44, alignItems: "center" },
  btnText: { color: "#fff", fontWeight: "700" },

  footer: { textAlign: "center", color: C.muted, marginTop: 24, fontSize: 12 },
});
