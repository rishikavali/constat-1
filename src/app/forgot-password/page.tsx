import Link from "next/link";
import { PublicBrand } from "@/components/public-brand";
import { ResetEmailForm } from "@/components/password-controls";
export const metadata = { title: "Forgot password — ConStat", referrer: "no-referrer" as const };
export default async function Page({ searchParams }: { searchParams: Promise<{ error?: string }> }) {
  const query = await searchParams;
  return <main id="main-content" className="recovery-page"><PublicBrand /><section className="content-section"><h1>Reset your password</h1>
    {query.error && <p className="error-message" role="alert">This reset link is invalid, expired or already used. Request another link and open it in the same browser where you requested it.</p>}
    <p>Enter your account email to request a secure password-reset link.</p><ResetEmailForm /><Link href="/login">Back to login</Link>
  </section></main>;
}
