import type { ReactNode } from "react";
import { ActivityIndicator, Platform, Pressable, StyleSheet, Text, View, type ViewStyle } from "react-native";
import { C, DOT } from "../theme";

/** Small building blocks shared by the tour builder's screens. */

export const TOP = Platform.OS === "ios" ? 58 : 32;

export function Header(props: { title: string; sub?: string; onBack?: () => void; right?: ReactNode }) {
  return (
    <View style={ui.header}>
      {props.onBack ? (
        <Pressable onPress={props.onBack} hitSlop={12} accessibilityLabel="Back" style={ui.back}>
          <Text style={ui.backText}>‹</Text>
        </Pressable>
      ) : null}
      <View style={{ flex: 1 }}>
        <Text style={ui.title}>{props.title}</Text>
        {props.sub ? <Text style={ui.sub}>{props.sub}</Text> : null}
      </View>
      {props.right}
    </View>
  );
}

export function Button(props: {
  label: string;
  onPress: () => void;
  kind?: "main" | "green" | "ghost" | "danger";
  busy?: boolean;
  disabled?: boolean;
  style?: ViewStyle;
}) {
  const kind = props.kind ?? "main";
  const off = props.disabled || props.busy;
  return (
    <Pressable
      onPress={props.onPress}
      disabled={off}
      style={({ pressed }) => [ui.btn, ui[`btn_${kind}`], off && { opacity: 0.5 }, pressed && { opacity: 0.8 }, props.style]}
    >
      {props.busy ? (
        <ActivityIndicator color={kind === "ghost" ? C.ink : "#fff"} />
      ) : (
        <Text style={[ui.btnText, kind === "ghost" && { color: C.ink }, kind === "danger" && { color: C.bad }]}>{props.label}</Text>
      )}
    </Pressable>
  );
}

export function Section(props: { title: string; children: ReactNode; hint?: string }) {
  return (
    <View style={ui.section}>
      <Text style={ui.sectionTitle}>{props.title}</Text>
      {props.hint ? <Text style={ui.hint}>{props.hint}</Text> : null}
      {props.children}
    </View>
  );
}

/** − value + for times (15-minute steps) and minutes. */
export function Stepper(props: { label: string; value: string; onMinus: () => void; onPlus: () => void; disabled?: boolean }) {
  return (
    <View style={ui.stepRow}>
      <Text style={ui.stepLabel}>{props.label}</Text>
      <View style={ui.stepper}>
        <Pressable style={ui.stepBtn} onPress={props.onMinus} disabled={props.disabled} hitSlop={6}>
          <Text style={ui.stepBtnText}>−</Text>
        </Pressable>
        <Text style={ui.stepValue}>{props.value}</Text>
        <Pressable style={ui.stepBtn} onPress={props.onPlus} disabled={props.disabled} hitSlop={6}>
          <Text style={ui.stepBtnText}>+</Text>
        </Pressable>
      </View>
    </View>
  );
}

const tabular = { fontVariant: ["tabular-nums" as const] };

export const ui = StyleSheet.create({
  screen: { flex: 1, backgroundColor: C.bg },
  header: { flexDirection: "row", alignItems: "center", gap: 10, paddingTop: TOP, paddingHorizontal: 18, paddingBottom: 14, backgroundColor: C.red, borderBottomWidth: 4, borderBottomColor: C.yellow },
  back: { paddingRight: 4 },
  backText: { color: "#fff", fontSize: 34, fontWeight: "300", marginTop: -4 },
  title: { color: C.yellow, fontFamily: DOT, fontSize: 24, letterSpacing: 0.5, textShadowColor: "rgba(255,176,0,0.45)", textShadowRadius: 6, textShadowOffset: { width: 0, height: 0 } },
  sub: { color: C.headerSoft, marginTop: 2 },
  body: { padding: 18, paddingBottom: 60, gap: 14 },
  card: { backgroundColor: C.card, borderRadius: 14, padding: 14 },
  section: { gap: 8 },
  sectionTitle: { fontSize: 13, fontWeight: "800", color: C.muted, textTransform: "uppercase", letterSpacing: 0.6 },
  hint: { color: C.muted, fontSize: 13 },
  muted: { color: C.muted },
  error: { color: C.bad, fontWeight: "600" },
  input: {
    backgroundColor: "#fff",
    borderWidth: 1.5,
    borderColor: C.line,
    borderRadius: 12,
    paddingHorizontal: 14,
    height: 48,
    fontSize: 16,
    fontWeight: "500",
    color: C.ink,
  },
  btn: { borderRadius: 12, paddingVertical: 14, paddingHorizontal: 16, alignItems: "center", justifyContent: "center" },
  btn_main: { backgroundColor: C.red },
  btn_green: { backgroundColor: C.green },
  btn_ghost: { backgroundColor: C.card, borderWidth: 1.5, borderColor: C.line },
  btn_danger: { backgroundColor: "transparent" },
  btnText: { color: "#fff", fontSize: 16, fontWeight: "800" },
  stepRow: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", backgroundColor: C.card, borderRadius: 12, padding: 12 },
  stepLabel: { color: C.ink, fontWeight: "600", flex: 1 },
  stepper: { flexDirection: "row", alignItems: "center", gap: 10 },
  stepBtn: { width: 34, height: 34, borderRadius: 17, backgroundColor: C.red, alignItems: "center", justifyContent: "center" },
  stepBtnText: { color: "#fff", fontSize: 20, fontWeight: "800", marginTop: -2 },
  stepValue: { minWidth: 64, textAlign: "center", fontWeight: "800", color: C.ink, ...tabular },
  tabular,
});
