import Link from "next/link";
import { EmptyIllustration, type EmptyIllustrationKind } from "./empty-illustration";

export function DashboardEmptySection({
  title,
  message,
  href,
  action,
  illustration,
}: {
  title: string;
  message: string;
  href?: string;
  action?: string;
  illustration?: EmptyIllustrationKind;
}) {
  return (
    <div className={`dashboard-section-empty ${illustration ? "dashboard-section-illustrated" : ""}`}>
      {illustration && <EmptyIllustration kind={illustration} />}
      <h3>{title}</h3>
      <p>{message}</p>
      {href && action && <Link href={href}>{action}</Link>}
    </div>
  );
}
