import type { NextConfig } from "next";
const config: NextConfig = {
  devIndicators: false,
  async redirects() {
    return [
      { source: "/projects", destination: "/my-sites", permanent: true },
      { source: "/purchase-requests", destination: "/dashboard", permanent: true },
      { source: "/non-technical-employees", destination: "/employees?category=non-technical", permanent: true },
    ];
  },
};
export default config;
