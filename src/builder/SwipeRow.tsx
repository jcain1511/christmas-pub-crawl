import { useRef, type ReactNode } from "react";
import { Animated, PanResponder, Pressable, StyleSheet, Text, View } from "react-native";

export interface SwipeAction {
  label: string;
  color: string;
  onPress: () => void;
}

const ACTION_WIDTH = 86;

/**
 * A card you can swipe left to reveal buttons behind it (like Mail on an iPhone).
 * Swipe back, or tap a button, to close it.
 */
export function SwipeRow({ children, actions }: { children: ReactNode; actions: SwipeAction[] }) {
  const x = useRef(new Animated.Value(0)).current;
  const isOpen = useRef(false);
  const width = actions.length * ACTION_WIDTH;
  const widthRef = useRef(width);
  widthRef.current = width;

  const settle = (open: boolean) => {
    isOpen.current = open;
    Animated.spring(x, { toValue: open ? -widthRef.current : 0, useNativeDriver: true, bounciness: 0, speed: 18 }).start();
  };

  const pan = useRef(
    PanResponder.create({
      // Only take over clearly sideways drags, so scrolling the list still works.
      onMoveShouldSetPanResponder: (_e, g) => Math.abs(g.dx) > 10 && Math.abs(g.dx) > Math.abs(g.dy) * 1.5,
      onPanResponderTerminationRequest: () => false,
      onPanResponderMove: (_e, g) => {
        const start = isOpen.current ? -widthRef.current : 0;
        x.setValue(Math.min(0, Math.max(-widthRef.current - 24, start + g.dx)));
      },
      onPanResponderRelease: (_e, g) => {
        const start = isOpen.current ? -widthRef.current : 0;
        settle(start + g.dx < -widthRef.current / 2 || g.vx < -0.5);
      },
      onPanResponderTerminate: () => settle(isOpen.current),
    })
  ).current;

  if (!actions.length) return <>{children}</>;
  return (
    <View>
      <View style={[styles.actions, { width }]}>
        {actions.map((a) => (
          <Pressable
            key={a.label}
            onPress={() => {
              settle(false);
              a.onPress();
            }}
            style={({ pressed }) => [styles.action, { backgroundColor: a.color }, pressed && { opacity: 0.8 }]}
            accessibilityRole="button"
          >
            <Text style={styles.actionText}>{a.label}</Text>
          </Pressable>
        ))}
      </View>
      <Animated.View style={{ transform: [{ translateX: x }] }} {...pan.panHandlers}>
        {children}
      </Animated.View>
    </View>
  );
}

const styles = StyleSheet.create({
  actions: {
    position: "absolute",
    right: 0,
    top: 0,
    bottom: 0,
    flexDirection: "row",
    borderRadius: 14,
    overflow: "hidden",
  },
  action: { width: ACTION_WIDTH, alignItems: "center", justifyContent: "center", paddingHorizontal: 6 },
  actionText: { color: "#fff", fontWeight: "800", fontSize: 15, textAlign: "center" },
});
