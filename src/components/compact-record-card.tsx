import type { ReactNode } from "react";

export function CompactRecordCard({
  title,
  date,
  subtitle,
  fields,
  attachments,
  actions,
  extra,
}: {
  title: ReactNode;
  date: ReactNode;
  subtitle?: ReactNode;
  fields: { label: string; value: ReactNode }[];
  attachments?: ReactNode;
  actions?: ReactNode;
  extra?: ReactNode;
}) {
  return <>
    <div className="compact-record-card-heading"><strong>{title}</strong><span>{date}</span></div>
    {subtitle && <p className="compact-record-card-subtitle">{subtitle}</p>}
    <dl className="compact-record-card-fields">{fields.map((field) =>
      <div key={field.label}><dt>{field.label}</dt><dd>{field.value}</dd></div>
    )}</dl>
    {extra}
    {attachments && <div className="compact-record-attachments">{attachments}</div>}
    {actions}
  </>;
}
