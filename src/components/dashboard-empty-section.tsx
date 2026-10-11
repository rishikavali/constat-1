import Link from "next/link";

export function DashboardEmptySection({
  title,
  message,
  href,
  action,
}: {
  title: string;
  message: string;
  href?: string;
  action?: string;
}) {
  return (
    <div className="dashboard-section-empty">
      <h3>{title}</h3>
      <p>{message}</p>
      {href && action && <Link href={href}>{action}</Link>}
    </div>
  );
}
