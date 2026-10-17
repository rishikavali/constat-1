import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { AuthPage } from "@/components/auth-pages";
import { readRegistration, REGISTRATION_COOKIE } from "@/lib/registration";
import {
  registrationConfiguration,
  registrationStore,
} from "@/lib/registration-backend";

export default async function Page() {
  let email: string | null = null;
  let claimed = false;
  let existingPaid = false;
  try {
    const config = registrationConfiguration();
    const id = readRegistration(
      (await cookies()).get(REGISTRATION_COOKIE)?.value,
      config.secret,
    );
    const store = registrationStore();
    const checkout = id ? await store.get(id) : null;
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
