import { existsSync } from "node:fs";

// OpenNext embeds dotenv files for all three Next.js modes in the bundle.
for (const suffix of ["", ".development", ".production", ".test"]) {
  if (existsSync(".env" + suffix) || existsSync(".env" + suffix + ".local")) {
    throw new Error("Build staging from a clean checkout without Next.js dotenv files.");
  }
}
if (process.env.NEXT_PUBLIC_SUPABASE_URL !== "https://ckyhjqyswmswewmkwcnb.supabase.co" ||
    !process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY?.startsWith("sb_publishable_") ||
    process.env.NEXT_PUBLIC_RAZORPAY_LIVE_CHECKOUT_ENABLED === "true") {
  throw new Error("Set the staging Supabase URL and publishable key and disable Live checkout.");
}
