import { useEffect, useRef, useState } from "react";
import { Modal, Platform, Pressable, ScrollView, StyleSheet, Text, View } from "react-native";
import MapView, { Marker, Polyline } from "react-native-maps";
import { formatHHMM, type BoardingPoint, type Schedule } from "../engine/schedule";
import { stopLabel, type RouteStop, type StopState } from "./route";
import { RAIL_NAMES, railPath, railPos } from "./rail";
import { loadRailNetwork } from "./railNetwork";
import { findStation } from "./builder/regionStations";
import { STATION_POS, type Pos } from "./stations";
import { C } from "./theme";

/**
 * "Calling at" — the route in order, styled like a station departure board.
 * Sits at the top of the tour; "Show route map" opens the map and full list.
 */

const BOARD = "#5A0F12"; // board background (darker than the header red)
const BOARD_LINE = "#8E2A2E";
const GOLD = "#F2C14E";
const DIM = "#D9A3A3";
const LIVE_GREEN = "#7BD88F";
const APPROACH = "#9C9387"; // grey: the ride out to the first pub
const MONO = Platform.select({ ios: "Menlo", android: "monospace", default: "monospace" });

export function RouteStrip({ stops, onShowMap }: { stops: RouteStop[]; onShowMap: () => void }) {
  const pubCount = stops.reduce((n, s) => n + s.nodeIndexes.length, 0);
  const doneCount = stops.filter((s) => s.state === "done").reduce((n, s) => n + s.nodeIndexes.length, 0);
  if (!stops.length) return null;

  return (
    <View style={styles.board}>
      <View style={styles.boardTop}>
        <Text style={styles.boardKicker}>CALLING AT</Text>
        <Text style={styles.boardCount}>
          {doneCount} OF {pubCount} DONE
        </Text>
      </View>

      <Text style={styles.stops}>
        {stops.map((s, i) => (
          <Text key={s.key}>
            {i > 0 && <Text style={{ color: s.state === "done" ? DIM : GOLD }}>{" → "}</Text>}
            <Text style={s.state === "done" ? styles.stopDone : s.state === "next" ? styles.stopNext : styles.stopTodo}>
              {s.state === "next" ? nbsp(` ${stopLabel(s).toUpperCase()} `) : stopLabel(s).toUpperCase()}
            </Text>
          </Text>
        ))}
      </Text>

      <View style={styles.segments}>
        {stops.flatMap((s) =>
          s.nodeIndexes.map((idx) => <View key={idx} style={[styles.segment, { backgroundColor: segColour(s.state) }]} />)
        )}
      </View>

      <Pressable
        onPress={onShowMap}
        hitSlop={6}
        style={({ pressed }) => [styles.mapBtn, pressed && { opacity: 0.6 }]}
        accessibilityRole="button"
      >
        <Text style={styles.mapBtnText}>🗺️ SHOW ROUTE MAP</Text>
      </Pressable>
    </View>
  );
}

export function RouteMap(props: {
  stops: RouteStop[];
  /** Station the first train leaves from (drawn as a little train). */
  originCrs?: string | null;
  /** Stations people join the train at on the way (e.g. Pluckley, Marden). */
  joinPoints?: BoardingPoint[];
  schedule: Schedule;
  routeName: string;
  onClose: () => void;
}) {
  const { stops, originCrs, joinPoints = [], schedule, routeName, onClose } = props;
  const map = useRef<MapView>(null);
  // The rest of the region's railway (from the timetable), so lines follow the track.
  const [network, setNetwork] = useState<"loading" | "ok" | "failed">("loading");
  // Android turns custom map pins into pictures: keep redrawing them briefly so their text is in the picture.
  const [pinsSettled, setPinsSettled] = useState(false);
  useEffect(() => {
    const t = setTimeout(() => setPinsSettled(true), 1500);
    return () => clearTimeout(t);
  }, []);
  useEffect(() => {
    loadRailNetwork().then((ok) => setNetwork(ok ? "ok" : "failed"));
  }, []);
  const pubCount = stops.reduce((n, s) => n + s.nodeIndexes.length, 0);
  const doneCount = stops.filter((s) => s.state === "done").reduce((n, s) => n + s.nodeIndexes.length, 0);

  // Stops we can place: each sits at its station.
  const placed = stops
    .map((s, i) => ({ s, n: i + 1, pos: s.crs ? STATION_POS[s.crs] : undefined }))
    .filter((p): p is { s: RouteStop; n: number; pos: Pos } => !!p.pos);
  const origin = originCrs ? STATION_POS[originCrs] : undefined;
  const toLatLng = (p: Pos) => ({ latitude: p.lat, longitude: p.lng });

  // One leg per train ride, drawn along the railway (straight if we don't know the line).
  const ends = [...(origin && originCrs ? [{ crs: originCrs, pos: origin }] : []), ...placed.map((p) => ({ crs: p.s.crs!, pos: p.pos }))];
  const passed = new Set<string>();
  const legs = ends.slice(1).map((to, k) => {
    const from = ends[k];
    const path = railPath(from.crs, to.crs);
    path?.slice(1, -1).forEach((id) => !id.startsWith("#") && passed.add(id));
    const pts = path ? path.map((id) => railPos(id)!).filter(Boolean) : [from.pos, to.pos];
    const stop = placed[origin ? k : k + 1].s;
    // The ride out from the start isn't part of the crawl itself: drawn grey.
    return { key: stop.key, coordinates: pts.map(toLatLng), state: stop.state, approach: !!origin && k === 0 };
  });
  // Stations the train goes through without a pub stop: small dots, like a line map.
  const joins = joinPoints.filter((b, i, all) => STATION_POS[b.crs] && all.findIndex((x) => x.crs === b.crs) === i);
  const stopCrs = new Set([originCrs, ...placed.map((p) => p.s.crs), ...joins.map((b) => b.crs)]);
  const throughStations = [...passed].filter((id) => !stopCrs.has(id) && STATION_POS[id]);

  // The start only gets its own marker if no pub is there (otherwise the pub's number covers it).
  const startIsPub = placed.some((p) => p.s.crs === originCrs);
  const coords = legs.length ? legs.flatMap((l) => l.coordinates) : placed.map((p) => toLatLng(p.pos));

  const region = coords.length
    ? (() => {
        const lats = coords.map((c) => c.latitude);
        const lngs = coords.map((c) => c.longitude);
        return {
          latitude: (Math.min(...lats) + Math.max(...lats)) / 2,
          longitude: (Math.min(...lngs) + Math.max(...lngs)) / 2,
          latitudeDelta: Math.max(0.05, (Math.max(...lats) - Math.min(...lats)) * 1.5),
          longitudeDelta: Math.max(0.05, (Math.max(...lngs) - Math.min(...lngs)) * 1.5),
        };
      })()
    : undefined;

  return (
    <Modal animationType="slide" presentationStyle="pageSheet" visible onRequestClose={onClose}>
      <View style={styles.sheet}>
        <View style={styles.sheetHead}>
          <View style={{ flex: 1 }}>
            <Text style={styles.sheetTitle}>🗺️ Your route</Text>
            <Text style={styles.sheetSub}>
              {routeName} · {pubCount} pubs · {doneCount} done
            </Text>
          </View>
          <Pressable onPress={onClose} hitSlop={12} accessibilityLabel="Close">
            <Text style={styles.close}>✕</Text>
          </Pressable>
        </View>

        {region && (
          <MapView
            ref={map}
            style={styles.map}
            initialRegion={region}
            showsPointsOfInterests={false}
            onMapReady={() =>
              map.current?.fitToCoordinates(coords, {
                edgePadding: { top: 40, right: 40, bottom: 40, left: 40 },
                animated: false,
              })
            }
          >
            {legs.map((l) => (
              <Polyline
                key={l.key}
                coordinates={l.coordinates}
                strokeColor={l.approach ? APPROACH : l.state === "done" ? C.green : l.state === "next" ? C.gold : C.red}
                strokeWidth={l.approach ? 3 : l.state === "done" ? 5 : 4}
                lineDashPattern={l.approach || l.state === "done" ? undefined : [8, 6]}
              />
            ))}
            {throughStations.map((id) => (
              <Marker
                key={id}
                coordinate={toLatLng(STATION_POS[id])}
                title={RAIL_NAMES[id] ?? findStation(id)?.name ?? id}
                anchor={{ x: 0.5, y: 0.5 }}
                tracksViewChanges={!pinsSettled}
              >
                <View style={styles.through} />
              </Marker>
            ))}
            {joins.map((b) => (
              <Marker
                key={`join-${b.crs}`}
                coordinate={toLatLng(STATION_POS[b.crs])}
                title={`${b.name} · joining point`}
                description={`Train leaves ${formatHHMM(b.dep)}`}
                anchor={{ x: 0.5, y: 0.5 }}
                tracksViewChanges={!pinsSettled}
              >
                <View style={styles.markerBox}>
                  <View style={styles.joinPin}>
                    <Text style={styles.joinPinText} allowFontScaling={false}>
                      JOIN
                    </Text>
                  </View>
                </View>
              </Marker>
            ))}
            {origin && !startIsPub && (
              <Marker
                key="origin"
                coordinate={toLatLng(origin)}
                title={`${RAIL_NAMES[originCrs!] ?? findStation(originCrs!)?.name ?? originCrs} · start`}
                anchor={{ x: 0.5, y: 0.5 }}
                tracksViewChanges={!pinsSettled}
              >
                <View style={styles.markerBox}>
                  <View style={styles.joinPin}>
                    <Text style={styles.joinPinText} allowFontScaling={false}>
                      START
                    </Text>
                  </View>
                </View>
              </Marker>
            )}
            {placed.map((p) => (
              <Marker
                key={p.s.key}
                coordinate={toLatLng(p.pos)}
                title={stopLabel(p.s)}
                description={p.s.pubNames.join(" · ")}
                anchor={{ x: 0.5, y: 0.5 }}
                zIndex={p.s.state === "next" ? 10 : 2}
              >
                <View style={styles.markerBox}>
                  <View style={[styles.trainNum, pinStyle(p.s.state)]}>
                    <Text style={styles.trainNumEmoji} allowFontScaling={false}>
                      🚆
                    </Text>
                    <Text style={[styles.trainNumText, { color: badgeInk(p.s.state) }]} allowFontScaling={false}>
                      {p.n}
                    </Text>
                  </View>
                </View>
              </Marker>
            ))}
          </MapView>
        )}
        {region && (
          <Text style={styles.legend}>
            🚆 Pub stop (numbered)  ·  JOIN Pick-up station  ·  Grey line: ride to the first pub
            {network === "failed" ? "\n(Railway lines couldn't load, so some stops are joined directly.)" : ""}
          </Text>
        )}

        <ScrollView contentContainerStyle={styles.list}>
          <Text style={styles.listKicker}>CALLING AT</Text>
          {stops.map((s, i) => {
            const arrive = schedule.nodes[s.nodeIndexes[0]]?.arrive ?? null;
            return (
              <View key={s.key} style={[styles.row, s.state === "next" && styles.rowNext]}>
                <View style={[styles.badge, pinStyle(s.state)]}>
                  <Text
                    maxFontSizeMultiplier={1.3}
                    style={[styles.badgeText, { color: s.state === "todo" ? C.red : s.state === "next" ? BOARD : "#fff" }]}
                  >
                    {i + 1}
                  </Text>
                </View>
                <View style={{ flex: 1 }}>
                  <Text style={[styles.rowTown, s.state === "done" && { color: C.muted }]}>{stopLabel(s)}</Text>
                  <Text style={styles.rowPubs} numberOfLines={1}>
                    {s.pubNames.join(" · ")}
                  </Text>
                </View>
                <Text style={[styles.rowStatus, s.state === "done" && { color: C.green }, s.state === "next" && { color: C.amber }]}>
                  {s.state === "done" ? "Done ✓" : s.state === "next" ? `Next · ${formatHHMM(arrive)}` : formatHHMM(arrive)}
                </Text>
              </View>
            );
          })}
        </ScrollView>
      </View>
    </Modal>
  );
}

/** Non-breaking spaces, so the gold highlight never splits across two lines. */
function nbsp(text: string) {
  return text.replace(/ /g, "\u00A0");
}

function segColour(state: StopState) {
  return state === "done" ? LIVE_GREEN : state === "next" ? GOLD : BOARD_LINE;
}

function badgeInk(state: StopState) {
  return state === "todo" ? C.red : state === "next" ? BOARD : "#fff";
}

function pinStyle(state: StopState) {
  return state === "done" ? styles.pinDone : state === "next" ? styles.pinNext : styles.pinTodo;
}

const styles = StyleSheet.create({
  board: { backgroundColor: BOARD, borderRadius: 16, padding: 14, marginBottom: 12, gap: 10 },
  boardTop: { flexDirection: "row", justifyContent: "space-between" },
  boardKicker: { fontFamily: MONO, color: GOLD, fontSize: 12, fontWeight: "700", letterSpacing: 2 },
  boardCount: { fontFamily: MONO, color: "#F5D38A", fontSize: 12, letterSpacing: 1 },
  stops: { fontFamily: MONO, fontSize: 14, lineHeight: 24 },
  stopDone: { fontFamily: MONO, color: DIM },
  stopNext: { fontFamily: MONO, color: BOARD, backgroundColor: GOLD, fontWeight: "700" },
  stopTodo: { fontFamily: MONO, color: GOLD },
  segments: { flexDirection: "row", gap: 4 },
  segment: { flex: 1, height: 5, borderRadius: 3 },
  mapBtn: { alignSelf: "flex-end", borderWidth: 1, borderColor: "#A5464A", borderRadius: 10, paddingHorizontal: 12, paddingVertical: 8 },
  mapBtnText: { fontFamily: MONO, color: GOLD, fontSize: 12, fontWeight: "700" },

  sheet: { flex: 1, backgroundColor: C.bg },
  sheetHead: { flexDirection: "row", alignItems: "flex-start", paddingHorizontal: 18, paddingTop: 18, paddingBottom: 10 },
  sheetTitle: { fontSize: 22, fontWeight: "800", color: C.red },
  sheetSub: { color: C.ink, marginTop: 2 },
  close: { fontSize: 22, color: C.ink, padding: 4 },
  legend: { color: C.muted, fontSize: 11, textAlign: "center", marginTop: 6, marginHorizontal: 14 },
  map: { height: 280, marginHorizontal: 14, borderRadius: 16 },

  pin: { width: 26, height: 26, borderRadius: 13, alignItems: "center", justifyContent: "center", borderWidth: 2 },
  pinDone: { backgroundColor: C.green, borderColor: C.green },
  pinNext: { backgroundColor: GOLD, borderColor: BOARD },
  pinTodo: { backgroundColor: "#fff", borderColor: C.red },
  pinText: { fontSize: 12, fontWeight: "800" },
  // Room round the pin so the badges aren't clipped (Android crops marker views).
  markerBox: { padding: 12 },
  trainNum: { flexDirection: "row", alignItems: "center", gap: 2, height: 30, borderRadius: 15, borderWidth: 2, paddingLeft: 5, paddingRight: 8 },
  trainNumEmoji: { fontSize: 14, lineHeight: 18 },
  trainNumText: { fontSize: 13, fontWeight: "800", ...{ fontVariant: ["tabular-nums" as const] } },
  joinPin: { backgroundColor: "#fff", borderWidth: 2, borderColor: APPROACH, borderRadius: 6, paddingHorizontal: 5, paddingVertical: 2 },
  joinPinText: { fontFamily: MONO, fontSize: 9, fontWeight: "800", color: "#5E564D", letterSpacing: 1 },
  through: { width: 9, height: 9, borderRadius: 5, backgroundColor: "#fff", borderWidth: 2, borderColor: "#8A7F74" },

  list: { paddingHorizontal: 18, paddingTop: 14, paddingBottom: 40 },
  listKicker: { fontFamily: MONO, color: C.red, fontSize: 12, fontWeight: "700", letterSpacing: 2, marginBottom: 4 },
  row: { flexDirection: "row", alignItems: "center", gap: 12, paddingVertical: 9, borderBottomWidth: 1, borderBottomColor: C.line },
  rowNext: { backgroundColor: C.goldSoft, marginHorizontal: -8, paddingHorizontal: 8, borderRadius: 10 },
  badge: { minWidth: 28, height: 28, borderRadius: 14, paddingHorizontal: 4, alignItems: "center", justifyContent: "center", borderWidth: 2 },
  // No extra Android font padding, so the number sits in the middle of its circle.
  badgeText: { fontSize: 12, fontWeight: "800", textAlign: "center", includeFontPadding: false, textAlignVertical: "center" },
  rowTown: { fontSize: 15, fontWeight: "700", color: C.ink },
  rowPubs: { fontSize: 12, color: C.muted, marginTop: 1 },
  rowStatus: { fontSize: 13, fontWeight: "700", color: C.muted, fontVariant: ["tabular-nums"] },
});
