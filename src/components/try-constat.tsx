"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { ArrowRight } from "lucide-react";
import { demoAccounts } from "@/lib/auth-seed";

const credentialsId = "landing-test-credentials";

export function TryConStat() {
  const [showCredentials, setShowCredentials] = useState(true);
  const [credentialsHidden, setCredentialsHidden] = useState(false);

  useEffect(() => {
    if (showCredentials) return;

    const delay = window.matchMedia("(prefers-reduced-motion: reduce)").matches
      ? 0
      : 280;
    const timeoutId = window.setTimeout(
      () => setCredentialsHidden(true),
      delay,
    );

    return () => window.clearTimeout(timeoutId);
  }, [showCredentials]);

  function toggleCredentials() {
    if (showCredentials) {
      setShowCredentials(false);
      return;
    }

    setCredentialsHidden(false);
    setShowCredentials(true);
  }

  return (
    <section className="landing-section try-constat">
      <div className="try-constat-copy">
        <h2>Try ConStat</h2>
        <p>Explore the product using either of the existing test accounts.</p>
      </div>
      <div className="try-constat-actions">
        <button
          type="button"
          className="btn btn-secondary try-credentials-toggle"
          aria-expanded={showCredentials}
          aria-controls={credentialsId}
          onClick={toggleCredentials}
        >
          {showCredentials ? "Hide test credentials" : "Show test credentials"}
        </button>
        <Link href="/login" className="btn btn-primary">
          Go to login <ArrowRight size={18} />
        </Link>
      </div>
      <div
        id={credentialsId}
        className="try-account-list"
        aria-label="Test credentials"
        aria-hidden={credentialsHidden}
        inert={credentialsHidden}
        data-visible={showCredentials}
      >
        {demoAccounts.map((account) => (
          <article key={account.id}>
            <strong>
              {account.role === "super_admin" ? "Super Admin" : "Employee"}
            </strong>
            <span>{account.email}</span>
            <code>{account.password}</code>
          </article>
        ))}
      </div>
    </section>
  );
}
