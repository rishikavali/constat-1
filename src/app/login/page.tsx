import { AuthPage } from "@/components/auth-pages";
export default async function Page({ searchParams }: { searchParams: Promise<{ message?: string }> }) {
  const query = await searchParams;
  return <AuthPage initialNotice={query.message === "password-updated" ? "Password updated. Sign in with your new password." : ""} />;
}
