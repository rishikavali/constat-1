import type { Metadata } from "next";

export async function generateMetadata({
  params,
}: {
  params: Promise<{ slug: string[] }>;
}): Promise<Metadata> {
  const { slug } = await params;
  return slug.length === 1 && slug[0] === "custom-tracking"
    ? { title: "Manage Metrics — ConStat" }
    : slug[0] === "help" ? { title: "Help — ConStat" }
    : slug.length === 1 && slug[0] === "my-sites"
      ? { title: "My Sites — ConStat" }
      : slug.length === 1 && slug[0] === "profile" ? { title: "Profile — ConStat" } : slug[0] === "work-activities" ? { title: "Daily Work — ConStat" } : {};
}

export default function Page() {
  return null;
}
