import Link from "next/link";
import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { LandingNav } from "@/components/landing-nav";
import { PolicyLinks } from "@/components/policy-links";
import { SITE_MONTHLY_PRICE } from "@/lib/company-billing";

export const metadata: Metadata = {
  title: "ConStat policy drafts — not final customer terms",
  robots: { index: false, follow: false },
};

const pages = {
  "cancellation-refunds": {
    title: "Cancellation and refunds",
    paragraphs: [
      `Each paid site has a separate ${SITE_MONTHLY_PRICE} monthly subscription and its own renewal date. There is no trial. Existing free-site access is preserved.`,
      "A company Super Admin can choose My Sites → Manage site → Complete site. This moves the site to Completed sites, makes it read-only immediately and pauses billing. Records, attachments and existing paid dates are preserved. Completion does not issue a refund.",
      "Choose Renew site before paid expiry to reopen the same site and resume its paused subscription on the original billing schedule, without another charge. If the site remains completed at expiry, its paused subscription ends without charging for another cycle; history remains read-only.",
      "Renewing after expiry requires a successful, verified payment. The new billing cycle starts from that payment; the inactive gap is not charged. Pending or failed payments do not unlock tracking. Existing permissions continue to apply.",
      "Subscriptions cancelled previously keep their actual status and any remaining verified paid access. They are not automatically completed or restarted. ConStat does not provide a customer refund workflow. If a billing change is awaiting confirmation, check its status before retrying.",
    ],
  },
  terms: {
    title: "Terms — pre-release information",
    paragraphs: [
      "ConStat records construction-site operations for companies and their assigned users. Company Super Admins manage invitations and project assignments. Use only information you are authorized to record and share, and keep your account credentials private.",
      "The staging service is for designated test accounts and test projects. Test Mode checkout uses no real money. A checkout success message alone does not unlock a paid site; the server independently verifies its payment and invoice.",
      "Site records and audit history are retained when paid access expires. Completing a site is not a data-deletion request. Browser-local demo records are separate from registered cloud accounts and are not automatically imported.",
      "The merchant's legal identity, address, final service terms, data-retention commitments and dispute process require owner approval before production. This pre-release notice is not a finalized commercial agreement.",
    ],
  },
  privacy: {
    title: "Privacy — pre-release information",
    paragraphs: [
      "Registered accounts use Supabase authentication. ConStat stores profiles, company and project memberships, operational records, uploaded site photos and audit records to provide access and site reporting. Photos are held in private, project-scoped storage.",
      "Razorpay handles payment authorization. ConStat stores subscription, payment and invoice identifiers, verified amounts and billing periods; it does not store your card number, CVV or UPI PIN. Never send those details to support.",
      "Vercel hosts the staging application and Supabase provides its database, authentication and private media. Authentication cookies maintain your session. The isolated local demo stores its demonstration records in your browser.",
      "Before production, the owner must publish a privacy contact, retention and deletion schedule, applicable processing locations, rights/request procedure and approved final privacy notice. No retention duration or privacy guarantee is implied by this draft.",
    ],
  },
  support: {
    title: "Support",
    paragraphs: [
      "During staging testing, contact the ConStat operator through your existing test channel. Include the page, time and a description of the problem. Do not send a password, session token, invitation code, card details, CVV or UPI PIN.",
      "For a pending payment, use My Sites → Manage site → Manage subscription → Refresh payment status. This checks existing payment records; it does not make another payment. Use Complete site and Renew site to pause and reopen a site. If a billing change remains unconfirmed, contact support before retrying.",
      "A public support address, merchant identity and response commitments must be published before customer launch. No unverified contact address is shown here.",
    ],
  },
} as const;

export default async function PolicyPage({ params }: { params: Promise<{ section: string }> }) {
  const { section } = await params;
  if (!Object.prototype.hasOwnProperty.call(pages, section)) notFound();
  const page = pages[section as keyof typeof pages];
  return <div className="landing light-landing public-pricing-page">
    <LandingNav />
    <main id="main-content" className="landing-section public-pricing-intro" style={{ maxWidth: "850px", marginInline: "auto" }}>
      <span className="eyebrow">CONSTAT · PRE-RELEASE</span>
      <h1>{page.title}</h1>
      <p role="note">Draft for review — not final customer terms. Staging / Test Mode information only. Live billing is not enabled. Final production notices are awaiting approval.</p>
      {page.paragraphs.map(paragraph => <p key={paragraph} style={{ marginBlock: "1.5rem", lineHeight: 1.7 }}>{paragraph}</p>)}
      <Link href="/pricing">View pricing</Link>
    </main>
    <footer className="landing-footer"><nav aria-label="Policy navigation"><PolicyLinks /></nav></footer>
  </div>;
}
