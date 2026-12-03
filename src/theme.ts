import { Platform } from "react-native";

/**
 * Chugalong palette shared by every screen — pub heritage: racing green,
 * cream and brass, like a classic pub sign.
 * (Key names are kept from the Christmas version so the screens didn't need
 * rewriting: `red` is now racing green; real errors use `bad`.)
 */
export const C = {
  bg: "#F4EEE1", // pub cream
  card: "#FFFDF8",
  ink: "#1F2A22",
  muted: "#6E6A5C",
  red: "#1F4D3A", // racing green (headers, buttons, links)
  redDark: "#173B2C",
  board: "#1F4D3A", // the pub sign
  cream: "#F4EEE1", // lettering on the sign
  yellow: "#C9A227", // brass
  headerSoft: "#D9CFA8", // quieter text on green
  green: "#2E7D4F", // on time / done
  greenSoft: "#E3F0E6",
  gold: "#C9A227", // "up next" highlights
  goldSoft: "#F6EDD0",
  line: "#E2D9C3",
  amber: "#C77700", // delays
  bad: "#B3362C", // cancellations and errors
};

/** On the website: keep reading content to a comfortable width in the middle of a big screen. */
export const WEB_COLUMN =
  Platform.OS === "web" ? ({ width: "100%", maxWidth: 680, alignSelf: "center" } as const) : ({} as const);

/** Pub-sign lettering (DM Serif Display, SIL Open Font Licence, bundled in the app). */
export const SIGN = "DMSerifDisplay";

/** Monospace fallback lettering. */
export const MONO = Platform.select({ ios: "Menlo", android: "monospace", default: "monospace" });
