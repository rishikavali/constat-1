import type { Metadata } from "next";
import { cookies } from "next/headers";
import { StoreProvider } from "@/components/store";
import { AppearanceRuntime } from "@/components/appearance-runtime";
import { AppearanceToaster } from "@/components/appearance-toaster";
import { appearanceBootstrap } from "@/lib/appearance";
import { DEMO_MODE_COOKIE } from "@/lib/auth-mode";
import "./globals.css";
import "./public.css";
import "./theme.css";
import "./record-register.css";
export const metadata: Metadata = {
  metadataBase: new URL("https://www.constat.in"),
  alternates: { canonical: "./" },
  title: "ConStat — Construction Operations Tracker",
  description: "Simple, local construction site operations tracking.",
};
export default async function RootLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  const cookieStore = await cookies();
  const initialDemoMode = cookieStore.get(DEMO_MODE_COOKIE)?.value === "1";

  return (
    <html lang="en" data-theme="light" data-appearance="light" suppressHydrationWarning>
      <head>
        <script dangerouslySetInnerHTML={{ __html: appearanceBootstrap }} />
      </head>
      <body>
        <a className="skip-link" href="#main-content">
          Skip to content
        </a>
        <AppearanceRuntime />
        <StoreProvider initialDemoMode={initialDemoMode}>
          {children}
          <AppearanceToaster />
        </StoreProvider>
      </body>
    </html>
  );
}
