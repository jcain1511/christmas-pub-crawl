import { useCallback, useEffect, useState } from "react";
import {
  ActivityIndicator,
  Alert,
  KeyboardAvoidingView,
  Platform,
  Pressable,
  RefreshControl,
  ScrollView,
  Share,
  StyleSheet,
  Text,
  TextInput,
  View,
} from "react-native";
import { StatusBar } from "expo-status-bar";
import { joinWithCode, type Joined } from "../api";
import { C } from "../theme";
import {
  getAccount,
  myTours,
  sendSignInCode,
  signOutAccount,
  verifySignInCode,
  type Account,
  type TourSummary,
} from "./builderApi";
import { TourEditor } from "./TourEditor";
import { Button, Header, ui } from "./ui";

/**
 * The tour builder (behind the hidden code for now). This is the planned new
 * front door: enter a code to join a tour for the day (no account needed), or
 * sign in to build tours and see "My tours".
 */
type Screen = { name: "landing" } | { name: "signin" } | { name: "tours" } | { name: "edit"; id: string | null };

export function BuilderApp({ onExit, onJoined }: { onExit: () => void; onJoined: (j: Joined) => void }) {
  const [account, setAccount] = useState<Account | null | undefined>(undefined);
  const [screen, setScreen] = useState<Screen>({ name: "landing" });

  useEffect(() => {
    getAccount().then(setAccount);
  }, []);

  if (account === undefined) {
    return (
      <View style={[ui.screen, styles.centre]}>
        <ActivityIndicator color={C.red} />
      </View>
    );
  }

  if (screen.name === "signin") {
    return (
      <SignIn
        onBack={() => setScreen({ name: "landing" })}
        onSignedIn={(a) => {
          setAccount(a);
          setScreen({ name: "tours" });
        }}
      />
    );
  }

  if (screen.name === "tours" && account) {
    return (
      <MyTours
        account={account}
        onBack={() => setScreen({ name: "landing" })}
        onOpen={(id) => setScreen({ name: "edit", id })}
        onSignOut={async () => {
          await signOutAccount();
          setAccount(null);
          setScreen({ name: "landing" });
        }}
      />
    );
  }

  if (screen.name === "edit" && account) {
    return <TourEditor id={screen.id} onBack={() => setScreen({ name: "tours" })} />;
  }

  return (
    <Landing
      account={account}
      onExit={onExit}
      onJoined={onJoined}
      onSignIn={() => setScreen(account ? { name: "tours" } : { name: "signin" })}
    />
  );
}

/* ------------------------------------------------------------------ */

function Landing(props: { account: Account | null; onExit: () => void; onJoined: (j: Joined) => void; onSignIn: () => void }) {
  const [code, setCode] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const join = async () => {
    setBusy(true);
    setError(null);
    try {
      props.onJoined(await joinWithCode(code));
    } catch (e) {
      setError(e instanceof Error ? e.message : "Something went wrong. Try again.");
    } finally {
      setBusy(false);
    }
  };

  return (
    <KeyboardAvoidingView style={styles.landing} behavior={Platform.OS === "ios" ? "padding" : undefined}>
      <StatusBar style="light" />
      <Pressable onPress={props.onExit} style={styles.exit} hitSlop={12}>
        <Text style={styles.exitText}>‹ Back</Text>
      </Pressable>
      <View style={styles.inner}>
        <Text style={styles.logo}>🍺🚆</Text>
        <Text style={styles.big}>Pub Crawl</Text>
        <Text style={styles.tag}>Builder preview</Text>

        <View style={styles.card}>
          <Text style={styles.cardTitle}>Going on a tour?</Text>
          <TextInput
            value={code}
            onChangeText={(t) => {
              setCode(t);
              setError(null);
            }}
            placeholder="Enter your tour code"
            placeholderTextColor="#B9AEA3"
            autoCapitalize="characters"
            autoCorrect={false}
            returnKeyType="go"
            onSubmitEditing={join}
            style={styles.code}
          />
          {error ? <Text style={[ui.error, { marginTop: 6 }]}>{error}</Text> : null}
          <Button label="Join the tour" onPress={join} busy={busy} disabled={!code.trim()} kind="green" style={{ marginTop: 10 }} />
          <Text style={[ui.hint, { textAlign: "center", marginTop: 8 }]}>No account needed.</Text>
        </View>

        <View style={[styles.card, { marginTop: 14 }]}>
          <Text style={styles.cardTitle}>Organising one?</Text>
          <Text style={ui.hint}>Sign in to build a tour, and see all your tours in one place.</Text>
          <Button
            label={props.account ? `My tours (${props.account.email})` : "Sign in"}
            onPress={props.onSignIn}
            style={{ marginTop: 10 }}
          />
        </View>
      </View>
    </KeyboardAvoidingView>
  );
}

/* ------------------------------------------------------------------ */

function SignIn({ onBack, onSignedIn }: { onBack: () => void; onSignedIn: (a: Account) => void }) {
  const [email, setEmail] = useState("");
  const [sentTo, setSentTo] = useState<string | null>(null);
  const [code, setCode] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const run = async (f: () => Promise<void>) => {
    setBusy(true);
    setError(null);
    try {
      await f();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Something went wrong. Try again.");
    } finally {
      setBusy(false);
    }
  };

  return (
    <KeyboardAvoidingView style={ui.screen} behavior={Platform.OS === "ios" ? "padding" : undefined}>
      <StatusBar style="light" />
      <Header title="Sign in" sub="We'll email you a 6-digit code" onBack={sentTo ? () => setSentTo(null) : onBack} />
      <ScrollView contentContainerStyle={ui.body} keyboardShouldPersistTaps="handled">
        {!sentTo ? (
          <>
            <Text style={ui.hint}>New here? The same step creates your account.</Text>
            <TextInput
              value={email}
              onChangeText={setEmail}
              placeholder="you@example.com"
              placeholderTextColor={C.muted}
              keyboardType="email-address"
              autoCapitalize="none"
              autoCorrect={false}
              autoComplete="email"
              textContentType="emailAddress"
              returnKeyType="send"
              onSubmitEditing={() => run(async () => (await sendSignInCode(email), setSentTo(email.trim())))}
              style={ui.input}
            />
            {error ? <Text style={ui.error}>{error}</Text> : null}
            <Button
              label="Email me a code"
              busy={busy}
              disabled={!email.trim()}
              onPress={() => run(async () => (await sendSignInCode(email), setSentTo(email.trim())))}
            />
          </>
        ) : (
          <>
            <Text style={ui.hint}>We've sent a code to {sentTo}. It can take a minute; check your junk folder too.</Text>
            <TextInput
              value={code}
              onChangeText={setCode}
              placeholder="123456"
              placeholderTextColor={C.muted}
              keyboardType="number-pad"
              autoComplete="one-time-code"
              textContentType="oneTimeCode"
              maxLength={8}
              style={[ui.input, styles.otp]}
            />
            {error ? <Text style={ui.error}>{error}</Text> : null}
            <Button
              label="Sign in"
              busy={busy}
              disabled={code.trim().length < 6}
              onPress={() => run(async () => onSignedIn(await verifySignInCode(sentTo, code)))}
            />
            <Button label="Send a new code" kind="ghost" disabled={busy} onPress={() => run(() => sendSignInCode(sentTo))} />
          </>
        )}
      </ScrollView>
    </KeyboardAvoidingView>
  );
}

/* ------------------------------------------------------------------ */

const today = () => new Date().toLocaleDateString("en-CA", { timeZone: "Europe/London" });

function prettyDate(iso: string) {
  return new Date(`${iso}T12:00:00`).toLocaleDateString("en-GB", { weekday: "short", day: "numeric", month: "short", year: "numeric" });
}

function MyTours(props: { account: Account; onBack: () => void; onOpen: (id: string | null) => void; onSignOut: () => void }) {
  const [tours, setTours] = useState<TourSummary[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [refreshing, setRefreshing] = useState(false);

  const load = useCallback(async () => {
    setError(null);
    try {
      setTours(await myTours());
    } catch (e) {
      setError(e instanceof Error ? e.message : "Couldn't load your tours.");
    }
  }, []);
  useEffect(() => {
    load();
  }, [load]);

  const upcoming = (tours ?? []).filter((t) => t.crawl_date >= today()).reverse();
  const past = (tours ?? []).filter((t) => t.crawl_date < today());

  const share = (t: TourSummary) =>
    Share.share({ message: `Join "${t.name}" on ${prettyDate(t.crawl_date)} 🍺🚆\nTour code: ${t.share_code}` });

  return (
    <View style={ui.screen}>
      <StatusBar style="light" />
      <Header
        title="My tours"
        sub={props.account.email}
        onBack={props.onBack}
        right={
          <Pressable
            onPress={() => Alert.alert("Sign out?", undefined, [{ text: "Cancel", style: "cancel" }, { text: "Sign out", onPress: props.onSignOut }])}
            hitSlop={10}
          >
            <Text style={styles.signOut}>Sign out</Text>
          </Pressable>
        }
      />
      <ScrollView
        contentContainerStyle={ui.body}
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={async () => (setRefreshing(true), await load(), setRefreshing(false))} />}
      >
        <Button label="＋  Build a new tour" onPress={() => props.onOpen(null)} kind="green" />
        {error ? <Text style={ui.error}>{error}</Text> : null}
        {!tours && !error ? <ActivityIndicator color={C.red} style={{ marginTop: 20 }} /> : null}

        {upcoming.length > 0 && <Text style={ui.sectionTitle}>Coming up</Text>}
        {upcoming.map((t) => (
          <Pressable key={t.id} onPress={() => props.onOpen(t.id)} style={({ pressed }) => [ui.card, pressed && { opacity: 0.7 }]}>
            <Text style={styles.tourName}>{t.name}</Text>
            <Text style={ui.muted}>
              {prettyDate(t.crawl_date)} · {t.stops} {t.stops === 1 ? "pub" : "pubs"}
            </Text>
            <View style={styles.codes}>
              <Text style={styles.codeChip}>Group code {t.share_code}</Text>
              <Pressable onPress={() => share(t)} hitSlop={8}>
                <Text style={styles.shareLink}>Share</Text>
              </Pressable>
            </View>
            <Text style={styles.editHint}>Tap to edit ›</Text>
          </Pressable>
        ))}

        {past.length > 0 && <Text style={[ui.sectionTitle, { marginTop: 8 }]}>Past tours</Text>}
        {past.map((t) => (
          <Pressable key={t.id} onPress={() => props.onOpen(t.id)} style={({ pressed }) => [ui.card, styles.pastCard, pressed && { opacity: 0.7 }]}>
            <Text style={styles.tourName}>🍻 {t.name}</Text>
            <Text style={ui.muted}>
              {prettyDate(t.crawl_date)} · {t.stops} {t.stops === 1 ? "pub" : "pubs"}
            </Text>
          </Pressable>
        ))}

        {tours && tours.length === 0 ? (
          <Text style={[ui.hint, { textAlign: "center", marginTop: 20 }]}>No tours yet. Build your first one above! 🍺</Text>
        ) : null}
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  centre: { alignItems: "center", justifyContent: "center" },
  landing: { flex: 1, backgroundColor: C.red },
  exit: { position: "absolute", top: Platform.OS === "ios" ? 58 : 30, left: 18, zIndex: 2 },
  exitText: { color: "#F6D7D7", fontSize: 16, fontWeight: "600" },
  inner: { flex: 1, justifyContent: "center", padding: 24 },
  logo: { fontSize: 44, textAlign: "center" },
  big: { color: "#fff", fontSize: 32, fontWeight: "800", textAlign: "center", marginTop: 6 },
  tag: { color: "#F6D7D7", textAlign: "center", marginTop: 2, marginBottom: 24 },
  card: { backgroundColor: C.bg, borderRadius: 18, padding: 18 },
  cardTitle: { fontSize: 18, fontWeight: "800", color: C.ink, marginBottom: 8 },
  code: {
    backgroundColor: "#fff",
    borderWidth: 2,
    borderColor: C.line,
    borderRadius: 12,
    paddingHorizontal: 14,
    paddingVertical: 12,
    fontSize: 20,
    fontWeight: "700",
    letterSpacing: 2,
    textAlign: "center",
    color: C.ink,
  },
  otp: { fontSize: 26, letterSpacing: 8, textAlign: "center", height: 60, fontWeight: "800" },
  signOut: { color: "#F6D7D7", fontWeight: "700" },
  tourName: { fontSize: 18, fontWeight: "800", color: C.ink },
  codes: { flexDirection: "row", alignItems: "center", gap: 12, marginTop: 8 },
  codeChip: { backgroundColor: C.greenSoft, color: C.green, fontWeight: "800", paddingHorizontal: 10, paddingVertical: 4, borderRadius: 8, overflow: "hidden", ...ui.tabular },
  shareLink: { color: C.red, fontWeight: "800" },
  editHint: { color: C.muted, fontSize: 12, marginTop: 8, textAlign: "right" },
  pastCard: { opacity: 0.85 },
});
