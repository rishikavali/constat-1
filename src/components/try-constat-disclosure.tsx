"use client";

import { useState } from "react";
import Link from "next/link";
import { ArrowRight } from "lucide-react";

type DemoAccount = {
  id: string;
  role: "super_admin" | "employee";
  email: string;
  password: string;
};

export function TryConStatDisclosure({
  accounts,
}: {
  accounts: readonly DemoAccount[];
}) {
  const [open, setOpen] = useState(false);

  return (
    <div className="explore-demo" data-open={open}>
      <button
        id="try-constat-toggle"
        type="button"
        className="explore-demo-toggle"
        aria-expanded={open}
        aria-controls="try-constat-panel"
        onClick={() => setOpen((current) => !current)}
      >
        Try ConStat
      </button>
      <div
        id="try-constat-panel"
        className="explore-demo-panel"
        role="region"
        aria-labelledby="try-constat-toggle"
        aria-hidden={!open}
        inert={!open}
      >
        <div className="explore-demo-panel-inner">
          <div className="explore-demo-content">
            <p>Explore the product using either of the existing test accounts.</p>
            <div className="explore-demo-accounts">
              {accounts.map((account) => (
                <article key={account.id}>
                  <strong>
                    {account.role === "super_admin" ? "Super Admin" : "Employee"}
                  </strong>
                  <span>{account.email}</span>
                  <code>{account.password}</code>
                </article>
              ))}
            </div>
            <Link href="/demo-login" className="btn btn-primary">
              Go to login <ArrowRight size={18} aria-hidden="true" />
            </Link>
          </div>
        </div>
      </div>
    </div>
  );
}
