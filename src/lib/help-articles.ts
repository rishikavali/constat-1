import { labourRegisterLabel } from "./register-links";

export type HelpCategory = "Getting started" | "People and access" | "Daily tracking" | "Sites and billing";
export type HelpArticle = {
  slug: string;
  title: string;
  category: HelpCategory;
  summary: string;
  sectionTitle?: string;
  steps: string[];
  links: { label: string; href: string }[];
};

export const helpCategories: { name: HelpCategory; description: string }[] = [
  { name: "Getting started", description: "Set up a company, site and daily workspace." },
  { name: "People and access", description: "Invite employees and control where they can work." },
  { name: "Daily tracking", description: "Record activity, materials and site operations." },
  { name: "Sites and billing", description: "Manage paid access, completion and renewals." },
];

export const helpArticles: HelpArticle[] = [
  {
    slug: "about-your-data",
    title: "About your data",
    category: "Getting started",
    summary: "Registered sites and the local demo keep different kinds of records.",
    sectionTitle: "Where your data is kept",
    steps: [
      "Registered workspace records are stored in the cloud for each site. Choose Current project to view that site's records.",
      "Local demo backups cover browser-local demo data. They are not complete exports of your registered cloud workspace.",
      "History kept only in this browser is not automatically uploaded into a registered workspace.",
    ],
    links: [],
  },
  {
    slug: "start-a-company",
    title: "Start a company and first site",
    category: "Getting started",
    summary: "A new Super Admin completes the subscription checkout before account and site setup.",
    steps: [
      "From Sign Up, choose Start a company. ConStat opens the subscription checkout.",
      "Complete the required ₹2,999 payment. An authorized mandate or a pending checkout alone does not finish registration.",
      "After payment is verified, finish account and first-site setup. If the browser closes, return to the registration flow to recover the verified checkout.",
      "Confirm your email, sign in and open My Sites to see the site and its current status.",
    ],
    links: [{ label: "Registration options", href: "/signup" }, { label: "My Sites", href: "/my-sites" }],
  },
  {
    slug: "join-as-employee",
    title: "Join as an Employee",
    category: "People and access",
    summary: "Employee signup is free and needs an invitation for the same email address.",
    steps: [
      "Ask your company Super Admin for an invitation sent to the email you will use.",
      "From Sign Up, choose Join as an Employee. Complete the Employee form and confirm the email link.",
      "Enter or accept the invitation code when prompted. Your Super Admin must approve the membership before workspace access starts.",
      "After approval, use only the assigned sites and tracking metrics shown in your workspace. Ask the Super Admin if an expected site or metric is missing.",
    ],
    links: [{ label: "Employee signup", href: "/signup/employee" }, { label: "Dashboard", href: "/dashboard" }],
  },
  {
    slug: "invite-and-approve-employees",
    title: "Invite and approve employees",
    category: "People and access",
    summary: "Super Admins invite staff, approve their confirmed accounts and assign access.",
    steps: [
      "Open User Management and create an invitation for the employee's exact signup email.",
      "After the employee confirms email and accepts the invitation, review the pending membership and approve it.",
      "Assign Project access and the tracking groups or metrics the employee needs. New assignments do not automatically grant every metric.",
      "Review access again if a site is completed or its paid tracking period ends; historical viewing can remain while new entries are locked.",
    ],
    links: [{ label: "User Management", href: "/users" }, { label: "My Sites", href: "/my-sites" }],
  },
  {
    slug: "add-and-switch-sites",
    title: "Add, switch and manage sites",
    category: "Sites and billing",
    summary: "Keep each project's records and billing status in its own site.",
    steps: [
      "Open My Sites to review your companies and sites. Super Admins can start Add Site from there.",
      "Complete the site's required checkout; tracking access begins only when payment is verified.",
      "Use Current project in the header to switch the active site. This changes the workspace you are viewing.",
      "Use Manage site beside a site to reach its subscription details, renewal and other available actions.",
    ],
    links: [{ label: "My Sites", href: "/my-sites" }, { label: "Dashboard", href: "/dashboard" }],
  },
  {
    slug: "tracking-groups-and-daily-work",
    title: "Tracking groups, metrics and Work Log",
    category: "Daily tracking",
    summary: "Open a group from the sidebar and record the work your site actually tracks.",
    steps: [
      "Choose a site from Current project, then expand a tracking group in the sidebar.",
      "Open the metric you need. Use the date controls to inspect the correct workday before adding an entry.",
      "In Work Log, add tracking metrics for work outputs. Work Sheet shows quantities executed by work item, and Work Diary keeps written notes.",
      "Super Admins can adjust group and metric setup from Settings → Tracking setup; employees see only their permitted tracking items.",
    ],
    links: [{ label: "Work Log", href: "/work-activities" }, { label: "Work Sheet", href: "/work-log" }, { label: "Work Diary", href: "/daily-work-notes" }],
  },
  {
    slug: "workforce-and-attendance",
    title: "Workforce, attendance and labour count",
    category: "Daily tracking",
    summary: "Keep employee lists, daily attendance and labour counts separate.",
    steps: [
      "Open Workforce to view Technical or Non-Technical Employees and maintain the roster when you have edit access.",
      "Use Daily Attendance to record who was present on a workday.",
      `Use ${labourRegisterLabel} for daily labour totals. Check the selected date before saving.`,
      "The Dashboard shows recorded attendance and labour activity for the selected period.",
    ],
    links: [{ label: "Technical Employees", href: "/employees" }, { label: "Daily Attendance", href: "/attendance" }, { label: labourRegisterLabel, href: "/labour" }],
  },
  {
    slug: "materials-and-stock",
    title: "Materials received, consumed and stock",
    category: "Daily tracking",
    summary: "Material balances reflect recorded receipts and consumption.",
    steps: [
      "Open Material Log to record a receipt or consumption against the selected site and date.",
      "Use the Steel, Cement, Fine Aggregate or Coarse Aggregate screens when you need a specific material's history.",
      "Open Inventory for the current balance. Review the underlying records if a balance differs from the physical stock count.",
    ],
    links: [{ label: "Material Log", href: "/materials" }, { label: "Inventory", href: "/inventory" }],
  },
  {
    slug: "machinery-and-site-operations",
    title: "Machinery, diesel, expenses, stores and issues",
    category: "Daily tracking",
    summary: "Use the matching screen for equipment and other site operations.",
    steps: [
      "Open Machinery for equipment records and Diesel Log for fuel entries.",
      "Use Accounts for Daily Expenses. In Site Operations, use Stores for daily item usage and Site issues to report and resolve problems.",
      "Select the correct site and work date before saving. The Dashboard summarizes activity from these records.",
    ],
    links: [{ label: "Machinery", href: "/machinery" }, { label: "Diesel Log", href: "/diesel" }, { label: "Accounts", href: "/accounts" }, { label: "Site issues", href: "/issues" }],
  },
  {
    slug: "record-editing-window",
    title: "Create, edit and view records",
    category: "Daily tracking",
    summary: "Employee entry changes follow the site's permissions and the Asia/Kolkata workday cutoff.",
    steps: [
      "Open the appropriate tracking screen and choose the work date before creating an entry.",
      "Employees can create or edit entries for today and yesterday in Asia/Kolkata. A workday becomes view only at midnight after the following day (IST).",
      "Employees cannot change an existing entry's work date. Older entries remain available to view.",
      "Super Admins can edit historical records when the site is writable. Completed, expired or otherwise restricted sites can remain view only regardless of role.",
    ],
    links: [{ label: "Dashboard", href: "/dashboard" }, { label: "My Sites", href: "/my-sites" }],
  },
  {
    slug: "configure-metrics",
    title: "Configure metrics and preserve history",
    category: "Daily tracking",
    summary: "Change future forms without rewriting the fields on past records.",
    steps: [
      "As a Super Admin, open Settings → Tracking setup and choose the site and tracking metric to configure.",
      "Save field and group changes after reviewing the form. New entries use the current setup.",
      "Past entries retain the field version recorded with them. Open their history to see the labels and values that applied when saved.",
      "If a metric is hidden or a field is removed from the current form, review the historical entries before assuming data was deleted.",
    ],
    links: [],
  },
  {
    slug: "complete-renew-and-read-only",
    title: "Complete Site, Renew Site and read-only access",
    category: "Sites and billing",
    summary: "Site history remains viewable when tracking is stopped or paid access ends.",
    steps: [
      "From My Sites, open Manage site to review the site's current status and available actions.",
      "Complete Site stops new tracking immediately. It is separate from a subscription cancellation.",
      "Use Renew Site to reopen when eligible. If the verified paid period has ended, new tracking waits for verified renewal payment.",
      "In a read-only state, review existing records and attachments. New entries, edits and permission changes stay locked until access is restored.",
    ],
    links: [{ label: "My Sites", href: "/my-sites" }],
  },
  {
    slug: "payments-and-account",
    title: "Payment methods, account and password",
    category: "Sites and billing",
    summary: "Use site management for billing details and your account menu for profile settings.",
    steps: [
      "Open My Sites → Manage site → Manage subscription for billing details, payment status and payment-method actions.",
      "Changing a payment method does not by itself renew expired access or settle an overdue payment. Follow the recovery action shown for the site.",
      "Payment-method changes can be unavailable close to the next scheduled debit or while a payment is unresolved; the subscription view explains the current restriction.",
      "Open the account menu for Profile. If you cannot sign in, use Forgot password on Login and follow the email link.",
    ],
    links: [{ label: "My Sites", href: "/my-sites" }, { label: "Profile", href: "/profile" }, { label: "Forgot password", href: "/forgot-password" }],
  },
];

export function searchHelpArticles(query: string, category?: HelpCategory) {
  const needle = query.trim().toLocaleLowerCase();
  return helpArticles.filter((article) =>
    (!category || article.category === category) &&
    (!needle || [article.title, article.summary, article.category, ...article.steps]
      .join(" ").toLocaleLowerCase().includes(needle)),
  );
}
