import { Platform } from "react-native";

/**
 * Chugalong palette shared by every screen — the black and yellow
 * "Calling at" departure-board look, with light cards for reading.
 * (Key names are kept from the Christmas version so the screens didn't need
 * rewriting: `red` is now board black; real errors use `bad`.)
 */
export const C = {
  bg: "#F3F0E8", // warm off-white
  card: "#FFFFFF",
  ink: "#141414",
  muted: "#6B675E",
  red: "#111111", // board black (headers, buttons, links)
  redDark: "#2A2A2A",
  yellow: "#FFC20E", // dot-matrix yellow
  headerSoft: "#C9C2AA", // quieter text on the black board
  green: "#1E8E4E", // on time / done
  greenSoft: "#E1F3E7",
  gold: "#F2B300", // "up next" highlights
  goldSoft: "#FFF5CC",
  line: "#E4DED2",
  amber: "#D98200", // delays
  bad: "#C53B3B", // cancellations and errors
};

/** Board-style lettering. */
export const MONO = Platform.select({ ios: "Menlo", android: "monospace", default: "monospace" });
