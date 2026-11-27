// Adds the Google Maps key to Android builds. The key itself is never in the code:
// EAS reads it from the GOOGLE_MAPS_ANDROID_KEY environment variable at build time
// (set with `eas env:create`). iPhones use Apple Maps, so they need no key.
module.exports = ({ config }) => {
  const key = process.env.GOOGLE_MAPS_ANDROID_KEY;
  if (!key && process.env.EAS_BUILD_PLATFORM === "android") {
    throw new Error("GOOGLE_MAPS_ANDROID_KEY is missing, so the map would crash on Android. Add it with eas env:create.");
  }
  return {
    ...config,
    plugins: [...(config.plugins ?? []), ["react-native-maps", { androidGoogleMapsApiKey: key }]],
  };
};
