import { StatusBar } from "expo-status-bar";
import { useEffect, useRef, useState } from "react";
import { Animated, Dimensions, Easing, StyleSheet, Text, View } from "react-native";
import { C } from "./theme";

const LINES = [
  "Checking the trains…",
  "Polishing the pint glasses…",
  "Untangling the fairy lights…",
  "Finding Santa a seat…",
  "Warming up the mulled wine…",
  "Asking the guard nicely…",
];

/** Christmassy loading screen: a little train pulls a pint across the screen (the 🚂 emoji faces left). */
export function LoadingScreen({ message }: { message?: string }) {
  const { width } = Dimensions.get("window");
  const chug = useRef(new Animated.Value(0)).current;
  const bob = useRef(new Animated.Value(0)).current;
  const [line, setLine] = useState(0);

  useEffect(() => {
    const a = Animated.loop(
      Animated.timing(chug, { toValue: 1, duration: 3200, easing: Easing.linear, useNativeDriver: true })
    );
    const b = Animated.loop(
      Animated.sequence([
        Animated.timing(bob, { toValue: 1, duration: 260, useNativeDriver: true }),
        Animated.timing(bob, { toValue: 0, duration: 260, useNativeDriver: true }),
      ])
    );
    a.start();
    b.start();
    const t = setInterval(() => setLine((l) => (l + 1) % LINES.length), 1800);
    return () => {
      a.stop();
      b.stop();
      clearInterval(t);
    };
  }, [chug, bob]);

  const x = chug.interpolate({ inputRange: [0, 1], outputRange: [width + 20, -170] });
  const y = bob.interpolate({ inputRange: [0, 1], outputRange: [0, -3] });

  return (
    <View style={styles.screen}>
      <StatusBar style="light" />
      <Text style={styles.snow}>❄️   ✨   ❄️   ✨   ❄️</Text>
      <Text style={styles.title}>🎅 Christmas Pub Crawl</Text>
      <View style={styles.track}>
        <Animated.Text style={[styles.train, { transform: [{ translateX: x }, { translateY: y }] }]}>🚂🚃🍺</Animated.Text>
        <View style={styles.rails} />
      </View>
      <Text style={styles.line}>{message ?? LINES[line]}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: C.red, alignItems: "center", justifyContent: "center", padding: 24 },
  snow: { fontSize: 18, letterSpacing: 2, marginBottom: 18, opacity: 0.9 },
  title: { color: "#fff", fontSize: 26, fontWeight: "900", textAlign: "center" },
  track: { width: "100%", height: 70, justifyContent: "flex-end", marginTop: 28, overflow: "hidden" },
  train: { position: "absolute", bottom: 10, fontSize: 38 },
  rails: { height: 4, backgroundColor: C.gold, borderRadius: 2, opacity: 0.8 },
  line: { color: "#FBE3E3", fontSize: 16, fontWeight: "600", marginTop: 22, textAlign: "center" },
});
