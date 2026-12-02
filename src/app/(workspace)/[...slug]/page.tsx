import type { Metadata } from "next";
import { redirect } from "next/navigation";

export async function generateMetadata({
  params,
}: {
  params: Promise<{ slug: string[] }>;
}): Promise<Metadata> {
  const { slug } = await params;
  return slug.length === 1 && slug[0] === "custom-tracking"
    ? { title: "Tracking setup — ConStat" }
    : slug.length === 1 && slug[0] === "on-site" ? { title: "On site — ConStat" }
    : slug[0] === "help" ? { title: "Help — ConStat" }
    : slug.length === 1 && slug[0] === "data" ? { title: "Data Management — ConStat" }
    : slug.length === 1 && slug[0] === "my-sites"
      ? { title: "My Sites — ConStat" }
      : slug.length === 1 && slug[0] === "profile" ? { title: "Profile — ConStat" } : slug[0] === "work-activities" ? { title: "Work Log — ConStat" } : {};
}

export default async function Page({ params }: { params: Promise<{ slug: string[] }> }) {
  const { slug } = await params;
  if (slug.length === 1 && slug[0] === "work") redirect("/work-log");
  return null;
}
