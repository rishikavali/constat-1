import Link from "next/link";
import { ChevronRight } from "lucide-react";

export function SummaryRegisterHeading({ id, label, href, chevron = false }: {
  id: string; label: string; href: string; chevron?: boolean;
}) {
  return <h2 id={id} className="summary-register-heading">
    <Link href={href}>{label}{chevron && <ChevronRight size={18} aria-hidden="true" />}</Link>
  </h2>;
}

export function SummaryRecordLink({ href, children }: { href: string; children: React.ReactNode }) {
  return <Link href={href} className="summary-record-link">{children}</Link>;
}
