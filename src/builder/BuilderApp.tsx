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
  createAccount,
  myTours,
  signInWithPassword,
  signOutAccount,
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
  const [mode, setMode] = useState<"signin" | "create">("signin");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [checkEmail, setCheckEmail] = useState(false);

  const submit = async () => {
    setBusy(true);
    setError(null);
    try {
      if (mode === "signin") {
        onSignedIn(await signInWithPassword(email, password));
      } else {
        const a = await createAccount(email, password);
        if (a) onSignedIn(a);
        else {
          setCheckEmail(true);
          setMode("signin");
        }
      }
    } catch (e) {
      setError(e instanceof Error ? e.message : "Something went wrong. Try again.");
    } finally {
      setBusy(false);
    }
  };

  return (
    <KeyboardAvoidingView style={ui.screen} behavior={Platform.OS === "ios" ? "padding" : undefined}>
      <StatusBar style="light" />
      <Header title={mode === "signin" ? "Sign in" : "Create an account"} sub="To build tours and see My tours" onBack={onBack} />
      <ScrollView contentContainerStyle={ui.body} keyboardShouldPersistTaps="handled">
        <View style={styles.tabs}>
          {(["signin", "create"] as const).map((m) => (
            <Pressable
              key={m}
              onPress={() => {
                setMode(m);
                setError(null);
              }}
              style={[styles.tab, mode === m && styles.tabOn]}
            >
              <Text style={[styles.tabText, mode === m && styles.tabTextOn]}>{m === "signin" ? "Sign in" : "New account"}</Text>
            </Pressable>
          ))}
        </View>
        {checkEmail && (
          <View style={styles.notice}>
            <Text style={{ color: C.ink }}>
              📧 Nearly there! We've emailed you a link. Tap it to confirm your account (it may open a blank page, that's fine),
              then come back and sign in.
            </Text>
          </View>
        )}
        <TextInput
          value={email}
          onChangeText={setEmail}
          placeholder="Email"
          placeholderTextColor={C.muted}
          keyboardType="email-address"
          autoCapitalize="none"
          autoCorrect={false}
          autoComplete="email"
          textContentType="emailAddress"
          style={ui.input}
        />
        <TextInput
          value={password}
          onChangeText={setPassword}
          placeholder={mode === "create" ? "Password (8+ characters)" : "Password"}
          placeholderTextColor={C.muted}
          secureTextEntry
          autoCapitalize="none"
          autoCorrect={false}
          autoComplete={mode === "create" ? "new-password" : "current-password"}
          textContentType={mode === "create" ? "newPassword" : "password"}
          returnKeyType="go"
          onSubmitEditing={submit}
          style={ui.input}
        />
        {error ? <Text style={ui.error}>{error}</Text> : null}
        <Button
          label={mode === "signin" ? "Sign in" : "Create account"}
          busy={busy}
          disabled={!email.trim() || !password}
          onPress={submit}
        />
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
  tabs: { flexDirection: "row", backgroundColor: C.card, borderRadius: 12, padding: 4 },
  tab: { flex: 1, paddingVertical: 10, borderRadius: 9, alignItems: "center" },
  tabOn: { backgroundColor: C.red },
  tabText: { color: C.ink, fontWeight: "700" },
  tabTextOn: { color: "#fff" },
  notice: { backgroundColor: C.goldSoft, borderRadius: 12, padding: 12 },
  signOut: { color: "#F6D7D7", fontWeight: "700" },
  tourName: { fontSize: 18, fontWeight: "800", color: C.ink },
  codes: { flexDirection: "row", alignItems: "center", gap: 12, marginTop: 8 },
  codeChip: { backgroundColor: C.greenSoft, color: C.green, fontWeight: "800", paddingHorizontal: 10, paddingVertical: 4, borderRadius: 8, overflow: "hidden", ...ui.tabular },
  shareLink: { color: C.red, fontWeight: "800" },
  editHint: { color: C.muted, fontSize: 12, marginTop: 8, textAlign: "right" },
  pastCard: { opacity: 0.85 },
});
