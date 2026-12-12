import AsyncStorage from "@react-native-async-storage/async-storage";
import Constants from "expo-constants";
import * as Device from "expo-device";
import * as Notifications from "expo-notifications";
import { Platform } from "react-native";
import { formatHHMM, mins, type Connection, type Plan, type Schedule } from "../engine/schedule";
import { supabase } from "./supabase";

/**
 * Notifications.
 *
 * EVERYONE: "10 minutes" and "Leave now" alerts for each pub. These are
 * scheduled on the phone itself from the live timetable, so they fire even
 * with no signal, and they're re-scheduled whenever the timetable changes.
 *
 * ADMINS: train delay / cancellation alerts, sent by the server (the
 * live-trains function) to the push tokens registered here.
 */

Notifications.setNotificationHandler({
  handleNotification: async () => ({
    shouldShowBanner: true,
    shouldShowList: true,
    shouldPlaySound: true,
    shouldSetBadge: false,
  }),
});

const CHANNEL = "tour-alerts";
/** Android fixes a channel's sound when it's created, so each custom sound gets its own channel. */
const LEAVE_CHANNEL = "leave-now-v1";
const TEN_CHANNEL = "ten-minutes-v1";

/**
 * Custom sounds are built into the real app. Expo Go can't play them, so it
 * uses the default sound while testing.
 */
const inExpoGo = Constants.executionEnvironment === "storeClient";
const SOUNDS = {
  leaveNow: inExpoGo ? "default" : "leave_now.wav",
  tenMinutes: inExpoGo ? "default" : "ten_minutes.wav",
};

export async function ensurePermission(): Promise<boolean> {
  try {
    if (Platform.OS === "android") {
      await Notifications.setNotificationChannelAsync(CHANNEL, {
        name: "Tour alerts",
        importance: Notifications.AndroidImportance.HIGH,
        sound: "default",
      });
      await Notifications.setNotificationChannelAsync(LEAVE_CHANNEL, {
        name: "Time to leave",
        importance: Notifications.AndroidImportance.HIGH,
        sound: SOUNDS.leaveNow,
      });
      await Notifications.setNotificationChannelAsync(TEN_CHANNEL, {
        name: "10-minute warning",
        importance: Notifications.AndroidImportance.HIGH,
        sound: SOUNDS.tenMinutes,
      });
    }
    const current = await Notifications.getPermissionsAsync();
    if (current.granted) return true;
    const asked = await Notifications.requestPermissionsAsync();
    return asked.granted;
  } catch {
    return false;
  }
}

/* ------------------------------------------------------------------ */
/* Leave alerts (everyone)                                             */
/* ------------------------------------------------------------------ */

/** Notification titles (tests use the same wording with "Test:" in front). */
const TITLES = {
  tenMinutes: "⏰ 10 minute warning! 🍺",
  leaveNow: "🚶 LEAVE NOW! 🎅",
  trainChanged: "🚆 Your train time has changed",
};

const SIG_KEY = (tourId: string) => `mtp.alerts.${tourId}`;
/** When each pub's 10-minute warning was due (ms), so a moved time can't skip it. */
const TEN_KEY = (tourId: string, date: string) => `mtp.alerts.ten.${tourId}.${date}`;

/** What happened the last time alerts were set up on this phone (shown by "Check"). */
let lastSync: { wanted: number; scheduled: number; error: string | null } | null = null;
/** The alerts set up last time, so "Test" can use the real next pub and train. */
let lastAlerts: { id: string; when: Date; body: string }[] = [];

/** Is this queued notification one of this tour's alerts? (Expo Go may add a prefix to ids.) */
function isTourAlert(n: Notifications.NotificationRequest, tourId: string): boolean {
  return n.identifier.includes(tourId) || (n.content.data as { tourId?: string } | null)?.tourId === tourId;
}

/** "2026-12-12" for a date, in the phone's own time zone (UK). */
function localDate(d: Date): string {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

/** Turn "2026-12-12" + minutes-from-midnight into a real Date (phone's local time = UK). */
function at(crawlDate: string, minutes: number): Date {
  const [y, m, d] = crawlDate.split("-").map(Number);
  return new Date(y, m - 1, d, 0, 0, 0, 0 + minutes * 60_000);
}

/**
 * (Re)schedule the 10-minute and leave-now alerts for every pub not yet
 * ticked off. Only touches the phone's alerts if the times actually changed.
 */
export async function syncLeaveAlerts(args: {
  tourId: string;
  crawlDate: string;
  plan: Plan;
  schedule: Schedule;
  done: Record<string, boolean>;
  stationNames: Record<string, string>;
  force?: boolean;
}): Promise<void> {
  const { tourId, crawlDate, plan, schedule, done, stationNames, force } = args;
  if (stopped) return;
  const now = Date.now();

  // Alerts only on the tour day itself. Before then, clear any that were set
  // and wait: opening the app on the day sets them from that day's live times.
  if (crawlDate !== localDate(new Date())) {
    await clearLeaveAlerts(tourId);
    lastAlerts = [];
    lastSync = { wanted: 0, scheduled: 0, error: null };
    return;
  }

  const alerts: { id: string; when: Date; title: string; body: string; sound: string; channel: string }[] = [];
  // Per pub: when the 10-minute warning is/was due and the leave time it gave, and when
  // "Leave now" is/was due. Once an alert has gone off it isn't sent again for a small
  // change: only if the leave time moves by more than 5 minutes.
  type Sent = { ten?: number; tenLeave?: number; go?: number };
  const raw: Record<string, number | Sent> = JSON.parse((await AsyncStorage.getItem(TEN_KEY(tourId, crawlDate)).catch(() => null)) ?? "{}");
  const sent: Record<string, Sent> = {};
  for (const [k, v] of Object.entries(raw)) sent[k] = typeof v === "number" ? { ten: v } : v;
  const BIG = 5; // minutes
  const nowAlerts: typeof alerts = [];
  plan.nodes.forEach((node, i) => {
    if (node.type !== "pub" || done[node.id]) return;
    const leave = schedule.nodes[i].leave;
    const out = plan.connections[i] as Connection | undefined;
    if (leave == null || !out || out.kind !== "train") return;
    const dep = schedule.connections[i].dep;
    const station = stationNames[out.train.fromCrs] ?? out.train.fromCrs;
    const where = node.name.startsWith("Pub to choose") ? `the pub in ${node.town ?? "town"}` : node.name;
    const rec = (sent[node.id] ??= {});

    const target = at(crawlDate, leave - 10).getTime();
    const leaveNow = at(crawlDate, leave);
    const body = `Leave ${where} at ${formatHHMM(leave)} for the ${formatHHMM(dep)} from ${station}.`;
    const sendNow = (change?: { from: number }) => {
      if (leaveNow.getTime() - now <= 2 * 60_000) return;
      nowAlerts.push({
        id: `mtp_${tourId}_${node.id}_10now`,
        when: new Date(now + 2000),
        // After the 10-minute warning has already gone off, don't send a second one (times can
        // keep shifting): just say the train's changed, with the phone's normal sound.
        title: change ? TITLES.trainChanged : TITLES.tenMinutes,
        sound: change ? "default" : SOUNDS.tenMinutes,
        channel: change ? CHANNEL : TEN_CHANNEL,
        body: change
          ? `Check the app for the latest times, and be ready to leave ${where} any minute. We'll tell you when it's time to go.`
          : body,
      });
      rec.ten = now;
      rec.tenLeave = leave;
    };

    if (rec.ten != null && rec.ten <= now) {
      // Already gone off: nothing more from the phone. If the leave time then moves by over
      // 5 minutes, the server sends everyone "your train time has changed" (it can reach
      // locked phones, and sending it from one place means nobody gets it twice).
    } else {
      // Not gone off yet. Anchor it: small shifts (live delays flickering by a minute or two)
      // don't move it; a real change (over 5 minutes, e.g. a different train) re-times it.
      const keep = rec.ten != null && Math.abs(rec.ten - target) <= BIG * 60_000;
      const due = keep ? rec.ten! : target;
      if (due > now) {
        alerts.push({
          id: `mtp_${tourId}_${node.id}_10`,
          when: new Date(due),
          title: TITLES.tenMinutes,
          sound: SOUNDS.tenMinutes,
          channel: TEN_CHANNEL,
          body,
        });
        rec.ten = due;
        rec.tenLeave = leave;
      } else {
        // A big change put the warning time in the past before it went off: send it now.
        sendNow();
      }
    }

    // "Leave now": once it has gone off, not again unless the leave time moves over 5 minutes.
    const goFired = rec.go != null && rec.go <= now;
    if (!goFired && rec.go != null && leaveNow.getTime() <= now && now - leaveNow.getTime() < 10 * 60_000) {
      // It was still waiting to go off, but the leave time has moved earlier, to now or just
      // gone: send it straight away rather than lose it.
      nowAlerts.push({
        id: `mtp_${tourId}_${node.id}_gonow`,
        when: new Date(now + 2000),
        title: TITLES.leaveNow,
        sound: SOUNDS.leaveNow,
        channel: LEAVE_CHANNEL,
        body: `Leave ${where} now — ${mins(out.walkToStation)} walk to ${station} for the ${formatHHMM(dep)}.`,
      });
      rec.go = now;
    } else if (leaveNow.getTime() > now && (!goFired || Math.abs(leaveNow.getTime() - rec.go!) > BIG * 60_000)) {
      alerts.push({
        id: `mtp_${tourId}_${node.id}_go`,
        when: leaveNow,
        title: TITLES.leaveNow,
        sound: SOUNDS.leaveNow,
        channel: LEAVE_CHANNEL,
        body: `Leave ${where} now — ${mins(out.walkToStation)} walk to ${station} for the ${formatHHMM(dep)}.`,
      });
      rec.go = leaveNow.getTime();
    }
  });

  // The phone's own sound, if that's what this person has chosen.
  const plain = await getPlainSounds();
  alerts.splice(0, alerts.length, ...alerts.map((a) => withSoundChoice(a, plain)));
  nowAlerts.splice(0, nowAlerts.length, ...nowAlerts.map((a) => withSoundChoice(a, plain)));

  // Late 10-minute warnings go out straight away, separately from the scheduled set.
  for (const a of nowAlerts) {
    await Notifications.scheduleNotificationAsync({
      identifier: a.id,
      content: { title: a.title, body: a.body, sound: a.sound, data: { tourId } },
      trigger: { type: Notifications.SchedulableTriggerInputTypes.DATE, date: a.when, channelId: a.channel },
    }).catch(() => {});
  }
  await AsyncStorage.setItem(TEN_KEY(tourId, crawlDate), JSON.stringify(sent)).catch(() => {});

  lastAlerts = alerts; // remember the wording even if nothing needs re-scheduling
  // Alerts left on this phone from a different tour (e.g. a test tour that's since been switched
  // off): the phone follows the tour that's open, so clear the others.
  const leftovers = await Notifications.getAllScheduledNotificationsAsync().catch(() => []);
  await Promise.all(
    leftovers
      .filter((n) => {
        const other = (n.content.data as { tourId?: string } | null)?.tourId;
        return !!other && other !== tourId;
      })
      .map((n) => Notifications.cancelScheduledNotificationAsync(n.identifier).catch(() => {}))
  );

  // Includes the wording, so a renamed pub or a different train re-schedules too.
  const signature = JSON.stringify(alerts.map((a) => [a.id, a.when.getTime(), a.sound, a.title, a.body]));
  const previous = await AsyncStorage.getItem(SIG_KEY(tourId)).catch(() => null);
  if (!force && previous === signature) return;

  // Clear this tour's old alerts (not a late warning just sent), then schedule the new set.
  const scheduled = await Notifications.getAllScheduledNotificationsAsync().catch(() => []);
  await Promise.all(
    scheduled
      .filter((n) => isTourAlert(n, tourId) && !n.identifier.endsWith("_10now") && !n.identifier.endsWith("_gonow"))
      .map((n) => Notifications.cancelScheduledNotificationAsync(n.identifier).catch(() => {}))
  );
  let ok = 0;
  let error: string | null = null;
  for (const a of alerts) {
    try {
      await Notifications.scheduleNotificationAsync({
        identifier: a.id,
        content: { title: a.title, body: a.body, sound: a.sound, data: { tourId } },
        trigger: { type: Notifications.SchedulableTriggerInputTypes.DATE, date: a.when, channelId: a.channel },
      });
      ok++;
    } catch (e) {
      error ??= e instanceof Error ? e.message : String(e);
    }
  }
  lastSync = { wanted: alerts.length, scheduled: ok, error };
  // Only remember this set if it all worked, so a failure is retried next time.
  if (!error) await AsyncStorage.setItem(SIG_KEY(tourId), signature).catch(() => {});
  else await AsyncStorage.removeItem(SIG_KEY(tourId)).catch(() => {});
}

/**
 * After leaving a tour, nothing may schedule new alerts until a tour is
 * opened again (stops a last-second refresh from putting them back).
 */
let stopped = false;
export function allowAlerts(): void {
  stopped = false;
}

/**
 * Leaving: cancel every alert this app has scheduled on the phone, and
 * forget what was set up. The phone only ever follows one tour at a time.
 */
export async function clearAllAlerts(): Promise<void> {
  stopped = true;
  await Notifications.cancelAllScheduledNotificationsAsync().catch(() => {});
  const keys = await AsyncStorage.getAllKeys().catch(() => [] as readonly string[]);
  await AsyncStorage.multiRemove(keys.filter((k) => k.startsWith("mtp.alerts."))).catch(() => {});
  lastAlerts = [];
  lastSync = null;
}

/** Remove all of a tour's scheduled alerts (e.g. when leaving the tour). */
export async function clearLeaveAlerts(tourId: string): Promise<void> {
  const scheduled = await Notifications.getAllScheduledNotificationsAsync().catch(() => []);
  await Promise.all(
    scheduled
      .filter((n) => isTourAlert(n, tourId))
      .map((n) => Notifications.cancelScheduledNotificationAsync(n.identifier).catch(() => {}))
  );
  await AsyncStorage.removeItem(SIG_KEY(tourId)).catch(() => {});
}

/* ------------------------------------------------------------------ */
/* Push registration (used for admin train alerts)                     */
/* ------------------------------------------------------------------ */

/**
 * Save this phone's push address so the server can reach it. Needs an EAS
 * project id (from `npx eas-cli init`); without one this quietly does nothing.
 */
export async function registerForPush(): Promise<"ok" | "no-project" | "no-permission" | "unsupported" | "error"> {
  try {
    if (!Device.isDevice) return "unsupported";
    const projectId =
      (Constants.expoConfig?.extra as { eas?: { projectId?: string } } | undefined)?.eas?.projectId ??
      (Constants as unknown as { easConfig?: { projectId?: string } }).easConfig?.projectId;
    if (!projectId) return "no-project";
    if (!(await ensurePermission())) return "no-permission";

    const token = (await Notifications.getExpoPushTokenAsync({ projectId })).data;
    const { data: s } = await supabase.auth.getSession();
    if (!s.session) return "error";
    const { error } = await supabase.from("push_tokens").upsert(
      {
        user_id: s.session.user.id,
        expo_token: token,
        platform: Platform.OS === "ios" ? "ios" : Platform.OS === "android" ? "android" : "web",
        updated_at: new Date().toISOString(),
      },
      { onConflict: "user_id,expo_token" }
    );
    return error ? "error" : "ok";
  } catch {
    return "error";
  }
}

/* ------------------------------------------------------------------ */
/* Admin checks                                                        */
/* ------------------------------------------------------------------ */

/** The real wording of this phone's next upcoming alert of that kind. */
function testBody(kind: "tenMinutes" | "leaveNow"): string {
  const suffix = kind === "tenMinutes" ? "_10" : "_go";
  const next = lastAlerts
    .filter((a) => a.id.endsWith(suffix) && a.when.getTime() > Date.now())
    .sort((a, b) => a.when.getTime() - b.when.getTime())[0];
  return next?.body ?? "No more pubs to leave today — this is just a test.";
}

/** Each tap of "Test" alternates: 10-minute warning, then leave now. */
let nextTest: "tenMinutes" | "leaveNow" = "tenMinutes";

/* ---- Alert sounds: our train sounds, or the phone's normal sound (a per-phone choice) ---- */
const PLAIN_KEY = "mtp_plain_sounds";
export async function getPlainSounds(): Promise<boolean> {
  return (await AsyncStorage.getItem(PLAIN_KEY).catch(() => null)) === "1";
}
export async function setPlainSounds(plain: boolean): Promise<void> {
  await AsyncStorage.setItem(PLAIN_KEY, plain ? "1" : "0").catch(() => {});
}
/** With normal sounds chosen: the standard sound, on the standard channel (Android sets sounds per channel). */
function withSoundChoice<T extends { sound: string; channel: string }>(a: T, plain: boolean): T {
  return plain ? { ...a, sound: "default", channel: CHANNEL } : a;
}

/** Fire a sample alert in 5 seconds, to check notifications work on this phone. */
export async function sendTestAlert(): Promise<string> {
  const ok = await ensurePermission();
  if (!ok) return "Notifications are switched off for this app in your phone's Settings.";
  const kind = nextTest;
  nextTest = kind === "tenMinutes" ? "leaveNow" : "tenMinutes";
  const plain = await getPlainSounds();
  await Notifications.scheduleNotificationAsync({
    content: {
      title: `Test: ${TITLES[kind]}`,
      body: testBody(kind),
      sound: plain ? "default" : SOUNDS[kind],
    },
    trigger: {
      type: Notifications.SchedulableTriggerInputTypes.TIME_INTERVAL,
      seconds: 5,
      channelId: plain ? CHANNEL : kind === "tenMinutes" ? TEN_CHANNEL : LEAVE_CHANNEL,
    },
  });
  return `Test "${kind === "tenMinutes" ? "10 minute warning" : "leave now"}" alert coming in 5 seconds — lock your phone.`;
}

/** What this phone has queued for a tour: how many alerts, and the next one. */
export async function describeScheduled(tourId: string): Promise<string> {
  const perm = await Notifications.getPermissionsAsync().catch(() => null);
  if (!perm?.granted) return "Notifications are switched off for this app.";
  const all = await Notifications.getAllScheduledNotificationsAsync().catch(() => []);
  const sync = lastSync
    ? ` (last set-up: ${lastSync.scheduled} of ${lastSync.wanted}${lastSync.error ? ` — error: ${lastSync.error}` : ""})`
    : "";
  const mine = all
    .filter((n) => isTourAlert(n, tourId))
    .map((n) => {
      const t = n.trigger as { value?: number; date?: number | string } | null;
      const when = t?.value ?? (t?.date != null ? new Date(t.date).getTime() : null);
      return { when, title: n.content.title ?? "" };
    })
    .sort((a, b) => (a.when ?? Infinity) - (b.when ?? Infinity));
  if (!mine.length) return `No alerts queued for this tour (${all.length} on the phone in total)${sync}`;
  if (mine[0].when == null) return `${mine.length} alerts queued on this phone${sync}`;
  const next = new Date(mine[0].when!);
  const hhmm = `${String(next.getHours()).padStart(2, "0")}:${String(next.getMinutes()).padStart(2, "0")}`;
  const isToday = next.toDateString() === new Date().toDateString();
  const day = isToday ? "today" : next.toLocaleDateString("en-GB", { weekday: "short", day: "numeric", month: "short" });
  return `${mine.length} alerts queued · next ${day} at ${hhmm}: ${mine[0].title}${sync}`;
}
