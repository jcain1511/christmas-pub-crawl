import { inviteMessage } from "../shareText";
import { useCallback, useEffect, useState } from "react";
import { ActivityIndicator, KeyboardAvoidingView, Platform, Pressable, RefreshControl, ScrollView, Share, StyleSheet, Text, TextInput, View } from "react-native";
import { Alert } from "../dialog";
import { StatusBar } from "expo-status-bar";
import AsyncStorage from "@react-native-async-storage/async-storage";
import { AgreeLine, LegalLinks } from "../Legal";
import { forgetJoined, joinWithCode, OrganiserCodeError, savedName, type Joined } from "../api";
import { C, SIGN } from "../theme";
import {
  getAccount,
  createAccount,
  leaveMyTour,
  myName,
  peopleLabel,
  setMyName,
  myTours,
  passwordChecks,
  signInWithPassword,
  signOutAccount,
  deleteMyAccount,
  amTester,
  BUILDER_OPEN,
  type Account,
  type TourSummary,
  setTestPaused,
  deleteTour,
} from "./builderApi";
import { TourEditor } from "./TourEditor";
import { closeSwipeRows, closeSwipeRowsOutside, SwipeRow, type SwipeAction } from "./SwipeRow";
import { Button, Header, ui } from "./ui";

/**
 * The tour builder (behind the hidden code for now). This is the planned new
 * front door: enter a code to join a tour for the day (no account needed), or
 * sign in to build tours and see "My tours".
 */
type Screen =
  | { name: "landing" }
  | { name: "signin" }
  | { name: "tours" }
  | { name: "edit"; id: string | null; page?: "stops" | "trains" | "share" | "preview" };

/** Past tours hidden from My tours on this phone. */
const HIDDEN_KEY = "mtp_hidden_past_tours";
/** A softer red for the swipe buttons. */
const SWIPE_RED = "#D9483B";

export type BuilderStart = "landing" | "tours" | { editId: string; page: "stops" | "trains" };

export function BuilderApp(props: {
  start: BuilderStart;
  onExit?: () => void;
  onJoined: (j: Joined) => void;
  onAccount: (a: Account | null) => void;
}) {
  const { onExit, onJoined } = props;
  const [account, setAccountState] = useState<Account | null | undefined>(undefined);
  const [screen, setScreen] = useState<Screen>(
    typeof props.start === "object"
      ? { name: "edit", id: props.start.editId, page: props.start.page }
      : props.start === "tours"
        ? { name: "tours" }
        : { name: "landing" }
  );
  const setAccount = (a: Account | null) => {
    setAccountState(a);
    props.onAccount(a);
  };
  // An organiser code entered before signing in: used straight after.
  const [pendingCode, setPendingCode] = useState<string | null>(null);

  /** Signed in: join with any code. Organisers go to the builder, everyone else to the tour. */
  const joinAsAccount = async (code: string) => {
    const j = await joinWithCode(code);
    if (j.role === "admin") setScreen({ name: "edit", id: j.crawlId });
    else onJoined(j);
  };

  useEffect(() => {
    getAccount().then((a) => {
      setAccountState(a);
      if (!a) setScreen({ name: "landing" });
    });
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
        notice={pendingCode ? "That's an organiser code. Sign in (or create an account) and you'll be added as an organiser straight away." : undefined}
        onBack={() => {
          setPendingCode(null);
          setScreen({ name: "landing" });
        }}
        onSignedIn={async (a) => {
          setAccount(a);
          setScreen({ name: "tours" });
          if (pendingCode) {
            const code = pendingCode;
            setPendingCode(null);
            try {
              await joinAsAccount(code);
            } catch (e) {
              Alert.alert("Couldn't join", e instanceof Error ? e.message : "Try the code again from My tours.");
            }
          }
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
        onOpenTour={(t) => onJoined({ crawlId: t.id, role: t.role })}
        onJoinCode={joinAsAccount}
        onSignOut={async () => {
          await signOutAccount();
          setAccount(null);
          setScreen({ name: "landing" });
        }}
        onDeleted={async () => {
          await forgetJoined().catch(() => {});
          setAccount(null);
          setScreen({ name: "landing" });
        }}
      />
    );
  }

  if (screen.name === "edit" && account) {
    return (
      <TourEditor
        id={screen.id}
        initialPage={screen.page}
        onBack={() => setScreen({ name: "tours" })}
        onOpenTour={(crawlId) => onJoined({ crawlId, role: "admin" })}
      />
    );
  }

  return (
    <Landing
      account={account}
      onExit={onExit}
      onJoined={onJoined}
      onOrganiserCode={(code) => {
        setPendingCode(code);
        setScreen({ name: "signin" });
      }}
      onSignIn={() => setScreen(account ? { name: "tours" } : { name: "signin" })}
    />
  );
}

/* ------------------------------------------------------------------ */

function Landing(props: {
  account: Account | null;
  onExit?: () => void;
  onJoined: (j: Joined) => void;
  onOrganiserCode: (code: string) => void;
  onSignIn: () => void;
}) {
  const [code, setCode] = useState("");
  const [name, setName] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    savedName().then((n) => n && setName(n));
  }, []);

  const join = async () => {
    setBusy(true);
    setError(null);
    try {
      // Signed in: your account's name is used.
      if (!props.account && !name.trim()) throw new Error("Please add your name, so the group knows who's coming.");
      props.onJoined(await joinWithCode(code, props.account ? undefined : name));
    } catch (e) {
      // Organisers need an account: off to sign in, then straight in.
      if (e instanceof OrganiserCodeError) return props.onOrganiserCode(code);
      setError(e instanceof Error ? e.message : "Something went wrong. Try again.");
    } finally {
      setBusy(false);
    }
  };

  return (
    <KeyboardAvoidingView style={styles.landing} behavior={Platform.OS === "ios" ? "padding" : "height"}>
      <StatusBar style="light" />
      {props.onExit && (
        <Pressable onPress={props.onExit} style={styles.exit} hitSlop={12}>
          <Text style={styles.exitText}>‹ Back</Text>
        </Pressable>
      )}
      <ScrollView contentContainerStyle={styles.innerScroll} keyboardShouldPersistTaps="handled">
      <View style={styles.inner}>
        <Text style={styles.logo}>🍺🚆</Text>
        <Text style={styles.big}>Chugalong</Text>
        <Text style={styles.tag}>Pub crawls by train, live on the day</Text>

        <View style={styles.card}>
          <Text style={styles.cardTitle}>Going on a tour?</Text>
          {!props.account && (
            <TextInput
              value={name}
              onChangeText={(t) => {
                setName(t);
                setError(null);
              }}
              placeholder="Your name"
              maxFontSizeMultiplier={1.4}
              placeholderTextColor="#A3B1BD"
              autoCapitalize="words"
              autoComplete={Platform.OS === "web" ? "off" : "given-name"}
              textContentType="givenName"
              maxLength={40}
              style={[ui.input, { marginBottom: 8 }]}
            />
          )}
          <TextInput
            value={code}
            onChangeText={(t) => {
              // Hidden way in to sign-in while the builder isn't public yet.
              if (!BUILDER_OPEN && t.replace(/[^a-z]/gi, "").toUpperCase() === SIGN_IN_CODE) {
                setCode("");
                props.onSignIn();
                return;
              }
              setCode(t);
              setError(null);
            }}
            placeholder="Enter your tour code"
            maxFontSizeMultiplier={1.4}
            placeholderTextColor="#A3B1BD"
            autoCapitalize="characters"
            autoCorrect={false}
            returnKeyType="go"
            onSubmitEditing={join}
            style={styles.code}
          />
          {error ? <Text style={[ui.error, { marginTop: 6 }]}>{error}</Text> : null}
          <Button
            label="Join the tour"
            onPress={join}
            busy={busy}
            disabled={!code.trim() || (!props.account && !name.trim())}
            kind="green"
            style={{ marginTop: 10 }}
          />
          <Text style={[ui.hint, { textAlign: "center", marginTop: 8 }]}>No account needed. For adults 18+.</Text>
        </View>

        {(BUILDER_OPEN || props.account) && <View style={[styles.card, { marginTop: 14 }]}>
          <Text style={styles.cardTitle}>Organising a crawl?</Text>
          <Text style={ui.hint}>
            {props.account ? "See all your tours in one place." : "Sign up or sign in to create and organise tours, all in one place."}
          </Text>
          <Button
            label={props.account ? `My tours (${props.account.email})` : "Sign up or sign in"}
            onPress={props.onSignIn}
            style={{ marginTop: 10 }}
          />
        </View>}
        <LegalLinks light />
      </View>
      </ScrollView>
    </KeyboardAvoidingView>
  );
}

/* ------------------------------------------------------------------ */

function SignIn({ onBack, onSignedIn, notice }: { onBack: () => void; onSignedIn: (a: Account) => void; notice?: string }) {
  const canCreate = BUILDER_OPEN || !!notice;
  const [mode, setMode] = useState<"signin" | "create">("signin");
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [confirm, setConfirm] = useState("");
  const [optIn, setOptIn] = useState(false);
  const [adult, setAdult] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [checkEmail, setCheckEmail] = useState(false);
  const checks = passwordChecks(password);
  const strong = checks.every((c) => c.ok);
  const matches = password.length > 0 && password === confirm;
  const canSubmit = mode === "signin" ? !!email.trim() && !!password : !!name.trim() && !!email.trim() && strong && matches && adult;

  const submit = async () => {
    setBusy(true);
    setError(null);
    try {
      if (mode === "signin") {
        onSignedIn(await signInWithPassword(email, password));
      } else {
        const a = await createAccount(email, password, optIn, name);
        if (a) onSignedIn(a);
        else {
          setCheckEmail(true);
          setMode("signin");
          setPassword("");
          setConfirm("");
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
      <Header title={mode === "signin" ? "Sign in" : "Create an account"} sub={BUILDER_OPEN ? "To build tours and see My tours" : "For tour organisers"} onBack={onBack} />
      <ScrollView contentContainerStyle={ui.body} keyboardShouldPersistTaps="handled">
        {canCreate && <View style={styles.tabs}>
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
        </View>}
        {!canCreate && (
          <Text style={ui.hint}>New accounts open soon. For now, sign-in is for tour organisers.</Text>
        )}
        {notice && !checkEmail && (
          <View style={styles.notice}>
            <Text style={{ color: C.ink }}>🤝 {notice}</Text>
          </View>
        )}
        {checkEmail && (
          <View style={styles.notice}>
            <Text style={{ color: C.ink }}>
              📧 Nearly there! We've emailed you a link. Tap it to confirm your account (it may open a blank page, that's fine),
              then come back and sign in.
            </Text>
          </View>
        )}
        {mode === "create" && (
          <TextInput
            value={name}
            onChangeText={setName}
            placeholder="Your name (what your group will see)"
            placeholderTextColor={C.muted}
            autoCapitalize="words"
            autoComplete="name"
            textContentType="name"
            maxLength={40}
            style={ui.input}
          />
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
          returnKeyType={mode === "signin" ? "go" : "next"}
          onSubmitEditing={mode === "signin" ? submit : undefined}
          style={ui.input}
        />
        {mode === "create" && (
          <>
            <View style={styles.checks}>
              {checks.map((c) => (
                <Text key={c.label} style={[styles.check, c.ok && styles.checkOk]}>
                  {c.ok ? "✓" : "○"}  {c.label}
                </Text>
              ))}
            </View>
            <TextInput
              value={confirm}
              onChangeText={setConfirm}
              placeholder="Type the password again"
              placeholderTextColor={C.muted}
              secureTextEntry
              autoCapitalize="none"
              autoCorrect={false}
              autoComplete="new-password"
              textContentType="newPassword"
              style={[ui.input, confirm.length > 0 && !matches && { borderColor: C.bad }]}
            />
            {confirm.length > 0 && !matches && <Text style={ui.error}>The two passwords don't match.</Text>}
            <Pressable onPress={() => setAdult(!adult)} style={styles.optIn} accessibilityRole="checkbox" accessibilityState={{ checked: adult }}>
              <View style={[styles.box, adult && styles.boxOn]}>{adult && <Text style={styles.boxTick}>✓</Text>}</View>
              <Text style={styles.optInText}>I'm 18 or over. This app is for adults, as tours are pub crawls.</Text>
            </Pressable>
            <Pressable onPress={() => setOptIn(!optIn)} style={styles.optIn} accessibilityRole="checkbox" accessibilityState={{ checked: optIn }}>
              <View style={[styles.box, optIn && styles.boxOn]}>{optIn && <Text style={styles.boxTick}>✓</Text>}</View>
              <Text style={styles.optInText}>Email me about new routes and offers. You can unsubscribe any time.</Text>
            </Pressable>
          </>
        )}
        {mode === "create" && <AgreeLine />}
        {error ? <Text style={ui.error}>{error}</Text> : null}
        <Button label={mode === "signin" ? "Sign in" : "Create account"} busy={busy} disabled={!canSubmit} onPress={submit} />
      </ScrollView>
    </KeyboardAvoidingView>
  );
}

/* ------------------------------------------------------------------ */

/** Typed into the tour code box, opens sign-in (letters only, any case: "jodie-test" works). */
const SIGN_IN_CODE = "JODIETEST";

const today = () => new Date().toLocaleDateString("en-CA", { timeZone: "Europe/London" });

function prettyDate(iso: string) {
  return new Date(`${iso}T12:00:00`).toLocaleDateString("en-GB", { weekday: "short", day: "numeric", month: "short", year: "numeric" });
}

function MyTours(props: {
  account: Account;
  onBack: () => void;
  onOpen: (id: string | null) => void;
  onOpenTour: (t: TourSummary) => void;
  onJoinCode: (code: string) => Promise<void>;
  onSignOut: () => void;
  onDeleted: () => void;
}) {
  const [deleting, setDeleting] = useState(false);
  const [canBuild, setCanBuild] = useState(BUILDER_OPEN);
  useEffect(() => {
    if (!BUILDER_OPEN) amTester().then(setCanBuild);
  }, []);
  const deleteAccount = () => {
    const owned = (tours ?? []).filter((t) => t.is_owner).length;
    Alert.alert(
      "Delete your account?",
      (owned > 0
        ? `This also deletes the ${owned === 1 ? "tour" : `${owned} tours`} you've built, for everyone who joined. `
        : "") + "Your name and email are removed and this can't be undone.",
      [
        { text: "Cancel", style: "cancel" },
        {
          text: "Delete",
          style: "destructive",
          onPress: () =>
            Alert.alert("Are you sure?", "Your account will be gone for good.", [
              { text: "Keep it", style: "cancel" },
              {
                text: "Delete for good",
                style: "destructive",
                onPress: async () => {
                  setDeleting(true);
                  try {
                    await deleteMyAccount();
                    Alert.alert("Account deleted", "Thanks for touring with us. 🍻");
                    props.onDeleted();
                  } catch (e) {
                    Alert.alert("Not deleted", e instanceof Error ? e.message : "Try again.");
                  } finally {
                    setDeleting(false);
                  }
                },
              },
            ]),
        },
      ]
    );
  };
  const [joinOpen, setJoinOpen] = useState(false);
  const [joinCode, setJoinCode] = useState("");
  const [joining, setJoining] = useState(false);
  const [joinError, setJoinError] = useState<string | null>(null);
  const join = async () => {
    setJoining(true);
    setJoinError(null);
    try {
      await props.onJoinCode(joinCode);
      setJoinCode("");
      setJoinOpen(false);
    } catch (e) {
      setJoinError(e instanceof Error ? e.message : "Couldn't join. Try again.");
    } finally {
      setJoining(false);
    }
  };
  const [tours, setTours] = useState<TourSummary[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [refreshing, setRefreshing] = useState(false);
  const [name, setName] = useState<string | null | undefined>(undefined);
  const [nameDraft, setNameDraft] = useState("");
  const [editingName, setEditingName] = useState(false);

  const saveName = async () => {
    try {
      await setMyName(nameDraft);
      setName(nameDraft.trim());
      setEditingName(false);
    } catch (e) {
      Alert.alert("Not saved", e instanceof Error ? e.message : "Try again.");
    }
  };

  const load = useCallback(async () => {
    setError(null);
    myName().then(setName);
    try {
      setTours(await myTours());
    } catch (e) {
      setError(e instanceof Error ? e.message : "Couldn't load your tours.");
    }
  }, []);
  useEffect(() => {
    load();
  }, [load]);

  // Paused test tours live in their own tucked-away list.
  const paused = (tours ?? []).filter((t) => t.is_test && t.test_paused);
  const listed = (tours ?? []).filter((t) => !(t.is_test && t.test_paused));
  const todays = listed.filter((t) => t.crawl_date === today());
  const upcoming = listed.filter((t) => t.crawl_date > today()).reverse();
  // Past tours you've hidden from your list (kept on this phone; the tour itself isn't touched).
  const [hiddenIds, setHiddenIds] = useState<string[]>([]);
  const [showHidden, setShowHidden] = useState(false);
  useEffect(() => {
    AsyncStorage.getItem(HIDDEN_KEY)
      .then((v) => setHiddenIds(v ? JSON.parse(v) : []))
      .catch(() => {});
  }, []);
  const setHidden = (id: string, hide: boolean) =>
    setHiddenIds((prev) => {
      const next = hide ? [...new Set([...prev, id])] : prev.filter((x) => x !== id);
      AsyncStorage.setItem(HIDDEN_KEY, JSON.stringify(next)).catch(() => {});
      return next;
    });
  const pastAll = listed.filter((t) => t.crawl_date < today());
  const past = pastAll.filter((t) => !hiddenIds.includes(t.id));
  const hiddenPast = pastAll.filter((t) => hiddenIds.includes(t.id));
  const [showPaused, setShowPaused] = useState(false);
  // The list stops scrolling while a tour card is being swiped sideways.
  const [scrollOn, setScrollOn] = useState(true);

  const switchTest = (t: TourSummary, off: boolean) =>
    Alert.alert(
      off ? "Switch this test tour off?" : "Switch this test tour back on?",
      off
        ? "It stops moving to today each night, so no alerts. You'll find it under Paused tests to switch back on."
        : "It moves to today, with ticks and train changes reset, and carries on daily.",
      [
        { text: "Cancel", style: "cancel" },
        {
          text: off ? "Switch off" : "Switch on",
          onPress: async () => {
            try {
              await setTestPaused(t.id, off);
              load();
            } catch (e) {
              Alert.alert("Not changed", e instanceof Error ? e.message : "Try again.");
            }
          },
        },
      ]
    );

  // Tours you organise open in the builder; ones you've joined open the tour itself.
  // (Only tours you've joined as a member open the tour itself.)
  // On the day itself, everyone (organisers too) goes straight to the tour view.
  // Tours not made in the builder (no area, like 12 December) always open as the tour.
  // After the day, a tour is just its tour-day view.
  const open = (t: TourSummary) =>
    t.role === "member" || t.crawl_date <= today() || !t.region ? props.onOpenTour(t) : props.onOpen(t.id);

  /** Permanently delete a tour you made, after checking. */
  const confirmDelete = (t: TourSummary) =>
    Alert.alert(
      `Delete “${t.name}” for good?`,
      "This deletes the tour, its pubs and trains for everyone on it. It can't be undone.",
      [
        { text: "Cancel", style: "cancel" },
        {
          text: "Delete",
          style: "destructive",
          onPress: async () => {
            try {
              await deleteTour(t.id);
              setHidden(t.id, false);
              load();
            } catch (e) {
              Alert.alert("Not deleted", e instanceof Error ? e.message : "Try again.");
            }
          },
        },
      ]
    );

  /** What swiping a tour card left reveals. */
  const swipeActions = (t: TourSummary, isPast: boolean): SwipeAction[] =>
    t.is_owner
      ? [
          ...(isPast ? [{ label: "Hide", icon: "🙈", color: C.gold, textColor: C.ink, onPress: () => setHidden(t.id, true) }] : []),
          { label: "Delete", icon: "🗑️", color: SWIPE_RED, onPress: () => confirmDelete(t) },
        ]
      : [{ label: isPast ? "Remove" : "Leave", icon: "👋", color: SWIPE_RED, onPress: () => leave(t) }];

  const leave = (t: TourSummary) =>
    Alert.alert(
      "Leave this tour?",
      t.crawl_date > today() ? "You'll need the code again to get back in." : "It'll be removed from your list.",
      [
        { text: "Cancel", style: "cancel" },
        {
          text: "Leave",
          style: "destructive",
          onPress: async () => {
            try {
              await leaveMyTour(t.id);
              load();
            } catch (e) {
              Alert.alert("Not left", e instanceof Error ? e.message : "Try again.");
            }
          },
        },
      ]
    );

  const share = (t: TourSummary) =>
    Share.share({ message: inviteMessage(t.name, prettyDate(t.crawl_date), t.share_code) });

  return (
    <View
      style={ui.screen}
      // A tap anywhere but an open tour card closes its swipe buttons.
      onStartShouldSetResponderCapture={(e) => (closeSwipeRowsOutside(e.nativeEvent.pageX, e.nativeEvent.pageY), false)}
    >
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
        onScrollBeginDrag={closeSwipeRows}
        scrollEnabled={scrollOn}
        directionalLockEnabled
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={async () => (setRefreshing(true), await load(), setRefreshing(false))} />}
      >
        {name === null || editingName ? (
          <View style={ui.card}>
            <Text style={styles.cardTitle}>{editingName ? "Change your name" : "What should we call you?"}</Text>
            <Text style={ui.hint}>Your group sees this, never your email.</Text>
            <TextInput
              value={nameDraft}
              onChangeText={setNameDraft}
              placeholder="Your name"
              placeholderTextColor={C.muted}
              autoCapitalize="words"
              maxLength={40}
              style={[ui.input, { marginVertical: 8 }]}
            />
            <Button label="Save" onPress={saveName} disabled={!nameDraft.trim()} />
          </View>
        ) : name ? (
          <View style={styles.hello}>
            <Text style={styles.helloText}>Hi {name} 👋</Text>
            <Pressable
              onPress={() => {
                setNameDraft(name);
                setEditingName(true);
              }}
              hitSlop={8}
            >
              <Text style={styles.shareLink}>Edit</Text>
            </Pressable>
          </View>
        ) : null}
        <View style={styles.twoButtons}>
          {canBuild && <Button label="＋  Build a tour" onPress={() => props.onOpen(null)} kind="green" style={{ flex: 1 }} />}
          <Button label="🎟  Join a tour" onPress={() => setJoinOpen((v) => !v)} kind="ghost" style={{ flex: 1 }} />
        </View>
        {joinOpen && (
          <View style={ui.card}>
            <Text style={styles.cardTitle}>Join with a code</Text>
            <Text style={ui.hint}>A group code to go on someone's tour, or an organiser code to help run it.</Text>
            <TextInput
              value={joinCode}
              onChangeText={(t) => {
                setJoinCode(t);
                setJoinError(null);
              }}
              placeholder="Tour code"
              placeholderTextColor="#A3B1BD"
              autoCapitalize="characters"
              autoCorrect={false}
              returnKeyType="go"
              onSubmitEditing={join}
              style={[styles.code, { marginVertical: 8 }]}
            />
            {joinError ? <Text style={ui.error}>{joinError}</Text> : null}
            <Button label="Join" onPress={join} busy={joining} disabled={!joinCode.trim()} kind="green" />
          </View>
        )}
        {error ? <Text style={ui.error}>{error}</Text> : null}
        {!tours && !error ? <ActivityIndicator color={C.red} style={{ marginTop: 20 }} /> : null}

        {todays.map((t) => (
          // Real tours on the day can't be swiped away; test tours can be deleted.
          <SwipeRow
            key={t.id}
            actions={t.is_test && t.is_owner ? [{ label: "Delete", icon: "🗑️", color: SWIPE_RED, onPress: () => confirmDelete(t) }] : []}
            onSwiping={(on) => setScrollOn(!on)}
          >
          <Pressable onPress={() => open(t)} style={({ pressed }) => [ui.card, styles.todayCard, pressed && { opacity: 0.8 }]}>
            <Text style={styles.todayKicker}>🎉 TODAY</Text>
            <Text style={styles.tourName}>{t.name}</Text>
            <Text style={ui.muted}>
              {t.stops} {t.stops === 1 ? "pub" : "pubs"}
              {t.people != null ? ` · ${peopleLabel(t.people)}` : ""}
            </Text>
            <View style={styles.codes}>
              <Text style={styles.codeChip}>Group code {t.share_code}</Text>
              <Pressable onPress={() => share(t)} hitSlop={8}>
                <Text style={styles.shareLink}>Share</Text>
              </Pressable>
              <View style={{ flex: 1 }} />
              <Text style={styles.todayOpen}>Open the tour ›</Text>
            </View>
            {t.is_test && t.role === "admin" && (
              <Pressable onPress={() => switchTest(t, true)} hitSlop={8} style={{ marginTop: 10, alignSelf: "flex-start" }}>
                <Text style={styles.leaveLink}>🧪 Test tour · Switch off</Text>
              </Pressable>
            )}
          </Pressable>
          </SwipeRow>
        ))}

        {upcoming.length > 0 && <Text style={ui.sectionTitle}>Coming up</Text>}
        {upcoming.map((t) => (
          <SwipeRow key={t.id} actions={swipeActions(t, false)} onSwiping={(on) => setScrollOn(!on)}>
          <Pressable onPress={() => open(t)} style={({ pressed }) => [ui.card, pressed && { opacity: 0.7 }]}>
            <View style={styles.nameRow}>
              <Text style={[styles.tourName, { flex: 1 }]}>{t.name}</Text>
              <Text style={[styles.badge, t.is_owner ? styles.badgeOwner : t.role === "admin" ? styles.badgeAdmin : null]}>
                {t.is_owner ? "Yours" : t.role === "admin" ? "Co-organiser" : "Going"}
              </Text>
            </View>
            <Text style={ui.muted}>
              {prettyDate(t.crawl_date)} · {t.stops} {t.stops === 1 ? "pub" : "pubs"}
              {t.people != null ? ` · ${peopleLabel(t.people)}` : ""}
            </Text>
            <View style={styles.codes}>
              <Text style={styles.codeChip}>Group code {t.share_code}</Text>
              <Pressable onPress={() => share(t)} hitSlop={8}>
                <Text style={styles.shareLink}>Share</Text>
              </Pressable>
            </View>
            <Text style={styles.editHint}>{t.role === "member" || !t.region ? "Tap to open ›" : "Tap to edit ›"}</Text>
          </Pressable>
          </SwipeRow>
        ))}

        {past.length > 0 && <Text style={[ui.sectionTitle, { marginTop: 8 }]}>Past tours</Text>}
        {past.map((t) => (
          <SwipeRow key={t.id} actions={swipeActions(t, true)} onSwiping={(on) => setScrollOn(!on)}>
          <Pressable onPress={() => open(t)} style={({ pressed }) => [ui.card, styles.pastCard, pressed && { opacity: 0.7 }]}>
            <Text style={styles.tourName}>🍻 {t.name}</Text>
            <Text style={ui.muted}>
              {prettyDate(t.crawl_date)} · {t.stops} {t.stops === 1 ? "pub" : "pubs"}
              {t.people != null ? ` · ${peopleLabel(t.people, true)}` : ""}
            </Text>
          </Pressable>
          </SwipeRow>
        ))}
        {(past.length > 0 || upcoming.length > 0) && <Text style={[ui.hint, { textAlign: "center" }]}>Swipe a tour left to hide, delete or leave it.</Text>}

        {hiddenPast.length > 0 && (
          <Pressable onPress={() => setShowHidden((v) => !v)} hitSlop={8} style={{ marginTop: 8 }}>
            <Text style={ui.sectionTitle}>
              🙈 Hidden tours ({hiddenPast.length}) {showHidden ? "▾" : "›"}
            </Text>
          </Pressable>
        )}
        {showHidden &&
          hiddenPast.map((t) => (
            <View key={t.id} style={[ui.card, styles.pastCard]}>
              <Text style={styles.tourName}>{t.name}</Text>
              <Text style={ui.muted}>{prettyDate(t.crawl_date)}</Text>
              <Pressable onPress={() => setHidden(t.id, false)} hitSlop={8} style={{ alignSelf: "flex-start", marginTop: 8 }}>
                <Text style={styles.shareLink}>Show in my list again ›</Text>
              </Pressable>
            </View>
          ))}

        {paused.length > 0 && (
          <Pressable onPress={() => setShowPaused((v) => !v)} hitSlop={8} style={{ marginTop: 8 }}>
            <Text style={ui.sectionTitle}>
              🧪 Paused tests ({paused.length}) {showPaused ? "▾" : "›"}
            </Text>
          </Pressable>
        )}
        {showPaused &&
          paused.map((t) => (
            <SwipeRow
              key={t.id}
              actions={t.is_owner ? [{ label: "Delete", icon: "🗑️", color: SWIPE_RED, onPress: () => confirmDelete(t) }] : []}
              onSwiping={(on) => setScrollOn(!on)}
            >
            <View style={[ui.card, styles.pastCard]}>
              <Text style={styles.tourName}>{t.name}</Text>
              <Text style={ui.muted}>
                {t.stops} {t.stops === 1 ? "pub" : "pubs"} · switched off
              </Text>
              {t.role === "admin" && (
                <Pressable onPress={() => switchTest(t, false)} hitSlop={8} style={{ alignSelf: "flex-start", marginTop: 8 }}>
                  <Text style={styles.shareLink}>Switch back on ›</Text>
                </Pressable>
              )}
            </View>
            </SwipeRow>
          ))}

        {tours && tours.length === 0 ? (
          <Text style={[ui.hint, { textAlign: "center", marginTop: 20 }]}>{canBuild ? "No tours yet. Build your first one above! 🍺" : "No tours yet. Join one with a code above. 🍺"}</Text>
        ) : null}

        <Pressable onPress={deleteAccount} disabled={deleting || tours === null} hitSlop={8} style={styles.deleteAccount}>
          <Text style={styles.deleteAccountText}>{deleting ? "Deleting…" : "Delete my account"}</Text>
        </Pressable>
        <LegalLinks />
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  centre: { alignItems: "center", justifyContent: "center" },
  landing: { flex: 1, backgroundColor: C.red },
  exit: { position: "absolute", top: Platform.OS === "ios" ? 58 : 30, left: 18, zIndex: 2 },
  exitText: { color: C.headerSoft, fontSize: 16, fontWeight: "600" },
  innerScroll: { flexGrow: 1 },
  inner: { flexGrow: 1, justifyContent: "center", padding: 24 },
  logo: { fontSize: 44, textAlign: "center" },
  snow: { color: C.yellow, fontWeight: "700", letterSpacing: 2, textAlign: "center", marginBottom: 12, opacity: 0.8 },
  big: { color: C.cream, fontFamily: SIGN, fontSize: 40, textAlign: "center", marginTop: 6 },
  tag: { color: C.headerSoft, textAlign: "center", marginTop: 2, marginBottom: 24 },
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
    letterSpacing: 1,
    textAlign: "center",
    color: C.ink,
  },
  tabs: { flexDirection: "row", backgroundColor: C.card, borderRadius: 12, padding: 4 },
  tab: { flex: 1, paddingVertical: 10, borderRadius: 9, alignItems: "center" },
  tabOn: { backgroundColor: C.red },
  tabText: { color: C.ink, fontWeight: "700" },
  tabTextOn: { color: "#fff" },
  notice: { backgroundColor: C.goldSoft, borderRadius: 12, padding: 12 },
  signOut: { color: C.headerSoft, fontWeight: "700" },
  deleteAccount: { alignSelf: "center", marginTop: 36, marginBottom: 12, padding: 6 },
  deleteAccountText: { color: C.bad, fontSize: 14, fontWeight: "600", textDecorationLine: "underline" },
  tourName: { fontSize: 18, fontWeight: "800", color: C.ink },
  codes: { flexDirection: "row", alignItems: "center", gap: 12, marginTop: 8 },
  codeChip: { backgroundColor: C.greenSoft, color: C.green, fontWeight: "800", paddingHorizontal: 10, paddingVertical: 4, borderRadius: 8, overflow: "hidden", ...ui.tabular },
  shareLink: { color: C.red, fontWeight: "800" },
  editHint: { color: C.muted, fontSize: 12, marginTop: 8, textAlign: "right" },
  pastCard: { backgroundColor: "#FBF8F3" },
  nameRow: { flexDirection: "row", alignItems: "center", gap: 8 },
  badge: { fontSize: 11, fontWeight: "800", color: C.muted, backgroundColor: C.line, paddingHorizontal: 8, paddingVertical: 3, borderRadius: 8, overflow: "hidden" },
  badgeOwner: { color: "#fff", backgroundColor: C.red },
  badgeAdmin: { color: "#fff", backgroundColor: C.green },
  leaveLink: { color: C.muted, fontWeight: "700" },
  hello: { flexDirection: "row", alignItems: "center", justifyContent: "space-between" },
  twoButtons: { flexDirection: "row", gap: 10 },
  todayCard: { borderWidth: 3, borderColor: C.gold, backgroundColor: C.goldSoft },
  todayKicker: { color: C.amber, fontWeight: "900", letterSpacing: 1, fontSize: 12, marginBottom: 2 },
  todayOpen: { color: C.red, fontWeight: "900" },
  helloText: { fontSize: 20, fontWeight: "800", color: C.ink },
  checks: { backgroundColor: C.card, borderRadius: 12, padding: 12, gap: 4 },
  check: { color: C.muted, ...ui.tabular },
  checkOk: { color: C.green, fontWeight: "700" },
  optIn: { flexDirection: "row", alignItems: "flex-start", gap: 10, paddingVertical: 4 },
  box: { width: 24, height: 24, borderRadius: 6, borderWidth: 2, borderColor: C.muted, alignItems: "center", justifyContent: "center", backgroundColor: "#fff" },
  boxOn: { backgroundColor: C.red, borderColor: C.red },
  boxTick: { color: "#fff", fontWeight: "900" },
  optInText: { color: C.ink, flex: 1 },
});
