import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { AuthPage } from "@/components/auth-pages";
import { registrationSession } from "@/lib/registration-http";

async function paidSignup() {
  try {
    const { checkout, store, config, user, ownsEmail } = await registrationSession({ cookies: await cookies() });
    if (!checkout || !ownsEmail) return null;
    const result = await store.inspect(checkout, config);
    if (result.state !== "paid" && result.state !== "claimed") return null;
    const step = await store.step(checkout);
    if (step === "review" || step === "recover") return null;
    const owner = user?.id === (checkout.recovery_user_id ?? checkout.actor_id);
    if (step === "login" && user && !owner) return null;
    return { step, owner, email: checkout.email };
  } catch {
    return null;
  }
}

export default async function Page() {
  const signup = await paidSignup();
  if (!signup) redirect("/subscribe");
  if (signup.step === "login")
    redirect(signup.owner ? "/subscribe/complete" : "/login?next=/subscribe/complete");
  return <AuthPage signup paidEmail={signup.email} awaitingConfirmation={signup.step === "confirm"} />;
}
