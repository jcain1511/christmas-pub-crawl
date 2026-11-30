// How guests get the app, added to every invite message.
// Swap the iPhone line for the App Store link once Apple approves the app (an instant update is enough).
export const ANDROID_GROUP_URL = "https://groups.google.com/g/christmaspubcrawl";
export const ANDROID_OPT_IN_URL = "https://play.google.com/apps/testing/com.chugalong.app";

export const GET_THE_APP =
  "Get the Christmas Pub Crawl app:\n" +
  "📱 iPhone: search \"Christmas Pub Crawl\" on the App Store\n" +
  `🤖 Android: 1) join ${ANDROID_GROUP_URL}\n` +
  `2) tap "Become a tester" at ${ANDROID_OPT_IN_URL}, then download it from Google Play`;

/** The invite guests receive. */
export function inviteMessage(name: string, date: string, code: string | null | undefined): string {
  return `🎅🍺 Join "${name}" on ${date} 🚆\n\nYour tour code: ${code ?? ""}\n\n${GET_THE_APP}\n\nThen open the app, enter your name and the code.`;
}
