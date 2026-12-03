/**
 * The Chugalong website: build a tour for free, then give an email and pay
 * to get the tour code for the app. Same builder screens as the app.
 *
 * Preview stage: the tour is kept in this browser; saving by email and the
 * payment page aren't switched on yet.
 */
import AsyncStorage from "@react-native-async-storage/async-storage";
import { useEffect, useState } from "react";
import { Pressable, ScrollView, StyleSheet, Text, TextInput, View } from "react-native";
import { LegalLinks } from "../Legal";
import { C, SIGN } from "../theme";
import { Board, Dot } from "../Board";
import { TourEditor } from "../builder/TourEditor";
import { Button, Header, ui } from "../builder/ui";
import { findStation } from "../builder/regionStations";
import { tourLegs } from "../builder/legs";
import type { Draft } from "../builder/builderApi";
import { TRAIN_WINDOW_DAYS, trainsOpenOn } from "../builder/planner";

const todayInLondon = () => new Date().toLocaleDateString("en-CA", { timeZone: "Europe/London" });
const prettyDay = (iso: string) =>
  new Date(`${iso}T12:00:00`).toLocaleDateString("en-GB", { weekday: "long", day: "numeric", month: "long" });

const DRAFT_KEY = "chugalong.web.draft";
const PRICE = "£5";

type Page = "home" | "build" | "checkout";

export function WebBuilder() {
  const [page, setPage] = useState<Page>("home");
  const [draft, setDraft] = useState<Draft | null>(null);
  const [hasDraft, setHasDraft] = useState(false);

  useEffect(() => {
    AsyncStorage.getItem(DRAFT_KEY)
      .then((j) => setHasDraft(!!j && (JSON.parse(j) as Draft).stops?.length > 0))
      .catch(() => {});
  }, [page]);

  if (page === "build") {
    return (
      <TourEditor
        id={null}
        onBack={() => setPage("home")}
        onOpenTour={() => {}}
        web={{
          storageKey: DRAFT_KEY,
          onCheckout: (d) => {
            setDraft(d);
            setPage("checkout");
          },
        }}
      />
    );
  }
  if (page === "checkout" && draft) {
    return <Checkout draft={draft} onBack={() => setPage("build")} />;
  }

  return (
    <ScrollView style={styles.home} contentContainerStyle={styles.homeBody}>
      <Board>
        <Text style={styles.brand}>Chugalong</Text>
        <Text style={styles.brandSub}>Pub crawls by train</Text>
      </Board>

      <View style={styles.dayCard}>
        <Text style={styles.dayTitle}>A day out, sorted</Text>
        <Text style={styles.dayNote}>An example tour</Text>
        {EXAMPLE.map((r, i) =>
          r.kind === "pub" ? (
            <View key={i} style={styles.pubRow}>
              <Text style={styles.pubName}>{r.name}</Text>
              <Text style={styles.pubTime}>{r.time}</Text>
            </View>
          ) : (
            <Text key={i} style={styles.trainRow}>
              🚆 {r.time} to {r.name} · {r.mins}
            </Text>
          )
        )}
      </View>

      <View style={{ gap: 12 }}>
        {[
          ["Pick your pubs", "Choose where you're starting, then the pubs you fancy."],
          ["We sort the trains", "Real timetables, walking times and how long you get in each pub."],
          ["Share your code", "Everyone follows it live in the app, with delays and a ten-minute warning."],
        ].map(([t, d], i) => (
          <View key={t} style={styles.step}>
            <Text style={styles.stepNum}>{i + 1}</Text>
            <View style={{ flex: 1 }}>
              <Text style={styles.stepTitle}>{t}</Text>
              <Text style={styles.stepText}>{d}</Text>
            </View>
          </View>
        ))}
      </View>

      <Pressable onPress={() => setPage("build")} style={({ pressed }) => [styles.cta, pressed && { opacity: 0.85 }]}>
        <Text style={styles.ctaText}>{hasDraft ? "Carry on with your tour  →" : "Start planning, it's free  →"}</Text>
      </Pressable>
      <Text style={styles.small}>Only pay {PRICE} when you're happy with your tour.</Text>
      <LegalLinks />
    </ScrollView>
  );
}

const EXAMPLE: { kind: "pub" | "train"; name: string; time: string; mins?: string }[] = [
  { kind: "pub", name: "The Railway Tavern", time: "11:20" },
  { kind: "train", name: "Canterbury West", time: "12:28", mins: "18 mins" },
  { kind: "pub", name: "The Kings Arms", time: "12:55" },
  { kind: "train", name: "Whitstable", time: "14:02", mins: "9 mins" },
  { kind: "pub", name: "The Red Lion", time: "14:20" },
];

function Checkout({ draft, onBack }: { draft: Draft; onBack: () => void }) {
  const [email, setEmail] = useState("");
  const [noMarketing, setNoMarketing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const start = draft.startCrs ? findStation(draft.startCrs) : undefined;
  const finish = draft.endCrs ? findStation(draft.endCrs) : undefined;
  const legs = tourLegs(
    start ? { crs: start.crs, stationName: start.name } : null,
    draft.stops,
    finish ? { crs: finish.crs, stationName: finish.name } : null
  );
  const trains = legs.filter((l) => l.kind === "train");
  const chosen = trains.filter((l) => draft.trains[l.key]).length;
  const day = !draft.date
    ? "Date not chosen yet"
    : new Date(`${draft.date}T12:00:00`).toLocaleDateString("en-GB", { weekday: "long", day: "numeric", month: "long" });

  const pay = () => {
    setNotice(null);
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim())) {
      setError("Enter your email so we can save your tour.");
      return;
    }
    setError(null);
    setNotice("Payments aren't switched on yet. This is a preview of the checkout, and your tour is still kept in this browser.");
  };

  return (
    <View style={ui.screen}>
      <Header title="Save your tour" sub="Nearly there" onBack={onBack} />
      <ScrollView contentContainerStyle={ui.body} keyboardShouldPersistTaps="handled">
        <Board>
          {!!draft.name && <Dot dim style={styles.sumKicker}>YOUR PUB CRAWL</Dot>}
          <Text style={styles.sumTitle}>{draft.name || "Your pub crawl"}</Text>
          <Text style={styles.sumText}>
            {day}
            {start ? ` · from ${start.name}` : ""}
          </Text>
          <View style={styles.boardRule} />
          <Dot style={styles.callingHead}>Calling at:</Dot>
          {draft.stops.map((st) => (
            <View key={st.key} style={styles.callRow}>
              <Dot style={styles.callPub}>{st.pubName}</Dot>
              <Dot dim style={styles.callStation}>{st.stationName}</Dot>
            </View>
          ))}
          {(finish ?? start) && <Dot dim style={styles.callStation}>then {finish ? "on" : "back"} to {(finish ?? start)!.name}</Dot>}
        </Board>
        {!!draft.date && trainsOpenOn(draft.date) > todayInLondon() && (
          <Text style={styles.notice}>
            🗓 The trains for {day} open on {prettyDay(trainsOpenOn(draft.date))}, {TRAIN_WINDOW_DAYS / 7} weeks before. You'll get your
            code now and can plan the pubs; we'll suggest the best trains once they're available.
          </Text>
        )}
        <Text style={styles.disclaimer}>
          {trains.length} {trains.length === 1 ? "train" : "trains"}
          {chosen < trains.length ? ` (${trains.length - chosen} still our suggestion)` : ""}
          . Trains come from the published timetable and can change, so you can swap them right up to the day. Live times, delays and
          platforms show in the app from two hours before each train. Chugalong doesn't sell train tickets: check you have the right ones
          before you travel.
        </Text>

        <Text style={styles.label}>Your email</Text>
        <TextInput
          value={email}
          onChangeText={setEmail}
          placeholder="you@example.com"
          placeholderTextColor="#A3B1BD"
          autoCapitalize="none"
          autoComplete="email"
          keyboardType="email-address"
          style={ui.input}
        />
        <Text style={styles.help}>We'll save your tour to this email. You'll use it to sign in to the app.</Text>

        <Pressable onPress={() => setNoMarketing((v) => !v)} style={styles.tickRow} accessibilityRole="checkbox" accessibilityState={{ checked: noMarketing }}>
          <View style={[styles.tick, noMarketing && styles.tickOn]}>{noMarketing && <Text style={styles.tickMark}>✓</Text>}</View>
          <Text style={styles.tickText}>Don't email me reminders about this tour, or news and offers from Chugalong.</Text>
        </Pressable>

        <View style={styles.price}>
          <Text style={styles.priceNum}>{PRICE}</Text>
          <Text style={styles.priceText}>One tour, for everyone in your group. Edit it right up to the day.</Text>
        </View>

        {error && <Text style={ui.error}>{error}</Text>}
        <Button label={`Continue to payment · ${PRICE}`} onPress={pay} />
        {notice && <Text style={styles.notice}>{notice}</Text>}
        <LegalLinks />
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  home: { flex: 1, backgroundColor: C.bg },
  homeBody: { flexGrow: 1, paddingHorizontal: 28, paddingTop: 56, paddingBottom: 32, gap: 22, width: "100%", maxWidth: 580, alignSelf: "center" },
  brand: { fontFamily: SIGN, color: C.cream, fontSize: 50, textAlign: "center", lineHeight: 58, marginTop: 6 },
  brandSub: { color: C.headerSoft, fontSize: 16, textAlign: "center", marginTop: -4 },
  dayCard: { backgroundColor: C.card, borderRadius: 16, padding: 16, gap: 8, borderWidth: 1, borderColor: C.line },
  dayTitle: { fontFamily: SIGN, color: C.red, fontSize: 24 },
  dayNote: { color: C.muted, fontSize: 12, marginTop: -6, marginBottom: 4 },
  pubRow: { flexDirection: "row", justifyContent: "space-between", alignItems: "baseline", borderBottomWidth: 1, borderStyle: "dashed", borderColor: C.line, paddingBottom: 6 },
  pubName: { fontFamily: SIGN, color: C.ink, fontSize: 19 },
  pubTime: { color: "#8A6D12", fontWeight: "800", fontVariant: ["tabular-nums"] },
  trainRow: { color: C.muted, fontSize: 13, paddingLeft: 4 },
  step: { flexDirection: "row", gap: 14, alignItems: "flex-start" },
  stepNum: { fontFamily: SIGN, color: C.yellow, fontSize: 28, width: 22, lineHeight: 30 },
  stepTitle: { color: C.ink, fontSize: 16, fontWeight: "800" },
  stepText: { color: C.muted, fontSize: 14, lineHeight: 20, marginTop: 2 },
  cta: { backgroundColor: C.red, borderRadius: 14, paddingVertical: 16, alignItems: "center" },
  ctaText: { color: C.cream, fontSize: 17, fontWeight: "900" },
  small: { color: C.muted, fontSize: 13, textAlign: "center", marginTop: -8 },
  boardRule: { height: 1, backgroundColor: "rgba(201,162,39,0.35)", marginVertical: 4 },
  sumKicker: { fontSize: 12, letterSpacing: 2, fontWeight: "800", color: C.yellow },
  sumTitle: { fontFamily: SIGN, color: C.cream, fontSize: 28 },
  sumText: { color: C.headerSoft, fontSize: 14 },
  callingHead: { fontSize: 20, color: C.yellow },
  callRow: { paddingLeft: 12, borderLeftWidth: 2, borderLeftColor: C.yellow, marginLeft: 2, paddingVertical: 2 },
  callPub: { fontSize: 20 },
  callStation: { fontSize: 13 },
  disclaimer: { color: C.muted, fontSize: 13, lineHeight: 19 },
  label: { color: C.ink, fontSize: 15, fontWeight: "800" },
  help: { color: C.muted, fontSize: 13 },
  tickRow: { flexDirection: "row", gap: 12, alignItems: "flex-start", marginTop: 4 },
  tick: { width: 24, height: 24, borderRadius: 6, borderWidth: 2, borderColor: C.ink, alignItems: "center", justifyContent: "center" },
  tickOn: { backgroundColor: C.ink },
  tickMark: { color: "#fff", fontWeight: "900" },
  tickText: { flex: 1, color: C.ink, fontSize: 14, lineHeight: 20 },
  price: { flexDirection: "row", alignItems: "center", gap: 14, backgroundColor: C.goldSoft, borderRadius: 14, padding: 16, marginVertical: 4 },
  priceNum: { fontSize: 30, fontWeight: "900", color: C.ink },
  priceText: { flex: 1, color: C.ink, fontSize: 14, lineHeight: 20 },
  notice: { color: C.ink, backgroundColor: C.goldSoft, borderRadius: 12, padding: 12, marginTop: 12, lineHeight: 20 },
});
