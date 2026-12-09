import { useEffect, useMemo, useRef } from "react";
import { Animated, Dimensions, Easing, Modal, Pressable, StyleSheet, Text, View } from "react-native";
import { C } from "./theme";

/**
 * "Stop complete!" celebration, shown when the app finds pubs the admin has
 * ticked off since this phone last looked. Tap anywhere to close.
 */
export function Celebration(props: {
  pubs: string[];
  doneCount: number;
  total: number;
  onClose: () => void;
  /** At the end of the tour: open the day's round-up. */
  onRoundUp?: () => void;
}) {
  const { pubs, doneCount, total, onClose, onRoundUp } = props;
  const finished = doneCount >= total;
  const pop = useRef(new Animated.Value(0)).current;
  const { width, height } = Dimensions.get("window");

  const pieces = useMemo(
    () =>
      Array.from({ length: 28 }, (_, i) => ({
        emoji: ["🍺", "🎄", "⭐", "❄️", "🎅", "✨", "🍻"][i % 7],
        x: Math.random() * (width - 30),
        delay: Math.random() * 900,
        duration: 2200 + Math.random() * 1600,
        size: 20 + Math.random() * 18,
        fall: new Animated.Value(0),
      })),
    [width]
  );

  useEffect(() => {
    Animated.spring(pop, { toValue: 1, friction: 4, tension: 80, useNativeDriver: true }).start();
    pieces.forEach((p) =>
      Animated.loop(
        Animated.timing(p.fall, {
          toValue: 1,
          duration: p.duration,
          delay: p.delay,
          easing: Easing.linear,
          useNativeDriver: true,
        })
      ).start()
    );
  }, [pop, pieces]);

  const title = finished ? "🎉 Tour complete! 🎉" : pubs.length > 1 ? `${pubs.length} pubs complete!` : "Pub complete!";
  const subtitle = finished
    ? "Every pub done. Merry Christmas, legends! 🎅"
    : pubs.length > 1
    ? pubs.join(" · ")
    : pubs[0];

  return (
    <Modal transparent animationType="fade" visible onRequestClose={onClose}>
      <Pressable style={styles.backdrop} onPress={onClose} accessibilityLabel="Close celebration">
        {pieces.map((p, i) => (
          <Animated.Text
            key={i}
            style={[
              styles.piece,
              {
                left: p.x,
                fontSize: p.size,
                transform: [
                  { translateY: p.fall.interpolate({ inputRange: [0, 1], outputRange: [-60, height + 60] }) },
                  { rotate: p.fall.interpolate({ inputRange: [0, 1], outputRange: ["0deg", "360deg"] }) },
                ],
              },
            ]}
          >
            {p.emoji}
          </Animated.Text>
        ))}

        <Animated.View style={[styles.card, { transform: [{ scale: pop }] }]}>
          <Text style={styles.big}>{finished ? "🏆" : "🍺"}</Text>
          <Text style={styles.title}>{title}</Text>
          <Text style={styles.pub}>{subtitle}</Text>
          <View style={styles.progressTrack}>
            <View style={[styles.progressFill, { width: `${Math.round((doneCount / Math.max(1, total)) * 100)}%` }]} />
          </View>
          <Text style={styles.count}>
            {doneCount} of {total} pubs done
          </Text>
          {finished && onRoundUp ? (
            <Pressable onPress={onRoundUp} style={styles.roundUp} accessibilityRole="button">
              <Text style={styles.roundUpText}>🏆 See your day in numbers</Text>
            </Pressable>
          ) : (
            <Text style={styles.tap}>Tap to carry on 🎄</Text>
          )}
        </Animated.View>
      </Pressable>
    </Modal>
  );
}

const styles = StyleSheet.create({
  backdrop: { flex: 1, backgroundColor: "rgba(40,10,10,0.72)", alignItems: "center", justifyContent: "center", padding: 28 },
  piece: { position: "absolute", top: 0 },
  card: {
    backgroundColor: C.bg,
    borderRadius: 24,
    paddingVertical: 28,
    paddingHorizontal: 24,
    alignItems: "center",
    width: "100%",
    borderWidth: 4,
    borderColor: C.gold,
  },
  big: { fontSize: 72 },
  title: { fontSize: 26, fontWeight: "900", color: C.red, marginTop: 6, textAlign: "center" },
  pub: { fontSize: 17, fontWeight: "700", color: C.ink, marginTop: 8, textAlign: "center" },
  progressTrack: { height: 10, backgroundColor: C.line, borderRadius: 5, alignSelf: "stretch", marginTop: 18, overflow: "hidden" },
  progressFill: { height: 10, backgroundColor: C.green, borderRadius: 5 },
  count: { color: C.green, fontWeight: "800", marginTop: 8 },
  tap: { color: C.muted, marginTop: 16, fontSize: 13 },
  roundUp: { backgroundColor: C.red, borderRadius: 14, paddingVertical: 13, paddingHorizontal: 18, marginTop: 18 },
  roundUpText: { color: "#fff", fontWeight: "800", fontSize: 16 },
});
