/**
 * Pub-sign pieces: a racing-green board with a brass frame, and sign
 * lettering in cream.
 */
import { useEffect, useRef, useState, type ReactNode } from "react";
import { Animated, Easing, StyleSheet, Text, View, type StyleProp, type TextStyle, type ViewStyle } from "react-native";
import { C, SIGN } from "./theme";

export function Board({ children, style }: { children: ReactNode; style?: StyleProp<ViewStyle> }) {
  return (
    <View style={[styles.casing, style]}>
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
    <Text numberOfLines={numberOfLines} style={[dim ? styles.dim : styles.dot, style]}>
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
  casing: { backgroundColor: C.board, borderRadius: 14, padding: 5 },
  face: { borderWidth: 1.5, borderColor: C.yellow, borderRadius: 10, paddingHorizontal: 16, paddingVertical: 14, gap: 6 },
  dot: { fontFamily: SIGN, color: C.cream, fontSize: 19 },
  dim: { color: C.headerSoft, fontSize: 13 },
  ticker: { overflow: "hidden", height: 24, justifyContent: "center" },
  tickerText: { fontSize: 16, flexShrink: 0 },
});
