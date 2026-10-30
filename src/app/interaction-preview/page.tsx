import { notFound } from "next/navigation";
import type { Metadata } from "next";
import { InteractionPreview } from "@/components/interaction-preview";

export const metadata: Metadata = {
  title: "Interaction preview · ConStat",
  robots: { index: false, follow: false },
};

export default function InteractionPreviewPage() {
  if (process.env.NODE_ENV !== "development") notFound();
  return <InteractionPreview />;
}
