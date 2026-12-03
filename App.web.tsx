/**
 * The website: just the tour builder (build free, pay for the code).
 * The page fills the screen; each screen keeps its content to a readable width.
 */
import { useFonts } from "expo-font";
import { StyleSheet, View } from "react-native";
import { WebBuilder } from "./src/web/WebBuilder";
import { C } from "./src/theme";

export default function App() {
  // The pub-sign lettering (served with the site, not from Google).
  const [fontsLoaded] = useFonts({ DMSerifDisplay: require("./assets/fonts/DMSerifDisplay.ttf") });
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
  page: { flex: 1, backgroundColor: C.bg },
  column: { flex: 1, width: "100%", backgroundColor: C.bg },
});
