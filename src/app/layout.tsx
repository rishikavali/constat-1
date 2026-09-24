import type { Metadata } from "next";
import { cookies } from "next/headers";
import { Toaster } from "sonner";
import { StoreProvider } from "@/components/store";
import { DEMO_MODE_COOKIE } from "@/lib/auth-mode";
import "./globals.css";
import "./public.css";
export const metadata: Metadata = {
  title: "ConStat — Construction Statistics Tracker",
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
    <html lang="en">
      <body>
        <a className="skip-link" href="#main-content">
          Skip to content
        </a>
        <StoreProvider initialDemoMode={initialDemoMode}>
          {children}
          <Toaster richColors position="bottom-right" closeButton />
        </StoreProvider>
      </body>
    </html>
  );
}
