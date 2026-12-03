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
  red: "#1C1B18", // board charcoal (headers, buttons, links)
  redDark: "#2E2C27",
  board: "#0D0D0B", // the lit board itself
  yellow: "#FFB000", // dot-matrix amber
  headerSoft: "#BDB5A0", // quieter text on the board
  green: "#1E8E4E", // on time / done
  greenSoft: "#E1F3E7",
  gold: "#F2B300", // "up next" highlights
  goldSoft: "#FFF5CC",
  line: "#E4DED2",
  amber: "#D98200", // delays
  bad: "#C53B3B", // cancellations and errors
};

/** Departure-board dot-matrix lettering (Doto, SIL Open Font Licence, bundled in the app). */
export const DOT = "Doto-Black";

/** Monospace fallback lettering. */
export const MONO = Platform.select({ ios: "Menlo", android: "monospace", default: "monospace" });
