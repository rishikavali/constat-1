import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { AuthPage } from "@/components/auth-pages";
import { registrationSession } from "@/lib/registration-http";

export default async function Page() {
  let email: string | null = null;
  let claimed = false;
  let existingPaid = false;
  try {
    const { checkout, store, config } = await registrationSession({ cookies: await cookies() });
    if (checkout) {
      const result = await store.inspect(checkout, config);
      existingPaid = checkout.existing_account && result.state === "paid";
      if (result.state === "paid") email = checkout.email;
      claimed = result.state === "claimed";
    }
  } catch {
    /* Verification failure returns to checkout; never render signup. */
  }
  if (existingPaid) redirect("/subscribe/complete");
  if (claimed) redirect("/dashboard");
  if (!email) redirect("/subscribe");
  return <AuthPage signup paidEmail={email} />;
}
