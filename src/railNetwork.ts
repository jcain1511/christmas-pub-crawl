import AsyncStorage from "@react-native-async-storage/async-storage";
import { addRailLinks } from "./rail";
import { supabase } from "./supabase";

/**
 * Loads the region's railway links (worked out from the timetable) once,
 * keeps them on the phone for a day, and adds them to the route map.
 */
const KEY = "mtp.railLinks.v1";
let loaded: Promise<boolean> | null = null;

export function loadRailNetwork(): Promise<boolean> {
  loaded ??= (async () => {
    try {
      const raw = await AsyncStorage.getItem(KEY);
      if (raw) {
        const saved = JSON.parse(raw) as { at: number; links: { a: string; b: string }[] };
        addRailLinks(saved.links);
        if (Date.now() - saved.at < 86_400_000) return true;
      }
      const { data, error } = await supabase.rpc("rail_edges");
      if (error || !data) {
        if (error) console.warn("Railway links not loaded", error.message);
        return !!raw;
      }
      const links = (data as { a: string; b: string }[]).map((r) => ({ a: r.a.trim(), b: r.b.trim() }));
      addRailLinks(links);
      AsyncStorage.setItem(KEY, JSON.stringify({ at: Date.now(), links })).catch(() => {});
      return true;
    } catch {
      return false;
    }
  })();
  const attempt = loaded;
  // Didn't work (no signal, or the database update not run yet)? Try again next time.
  attempt.then((ok) => {
    if (!ok && loaded === attempt) loaded = null;
  });
  return attempt;
}
