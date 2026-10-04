import type { Metadata } from "next";
import { AuthPage } from "@/components/auth-pages";
import { demoAccounts } from "@/lib/auth-seed";

export const metadata: Metadata = {
  title: "Demo login — ConStat",
};

export default function Page() {
  return <AuthPage demoAccounts={demoAccounts} />;
}
