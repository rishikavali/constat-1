import Link from "next/link";
import type { MouseEventHandler } from "react";

type PublicBrandProps = {
  href?: string;
  ariaLabel?: string;
  className?: string;
  showBeta?: boolean;
  onClick?: MouseEventHandler<HTMLAnchorElement>;
};

export function PublicBrand({
  href = "/",
  ariaLabel = "ConStat home",
  className = "",
  showBeta = false,
  onClick,
}: PublicBrandProps = {}) {
  return (
    <Link
      className={`public-brand ${className}`.trim()}
      href={href}
      aria-label={ariaLabel}
      onClick={onClick}
    >
      <span className="logo-mark" aria-hidden="true">
        C<span />
      </span>
      <span className="public-brand-copy">
        ConStat<small>CONSTRUCTION STATISTICS</small>
      </span>
      {showBeta && <span className="beta">BETA</span>}
    </Link>
  );
}
