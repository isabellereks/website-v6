import type { Metadata } from "next";
import TripSplit from "./trip-split";

export const metadata: Metadata = {
  title: "Trip Split",
  description: "A shared ledger for trip expenses and reimbursements.",
  robots: { index: false, follow: false },
  referrer: "no-referrer",
};

export default function SplitPage() {
  return <TripSplit />;
}
