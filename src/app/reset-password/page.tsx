import Link from "next/link";
import { cookies } from "next/headers";
import { PublicBrand } from "@/components/public-brand";
import { PasswordForm } from "@/components/password-controls";
import { createClient } from "@/lib/supabase/server";
import { RECOVERY_COOKIE, validRecovery } from "@/lib/password-recovery";
export const metadata = { title: "Choose a new password — ConStat", referrer: "no-referrer" as const };
export default async function Page() {
  const client = await createClient();
  const [identity, claims, cookieStore] = await Promise.all([client.auth.getUser(), client.auth.getClaims(), cookies()]);
  const valid = !identity.error && !claims.error && identity.data.user && validRecovery(cookieStore.get(RECOVERY_COOKIE)?.value, identity.data.user, claims.data?.claims.session_id, process.env.SUPABASE_SERVICE_ROLE_KEY ?? "");
  return <main id="main-content" className="recovery-page"><PublicBrand /><section className="content-section"><h1>Choose a new password</h1>
    {valid ? <PasswordForm reset /> : <><p role="alert" className="error-message">This reset link is invalid, expired or already used.</p><Link className="btn btn-primary" href="/forgot-password">Request another reset link</Link></>}
  </section></main>;
}
