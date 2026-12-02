"use client";

import { useState } from "react";
import Image from "next/image";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { ArrowLeft, ArrowRight, HardHat, ShieldCheck } from "lucide-react";
import { PublicBrand } from "./public-brand";
import { useStore } from "./store";

const roles = [
  {
    role: "super_admin" as const,
    title: "Super Admin",
    description: "Review site activity, manage your team and explore reports.",
    button: "Explore as Super Admin",
    Icon: ShieldCheck,
  },
  {
    role: "employee" as const,
    title: "Employee",
    description: "Record quantities in Work Sheet and review site activity.",
    button: "Explore as Employee",
    Icon: HardHat,
  },
];

export function DemoEntry() {
  const { ready, startDemo } = useStore();
  const router = useRouter();
  const [opening, setOpening] = useState<string | null>(null);
  const [error, setError] = useState("");

  async function open(role: "super_admin" | "employee") {
    if (opening) return;
    setOpening(role);
    setError("");
    try {
      await startDemo(role);
      router.push(role === "employee" ? "/on-site" : "/dashboard");
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "The sample workspace could not open. Please try again.");
      setOpening(null);
    }
  }

  return (
    <main className="auth-layout demo-entry-layout" id="main-content">
      <aside className="auth-visual">
        <Image src="/images/landing/constat-crane-building.png" alt="Tower crane above a building under construction" fill sizes="50vw" loading="eager" />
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
        <div className="auth-mobile-brand"><PublicBrand /></div>
        <div className="auth-form-wrap demo-entry-content">
          <Link href="/" className="back-home"><ArrowLeft size={15} aria-hidden="true" /> Back to Home</Link>
          <span className="eyebrow">EXPLORE THE DEMO</span>
          <h1>See how your site works.</h1>
          <p>Choose a role and explore a sample site.</p>
          <div className="demo-role-list">
            {roles.map(({ role, title, description, button, Icon }) => (
              <article className="demo-role-card" key={role}>
                <span className="demo-role-icon" aria-hidden="true"><Icon size={19} strokeWidth={1.7} /></span>
                <h2>{title}</h2>
                <p>{description}</p>
                <button className="btn btn-primary" type="button" disabled={!ready || Boolean(opening)} onClick={() => void open(role)}>
                  {opening === role ? "Opening sample site…" : button}
                  <ArrowRight size={17} aria-hidden="true" />
                </button>
              </article>
            ))}
          </div>
          {!ready && <p role="status" className="demo-entry-status">Preparing the sample workspace…</p>}
          {error && <p role="alert" className="error-message">{error}</p>}
          <p className="demo-entry-note">This is sample data kept in your browser. It does not change registered sites or customer records.</p>
          <div className="demo-pricing-action">
            <Link className="demo-pricing-link" href="/pricing">See pricing <ArrowRight size={15} aria-hidden="true" /></Link>
          </div>
        </div>
      </section>
    </main>
  );
}
