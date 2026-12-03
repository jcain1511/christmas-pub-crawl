// Adds the Google Maps key to Android builds. The key itself is never in the code:
// EAS reads it from the GOOGLE_MAPS_ANDROID_KEY environment variable at build time
// (set with `eas env:create`). iPhones use Apple Maps, so they need no key.
module.exports = ({ config }) => {
  const key = process.env.GOOGLE_MAPS_ANDROID_KEY;
  if (!key && process.env.EAS_BUILD_PLATFORM === "android") {
    throw new Error("GOOGLE_MAPS_ANDROID_KEY is missing, so the map would crash on Android. Add it with eas env:create.");
  }
  // The Chugalong preview installs as its own app (alongside the live one) when
  // built with the "chugalong-preview" profile, which sets APP_VARIANT=preview.
  const preview = process.env.APP_VARIANT === "preview";
  return {
    ...config,
    ...(preview && {
      name: "Chugalong β",
      ios: { ...config.ios, bundleIdentifier: "com.chugalong.app.preview" },
      android: { ...config.android, package: "com.chugalong.app.preview" },
    }),
    plugins: [...(config.plugins ?? []), ["react-native-maps", { androidGoogleMapsApiKey: key }]],
  };
};
