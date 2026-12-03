/**
 * A pop-up page (pick a station, pick a pub, change a train…).
 * Phones: the usual sheet that slides up over the screen.
 * Website: a centred card over a dimmed page, so it doesn't fill a big screen.
 */
import type { ReactNode } from "react";
import { Modal, Platform, Pressable, StyleSheet, View } from "react-native";
import { C } from "./theme";

export function Sheet({ onClose, children }: { onClose: () => void; children: ReactNode }) {
  if (Platform.OS !== "web") {
    return (
      <Modal animationType="slide" presentationStyle="pageSheet" visible onRequestClose={onClose}>
        {children}
      </Modal>
    );
  }
  return (
    <Modal transparent animationType="fade" visible onRequestClose={onClose}>
      <Pressable style={styles.backdrop} onPress={onClose} accessibilityLabel="Close">
        <Pressable style={styles.card} onPress={() => {}} accessible={false}>
          {children}
        </Pressable>
      </Pressable>
    </Modal>
  );
}

/** For the train picker's own bottom sheet: keep it card-width on a big screen. */
export const webSheetWidth = Platform.OS === "web" ? { width: "100%" as const, maxWidth: 620, alignSelf: "center" as const } : null;

const styles = StyleSheet.create({
  backdrop: { flex: 1, backgroundColor: "rgba(20,30,24,0.55)", alignItems: "center", justifyContent: "center", padding: 24 },
  card: {
    width: "100%",
    maxWidth: 620,
    height: "88%",
    maxHeight: 860,
    backgroundColor: C.bg,
    borderRadius: 18,
    overflow: "hidden",
    cursor: "auto",
  } as object,
});
