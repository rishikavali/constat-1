const staging = require("./staging.json");

module.exports = ({ config }) => {
  if (process.env.CONSTAT_APP_VARIANT !== "staging") return config;
  if (process.env.EXPO_PUBLIC_CONSTAT_API_URL !== staging.apiUrl) {
    throw new Error("The standalone staging build requires the exact HTTPS endpoint in staging.json.");
  }
  return {
    ...config,
    name: "ConStat Staging",
    owner: staging.easOwner,
    scheme: "constat-field-staging",
    icon: "./assets/staging-icon.png",
    extra: { ...config.extra, eas: { projectId: staging.easProjectId } },
    runtimeVersion: { policy: "fingerprint" },
    updates: {
      enabled: true,
      url: "https://u.expo.dev/" + staging.easProjectId,
      requestHeaders: { "expo-channel-name": staging.updateChannel },
      // Launch the installed or cached bundle immediately. A download is used on a later cold launch.
      checkAutomatically: "ON_LOAD",
      fallbackToCacheTimeout: 0,
    },
    ios: {
      ...config.ios,
      bundleIdentifier: staging.applicationId,
      icon: "./assets/StagingIcon.icon",
      buildNumber: "8",
    },
    android: {
      ...config.android,
      package: staging.applicationId,
      versionCode: 8,
      adaptiveIcon: {
        foregroundImage: "./assets/staging-icon-foreground.png",
        backgroundColor: "#FFFFFF",
      },
      blockedPermissions: [
        "android.permission.READ_EXTERNAL_STORAGE",
        "android.permission.WRITE_EXTERNAL_STORAGE",
        "android.permission.SYSTEM_ALERT_WINDOW",
      ],
    },
  };
};
