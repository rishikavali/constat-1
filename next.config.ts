import type { NextConfig } from "next";
// The separate staging Vercel project serves its branch as a production build.
const stagingDemoBuild =
  process.env.VERCEL_PROJECT_ID === "prj_q0psy0SeEwkOAZeQ3ZTcN7P0HEMv" ||
  process.env.VERCEL_PROJECT_PRODUCTION_URL ===
    "constat-staging-app.vercel.app" ||
  (process.env.NODE_ENV === "development" && !process.env.VERCEL);

const config: NextConfig = {
  devIndicators: false,
  env: { CONSTAT_DEMO_BUILD: stagingDemoBuild ? "true" : "false" },
};
export default config;
