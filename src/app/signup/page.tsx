import { AuthPage } from "@/components/auth-pages";
import { signupPath } from "@/lib/signup-path";

export default async function Page({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  return <AuthPage signupChoice employeeHref={signupPath("/signup/employee", await searchParams)} />;
}
