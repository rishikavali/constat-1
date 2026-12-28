"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { ArrowLeft, ArrowRight } from "lucide-react";
import { PublicBrand } from "./public-brand";
import { Button, Field } from "./ui";
import { EmptyIllustration } from "./empty-illustration";
import { RegistrationProgress } from "./registration-progress";
import { loadCheckout } from "./razorpay-test-checkout";
import { SITE_MONTHLY_PAISE, SITE_MONTHLY_PRICE_LABEL } from "@/lib/company-billing";
import type {
  RegistrationDetails,
  RegistrationState,
} from "@/lib/registration";

type CheckoutState = Partial<RegistrationDetails> & {
  state: RegistrationState | "unavailable";
  mode?: "test" | "live";
  periodEnd?: string;
  existingAccount?: boolean;
  accountEmail?: string | null;
  canChangeEmail?: boolean;
};
const messages: Record<CheckoutState["state"], string> = {
  empty: "",
  unavailable: "We couldn't check your payment. Check the status again before continuing.",
  created:
    "Continue to payment when you’re ready. After payment, you can create your account.",
  abandoned:
    "Checkout was closed. Resume payment here when you’re ready.",
  failed:
    "Payment failed. Retry from this checkout.",
  pending:
    "Your first monthly payment is still processing. Check its status here before continuing to account setup.",
  paid: "Payment confirmed. Continue to your account using the same email.",
  expired:
    "This checkout has no current paid period. Contact support before paying again.",
  review:
    "This checkout needs review. Do not pay again. Contact support; your site remains locked.",
  claimed:
    "Your subscription is already attached to your account. Log in to open your dashboard.",
};

function RegistrationHeader() {
  return (
    <header className="buy-header">
      <PublicBrand />
      <Link href="/pricing" className="back-home">
        <ArrowLeft size={15} aria-hidden="true" /> Back to pricing
      </Link>
    </header>
  );
}

export function SubscriptionRegistration() {
  const router = useRouter();
  const [checkout, setCheckout] = useState<CheckoutState>({ state: "empty" });
  const [details, setDetails] = useState<RegistrationDetails>(() => ({
    email: "",
    companyName: "",
    siteName: "",
    location: "",
  }));
  const [loading, setLoading] = useState(true);
  const [statusKnown, setStatusKnown] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const phase = useRef<"idle" | "opening" | "verifying" | "failed">("idle");
  const inFlight = useRef(false);
  const checkStatus = useCallback(async () => {
    try {
      const response = await fetch("/api/registration/checkout", {
        cache: "no-store",
      });
      const data = await response.json();
      if (!response.ok && data.state !== "unavailable")
        throw new Error(data.error ?? "Checkout state could not be checked.");
      setCheckout(data);
      setStatusKnown(true);
      if (data.email)
        setDetails({
          email: data.email,
          companyName: data.companyName,
          siteName: data.siteName,
          location: data.location,
        });
      else if (data.accountEmail)
        setDetails((current) => ({
          ...current,
          email: data.canChangeEmail && current.email ? current.email : data.accountEmail,
        }));
      setError("");
      if (data.state === "paid")
        router.replace(data.existingAccount ? "/subscribe/complete" : "/signup/paid");
    } catch (caught) {
      setError(
        caught instanceof Error
          ? caught.message
          : "Checkout status is unavailable.",
      );
    } finally {
      setLoading(false);
    }
  }, [router]);
  useEffect(() => {
    let active = true;
    queueMicrotask(() => {
      if (active) void checkStatus();
    });
    return () => {
      active = false;
    };
  }, [checkStatus]);
  useEffect(() => {
    if (checkout.state !== "pending") return;
    let remaining = 6;
    const timer = window.setInterval(() => {
      if (remaining-- > 0) void checkStatus();
      else window.clearInterval(timer);
    }, 10_000);
    return () => window.clearInterval(timer);
  }, [checkout.state, checkStatus]);

  function finish() {
    inFlight.current = false;
    setBusy(false);
  }
  async function observe(state: "abandoned" | "failed") {
    finish();
    setCheckout((current) => ({ ...current, state }));
    try {
      const response = await fetch("/api/registration/checkout/state", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ state }),
      });
      if (!response.ok)
        setError(
          "Checkout closed, but its status could not be saved. Check payment status before trying again.",
        );
    } catch {
      setError(
        "Checkout status is unavailable. Check payment status before trying again.",
      );
    }
  }
  async function start(event: React.FormEvent) {
    event.preventDefault();
    if (
      inFlight.current ||
      loading ||
      !canPay
    )
      return;
    inFlight.current = true;
    phase.current = "opening";
    setBusy(true);
    setError("");
    try {
      const response = await fetch("/api/registration/checkout", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(details),
      });
      const data = await response.json();
      if (!response.ok) {
        if (data.state)
          setCheckout((current) => ({ ...current, state: data.state }));
        else if (response.status === 409 || response.status === 403)
          await checkStatus();
        throw new Error(data.error ?? "Checkout could not start.");
      }
      if (
        !/^sub_[A-Za-z0-9]+$/.test(data.subscriptionId) ||
        !["test", "live"].includes(data.mode) ||
        !new RegExp(`^rzp_${data.mode}_[A-Za-z0-9]+$`).test(data.keyId) ||
        data.amountPaise !== SITE_MONTHLY_PAISE ||
        data.email !== details.email.trim().toLowerCase()
      ) {
        throw new Error(
          "Checkout details did not match. Do not pay again; contact support.",
        );
      }
      setCheckout({ ...details, state: "created", mode: data.mode,
        existingAccount: data.existingAccount, accountEmail: checkout.accountEmail });
      await loadCheckout();
      if (!window.Razorpay)
        throw new Error(
          "Checkout could not load. Your subscription remains reserved.",
        );
      const widget = new window.Razorpay({
        key: data.keyId,
        subscription_id: data.subscriptionId,
        name: "ConStat",
        description: `${SITE_MONTHLY_PRICE_LABEL}${data.mode === "test" ? " · Test Mode" : ""}`,
        prefill: { email: data.email },
        readonly: { email: true },
        retry: { enabled: false },
        handler: (payment) => {
          phase.current = "verifying";
          void (async () => {
            try {
              const result = await fetch("/api/registration/checkout/verify", {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify(payment),
              });
              const verified = await result.json();
              if (!result.ok)
                throw new Error(
                  verified.error ?? "Payment verification is unavailable.",
                );
              setCheckout((current) => ({ ...current, state: verified.state }));
              if (verified.state === "paid")
                router.push(data.existingAccount ? "/subscribe/complete" : "/signup/paid");
            } catch (caught) {
              setCheckout((current) => ({ ...current, state: "pending" }));
              setError(
                caught instanceof Error
                  ? caught.message
                  : "Payment verification is unavailable.",
              );
            } finally {
              finish();
            }
          })();
        },
        modal: {
          ondismiss: () => {
            if (phase.current !== "verifying" && phase.current !== "failed")
              void observe("abandoned");
          },
        },
      });
      widget.on?.("payment.failed", () => {
        phase.current = "failed";
        widget.close?.();
        void observe("failed");
      });
      widget.open();
    } catch (caught) {
      setError(
        caught instanceof Error ? caught.message : "Checkout is unavailable.",
      );
      finish();
    }
  }
  const reserved = checkout.state !== "empty";
  const accountLocked = Boolean(checkout.accountEmail && !checkout.canChangeEmail);
  const emailHelp = reserved
    ? "This email is locked because it’s tied to your saved checkout. Use it to finish signup."
    : accountLocked
      ? "This checkout uses your signed-in account email."
      : checkout.canChangeEmail
        ? "You can use a different email to test a new customer signup. Choose an inbox you can access."
        : null;
  const canPay = statusKnown && ["empty", "created", "abandoned", "failed"].includes(
    checkout.state,
  );
  const currentStep: 0 | 1 | 2 | 3 = checkout.state === "claimed" ? 3 : checkout.state === "paid" ? 2 : reserved ? 1 : 0;
  return (
    <main
      className="buy-page light-buy-page registration-page"
      id="main-content"
    >
      <RegistrationHeader />
      <div className="registration-layout">
        <section className="registration-intro">
          <EmptyIllustration kind="sites" />
          <span className="eyebrow">START YOUR SITE SUBSCRIPTION</span>
          <h1>Start your first site.</h1>
          <RegistrationProgress current={currentStep} />
          <p><strong>Early access price</strong><br />{SITE_MONTHLY_PRICE_LABEL}. There is no trial.</p>
          <p>
            Enter your email and site details, then complete payment. Next,
            create your account with that email and confirm it to open your site.
          </p>
          {checkout.mode === "test" && (
            <p className="notice-message">
              Razorpay Test Mode. Test payments use no real money.
            </p>
          )}
          <p>
            Already a ConStat customer? <Link href="/login">Login</Link> to add
            a site or manage your subscriptions.
          </p>
        </section>
        <section
          className="buy-form-card registration-form"
          aria-label="Subscription checkout"
        >
          <h2>Your first site</h2>
          <form onSubmit={start}>
            {(
              [
                ["email", "Email Address", "email"],
                ["companyName", "Company Name", "text"],
                ["siteName", "Project name", "text"],
                ["location", "Site location", "text"],
              ] as const
            ).map(([key, label, type]) => (
              <Field key={key} label={label} required>
                <input
                  type={type}
                  required
                  readOnly={!statusKnown || reserved || busy || (key === "email" && accountLocked)}
                  aria-describedby={key === "email" && emailHelp ? "checkout-email-help" : undefined}
                  value={details[key]}
                  autoComplete={
                    key === "email"
                      ? "email"
                      : key === "companyName"
                        ? "organization"
                        : "off"
                  }
                  maxLength={key === "email" ? 254 : 200}
                  onChange={(event) =>
                    setDetails((current) => ({
                      ...current,
                      [key]: event.target.value,
                    }))
                  }
                />
                {key === "email" && emailHelp && (
                  <small id="checkout-email-help">{emailHelp}</small>
                )}
              </Field>
            ))}
            {loading && <p role="status">Checking your checkout…</p>}
            {messages[checkout.state] && (
              <p role="status">{messages[checkout.state]}</p>
            )}
            {error && (
              <p className="error-message" role="alert">
                {error}
              </p>
            )}
            {(canPay || !statusKnown) && (
              <Button type="submit" disabled={!canPay || loading || busy}>
                {busy
                  ? "Opening checkout…"
                  : reserved
                    ? "Resume checkout"
                    : "Continue to payment"}
                <ArrowRight size={17} aria-hidden="true" />
              </Button>
            )}
            {(reserved || (!loading && !statusKnown)) && !busy && (
              <Button
                type="button"
                variant="secondary"
                onClick={() => void checkStatus()}
              >
                Check payment status
              </Button>
            )}
            {checkout.state === "paid" && (
              <Link className="btn btn-primary" href={checkout.existingAccount ? "/subscribe/complete" : "/signup/paid"}>
                {checkout.existingAccount ? "Open your paid company" : "Create your account"}
              </Link>
            )}
            {checkout.state === "claimed" && (
              <Link className="btn btn-primary" href="/login">
                Go to login
              </Link>
            )}
            {["review", "expired"].includes(checkout.state) && (
              <Link href="/policies/support">Contact support</Link>
            )}
          </form>
        </section>
      </div>
    </main>
  );
}

export function RegistrationComplete() {
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(true);
  const complete = useCallback(async () => {
    setBusy(true);
    setError("");
    try {
      const response = await fetch("/api/registration/claim", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
      });
      const result = await response.json();
      if (!response.ok || !result.claimed)
        throw new Error(
          result.error ?? "Your subscription could not be attached.",
        );
      // Reload the existing workspace with the newly committed company/site.
      // The workspace provider must reload its company memberships after the
      // server commits them, so a full document navigation is intentional.
      // eslint-disable-next-line @next/next/no-location-assign-relative-destination
      window.location.assign("/dashboard");
    } catch (caught) {
      setError(
        caught instanceof Error
          ? caught.message
          : "Verification is unavailable.",
      );
      setBusy(false);
    }
  }, []);
  useEffect(() => {
    let active = true;
    queueMicrotask(() => {
      if (active) void complete();
    });
    return () => {
      active = false;
    };
  }, [complete]);
  return (
    <main
      className="buy-page light-buy-page registration-page"
      id="main-content"
    >
      <RegistrationHeader />
      <section className="buy-form-card registration-complete">
        <h1>Open your paid site.</h1>
        {busy ? (
          <p role="status">
            Checking your confirmed email and paid subscription…
          </p>
        ) : (
          <>
            <p role="alert" className="error-message">
              {error}
            </p>
            <p>Your checkout remains reserved. You do not need to pay again.</p>
            <p>
              <Link
                className="btn btn-primary"
                href="/login?next=/subscribe/complete"
              >
                Login to continue
              </Link>
            </p>
            <Button
              type="button"
              variant="secondary"
              onClick={() => void complete()}
            >
              Check again
            </Button>
            <p>
              <Link href="/policies/support">Contact support</Link>
            </p>
          </>
        )}
      </section>
    </main>
  );
}
