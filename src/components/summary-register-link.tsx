import Link from "next/link";
import { ChevronRight } from "lucide-react";
import { useId } from "react";
import { withRegisterSite } from "@/lib/register-links";
import { useReportingPeriod } from "./reporting-period";

export function SummarySection({ id, label, href, className, headingAction, children }: {
  id?: string; label: string; href?: string; className?: string;
  headingAction?: React.ReactNode; children: React.ReactNode;
}) {
  const fallback = useId();
  const { projectId } = useReportingPeriod();
  const headingId = id ?? fallback;
  return <section className={["group-summary-card", className].filter(Boolean).join(" ")} aria-labelledby={headingId}>
    <div className="summary-section-header">
      <h2 id={headingId} className="summary-register-heading">
        {href ? <Link href={withRegisterSite(href, projectId)}>{label}<ChevronRight size={17} aria-hidden="true" /></Link> : <span>{label}</span>}
      </h2>
      {headingAction}
    </div>
    {children}
  </section>;
}

export function SummaryFigures({ figures, className }: {
  figures: { label: string; value: React.ReactNode; id?: string }[];
  className?: string;
}) {
  if (!figures.length) return null;
  return <dl className={["summary-figures", className].filter(Boolean).join(" ")} data-columns={Math.min(figures.length, 3)}>
    {figures.map(({ label, value, id }) => <div key={id ?? label}><dt>{label}</dt><dd>{value}</dd></div>)}
  </dl>;
}

export function SummaryMeasure({ value, unit }: { value: React.ReactNode; unit?: string }) {
  return <span className="summary-measure">
    <strong>{value}</strong>{unit && <>{" "}<span>{unit}</span></>}
  </span>;
}

export function SummaryRecordLink({ href, children }: { href: string; children: React.ReactNode }) {
  const { projectId } = useReportingPeriod();
  return <Link href={withRegisterSite(href, projectId)} className="summary-record-link">
    {children}<ChevronRight size={14} className="summary-row-chevron" aria-hidden="true" />
  </Link>;
}
