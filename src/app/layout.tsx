import type { Metadata, Viewport } from "next";
import { Geist, Geist_Mono } from "next/font/google";
import { ChromeDataProvider } from "@/components/layout/chrome-data";
import { dojoSummaries } from "@/components/layout/dojo-summaries";
import { HtmlLang } from "@/i18n/HtmlLang";
import { DEFAULT_LOCALE, HTML_LANG } from "@/i18n/locale";
import "./globals.css";

const geistSans = Geist({
  variable: "--font-geist-sans",
  subsets: ["latin"],
});

const geistMono = Geist_Mono({
  variable: "--font-geist-mono",
  subsets: ["latin"],
});

const SITE_URL = "https://digidojo.vasumitragajbhiye.com";
const TITLE = "DigiDojo: Scam Season";
const DESCRIPTION =
  "Practise against real scams inside fake versions of the apps they happen in: chats, emails, job offers and live phone calls, then see every red flag you missed.";

export const metadata: Metadata = {
  metadataBase: new URL(SITE_URL),
  title: TITLE,
  description: DESCRIPTION,
  applicationName: "DigiDojo",
  openGraph: {
    type: "website",
    url: "/",
    siteName: "DigiDojo",
    title: TITLE,
    description: DESCRIPTION,
    locale: "en_IN",
  },
  twitter: {
    card: "summary_large_image",
    title: TITLE,
    description: DESCRIPTION,
  },
};

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  // The phone browser bar takes the app's paper colour, so it runs into the page instead of a black band.
  themeColor: "#e8e4de",
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html
      lang={HTML_LANG[DEFAULT_LOCALE]}
      className={`${geistSans.variable} ${geistMono.variable} h-full antialiased`}
    >
      <body className="min-h-dvh bg-neutral-200">
        <HtmlLang />
        {/* Each screen picks its own frame: HomeShell for DigiDojo's pages, PlayerFrame for the fake apps. */}
        <ChromeDataProvider dojos={dojoSummaries()}>{children}</ChromeDataProvider>
      </body>
    </html>
  );
}
