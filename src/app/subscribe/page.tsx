import Link from "next/link";
import { connection } from "next/server";
import { PublicBrand } from "@/components/public-brand";
import { SubscriptionRegistration } from "@/components/subscription-registration";
import { registrationConfiguration } from "@/lib/registration-backend";

export default async function Page() {
  // Worker bindings are available at request time, after the OpenNext build.
  await connection();
  if (process.env.CONSTAT_DEPLOYMENT_ENV === "production") {
    try {
      registrationConfiguration();
    } catch {
      return (
        <main className="buy-page light-buy-page registration-page" id="main-content">
          <header className="buy-header"><PublicBrand /></header>
          <section className="buy-form-card registration-complete subscription-paused">
            <h1>New subscriptions are paused</h1>
            <p>Already a ConStat customer? Log in to access your sites.</p>
            <Link className="btn btn-primary" href="/login">Log in</Link>
          </section>
        </main>
      );
    }
  }
  return <SubscriptionRegistration />;
}
