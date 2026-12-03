import { useEffect, useState } from "react";
import {
  ActivityIndicator,
  KeyboardAvoidingView,
  Platform,
  Pressable,
  StyleSheet,
  Text,
  TextInput,
  ScrollView,
  View,
} from "react-native";
import { joinWithCode, savedName, type Joined } from "./api";
import { C } from "./theme";

/** Opens the tour builder preview instead of joining a tour. */
const BUILDER_CODE = "JODIE-TEST";

/** First screen: nothing about any tour is shown until a valid code is entered. */
export function CodeScreen({ onJoined, onBuilder }: { onJoined: (j: Joined) => void; onBuilder?: () => void }) {
  const [code, setCode] = useState("");
  const [name, setName] = useState("");
  useEffect(() => {
    savedName().then((n) => n && setName(n));
  }, []);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const submit = async () => {
    if (busy) return;
    if (onBuilder && code.trim().toUpperCase() === BUILDER_CODE) {
      setCode("");
      onBuilder();
      return;
    }
    setBusy(true);
    setError(null);
    try {
      if (!name.trim()) throw new Error("Please add your name, so the group knows who's coming.");
      onJoined(await joinWithCode(code, name));
    } catch (e) {
      setError(e instanceof Error ? e.message : "Something went wrong. Try again.");
    } finally {
      setBusy(false);
    }
  };

  return (
    <KeyboardAvoidingView style={styles.screen} behavior={Platform.OS === "ios" ? "padding" : "height"}>
      <ScrollView contentContainerStyle={{ flexGrow: 1 }} keyboardShouldPersistTaps="handled">
      <View style={styles.inner}>
        <Text style={styles.snow}>❄️   ✨   ❄️   ✨   ❄️</Text>
        <Text style={styles.logo}>🎅🍺🚆</Text>
        <Text style={styles.title}>Christmas Pub Crawl</Text>
        <Text style={styles.subtitle}>Your pub tour, live on the day</Text>

        <View style={styles.card}>
          <Text style={styles.label}>Your name</Text>
          <TextInput
            value={name}
            onChangeText={(t) => {
              setName(t);
              setError(null);
            }}
            placeholder="e.g. Jodie"
            maxFontSizeMultiplier={1.4}
            placeholderTextColor="#B9AEA3"
            autoCapitalize="words"
            autoComplete="given-name"
            textContentType="givenName"
            maxLength={40}
            returnKeyType="next"
            style={[styles.input, styles.nameInput]}
            accessibilityLabel="Your name"
          />
          <Text style={[styles.label, { marginTop: 14 }]}>Please enter your tour code</Text>
          <TextInput
            value={code}
            onChangeText={(t) => {
              setCode(t);
              setError(null);
            }}
            placeholder="e.g. 3ED963"
            maxFontSizeMultiplier={1.4}
            placeholderTextColor="#B9AEA3"
            autoCapitalize="characters"
            autoCorrect={false}
            autoComplete="off"
            returnKeyType="go"
            onSubmitEditing={submit}
            style={[styles.input, error && styles.inputError]}
            accessibilityLabel="Tour code"
          />
          {error && <Text style={styles.error}>{error}</Text>}
          <Pressable
            onPress={submit}
            disabled={busy || !code.trim() || !name.trim()}
            style={({ pressed }) => [styles.btn, (busy || !code.trim() || !name.trim()) && styles.btnDisabled, pressed && { opacity: 0.8 }]}
          >
            {busy ? <ActivityIndicator color="#fff" /> : <Text style={styles.btnText}>Join the tour 🎄</Text>}
          </Pressable>
          <Text style={styles.hint}>Get the code from whoever's running the tour.</Text>
        </View>
      </View>
      </ScrollView>
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: C.red },
  inner: { flexGrow: 1, justifyContent: "center", padding: 24 },
  snow: { color: "#F6D7D7", textAlign: "center", marginBottom: 16, opacity: 0.8 },
  logo: { fontSize: 44, textAlign: "center" },
  title: { color: "#fff", fontSize: 32, fontWeight: "800", textAlign: "center", marginTop: 8 },
  subtitle: { color: "#F6D7D7", textAlign: "center", marginTop: 4, marginBottom: 28 },
  card: { backgroundColor: C.bg, borderRadius: 18, padding: 20, borderBottomWidth: 6, borderBottomColor: C.green },
  label: { fontSize: 16, fontWeight: "700", color: C.ink, marginBottom: 10 },
  input: {
    backgroundColor: "#fff",
    borderWidth: 2,
    borderColor: C.line,
    borderRadius: 12,
    paddingHorizontal: 16,
    paddingVertical: 14,
    fontSize: 22,
    fontWeight: "700",
    letterSpacing: 2,
    color: C.ink,
    textAlign: "center",
  },
  inputError: { borderColor: C.red },
  nameInput: { fontSize: 18, letterSpacing: 0, fontWeight: "600" },
  error: { color: C.red, marginTop: 8, fontWeight: "600" },
  btn: { backgroundColor: C.green, borderRadius: 12, paddingVertical: 15, alignItems: "center", marginTop: 14 },
  btnDisabled: { opacity: 0.5 },
  btnText: { color: "#fff", fontSize: 17, fontWeight: "800" },
  hint: { color: C.muted, textAlign: "center", marginTop: 12, fontSize: 13 },
});
