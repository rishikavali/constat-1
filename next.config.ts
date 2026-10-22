import type { NextConfig } from "next";
const config: NextConfig = {
  devIndicators: false,
  async redirects() {
    return [
      { source: "/projects", destination: "/my-sites", permanent: true },
      { source: "/purchase-requests", destination: "/dashboard", permanent: true },
    ];
  },
};
export default config;
