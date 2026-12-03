/**
 * The website: just the tour builder (build free, pay for the code).
 * On a wide screen it sits in a phone-width column on the black board.
 */
import { useFonts } from "expo-font";
import { StyleSheet, View } from "react-native";
import { WebBuilder } from "./src/web/WebBuilder";
import { C } from "./src/theme";

export default function App() {
  // The departure-board lettering (served with the site, not from Google).
  const [fontsLoaded] = useFonts({ "Doto-Black": require("./assets/fonts/Doto-Black.ttf") });
  if (!fontsLoaded) return <View style={styles.page} />;
  return (
    <View style={styles.page}>
      <View style={styles.column}>
        <WebBuilder />
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  page: { flex: 1, backgroundColor: "#141310", alignItems: "center" },
  column: { flex: 1, width: "100%", maxWidth: 560, backgroundColor: C.bg, overflow: "hidden" },
});
