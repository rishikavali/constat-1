import type { ReactNode } from "react";
import { Forklift, NotebookPen, Package, SlidersHorizontal, Users, Wallet, Warehouse } from "lucide-react";
import { displayDate, money, number } from "@/lib/format";
import { SummaryFigures, SummaryMeasure } from "./summary-register-link";
import { LandingTabs } from "./landing-tabs";
import styles from "./landing-feature-explorer.module.css";

// Fictional examples for 15–19 November 2026, independent of site and demo accounts.
const samplePeriodDays = 5;
const machines = [
  { name: "AJAX", type: "Concrete Mixer", quantity: 8, unit: "h" },
  { name: "Hyundai", type: "Excavator", quantity: 6, unit: "h" },
  { name: "Swaraj", type: "Tractor", quantity: 120, unit: "km" },
];
const dieselLitres = [57, 100, 77].reduce((total, litres) => total + litres, 0);
const attendance = [
  { name: "Asha Rao", designation: "Site Engineer", category: "Technical", present: samplePeriodDays, absent: 0 },
  { name: "Nikhil Shah", designation: "Site Supervisor", category: "Technical", present: samplePeriodDays - 1, absent: 1 },
  { name: "Meena Das", designation: "Storekeeper", category: "Non-technical", present: samplePeriodDays, absent: 0 },
];
const labour = [8, 9, 7, 5, 6];
const labourTotal = labour.reduce((total, count) => total + count, 0);
const materials = [
  { name: "Cement", received: 250, consumed: 104, unit: "bags" },
  { name: "Steel", received: 24, consumed: 5.6, unit: "tonnes" },
  { name: "Sand", received: 80, consumed: 18, unit: "m³" },
  { name: "Coarse aggregate", received: 112, consumed: 61, unit: "m³" },
];
const expenses = [
  { date: "2026-11-19", description: "Plywood for formwork", amount: 20600 },
  { date: "2026-11-18", description: "Travel advance for crew", amount: 1200 },
  { date: "2026-11-17", description: "Pump replacement parts", amount: 6800 },
];
const workItems = [
  { name: "Excavation", quantity: 56, unit: "m³", rate: 250 },
  { name: "Reinforcement", quantity: 3.5, unit: "tonnes", rate: 82000 },
  { name: "Temporary fencing", quantity: 120, unit: "running ft", rate: 150 },
].map(item => ({ ...item, value: item.quantity * item.rate }));
const workTotal = workItems.reduce((total, item) => total + item.value, 0);
const storeItems = [
  { name: "Concrete vibrator", days: ["2026-11-19", "2026-11-18"] },
  { name: "Welding machine", days: ["2026-11-17"] },
];
const issues = [
  { name: "Loose shuttering near the ramp", status: "Open" },
  { name: "Replace the damaged safety sign", status: "Resolved" },
];

function PreviewCard({ title, compact = false, children }: { title: string; compact?: boolean; children: ReactNode }) {
  return (
    <section className={`group-summary-card ${styles.card}${compact ? ` ${styles.compactCard}` : ""}`} aria-label={title}>
      <header className={`summary-section-header ${styles.cardHeading}`}>
        <h4 className="summary-register-heading">{title}</h4>
      </header>
      {children}
    </section>
  );
}

function PreviewTable({ label, headings, rows, numeric = [], firstColumn, total, className }: {
  label: string;
  headings: readonly string[];
  rows: readonly (readonly ReactNode[])[];
  numeric?: readonly number[];
  firstColumn?: "date" | "serial";
  total?: { label: string; value: string };
  className?: string;
}) {
  return (
    <div className={`table-scroll ${styles.tableScroll}${className ? ` ${className}` : ""}`} role="region" aria-label={`${label} table`} tabIndex={0}>
      <table className="workspace-table">
        <thead>
          <tr>{headings.map((heading, index) => (
            <th key={heading} scope="col" className={numeric.includes(index) ? "numeric-column" : undefined}>{heading}</th>
          ))}</tr>
        </thead>
        <tbody>{rows.map((row, rowIndex) => (
          <tr key={rowIndex}>{row.map((cell, index) => (
            <td key={index} data-table-column={index === 0 ? firstColumn : undefined}
              className={numeric.includes(index) ? "numeric-column" : undefined}>{cell}</td>
          ))}</tr>
        ))}</tbody>
        {total && <tfoot>
          <tr>
            <th scope="row" colSpan={headings.length - 1}><span>{total.label}</span></th>
            <td className="numeric-column">{total.value}</td>
          </tr>
        </tfoot>}
      </table>
    </div>
  );
}

function PreviewFigures({ figures }: {
  figures: readonly { label: string; value: number | string; unit?: string }[];
}) {
  return <SummaryFigures className={styles.figures} figures={figures.map(({ label, value, unit }) => ({
    label, value: <SummaryMeasure value={typeof value === "number" ? number(value) : value} unit={unit} />,
  }))} />;
}

function DateValue({ date }: { date: string }) {
  return <time dateTime={date}>{displayDate(date)}</time>;
}

function MachineryPreview() {
  return <>
    <PreviewCard title="Machinery Usage">
      <PreviewFigures figures={[
        { label: "Recorded hours", value: machines.filter(machine => machine.unit === "h").reduce((total, machine) => total + machine.quantity, 0), unit: "h" },
        { label: "Recorded distance", value: machines.filter(machine => machine.unit === "km").reduce((total, machine) => total + machine.quantity, 0), unit: "km" },
        { label: "Machines used", value: machines.length },
      ]} />
      <PreviewTable label="Machinery usage" headings={["Machine", "Machine type", "Usage"]} numeric={[2]}
        rows={machines.map(machine => [machine.name, machine.type,
          <>{number(machine.quantity)} <span className="work-unit">{machine.unit}</span></>])} />
    </PreviewCard>
    <PreviewCard title="Diesel Log" compact>
      <PreviewFigures figures={[
        { label: "Total litres", value: dieselLitres, unit: "L" },
        { label: "Total cost", value: money(dieselLitres * 103) },
      ]} />
    </PreviewCard>
  </>;
}

function WorkforcePreview() {
  return <>
    <PreviewCard title="Employee attendance">
      <PreviewTable label="Employee attendance" headings={["Employee", "Designation", "Category", "Present (days)", "Absent (days)"]}
        numeric={[3, 4]} rows={attendance.map(row => [row.name, row.designation, row.category, row.present, row.absent])} />
    </PreviewCard>
    <PreviewCard title="Labour" compact>
      <PreviewFigures figures={[
        { label: "Total labour", value: labourTotal, unit: "person-days" },
        { label: "Recorded days", value: labour.length, unit: "days" },
        { label: "Avg. per recorded day", value: labourTotal / labour.length, unit: "people" },
      ]} />
    </PreviewCard>
  </>;
}

function MaterialsPreview() {
  return (
    <PreviewCard title="Material inventory">
      <PreviewTable label="Material inventory" headings={["Material", "Received", "Consumed", "Available", "Unit"]}
        numeric={[1, 2, 3]} rows={materials.map(row => [row.name, number(row.received), number(row.consumed),
          number(row.received - row.consumed), <span key="unit" className="work-unit">{row.unit}</span>])} />
    </PreviewCard>
  );
}

function AccountsPreview() {
  return (
    <PreviewCard title="Daily Expenses">
      <PreviewFigures figures={[{ label: "Total expenses", value: money(expenses.reduce((total, entry) => total + entry.amount, 0)) }]} />
      <PreviewTable label="Daily expenses" headings={["Date", "Description", "Amount (₹)"]} numeric={[2]} firstColumn="date"
        rows={expenses.map(entry => [<DateValue key="date" date={entry.date} />, entry.description, money(entry.amount)])} />
    </PreviewCard>
  );
}

function WorkLogPreview() {
  return <>
    <PreviewCard title="Work Sheet">
      <PreviewTable label="Work Sheet" className={styles.workSheetTable} firstColumn="serial"
        headings={["Sl. No.", "Work item", "Quantity executed", "Unit", "Rate (₹/unit)", "Value (₹)"]}
        numeric={[2, 4, 5]}
        rows={workItems.map((item, index) => [
          index + 1,
          <strong key="item">{item.name}</strong>,
          number(item.quantity),
          <span key="unit" className="work-unit">{item.unit}</span>,
          money(item.rate),
          <strong key="value">{money(item.value)}</strong>,
        ])}
        total={{ label: "Total value of work recorded", value: money(workTotal) }} />
    </PreviewCard>
    <PreviewCard title="Work Diary">
      <div className={styles.diaryNote}>
        <DateValue date="2026-11-19" />
        <p>Completed the footing excavation and checked the reinforcement before the pour.</p>
      </div>
    </PreviewCard>
  </>;
}

function OperationsPreview() {
  return <>
    <PreviewCard title="Stores">
      <PreviewTable label="Stores usage" headings={["Item", "Days used", "Last used"]} numeric={[1]}
        rows={storeItems.map(item => [item.name, item.days.length, <DateValue key="date" date={item.days[0]} />])} />
      <p className={styles.tableNote}>Only recorded days are counted.</p>
    </PreviewCard>
    <PreviewCard title="Site issues">
      <PreviewTable label="Site issues" headings={["Issue", "Status"]}
        rows={issues.map(issue => [issue.name, <span key="status" className={styles.issueStatus}>{issue.status}</span>])} />
    </PreviewCard>
  </>;
}

const previews = [
  { id: "machinery", label: "Machinery", icon: Forklift, description: "Review machine usage and diesel in one place.", Content: MachineryPreview },
  { id: "workforce", label: "Workforce", icon: Users, description: "Review employee attendance and daily labour counts.", Content: WorkforcePreview },
  { id: "materials", label: "Materials", icon: Package, description: "See what came in, what was used and what’s available.", Content: MaterialsPreview },
  { id: "accounts", label: "Accounts", icon: Wallet, description: "Review recorded site expenses and their total.", Content: AccountsPreview },
  { id: "work-log", label: "Work Log", icon: NotebookPen, description: "Review quantities in Work Sheet and daily notes in Work Diary.", Content: WorkLogPreview },
  { id: "site-operations", label: "Site Operations", icon: Warehouse, description: "Review store usage and follow up on site issues.", Content: OperationsPreview },
] as const;

export function LandingFeatureExplorer() {
  return (
    <section id="features" className={`landing-section ${styles.section}`} aria-labelledby="tracking-features-title">
      <header className={styles.heading}>
        <span className="eyebrow">WHAT CONSTAT TRACKS</span>
        <h2 id="tracking-features-title" className="landing-section-title">Everything on site. One place.</h2>
      </header>
      <LandingTabs
        label="Tracking areas"
        classes={{
          root: styles.explorer,
          tabs: styles.tabs,
          panels: styles.previewStack,
          panel: `${styles.preview} group-summary-page`,
        }}
        items={previews.map(({ id, label, icon: Icon, description, Content }) => ({
          id, label,
          icon: <Icon size={24} strokeWidth={1.7} aria-hidden="true" />,
          content: (
            <>
              <header className={styles.previewHeading}>
                <h3>{label}</h3>
                <span className={styles.sampleLabel}>Sample data</span>
                <p>{description}</p>
                <span className={styles.samplePeriod}>Sample period · {samplePeriodDays} days</span>
              </header>
              <Content />
            </>
          ),
        }))}
      />
      <div className={styles.customization}>
        <SlidersHorizontal size={22} strokeWidth={1.7} aria-hidden="true" />
        <p><strong>Make it work your way.</strong> Add custom fields and choose your dashboard totals.</p>
      </div>
    </section>
  );
}
