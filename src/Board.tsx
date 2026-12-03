/**
 * Departure-board pieces: a lit board in its casing, and amber dot-matrix
 * text with a faint glow, like the boards on the platform.
 */
import { useEffect, useRef, useState, type ReactNode } from "react";
import { Animated, Easing, StyleSheet, Text, View, type StyleProp, type TextStyle, type ViewStyle } from "react-native";
import { C, DOT } from "./theme";

export function Board({ children, style }: { children: ReactNode; style?: StyleProp<ViewStyle> }) {
  return (
    <View style={[styles.casing, style]}>
      <View style={styles.bolts}>
        <View style={styles.bolt} />
        <View style={styles.bolt} />
      </View>
      <View style={styles.face}>{children}</View>
    </View>
  );
}

export function Dot({
  children,
  style,
  dim,
  numberOfLines,
}: {
  children: ReactNode;
  style?: StyleProp<TextStyle>;
  dim?: boolean;
  numberOfLines?: number;
}) {
  return (
    <Text numberOfLines={numberOfLines} style={[styles.dot, dim && styles.dim, style]}>
      {children}
    </Text>
  );
}

/** The "Calling at:" line that scrolls along the bottom of the board. */
export function CallingAt({ stops }: { stops: string[] }) {
  const text = `Calling at: ${listOf(stops)}`;
  const [box, setBox] = useState(0);
  const [w, setW] = useState(0);
  const x = useRef(new Animated.Value(0)).current;
  useEffect(() => {
    if (!box || !w) return;
    x.setValue(box);
    const loop = Animated.loop(
      Animated.timing(x, { toValue: -w, duration: ((box + w) / 45) * 1000, easing: Easing.linear, useNativeDriver: true })
    );
    loop.start();
    return () => loop.stop();
  }, [box, w, x]);
  return (
    <View style={styles.ticker} onLayout={(e) => setBox(e.nativeEvent.layout.width)}>
      <Animated.View style={{ flexDirection: "row", transform: [{ translateX: x }] }}>
        <Text numberOfLines={1} onLayout={(e) => setW(e.nativeEvent.layout.width)} style={[styles.dot, styles.tickerText]}>
          {text}
        </Text>
      </Animated.View>
    </View>
  );
}

export function listOf(names: string[]): string {
  if (names.length <= 1) return names[0] ?? "";
  return `${names.slice(0, -1).join(", ")} and ${names[names.length - 1]}`;
}

const styles = StyleSheet.create({
  casing: { backgroundColor: "#2E2C27", borderRadius: 12, padding: 6, paddingTop: 4 },
  bolts: { flexDirection: "row", justifyContent: "space-between", paddingHorizontal: 6, marginBottom: 3 },
  bolt: { width: 5, height: 5, borderRadius: 3, backgroundColor: "#55524A" },
  face: { backgroundColor: C.board, borderRadius: 7, paddingHorizontal: 14, paddingVertical: 12, gap: 6 },
  dot: {
    fontFamily: DOT,
    color: C.yellow,
    fontSize: 18,
    letterSpacing: 0.5,
    textShadowColor: "rgba(255,176,0,0.45)",
    textShadowRadius: 6,
    textShadowOffset: { width: 0, height: 0 },
  },
  dim: { color: "#8F7A45", textShadowRadius: 0 },
  ticker: { overflow: "hidden", height: 24, justifyContent: "center" },
  tickerText: { fontSize: 16, flexShrink: 0 },
});
