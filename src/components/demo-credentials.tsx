"use client";

import { useEffect, useRef, useState } from "react";
import { Check, Copy } from "lucide-react";
import { PublicBrand } from "./public-brand";

export type DemoAccount = {
  id: string;
  role: "super_admin" | "employee";
  email: string;
  password: string;
};

function CopyValue({
  account,
  field,
}: {
  account: DemoAccount;
  field: "email" | "password";
}) {
  const [message, setMessage] = useState("");
  const timeout = useRef<ReturnType<typeof setTimeout> | null>(null);
  const role = account.role === "super_admin" ? "Super Admin" : "Employee";

  useEffect(() => () => {
    if (timeout.current) clearTimeout(timeout.current);
  }, []);

  async function copy() {
    try {
      await navigator.clipboard.writeText(account[field]);
      setMessage("Copied");
    } catch {
      setMessage("Copy failed");
    }
    if (timeout.current) clearTimeout(timeout.current);
    timeout.current = setTimeout(() => setMessage(""), 1800);
  }

  return (
    <div className="demo-credential-value">
      <span className="demo-credential-label">{field === "email" ? "Email" : "Password"}</span>
      <div className="demo-credential-line">
        <code>{account[field]}</code>
        <button
          type="button"
          className="demo-copy-button"
          aria-label={`Copy ${role} ${field}`}
          onClick={() => void copy()}
        >
          {message === "Copied" ? <Check size={16} aria-hidden="true" /> : <Copy size={16} aria-hidden="true" />}
        </button>
      </div>
      <span className="demo-copy-status" role="status" aria-live="polite">{message}</span>
    </div>
  );
}

export function DemoCredentials({ accounts }: { accounts: readonly DemoAccount[] }) {
  return (
    <aside className="demo-credentials-panel" aria-labelledby="demo-credentials-title">
      <div className="demo-credentials-inner">
        <PublicBrand />
        <div>
          <span className="eyebrow">TRY CONSTAT</span>
          <h2 id="demo-credentials-title">Choose a demo account.</h2>
          <p>Explore a sample site using either account. Its records stay in this browser.</p>
        </div>
        <div className="demo-credential-accounts">
          {accounts.map((account) => (
            <section className="demo-credential-account" key={account.id} aria-label={`${account.role === "super_admin" ? "Super Admin" : "Employee"} demo credentials`}>
              <h3>{account.role === "super_admin" ? "Super Admin" : "Employee"}</h3>
              <CopyValue account={account} field="email" />
              <CopyValue account={account} field="password" />
            </section>
          ))}
        </div>
      </div>
    </aside>
  );
}
