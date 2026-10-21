import type { Metadata } from "next";
import { DemoEntry } from "@/components/demo-entry";

export const metadata: Metadata = {
  title: "Explore ConStat — Demo",
};

export default function Page() {
  return <DemoEntry />;
}
