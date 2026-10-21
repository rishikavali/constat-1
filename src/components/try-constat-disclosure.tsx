"use client";

import { useState } from "react";
import Link from "next/link";
import { ArrowRight } from "lucide-react";

export function TryConStatDisclosure() {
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
            <p>Choose a role to explore a sample site. Its records stay in your browser.</p>
            <Link href="/demo-login" className="btn btn-primary">
              Explore the demo <ArrowRight size={18} aria-hidden="true" />
            </Link>
          </div>
        </div>
      </div>
    </div>
  );
}
