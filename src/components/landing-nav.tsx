"use client";
import Link from "next/link";
import { useState } from "react";
import { Menu, X, ArrowRight } from "lucide-react";
import { PublicBrand } from "./public-brand";
export function LandingNav({
  showPricingLink = true,
  pricingAccent = false,
}: {
  showPricingLink?: boolean;
  pricingAccent?: boolean;
}) {
  const [open, setOpen] = useState(false);
  return (
    <header className="landing-nav">
      <PublicBrand />
      <button
        className="landing-menu"
        aria-label={open ? "Close menu" : "Open menu"}
        aria-expanded={open}
        aria-controls="public-navigation"
        onClick={() => setOpen(!open)}
      >
        {open ? <X /> : <Menu />}
      </button>
      <nav
        id="public-navigation"
        className={open ? "open" : ""}
        aria-label="Public navigation"
      >
        <Link href="/" onClick={() => setOpen(false)}>
          Home
        </Link>
        <Link href="/#features" onClick={() => setOpen(false)}>
          Features
        </Link>
        <Link href="/login">Login</Link>
        {showPricingLink && (
          <Link
            href="/pricing"
            className={`btn btn-primary${pricingAccent ? " landing-pricing-accent" : ""}`}
          >
            View pricing <ArrowRight size={16} aria-hidden="true" />
          </Link>
        )}
      </nav>
    </header>
  );
}
