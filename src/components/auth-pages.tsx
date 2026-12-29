"use client";
import { useState, useEffect, useRef } from "react";
import Link from "next/link";
import Image from "next/image";
import { useRouter } from "next/navigation";
import { useForm } from "react-hook-form";
import { z } from "zod";
import { ArrowLeft, ArrowRight, Clock3, ShieldCheck } from "lucide-react";
import { useStore } from "./store";
import { PublicBrand } from "./public-brand";
import { Button, Field } from "./ui";
import { RegistrationProgress } from "./registration-progress";
import { signupSchema } from "@/lib/auth-models";
import { workspaceEntry } from "@/lib/workspace-access";
type FormData = z.infer<typeof signupSchema> & { identifier: string };

function loginDestination() {
  const value = new URLSearchParams(window.location.search).get("next");
  return value?.startsWith("/") && !value.startsWith("//")
    ? value
    : workspaceEntry;
}

export function AuthPage({
  signup = false,
  signupChoice = false,
  employeeHref = "/signup/employee",
  signupOptionsHref = "/signup",
  paidEmail,
  awaitingConfirmation = false,
  initialNotice = "",
}: {
  signup?: boolean;
  signupChoice?: boolean;
  employeeHref?: string;
  signupOptionsHref?: string;
  paidEmail?: string;
  awaitingConfirmation?: boolean;
  initialNotice?: string;
}) {
  const { login, signup: registerAccount, ready, authError } = useStore();
  const router = useRouter();
  const [error, setError] = useState("");
  const [notice, setNotice] = useState(initialNotice);
  const [showPassword, setShowPassword] = useState(false);
  const [showConfirmation, setShowConfirmation] = useState(false);
  const [paidAccountCreated, setPaidAccountCreated] = useState(awaitingConfirmation);
  const [resending, setResending] = useState(false);
  async function resendConfirmation() {
    setResending(true);
    setError("");
    setNotice("");
    try {
      const response = await fetch("/api/registration/signup", {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ resend: true }),
      });
      const data = await response.json();
      if (!response.ok) setError(data.error ?? "Please try again later.");
      else if (data.loginRequired) router.replace("/login?next=/subscribe/complete");
      else setNotice(data.emailSent ? "Confirmation sent. Check your inbox." : data.notice);
    } catch {
      setError("We couldn’t resend confirmation. Please try again later.");
    } finally {
      setResending(false);
    }
  }
  const layoutRef = useRef<HTMLElement>(null);
  useEffect(() => {
    if (signup || signupChoice) return;
    const layout = layoutRef.current;
    const viewport = window.visualViewport;
    if (!layout || !viewport) return;
    const update = () => {
      const focused = document.activeElement;
      const editing = focused instanceof HTMLInputElement && layout.contains(focused);
      const covered = editing
        ? Math.max(0, window.innerHeight - viewport.height - viewport.offsetTop)
        : 0;
      layout.style.setProperty("--auth-keyboard-inset", `${Math.ceil(covered)}px`);
    };
    layout.addEventListener("focusin", update);
    layout.addEventListener("focusout", update);
    viewport.addEventListener("resize", update);
    viewport.addEventListener("scroll", update);
    window.addEventListener("resize", update);
    update();
    return () => {
      layout.removeEventListener("focusin", update);
      layout.removeEventListener("focusout", update);
      viewport.removeEventListener("resize", update);
      viewport.removeEventListener("scroll", update);
      window.removeEventListener("resize", update);
      layout.style.removeProperty("--auth-keyboard-inset");
    };
  }, [signup, signupChoice]);
  const {
    register,
    reset,
    handleSubmit,
    setError: fieldError,
    formState: { errors, isSubmitting },
  } = useForm<FormData>({defaultValues: paidEmail ? {email:paidEmail} : undefined});
  async function submit(values: FormData) {
    setError("");
    setNotice("");
    try {
      if (signup) {
        const parsed = signupSchema.safeParse(values);
        if (!parsed.success) {
          for (const issue of parsed.error.issues)
            fieldError(issue.path[0] as keyof FormData, {
              message: issue.message,
            });
          return;
        }
        const result = paidEmail ? await (async () => {
          const response = await fetch("/api/registration/signup",{method:"POST",
            headers:{"Content-Type":"application/json"},body:JSON.stringify(parsed.data)});
          const data = await response.json();
          if (!response.ok) throw new Error(data.error ?? "Registration could not be completed.");
          if (data.loginRequired) router.replace("/login?next=/subscribe/complete");
          return data as {confirmationRequired:boolean;notice?:string};
        })() : await registerAccount(parsed.data);
        if (result.confirmationRequired) {
          if (paidEmail) {
            setPaidAccountCreated(true);
            // Drop password fields and their values as soon as setup succeeds.
            reset({ email: paidEmail });
          }
          setNotice(
            paidEmail ? ("notice" in result && typeof result.notice === "string" ? result.notice :
              "Account created. Confirm the email sent to your checkout address to open your paid site. You do not need to pay again.") :
              "Account created. Confirm your email, then log in and accept your Employee invitation.",
          );
          return;
        }
        if (!paidEmail) router.replace("/onboarding/company");
      } else {
        const destination = loginDestination();
        let navigationStarted = false;
        await login(values.identifier, values.password, () => {
          if (destination === workspaceEntry) {
            router.replace(destination);
            navigationStarted = true;
          }
        });
        if (!navigationStarted) router.replace(destination);
      }
    } catch (e) {
      setError(
        e instanceof Error
          ? e.message
          : "Unable to continue. Please try again.",
      );
    }
  }
  return (
    <main ref={layoutRef} className={`auth-layout${signup || signupChoice ? "" : " auth-login-layout"}`} id="main-content">
      <aside className="auth-visual">
        <Image
          src="/images/landing/constat-crane-building.png"
          alt="Tower crane above a building under construction"
          fill
          sizes="50vw"
        />
        <div className="auth-visual-content">
          <PublicBrand />
          <div>
            <span className="eyebrow">CONSTRUCTION OPERATIONS</span>
            <h2>Know what&apos;s happening on site.</h2>
            <p>One simple place for your construction operations.</p>
          </div>
        </div>
      </aside>
      <section className="auth-form-area">
        <div className="auth-mobile-brand">
          <PublicBrand />
        </div>
        <div className="auth-form-wrap">
          <Link href={signup && !paidEmail ? signupOptionsHref : "/"} className="back-home">
            <ArrowLeft size={15} /> {signup && !paidEmail ? "Back to signup options" : "Back to Home"}
          </Link>
          <span className="eyebrow">YOUR SITE WORKSPACE</span>
          {paidEmail && <RegistrationProgress current={paidAccountCreated ? 3 : 2} />}
          <h1>{paidAccountCreated ? "Confirm your email." : paidEmail ? "Create your account." : signupChoice ? "Choose how to join ConStat" : signup ? "Join as an Employee" : "Welcome back."}</h1>
          <p>
            {paidAccountCreated ? `Open the confirmation link sent to ${paidEmail} to finish setting up your site. Your payment is already verified.` : paidEmail ? "Your first paid subscription period is verified. Use the same email to create your account and open your site." : signupChoice
              ? "Choose the registration path that fits your role."
              : signup
                ? "Use the email on your invitation. Confirm it, then sign in to enter your invitation code and wait for Super Admin approval."
                : "Sign in to see what’s happening on site."}
          </p>
          {signupChoice && (
            <div className="signup-choices" aria-label="Registration choices">
              <Link className="signup-choice-card" href="/subscribe">
                <strong>Start a company</strong>
                <span>Set up your first paid site.</span>
                <ArrowRight size={17} aria-hidden="true" />
              </Link>
              <Link className="signup-choice-card" href={employeeHref}>
                <strong>Join as an Employee</strong>
                <span>Use your employer&apos;s invitation.</span>
                <ArrowRight size={17} aria-hidden="true" />
              </Link>
            </div>
          )}
          {paidAccountCreated && (
            <div className="signup-choices">
              {error && <p className="error-message" role="alert">{error}</p>}
              {notice && <p className="notice-message" role="status">{notice}</p>}
              <Button type="button" disabled={resending} onClick={resendConfirmation}>
                {resending ? "Sending…" : "Resend confirmation"}
              </Button>
              <Link href="/login?next=/subscribe/complete">Already confirmed? Log in to open your site</Link>
            </div>
          )}
          {!signupChoice && !paidAccountCreated && (
          <form onSubmit={handleSubmit(submit)} noValidate>
            {signup ? (
              <>
                <Field
                  label="Full Name"
                  required
                  error={errors.fullName?.message}
                >
                  <input autoComplete="name" {...register("fullName")} />
                </Field>
                <Field
                  label="Email Address"
                  required
                  error={errors.email?.message}
                >
                  <input
                    type="email"
                    autoComplete="email"
                    readOnly={Boolean(paidEmail)}
                    {...register("email")}
                  />
                  {paidEmail && <small>This email is reserved for your paid subscription.</small>}
                </Field>
                <Field
                  label="Username"
                  required
                  error={errors.username?.message}
                >
                  <input autoComplete="username" {...register("username")} />
                  <small>
                    3–40 letters, numbers, dots, dashes or underscores.
                  </small>
                </Field>
              </>
            ) : (
              <Field
                label="Email Address"
                required
                error={errors.identifier?.message}
              >
                <input
                  autoComplete="username"
                  {...register("identifier", {
                    required: "Enter your email address.",
                  })}
                />
              </Field>
            )}
            <Field label="Password" required error={errors.password?.message}>
              <span className="password-input-wrap">
                <input
                  type={showPassword ? "text" : "password"}
                  autoComplete={signup ? "new-password" : "current-password"}
                  {...register("password", { required: "Enter your password." })}
                />
                <button type="button" aria-label={`${showPassword ? "Hide" : "Show"} password`} aria-pressed={showPassword} onClick={() => setShowPassword((value) => !value)}>{showPassword ? "Hide" : "Show"}</button>
              </span>
              {signup && (
                <small>
                  At least 8 characters, with uppercase, lowercase and a number.
                </small>
              )}
            </Field>
            {!signup && <Link href="/forgot-password">Forgot password?</Link>}
            {signup && (
              <Field
                label="Confirm Password"
                required
                error={errors.confirmPassword?.message}
              >
                <span className="password-input-wrap">
                  <input
                    type={showConfirmation ? "text" : "password"}
                    autoComplete="new-password"
                    {...register("confirmPassword")}
                  />
                  <button type="button" aria-label={`${showConfirmation ? "Hide" : "Show"} confirmation password`} aria-pressed={showConfirmation} onClick={() => setShowConfirmation((value) => !value)}>{showConfirmation ? "Hide" : "Show"}</button>
                </span>
              </Field>
            )}
            {(error || authError) && (
              <p className="error-message" role="alert">
                {error || authError}
              </p>
            )}
            {notice && (
              <p className="notice-message" role="status">
                {notice}
              </p>
            )}
            <Button
              type="submit"
              disabled={!ready || isSubmitting}
            >
              {isSubmitting
                ? "Please wait…"
                : signup
                  ? paidEmail ? "Create paid account" : "Create Employee account"
                  : "Login"}
              <ArrowRight size={17} />
            </Button>
          </form>
          )}
          {!paidAccountCreated && <p className="auth-switch">
            {signup || signupChoice ? "Already have an account?" : "Don’t have an account?"}{" "}
            <Link href={paidEmail ? "/login?next=/subscribe/complete" : signup || signupChoice ? "/login" : "/signup"}>
              {signup || signupChoice ? "Login" : "Sign Up"}
            </Link>
          </p>}
          {paidEmail && <p className="demo-disclaimer"><ShieldCheck size={16} /> Your site opens after payment verification and email confirmation.</p>}
        </div>
      </section>
    </main>
  );
}
export function AccountStatus() {
  const { user, ready, mode, logout, authError } = useStore();
  const router = useRouter();
  useEffect(() => {
    if (ready && !authError) {
      if (!user) router.replace("/login");
      else if (mode === "supabase") router.replace("/onboarding/company");
      else if (user.status === "approved") router.replace("/dashboard");
    }
  }, [ready, user, mode, authError, router]);
  const [error, setError] = useState("");
  if (!ready || !user)
    return (
      <main className="loading" id="main-content">
        {authError || "Opening your account…"}
      </main>
    );
  const copy =
    user.status === "rejected"
      ? [
          "Account not approved",
          "Your registration was declined. Contact your ConStat administrator for help.",
        ]
      : user.status === "inactive"
        ? [
            "Account inactive",
            "Your account has been deactivated. Contact your administrator to restore access.",
          ]
        : [
            "Account awaiting approval",
            "Your account has been created successfully. A ConStat administrator must approve your account before you can access construction projects.",
          ];
  return (
    <main className="status-page" id="main-content">
      <PublicBrand />
      <section className="status-card">
        <Clock3 size={32} />
        <span className="eyebrow">ACCOUNT STATUS</span>
        <h1>{copy[0]}</h1>
        <p>{copy[1]}</p>
        <p className="muted">
          {user.fullName} · {user.email}
        </p>
        <div className="inline-actions">
          <Button
            onClick={async () => {
              try {
                await logout();
                router.replace("/login");
              } catch {
                setError("Could not clear the session. Please try again.");
              }
            }}
          >
            Logout
          </Button>
          <Link className="btn btn-secondary" href="/">
            Return Home
          </Link>
        </div>
        {error && <p role="alert">{error}</p>}
      </section>
      <p className="demo-disclaimer">
        Local demo: your administrator must use this same browser to review your
        account.
      </p>
    </main>
  );
}
