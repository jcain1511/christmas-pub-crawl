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
import { C } from "../theme";
import { Board, CallingAt, Dot } from "../Board";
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
      <View style={{ gap: 4 }}>
        <Dot style={styles.brand}>CHUGALONG</Dot>
        <Text style={styles.brandSub}>Pub crawls by train</Text>
      </View>

      <Board>
        <View style={styles.boardRow}>
          <Dot dim style={[styles.cell, styles.colTime]}>Time</Dot>
          <Dot dim style={[styles.cell, styles.colDest]}>Destination</Dot>
          <Dot dim style={[styles.cell, styles.colExp]}>Exp</Dot>
        </View>
        {[
          ["11:00", "Pick your pubs"],
          ["11:42", "Sort the trains"],
          ["12:15", "Get your code"],
        ].map(([t, d]) => (
          <View key={t} style={styles.boardRow}>
            <Dot style={[styles.cell, styles.colTime]}>{t}</Dot>
            <Dot style={[styles.cell, styles.colDest]} numberOfLines={1}>{d}</Dot>
            <Dot style={[styles.cell, styles.colExp]}>On time</Dot>
          </View>
        ))}
        <View style={styles.boardRule} />
        <CallingAt stops={["The Railway Tavern", "The Kings Arms", "The Crown", "The Red Lion"]} />
      </Board>

      <Text style={styles.tag}>
        Choose your pubs and we work out the trains, the walks and your time in each one. On the day, everyone follows it live in the
        app, with delays and a ten-minute warning before you need to leave.
      </Text>

      <Pressable onPress={() => setPage("build")} style={({ pressed }) => [styles.cta, pressed && { opacity: 0.85 }]}>
        <Text style={styles.ctaText}>{hasDraft ? "Carry on with your tour  →" : "Start planning, it's free  →"}</Text>
      </Pressable>
      <Text style={styles.small}>Only pay {PRICE} when you're happy with your tour.</Text>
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
        <Board>
          {!!draft.name && <Dot dim style={styles.sumKicker}>Your pub crawl</Dot>}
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
  home: { flex: 1, backgroundColor: C.red },
  homeBody: { flexGrow: 1, justifyContent: "center", padding: 22, gap: 20 },
  brand: { fontSize: 46, letterSpacing: 2, textAlign: "center" },
  brandSub: { color: C.headerSoft, fontSize: 16, textAlign: "center" },
  boardRow: { flexDirection: "row", alignItems: "baseline", gap: 10 },
  cell: { fontSize: 15, letterSpacing: 0 },
  colTime: { width: 50 },
  colDest: { flex: 1 },
  colExp: { width: 72, textAlign: "right" },
  boardRule: { height: 1, backgroundColor: "#2A2720", marginVertical: 4 },
  tag: { color: C.headerSoft, fontSize: 16, lineHeight: 24, textAlign: "center" },
  cta: { backgroundColor: C.yellow, borderRadius: 14, paddingVertical: 16, alignItems: "center" },
  ctaText: { color: C.red, fontSize: 17, fontWeight: "900" },
  small: { color: C.headerSoft, fontSize: 13, textAlign: "center", marginTop: -8 },
  sumKicker: { fontSize: 14 },
  sumTitle: { color: "#fff", fontSize: 22, fontWeight: "800" },
  sumText: { color: C.headerSoft, fontSize: 14 },
  callingHead: { fontSize: 18 },
  callRow: { paddingLeft: 10, borderLeftWidth: 2, borderLeftColor: "#3A352A", marginLeft: 2, paddingVertical: 2 },
  callPub: { fontSize: 17 },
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
