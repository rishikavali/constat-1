import Link from "next/link";
import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { LandingNav } from "@/components/landing-nav";
import { PolicyLinks } from "@/components/policy-links";

export const metadata: Metadata = {
  title: "ConStat policy drafts — not final customer terms",
  robots: { index: false, follow: false },
};

const pages = {
  "cancellation-refunds": {
    title: "Cancellation and refunds",
    paragraphs: [
      "Each paid site has a separate ₹2,999 monthly subscription, including GST, and its own renewal date. There is no trial. Existing free-site access is preserved.",
      "A company Super Admin can request cancellation in Projects → Site subscriptions → Manage subscription. For an active subscription, cancellation is requested at the end of the current paid period. Access continues only through the period supported by a verified captured payment and paid invoice. Cancellation does not delete site records or automatically issue a refund.",
      "A failed renewal does not extend paid access. If cancellation shows awaiting confirmation or review, do not assume future billing has stopped. Contact support to verify its status.",
      "Any confirmed partial or full refund suspends the entitlement funded by that payment pending review. An unrelated site or a later independently paid period is not suspended by that refund. The application does not issue refunds automatically.",
      "Live-payment refund eligibility, request deadlines and processing times have not been published. They must be approved before Live Mode launch; this Test Mode notice is not a no-refund policy.",
    ],
  },
  terms: {
    title: "Terms — pre-release information",
    paragraphs: [
      "ConStat records construction-site operations for companies and their assigned users. Company Super Admins manage invitations and project assignments. Use only information you are authorized to record and share, and keep your account credentials private.",
      "The staging service is for designated test accounts and test projects. Test Mode checkout uses no real money. A checkout success message alone does not unlock a paid site; the server independently verifies its payment and invoice.",
      "Site records and audit history are retained when paid access expires. Cancellation is not a data-deletion request. Browser-local demo records are separate from registered cloud accounts and are not automatically imported.",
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
      "For a pending payment, use Projects → Site subscriptions → Recover missing payment updates. This checks existing provider records; it does not make another payment. An uncertain checkout or cancellation needs operator review, not repeated purchases.",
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
