import { AuthPage } from "@/components/auth-pages";
import { signupPath } from "@/lib/signup-path";

export default async function Page({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  return <AuthPage signup signupOptionsHref={signupPath("/signup", await searchParams)} />;
}
