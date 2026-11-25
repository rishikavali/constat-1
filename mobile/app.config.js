const staging = require("./staging.json");

module.exports = ({ config }) => {
  if (process.env.CONSTAT_APP_VARIANT !== "staging") return config;
  if (process.env.EXPO_PUBLIC_CONSTAT_API_URL !== staging.apiUrl) {
    throw new Error("The standalone staging build requires the exact HTTPS endpoint in staging.json.");
  }
  return {
    ...config,
    name: "ConStat Staging",
    scheme: "constat-field-staging",
    icon: "./assets/staging-icon.png",
    ios: {
      ...config.ios,
      bundleIdentifier: staging.applicationId,
      buildNumber: "1",
    },
    android: {
      ...config.android,
      package: staging.applicationId,
      versionCode: 1,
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
