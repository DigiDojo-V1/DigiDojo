import type { Metadata } from "next";
import { Landing } from "@/components/landing/Landing";

const TITLE = "DigiDojo: Scam Season";
const DESCRIPTION =
  "Indians lost ₹22,495 crore to cyber fraud in 2025. DigiDojo lets 15–25 year-olds practise against real scams inside fake versions of the apps they happen in.";

export const metadata: Metadata = {
  title: TITLE,
  description: DESCRIPTION,
  alternates: { canonical: "/" },
  openGraph: {
    type: "website",
    url: "/",
    siteName: "DigiDojo",
    title: TITLE,
    description: DESCRIPTION,
    locale: "en_IN",
  },
  twitter: { card: "summary_large_image", title: TITLE, description: DESCRIPTION },
};

export default function LandingPage() {
  return <Landing />;
}
