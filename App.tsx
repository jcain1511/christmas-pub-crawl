import { StatusBar } from "expo-status-bar";
import { useCallback, useEffect, useState } from "react";
import { getJoined, leaveTour, type Joined } from "./src/api";
import { clearAllAlerts } from "./src/notifications";
import { BuilderApp } from "./src/builder/BuilderApp";
import { CodeScreen } from "./src/CodeScreen";
import { LoadingScreen } from "./src/LoadingScreen";
import { TourScreen } from "./src/TourScreen";

/**
 * Mind the Pub.
 *
 * 1. Nothing is shown until a tour code is entered (CodeScreen).
 * 2. The admin code opens the tour as admin; the group code, read-only.
 * 3. The phone remembers the tour, so next time it opens straight to it.
 */
export default function App() {
  const [joined, setJoined] = useState<Joined | null | undefined>(undefined);
  // The tour builder preview, opened with a hidden code on the code screen.
  const [builder, setBuilder] = useState(false);

  useEffect(() => {
    getJoined().then((j) => {
      // Not on a tour: make sure no old tour alerts are left on the phone.
      if (!j) clearAllAlerts();
      setJoined(j);
    });
  }, []);

  const handleLeave = useCallback(async () => {
    const crawlId = joined?.crawlId;
    await clearAllAlerts();
    await leaveTour(crawlId);
    setJoined(null);
  }, [joined]);

  if (joined === undefined) {
    return (
      <LoadingScreen />
    );
  }

  if (!joined && builder) {
    return (
      <BuilderApp
        onExit={() => setBuilder(false)}
        onJoined={(j) => {
          setBuilder(false);
          setJoined(j);
        }}
      />
    );
  }

  if (!joined) {
    return (
      <>
        <StatusBar style="light" />
        <CodeScreen onJoined={setJoined} onBuilder={() => setBuilder(true)} />
      </>
    );
  }

  return (
    <TourScreen
      key={joined.crawlId + joined.role}
      crawlId={joined.crawlId}
      role={joined.role}
      onLeave={handleLeave}
    />
  );
}
