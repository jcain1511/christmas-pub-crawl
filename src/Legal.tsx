import { Linking, StyleSheet, Text, View } from "react-native";
import { C } from "./theme";

// Hosted pages. Swap these for chugalong.co.uk addresses later (an instant update is enough).
export const TERMS_URL = "https://claude.ai/artifact/TZYGYNoaqMDWUniUmxTqwq";
export const PRIVACY_URL = "https://claude.ai/artifact/FmTH5ZunDxiMzUdPKBv3LD";

const open = (url: string) => Linking.openURL(url).catch(() => {});

/** "Terms of Use · Privacy Policy" links. */
export function LegalLinks({ light = false }: { light?: boolean }) {
  const colour = { color: light ? C.headerSoft : C.muted };
  return (
    <View style={styles.row}>
      <Text style={[styles.link, colour]} onPress={() => open(TERMS_URL)} accessibilityRole="link">
        Terms of Use
      </Text>
      <Text style={[styles.dot, colour]}>·</Text>
      <Text style={[styles.link, colour]} onPress={() => open(PRIVACY_URL)} accessibilityRole="link">
        Privacy Policy
      </Text>
    </View>
  );
}

/** Data credits required by the rail data and OpenStreetMap licences. */
export function DataCredits() {
  return (
    <Text style={styles.credits}>
      Train times: National Rail Enquiries. Timetables contain information of Network Rail Infrastructure Limited. Pub locations ©
      OpenStreetMap contributors. Not an official rail app: always check times at the station.
    </Text>
  );
}

/** "By creating an account you agree to…" with links. */
export function AgreeLine() {
  return (
    <Text style={styles.agree}>
      By creating an account you agree to the{" "}
      <Text style={styles.inline} onPress={() => open(TERMS_URL)} accessibilityRole="link">
        Terms of Use
      </Text>{" "}
      and{" "}
      <Text style={styles.inline} onPress={() => open(PRIVACY_URL)} accessibilityRole="link">
        Privacy Policy
      </Text>
      .
    </Text>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: "row", justifyContent: "center", alignItems: "center", gap: 8, paddingVertical: 8 },
  link: { fontSize: 13, textDecorationLine: "underline" },
  dot: { fontSize: 13 },
  credits: { color: C.muted, fontSize: 11, textAlign: "center", lineHeight: 16, marginTop: 10, paddingHorizontal: 16 },
  agree: { color: C.muted, fontSize: 13, lineHeight: 19, marginTop: 4 },
  inline: { color: C.red, textDecorationLine: "underline" },
});
