import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Sheet } from "./Sheet";
import { ActivityIndicator, KeyboardAvoidingView, Platform, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from "react-native";
import { Alert } from "./dialog";
import MapView, { Marker } from "./Map";
import { mins } from "../engine/schedule";
import { choosePub } from "./api";
import { STATION_POS, type Pos } from "./stations";
import { C } from "./theme";

/**
 * Admin only: pick the pub for a stop on a map. Shows the station and the
 * pubs and bars around it (OpenStreetMap data, free, no key), with an
 * estimated walk. The choice is saved for everyone and its walk times drive
 * the timetable. On iPhone the map is Apple Maps.
 */

export interface PubOption extends Pos {
  name: string;
  osmId: string;
  street: string | null;
  metres: number;
  walk: number; // minutes, estimated
  /** Town mode: the nearest of the town's stations. */
  nearCrs?: string;
  nearName?: string;
}

type TownStation = { crs: string; name: string; lat: number; lng: number };

const RADIUS = 1200; // metres around the station
const UA = { "User-Agent": "Chugalong/1.0 (pub crawl app)", Accept: "application/json" };

/** Straight-line metres between two points. */
function metresBetween(a: Pos, b: Pos) {
  const R = 6371000;
  const rad = (d: number) => (d * Math.PI) / 180;
  const dLat = rad(b.lat - a.lat);
  const dLng = rad(b.lng - a.lng);
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(rad(a.lat)) * Math.cos(rad(b.lat)) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(h));
}

/** Streets aren't straight: allow ~30% extra, at ~80 m a minute. */
export function walkMinutes(metres: number) {
  return Math.max(2, Math.round((metres * 1.3) / 80));
}

async function getJson(url: string, ms = 12_000): Promise<unknown> {
  const ctl = new AbortController();
  const timer = setTimeout(() => ctl.abort(), ms);
  try {
    const res = await fetch(url, { headers: UA, signal: ctl.signal });
    if (!res.ok) throw new Error(`Map search ${res.status}`);
    return await res.json();
  } finally {
    clearTimeout(timer);
  }
}

async function stationPosition(crs: string, name: string): Promise<Pos> {
  if (STATION_POS[crs]) return STATION_POS[crs];
  const r = (await getJson(
    `https://nominatim.openstreetmap.org/search?q=${encodeURIComponent(`${name} railway station`)}&countrycodes=gb&format=jsonv2&limit=1`
  )) as { lat: string; lon: string }[];
  if (!r[0]) throw new Error("Couldn't find that station on the map.");
  return { lat: Number(r[0].lat), lng: Number(r[0].lon) };
}

/** Pubs and bars within ~1.2 km of the station, nearest first. */
export async function pubsNear(station: Pos, radius = RADIUS): Promise<PubOption[]> {
  const dLat = radius / 111_000;
  const dLng = radius / (111_000 * Math.cos((station.lat * Math.PI) / 180));
  const viewbox = [station.lng - dLng, station.lat + dLat, station.lng + dLng, station.lat - dLat].join(",");
  type Hit = { osm_type: string; osm_id: number; lat: string; lon: string; name: string; address?: Record<string, string> };
  const hits: Hit[] = [];
  for (const amenity of ["pub", "bar"]) {
    const r = (await getJson(
      `https://nominatim.openstreetmap.org/search?amenity=${amenity}&viewbox=${viewbox}&bounded=1&format=jsonv2&addressdetails=1&limit=50`
    )) as Hit[];
    hits.push(...r);
  }
  const seen = new Set<string>();
  return hits
    .filter((h) => h.name)
    .map((h) => {
      const p = { lat: Number(h.lat), lng: Number(h.lon) };
      const metres = Math.round(metresBetween(station, p));
      const street = [h.address?.house_number, h.address?.road].filter(Boolean).join(" ") || null;
      return { name: h.name, ...p, osmId: `${h.osm_type}/${h.osm_id}`, street, metres, walk: walkMinutes(metres) };
    })
    .filter((o) => {
      const key = o.name.toLowerCase().replace(/^the /, "").replace(/ arms$| inn$/, "");
      if (o.metres > radius + 100 || seen.has(key)) return false;
      seen.add(key);
      return true;
    })
    .sort((a, b) => a.metres - b.metres);
}

export type Picked = {
  name: string;
  street: string | null;
  lat: number | null;
  lng: number | null;
  osmId: string | null;
  walk: number;
  metres: number | null;
  /** Town mode: the station it's nearest. */
  nearCrs?: string;
  nearName?: string;
};

/** Town mode: each pub measured to whichever of the town's stations is closest. */
function withNearest(pubs: PubOption[], stations: TownStation[]): PubOption[] {
  return pubs
    .map((p) => {
      let best = stations[0];
      let bestM = Infinity;
      for (const st of stations) {
        const m = metresBetween(st, p);
        if (m < bestM) {
          bestM = m;
          best = st;
        }
      }
      const metres = Math.round(bestM);
      return { ...p, metres, walk: walkMinutes(metres), nearCrs: best.crs, nearName: best.name };
    })
    .sort((a, b) => a.metres - b.metres);
}

export function PubPicker(props: {
  nodeId: string | null;
  currentName: string;
  town: string | undefined;
  stationCrs: string;
  stationName: string;
  inboundConnId: string | null;
  outboundConnId: string | null;
  currentWalkFrom: number;
  currentWalkTo: number;
  onClose: () => void;
  onChanged: () => void;
  /** Tour builder: hand the choice back instead of saving it to a tour. */
  onPick?: (p: Picked & { walkFrom: number; walkTo: number }) => void;
  /** Tour builder: the station's position, if already known. */
  stationPos?: Pos;
  /** Tour builder, picking by town: all the town's stations. Pubs come from across the town. */
  townStations?: TownStation[];
}) {
  const { nodeId, currentName, town, stationCrs, stationName, inboundConnId, outboundConnId, currentWalkFrom, currentWalkTo, onClose, onChanged, onPick, stationPos, townStations } =
    props;
  const byTown = !!townStations?.length;
  // A typed-in pub in a town with more than one station: which one is it near?
  const [typedNear, setTypedNear] = useState<TownStation | null>(townStations?.[0] ?? null);
  const map = useRef<MapView>(null);
  const markers = useRef<Record<string, { showCallout: () => void; hideCallout: () => void } | null>>({});
  const [station, setStation] = useState<Pos | null>(stationPos ?? STATION_POS[stationCrs] ?? null);
  const [pubs, setPubs] = useState<PubOption[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [filter, setFilter] = useState("");
  const [picked, setPicked] = useState<Picked | null>(null);
  const [walkFrom, setWalkFrom] = useState(5);
  const [walkTo, setWalkTo] = useState(5);
  const [saving, setSaving] = useState(false);

  const load = useCallback(async () => {
    setError(null);
    setPubs(null);
    try {
      const st = stationPos ?? (await stationPosition(stationCrs, stationName));
      setStation(st);
      if (townStations?.length) {
        // Look across the whole town: far enough to reach past its furthest station.
        const spread = Math.max(...townStations.map((t) => metresBetween(st, t)));
        setPubs(withNearest(await pubsNear(st, Math.min(2500, RADIUS + spread)), townStations));
      } else {
        setPubs(await pubsNear(st));
      }
    } catch (e) {
      console.warn("Pub search failed", e);
      setError("The map search isn't answering right now.");
    }
  }, [stationCrs, stationName, stationPos, townStations]);
  useEffect(() => {
    load();
  }, [load]);

  const shown = useMemo(() => {
    const f = filter.trim().toLowerCase();
    return (pubs ?? []).filter((p) => !f || p.name.toLowerCase().includes(f));
  }, [pubs, filter]);

  const isCurrent = (name: string) => name.trim().toLowerCase() === currentName.trim().toLowerCase();

  const pick = (p: Picked) => {
    // Close the old pin's label and open the new one's.
    if (picked?.osmId && picked.osmId !== p.osmId) markers.current[picked.osmId]?.hideCallout();
    if (p.osmId) setTimeout(() => markers.current[p.osmId!]?.showCallout(), 350);
    setPicked(p);
    // Typed-in pubs keep the current walk times until you change them.
    setWalkFrom(p.osmId ? p.walk : currentWalkFrom || 5);
    setWalkTo(p.osmId ? p.walk : currentWalkTo || 5);
    if (p.lat != null && p.lng != null) {
      map.current?.animateToRegion({ latitude: p.lat, longitude: p.lng, latitudeDelta: 0.008, longitudeDelta: 0.008 }, 300);
    }
  };

  const save = async () => {
    if (!picked) return;
    if (onPick) {
      const near = picked.nearCrs ? {} : byTown && typedNear ? { nearCrs: typedNear.crs, nearName: typedNear.name } : {};
      onPick({ ...picked, ...near, walkFrom, walkTo });
      onClose();
      return;
    }
    if (!nodeId) return;
    setSaving(true);
    try {
      await choosePub({
        nodeId,
        name: picked.name,
        town: town ?? null,
        lat: picked.lat,
        lng: picked.lng,
        osmId: picked.osmId,
        inboundConnId,
        outboundConnId,
        walkFrom,
        walkTo,
      });
      onChanged();
      onClose();
    } catch {
      Alert.alert("Not saved", "Couldn't save the pub. Check your signal and try again.");
    } finally {
      setSaving(false);
    }
  };

  /** The station the picked pub uses: its nearest in town mode. */
  const pickedStation = picked?.nearName ?? (byTown ? (typedNear ?? townStations![0]).name : stationName);

  const region = station
    ? { latitude: station.lat, longitude: station.lng, latitudeDelta: 0.022, longitudeDelta: 0.022 }
    : undefined;

  return (
    <Sheet onClose={onClose}>
      <KeyboardAvoidingView style={styles.screen} behavior={Platform.OS === "ios" ? "padding" : undefined}>
        <View style={styles.head}>
          <View style={{ flex: 1 }}>
            <Text style={styles.title}>📍 Choose the pub</Text>
            <Text style={styles.sub}>
              {byTown ? `Pubs in ${stationName}` : `${town ? `${town} · ` : ""}around ${stationName} station`}
            </Text>
          </View>
          <Pressable onPress={onClose} hitSlop={12} accessibilityLabel="Close">
            <Text style={styles.close}>✕</Text>
          </Pressable>
        </View>

        {region ? (
          <MapView ref={map} style={styles.map} initialRegion={region} showsPointsOfInterests={false}>
            {(byTown ? townStations! : [{ crs: stationCrs, name: stationName, lat: region.latitude, lng: region.longitude }]).map((st) => (
              <Marker key={`st-${st.crs}`} coordinate={{ latitude: st.lat, longitude: st.lng }} title={`${st.name} station`}>
                <View style={styles.stationPin}>
                  <Text style={{ fontSize: 16 }}>🚉</Text>
                </View>
              </Marker>
            ))}
            {shown.map((p) =>
              isCurrent(p.name) ? (
                // The pub chosen now: a pint on green.
                <Marker
                  key={p.osmId}
                  ref={(m) => {
                    markers.current[p.osmId] = m;
                  }}
                  coordinate={{ latitude: p.lat, longitude: p.lng }}
                  title={`${p.name} · current choice`}
                  description={`~${mins(p.walk)} walk from ${p.nearName ? `${p.nearName} station` : "the station"}`}
                  onPress={() => pick(p)}
                  zIndex={10}
                >
                  <View style={[styles.currentPin, picked?.osmId === p.osmId && styles.currentPinPicked]}>
                    <Text style={{ fontSize: 18 }}>🍺</Text>
                  </View>
                </Marker>
              ) : (
                <Marker
                  key={p.osmId}
                  ref={(m) => {
                    markers.current[p.osmId] = m;
                  }}
                  coordinate={{ latitude: p.lat, longitude: p.lng }}
                  title={p.name}
                  description={`~${mins(p.walk)} walk from ${p.nearName ? `${p.nearName} station` : "the station"}`}
                  pinColor={picked?.osmId === p.osmId ? C.gold : C.red}
                  onPress={() => pick(p)}
                  zIndex={picked?.osmId === p.osmId ? 5 : 1}
                />
              )
            )}
          </MapView>
        ) : (
          <View style={[styles.map, styles.centre]}>
            <ActivityIndicator color={C.red} />
          </View>
        )}

        {picked ? (
          <ScrollView style={styles.panel} contentContainerStyle={{ paddingBottom: 24 }}>
            <Text style={styles.pickedName}>🍺 {picked.name}</Text>
            <Text style={styles.muted}>
              {[picked.street, picked.metres != null ? `${picked.metres} m from ${pickedStation} station` : null].filter(Boolean).join(" · ") ||
                "Added by you"}
            </Text>
            <Text style={styles.help}>
              {picked.osmId ? "Walks are estimated from the map. Adjust if you know better." : "Set the walk times."} Everyone's
              timetable uses these.
            </Text>
            {byTown && !picked.osmId && townStations!.length > 1 && (
              <View style={styles.nearRow}>
                <Text style={styles.help}>Which station is it nearest?</Text>
                <View style={styles.nearChips}>
                  {townStations!.map((st) => (
                    <Pressable
                      key={st.crs}
                      onPress={() => setTypedNear(st)}
                      style={[styles.nearChip, typedNear?.crs === st.crs && styles.nearChipOn]}
                      accessibilityRole="radio"
                      accessibilityState={{ selected: typedNear?.crs === st.crs }}
                    >
                      <Text style={[styles.nearChipText, typedNear?.crs === st.crs && styles.nearChipTextOn]}>{st.name}</Text>
                    </Pressable>
                  ))}
                </View>
              </View>
            )}
            <Stepper label={`From ${pickedStation} station`} value={walkFrom} onChange={setWalkFrom} disabled={!onPick && !inboundConnId} />
            <Stepper label={`Back to ${pickedStation} station`} value={walkTo} onChange={setWalkTo} disabled={!onPick && !outboundConnId} />
            <View style={styles.actions}>
              <Pressable
                style={[styles.btn, styles.btnGhost]}
                onPress={() => {
                  if (picked.osmId) markers.current[picked.osmId]?.hideCallout();
                  setPicked(null);
                }}
                disabled={saving}
              >
                <Text style={styles.btnGhostText}>Back to list</Text>
              </Pressable>
              <Pressable style={[styles.btn, styles.btnMain]} onPress={save} disabled={saving}>
                {saving ? <ActivityIndicator color="#fff" /> : <Text style={styles.btnMainText}>{onPick ? "Add this pub" : "Choose for everyone"}</Text>}
              </Pressable>
            </View>
          </ScrollView>
        ) : (
          <View style={styles.panel}>
            <TextInput
              value={filter}
              onChangeText={setFilter}
              placeholder="Search, or type a pub's name"
              placeholderTextColor={C.muted}
              style={styles.search}
              autoCorrect={false}
              autoCapitalize="words"
              clearButtonMode="while-editing"
              returnKeyType="done"
            />
            <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={{ paddingBottom: 24 }}>
              {filter.trim() !== "" && (
                <Pressable
                  style={styles.manual}
                  onPress={() => pick({ name: filter.trim(), street: null, lat: null, lng: null, osmId: null, walk: 5, metres: null })}
                >
                  <Text style={styles.manualText}>＋ Use “{filter.trim()}”</Text>
                </Pressable>
              )}
              {error ? (
                <View style={styles.centre}>
                  <Text style={styles.error}>{error}</Text>
                  <Text style={[styles.muted, { textAlign: "center" }]}>You can still type the pub's name above and add it yourself.</Text>
                  <Pressable onPress={load} style={styles.retry}>
                    <Text style={styles.retryText}>Try again</Text>
                  </Pressable>
                </View>
              ) : !pubs ? (
                <View style={styles.centre}>
                  <ActivityIndicator color={C.red} />
                  <Text style={styles.muted}>Finding pubs {byTown ? "in" : "near"} {stationName}…</Text>
                </View>
              ) : (
                shown.map((p) => (
                  <Pressable
                    key={p.osmId}
                    onPress={() => pick(p)}
                    style={({ pressed }) => [styles.row, isCurrent(p.name) && styles.rowCurrent, pressed && { opacity: 0.6 }]}
                  >
                    <View style={{ flex: 1 }}>
                      <Text style={styles.rowName}>🍺 {p.name}</Text>
                      <Text style={styles.rowSub}>
                        {p.street ? `${p.street} · ` : ""}
                        {p.nearName ? `${p.metres} m from ${p.nearName}` : `${p.metres} m`}
                      </Text>
                      {isCurrent(p.name) && <Text style={styles.tag}>🍺 Current choice</Text>}
                    </View>
                    <Text style={styles.walk}>🚶 ~{mins(p.walk)}</Text>
                  </Pressable>
                ))
              )}
              {pubs && !error && shown.length === 0 && filter.trim() === "" && (
                <Text style={[styles.muted, { textAlign: "center", padding: 16 }]}>No pubs found near the station on the map.</Text>
              )}
              <Text style={styles.credit}>Pub data © OpenStreetMap contributors</Text>
            </ScrollView>
          </View>
        )}
      </KeyboardAvoidingView>
    </Sheet>
  );
}

function Stepper(props: { label: string; value: number; onChange: (n: number) => void; disabled?: boolean }) {
  const { label, value, onChange, disabled } = props;
  if (disabled) return null;
  return (
    <View style={styles.stepRow}>
      <Text style={styles.stepLabel}>🚶 {label}</Text>
      <View style={styles.stepper}>
        <Pressable style={styles.stepBtn} onPress={() => onChange(Math.max(1, value - 1))} hitSlop={6}>
          <Text style={styles.stepBtnText}>−</Text>
        </Pressable>
        <Text style={styles.stepValue}>{mins(value)}</Text>
        <Pressable style={styles.stepBtn} onPress={() => onChange(Math.min(60, value + 1))} hitSlop={6}>
          <Text style={styles.stepBtnText}>+</Text>
        </Pressable>
      </View>
    </View>
  );
}

const tabular = { fontVariant: ["tabular-nums" as const] };

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: C.bg },
  head: { flexDirection: "row", alignItems: "flex-start", paddingHorizontal: 18, paddingTop: 18, paddingBottom: 10 },
  title: { fontSize: 20, fontWeight: "800", color: C.red },
  sub: { color: C.ink, marginTop: 2 },
  close: { fontSize: 20, color: C.muted, padding: 4 },
  map: { height: 280, marginHorizontal: 12, borderRadius: 16, overflow: "hidden" },
  currentPin: { backgroundColor: C.green, borderRadius: 18, width: 36, height: 36, alignItems: "center", justifyContent: "center", borderWidth: 3, borderColor: "#fff" },
  currentPinPicked: { borderColor: C.gold },
  stationPin: { backgroundColor: "#fff", borderRadius: 14, padding: 3, borderWidth: 2, borderColor: "#111111" },
  panel: { flex: 1, paddingHorizontal: 18, paddingTop: 12 },
  search: {
    backgroundColor: "#fff",
    borderWidth: 1.5,
    borderColor: C.line,
    borderRadius: 12,
    paddingHorizontal: 14,
    height: 46,
    fontSize: 16,
    fontWeight: "500",
    color: C.ink,
    marginBottom: 10,
  },
  centre: { alignItems: "center", justifyContent: "center", padding: 24, gap: 10 },
  muted: { color: C.muted },
  error: { color: C.bad, textAlign: "center", fontWeight: "600" },
  retry: { backgroundColor: C.red, borderRadius: 8, paddingHorizontal: 14, paddingVertical: 8 },
  retryText: { color: "#fff", fontWeight: "700" },
  row: { flexDirection: "row", alignItems: "center", gap: 10, backgroundColor: C.card, borderRadius: 12, padding: 12, marginBottom: 8, borderWidth: 2, borderColor: "transparent" },
  rowCurrent: { borderColor: C.green },
  rowName: { color: C.ink, fontWeight: "700", fontSize: 16 },
  rowSub: { color: C.muted, fontSize: 12, marginTop: 2, ...tabular },
  tag: { color: C.green, fontSize: 11, fontWeight: "800", marginTop: 3 },
  walk: { color: C.green, fontWeight: "800", ...tabular },
  manual: { padding: 12, marginBottom: 8, alignItems: "center", borderRadius: 12, borderWidth: 1.5, borderColor: C.red, borderStyle: "dashed" },
  manualText: { color: C.red, fontWeight: "700" },
  credit: { color: C.muted, fontSize: 10, textAlign: "center", marginTop: 6 },
  pickedName: { fontSize: 20, fontWeight: "800", color: C.ink },
  help: { color: C.muted, fontSize: 12, marginTop: 8, marginBottom: 8 },
  stepRow: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", backgroundColor: C.card, borderRadius: 12, padding: 12, marginBottom: 8 },
  stepLabel: { color: C.ink, fontWeight: "600", flex: 1 },
  stepper: { flexDirection: "row", alignItems: "center", gap: 10 },
  stepBtn: { width: 34, height: 34, borderRadius: 17, backgroundColor: C.red, alignItems: "center", justifyContent: "center" },
  stepBtnText: { color: "#fff", fontSize: 20, fontWeight: "800", marginTop: -2 },
  stepValue: { minWidth: 64, textAlign: "center", fontWeight: "800", color: C.ink, ...tabular },
  actions: { flexDirection: "row", gap: 10, marginTop: 8 },
  btn: { flex: 1, borderRadius: 12, paddingVertical: 14, alignItems: "center" },
  btnGhost: { backgroundColor: C.card },
  btnGhostText: { color: C.ink, fontWeight: "700" },
  btnMain: { backgroundColor: C.red },
  btnMainText: { color: "#fff", fontWeight: "800" },
  nearRow: { gap: 6, marginBottom: 6 },
  nearChips: { flexDirection: "row", flexWrap: "wrap", gap: 8 },
  nearChip: { paddingHorizontal: 12, paddingVertical: 8, borderRadius: 999, borderWidth: 1.5, borderColor: C.line, backgroundColor: C.card },
  nearChipOn: { backgroundColor: C.red, borderColor: C.red },
  nearChipText: { color: C.ink, fontWeight: "700" },
  nearChipTextOn: { color: C.cream },
});
