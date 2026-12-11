import { Modal, Pressable, ScrollView, Share, StyleSheet, Text, View } from "react-native";
import { APP_NAME, hoursMins, roundUpText, type RoundUp as RoundUpData } from "./roundUp";
import { C } from "./theme";

/**
 * "Your day" round-up: a poster-style card made to be screenshotted and shared,
 * plus a Share button that sends it as a message.
 */
export function RoundUp(props: { name: string; date: string; data: RoundUpData; onClose: () => void }) {
  const { name, date, data, onClose } = props;
  const stats: { icon: string; value: string; label: string }[] = [
    { icon: "🍺", value: hoursMins(data.pubMinutes), label: "in the pub" },
    { icon: "🚆", value: hoursMins(data.trainMinutes), label: `on ${data.trains} ${data.trains === 1 ? "train" : "trains"}` },
    { icon: "🚶", value: hoursMins(data.walkMinutes), label: "walking" },
  ];

  return (
    <Modal animationType="slide" presentationStyle="pageSheet" visible onRequestClose={onClose}>
      <ScrollView style={styles.screen} contentContainerStyle={styles.body}>
        {/* The card: everything people will see in a screenshot. */}
        <View style={styles.card}>
          <Text style={styles.kicker}>THE DAY IN NUMBERS</Text>
          <Text style={styles.title}>{name}</Text>
          <Text style={styles.date}>{date}</Text>

          <View style={styles.hero}>
            <Text style={styles.heroNum}>{data.pubs.length}</Text>
            <Text style={styles.heroLabel}>
              {data.pubs.length === 1 ? "pub" : "pubs"}
              {data.towns > 1 ? ` in ${data.towns} towns` : ""}
            </Text>
          </View>

          <View style={styles.stats}>
            {stats.map((s) => (
              <View key={s.label} style={styles.stat}>
                <Text style={styles.statIcon}>{s.icon}</Text>
                <Text style={styles.statValue}>{s.value}</Text>
                <Text style={styles.statLabel}>{s.label}</Text>
              </View>
            ))}
          </View>

          <Text style={styles.calling}>CALLING AT</Text>
          {data.pubs.map((p, i) => (
            <View key={`${p.name}${i}`} style={styles.stop}>
              <View style={styles.dot} />
              <Text style={styles.stopText}>
                {p.town ? <Text style={styles.stopTown}>{p.town} </Text> : null}
                <Text style={styles.stopPub}>{p.name}</Text>
              </Text>
            </View>
          ))}
          {data.skipped > 0 && <Text style={styles.skipped}>+ {data.skipped} skipped</Text>}

          {APP_NAME ? <Text style={styles.footer}>Planned with {APP_NAME}</Text> : null}
        </View>

        <Text style={styles.hint}>📸 Screenshot the card to post it, or share it as a message:</Text>
        <Pressable
          onPress={() => Share.share({ message: roundUpText(name, date, data) })}
          style={({ pressed }) => [styles.share, pressed && { opacity: 0.85 }]}
          accessibilityRole="button"
        >
          <Text style={styles.shareText}>Share the round-up</Text>
        </Pressable>
        <Pressable onPress={onClose} style={styles.close} accessibilityRole="button">
          <Text style={styles.closeText}>Close</Text>
        </Pressable>
      </ScrollView>
    </Modal>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: C.bg },
  body: { padding: 20, paddingTop: 28, paddingBottom: 48 },
  card: {
    backgroundColor: C.card,
    borderRadius: 22,
    borderWidth: 3,
    borderColor: C.gold,
    padding: 22,
  },
  kicker: { color: C.gold, fontWeight: "900", letterSpacing: 2, fontSize: 12 },
  title: { color: C.red, fontWeight: "900", fontSize: 26, marginTop: 6 },
  date: { color: C.muted, fontSize: 15, marginTop: 2 },
  hero: { flexDirection: "row", alignItems: "baseline", gap: 10, marginTop: 18 },
  heroNum: { color: C.ink, fontSize: 64, fontWeight: "900", lineHeight: 70 },
  heroLabel: { color: C.ink, fontSize: 20, fontWeight: "800", flexShrink: 1 },
  stats: { flexDirection: "row", gap: 8, marginTop: 14 },
  stat: { flex: 1, backgroundColor: C.goldSoft, borderRadius: 14, paddingVertical: 12, paddingHorizontal: 6, alignItems: "center" },
  statIcon: { fontSize: 22 },
  statValue: { color: C.ink, fontWeight: "900", fontSize: 18, marginTop: 4 },
  statLabel: { color: C.muted, fontSize: 12, marginTop: 2, textAlign: "center" },
  calling: { color: C.muted, fontWeight: "900", letterSpacing: 1.5, fontSize: 12, marginTop: 20, marginBottom: 8 },
  stop: { flexDirection: "row", alignItems: "center", gap: 10, paddingVertical: 5 },
  dot: { width: 10, height: 10, borderRadius: 5, backgroundColor: C.gold },
  stopText: { flex: 1, fontSize: 15 },
  stopTown: { color: C.ink, fontWeight: "800" },
  stopPub: { color: C.muted },
  skipped: { color: C.muted, fontSize: 13, marginTop: 4, marginLeft: 20 },
  footer: { color: C.muted, fontSize: 12, marginTop: 18, textAlign: "center", fontWeight: "700" },
  hint: { color: C.muted, fontSize: 13, textAlign: "center", marginTop: 18 },
  share: { backgroundColor: C.red, borderRadius: 14, paddingVertical: 15, alignItems: "center", marginTop: 10 },
  shareText: { color: "#fff", fontWeight: "800", fontSize: 17 },
  close: { alignItems: "center", padding: 14, marginTop: 4 },
  closeText: { color: C.red, fontWeight: "700", fontSize: 16 },
});
