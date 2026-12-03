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
import { C, MONO } from "../theme";
import { TourEditor } from "../builder/TourEditor";
import { Button, Header, ui } from "../builder/ui";
import { findStation } from "../builder/regionStations";
import { tourLegs } from "../builder/legs";
import type { Draft } from "../builder/builderApi";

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
      <View style={styles.board}>
        <Text style={styles.boardLine}>● CALLING AT: PUBS ●</Text>
        <Text style={styles.brand}>CHUGALONG</Text>
        <Text style={styles.tag}>Plan a pub crawl by train in minutes. We work out the trains, the walks and your time in each pub.</Text>
        <View style={styles.rows}>
          {[
            ["1", "Pick your pubs", "Choose where you're starting, then the pubs you want to visit."],
            ["2", "We sort the trains", "Real timetables, walking times and how long you get in each pub."],
            ["3", "Get your code", "Everyone joins in the app on the day, with live trains and alerts."],
          ].map(([n, t, d]) => (
            <View key={n} style={styles.row}>
              <Text style={styles.rowNum}>{n}</Text>
              <View style={{ flex: 1 }}>
                <Text style={styles.rowTitle}>{t}</Text>
                <Text style={styles.rowText}>{d}</Text>
              </View>
            </View>
          ))}
        </View>
        <Pressable onPress={() => setPage("build")} style={({ pressed }) => [styles.cta, pressed && { opacity: 0.8 }]}>
          <Text style={styles.ctaText}>{hasDraft ? "Carry on with your tour  →" : "Start planning, it's free  →"}</Text>
        </Pressable>
        <Text style={styles.small}>Only pay {PRICE} when you're happy with your tour.</Text>
      </View>
      <LegalLinks light />
    </ScrollView>
  );
}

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
  const day = new Date(`${draft.date}T12:00:00`).toLocaleDateString("en-GB", { weekday: "long", day: "numeric", month: "long" });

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
        <View style={styles.summary}>
          <Text style={styles.sumKicker}>YOUR TOUR</Text>
          <Text style={styles.sumTitle}>{draft.name || "Your pub crawl"}</Text>
          <Text style={styles.sumText}>{day}</Text>
          <Text style={styles.sumText}>
            {draft.stops.length} {draft.stops.length === 1 ? "pub" : "pubs"} · {trains.length}{" "}
            {trains.length === 1 ? "train" : "trains"}
            {start ? ` · from ${start.name}` : ""}
          </Text>
          {chosen < trains.length && (
            <Text style={styles.sumWarn}>
              {trains.length - chosen} {trains.length - chosen === 1 ? "train is" : "trains are"} still our suggestion. You can change them any time.
            </Text>
          )}
        </View>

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
  home: { flex: 1, backgroundColor: C.red },
  homeBody: { flexGrow: 1, justifyContent: "center", padding: 24, gap: 18 },
  board: { gap: 14 },
  boardLine: { color: C.yellow, fontFamily: MONO, fontWeight: "700", letterSpacing: 2, textAlign: "center", opacity: 0.85 },
  brand: { color: C.yellow, fontFamily: MONO, fontWeight: "800", fontSize: 40, letterSpacing: 4, textAlign: "center" },
  tag: { color: C.headerSoft, fontSize: 17, lineHeight: 24, textAlign: "center" },
  rows: { borderTopWidth: 1, borderColor: "#2E2E2E", marginTop: 6 },
  row: { flexDirection: "row", gap: 14, paddingVertical: 14, borderBottomWidth: 1, borderColor: "#2E2E2E" },
  rowNum: { color: C.yellow, fontFamily: MONO, fontSize: 22, fontWeight: "800", width: 22 },
  rowTitle: { color: "#fff", fontSize: 16, fontWeight: "800" },
  rowText: { color: C.headerSoft, fontSize: 14, marginTop: 2, lineHeight: 20 },
  cta: { backgroundColor: C.yellow, borderRadius: 14, paddingVertical: 16, alignItems: "center", marginTop: 6 },
  ctaText: { color: C.red, fontSize: 17, fontWeight: "900" },
  small: { color: C.headerSoft, fontSize: 13, textAlign: "center" },
  summary: { backgroundColor: C.red, borderRadius: 16, padding: 18, gap: 4, marginBottom: 6 },
  sumKicker: { color: C.yellow, fontFamily: MONO, fontSize: 12, fontWeight: "700", letterSpacing: 2 },
  sumTitle: { color: "#fff", fontSize: 22, fontWeight: "800" },
  sumText: { color: C.headerSoft, fontSize: 14 },
  sumWarn: { color: C.yellow, fontSize: 13, marginTop: 6 },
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
