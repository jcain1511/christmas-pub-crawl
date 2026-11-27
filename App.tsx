import { StatusBar } from "expo-status-bar";
import { useCallback, useEffect, useState } from "react";
import { forgetJoined, getJoined, leaveTour, rememberJoined, type Joined } from "./src/api";
import { clearAllAlerts } from "./src/notifications";
import { BuilderApp, type BuilderStart } from "./src/builder/BuilderApp";
import { getAccount } from "./src/builder/builderApi";
import { CodeScreen } from "./src/CodeScreen";
import { LoadingScreen } from "./src/LoadingScreen";
import { TourScreen } from "./src/TourScreen";

/**
 * Mind the Pub.
 *
 * 1. Nothing is shown until a tour code is entered (CodeScreen).
 * 2. The admin code opens the tour as admin; the group code, read-only.
 * 3. The phone remembers the tour, so next time it opens straight to it.
 *
 * Builder preview (hidden code): sign in to build tours; tours you join while
 * signed in also appear under My tours.
 */
export default function App() {
  const [joined, setJoined] = useState<Joined | null | undefined>(undefined);
  // The tour builder preview, opened with a hidden code on the code screen.
  const [builder, setBuilder] = useState<null | BuilderStart>(null);
  // Signed in with a proper account (not just a tour code)?
  const [hasAccount, setHasAccount] = useState(false);

  useEffect(() => {
    getJoined().then((j) => {
      // Not on a tour: make sure no old tour alerts are left on the phone.
      if (!j) clearAllAlerts();
      setJoined(j);
    });
    getAccount().then((a) => setHasAccount(!!a));
  }, []);

  const handleLeave = useCallback(async () => {
    const crawlId = joined?.crawlId;
    await clearAllAlerts();
    await leaveTour(crawlId);
    setJoined(null);
    if (hasAccount) setBuilder("tours");
  }, [joined, hasAccount]);

  // Accounts: back to My tours without leaving the tour.
  const handleBack = useCallback(async () => {
    await clearAllAlerts();
    await forgetJoined();
    setJoined(null);
    setBuilder("tours");
  }, []);

  if (joined === undefined) {
    return <LoadingScreen />;
  }

  if (!joined && builder) {
    return (
      <BuilderApp
        start={builder}
        onExit={() => setBuilder(null)}
        onAccount={(a) => setHasAccount(!!a)}
        onJoined={(j) => {
          rememberJoined(j);
          setBuilder(null);
          setJoined(j);
        }}
      />
    );
  }

  if (!joined) {
    return (
      <>
        <StatusBar style="light" />
        <CodeScreen onJoined={setJoined} onBuilder={() => setBuilder("landing")} />
      </>
    );
  }

  return (
    <TourScreen
      key={joined.crawlId + joined.role}
      crawlId={joined.crawlId}
      role={joined.role}
      onLeave={handleLeave}
      onBack={hasAccount ? handleBack : undefined}
      onChooseTrains={
        hasAccount
          ? async () => {
              const id = joined.crawlId;
              await clearAllAlerts();
              await forgetJoined();
              setJoined(null);
              setBuilder({ editId: id, page: "trains" });
            }
          : undefined
      }
    />
  );
}
