import { useEffect, useRef, useState, type ComponentRef, type ReactNode } from "react";
import { Animated, PanResponder, Pressable, StyleSheet, Text, View } from "react-native";

export interface SwipeAction {
  label: string;
  icon: string;
  color: string;
  /** Text colour on the button (white unless the colour is light). */
  textColor?: string;
  onPress: () => void;
}

const ACTION_WIDTH = 78;

/* ---- Only one row open at a time; tapping elsewhere closes it ---------------- */

type OpenRow = { close: () => void; contains: (x: number, y: number) => boolean };
let openRow: OpenRow | null = null;

/** Close the open row, unless the touch is on it (put on the list's outer View as a capture handler). */
export function closeSwipeRowsOutside(pageX: number, pageY: number) {
  if (openRow && !openRow.contains(pageX, pageY)) openRow.close();
}
/** Close whichever row is open (e.g. when the list scrolls). */
export function closeSwipeRows() {
  openRow?.close();
}

/**
 * A card you can swipe left to reveal buttons behind it (like Mail on an iPhone).
 * Swipe back, tap the card, tap anywhere else or scroll to close it.
 */
export function SwipeRow({
  children,
  actions,
  onSwiping,
}: {
  children: ReactNode;
  actions: SwipeAction[];
  /** Called with true while a sideways swipe is under way (so the list can stop scrolling), then false. */
  onSwiping?: (active: boolean) => void;
}) {
  const onSwipingRef = useRef(onSwiping);
  onSwipingRef.current = onSwiping;
  const x = useRef(new Animated.Value(0)).current;
  const isOpen = useRef(false);
  const [openNow, setOpenNow] = useState(false);
  const box = useRef<ComponentRef<typeof View>>(null);
  const rect = useRef({ x: 0, y: 0, w: 0, h: 0 });
  const width = actions.length * ACTION_WIDTH;
  const widthRef = useRef(width);
  widthRef.current = width;

  const self = useRef<OpenRow>({
    close: () => settle(false),
    contains: (px, py) => px >= rect.current.x && px <= rect.current.x + rect.current.w && py >= rect.current.y && py <= rect.current.y + rect.current.h,
  }).current;

  function settle(open: boolean) {
    if (open) {
      if (openRow && openRow !== self) openRow.close();
      openRow = self;
      box.current?.measureInWindow((rx, ry, w, h) => (rect.current = { x: rx, y: ry, w, h }));
    } else if (openRow === self) {
      openRow = null;
    }
    isOpen.current = open;
    setOpenNow(open);
    Animated.spring(x, { toValue: open ? -widthRef.current : 0, useNativeDriver: true, bounciness: 0, speed: 18 }).start();
  }
  useEffect(() => () => void (openRow === self && (openRow = null)), [self]);

  const pan = useRef(
    PanResponder.create({
      // Claim sideways drags early (before the list starts scrolling); up/down still scrolls.
      onMoveShouldSetPanResponderCapture: (_e, g) => Math.abs(g.dx) > 5 && Math.abs(g.dx) > Math.abs(g.dy),
      onMoveShouldSetPanResponder: (_e, g) => Math.abs(g.dx) > 5 && Math.abs(g.dx) > Math.abs(g.dy),
      onPanResponderTerminationRequest: () => false,
      onPanResponderGrant: () => {
        onSwipingRef.current?.(true);
        if (openRow && openRow !== self) openRow.close();
      },
      onPanResponderMove: (_e, g) => {
        const start = isOpen.current ? -widthRef.current : 0;
        x.setValue(Math.min(0, Math.max(-widthRef.current - 24, start + g.dx)));
      },
      onPanResponderRelease: (_e, g) => {
        onSwipingRef.current?.(false);
        const start = isOpen.current ? -widthRef.current : 0;
        settle(start + g.dx < -widthRef.current / 2 || g.vx < -0.5);
      },
      onPanResponderTerminate: () => {
        onSwipingRef.current?.(false);
        settle(isOpen.current);
      },
    })
  ).current;

  if (!actions.length) return <>{children}</>;

  // The buttons only show as the card slides, so they never peek through it.
  const reveal = x.interpolate({ inputRange: [-24, 0], outputRange: [1, 0], extrapolate: "clamp" });
  return (
    <View ref={box} collapsable={false}>
      <Animated.View style={[styles.actions, { width, opacity: reveal }]}>
        {actions.map((a, i) => (
          <Pressable
            key={a.label}
            onPress={() => {
              settle(false);
              a.onPress();
            }}
            style={({ pressed }) => [
              styles.action,
              { backgroundColor: a.color },
              i === actions.length - 1 && styles.lastAction,
              pressed && { opacity: 0.8 },
            ]}
            accessibilityRole="button"
            accessibilityLabel={a.label}
          >
            <Text style={styles.actionIcon}>{a.icon}</Text>
            <Text style={[styles.actionText, a.textColor ? { color: a.textColor } : null]}>{a.label}</Text>
          </Pressable>
        ))}
      </Animated.View>
      <Animated.View style={{ transform: [{ translateX: x }] }} {...pan.panHandlers}>
        {children}
        {/* While open, a tap on the card just closes it (rather than opening the tour). */}
        {openNow && <Pressable onPress={() => settle(false)} style={StyleSheet.absoluteFill} accessibilityLabel="Close" />}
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
    // Square where the card slides over it; rounded only on the outside edge, like the card.
    borderTopRightRadius: 14,
    borderBottomRightRadius: 14,
    overflow: "hidden",
  },
  action: { width: ACTION_WIDTH, alignItems: "center", justifyContent: "center", gap: 4 },
  lastAction: { borderTopRightRadius: 14, borderBottomRightRadius: 14 },
  actionIcon: { fontSize: 20 },
  actionText: { color: "#fff", fontWeight: "700", fontSize: 13, letterSpacing: 0.3 },
});
