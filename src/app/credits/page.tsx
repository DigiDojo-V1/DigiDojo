import type { Metadata } from "next";
import Link from "next/link";
import { HomeShell } from "@/components/home/HomeShell";
import { OUTLINE_BUTTON, ScreenCard } from "@/components/home/ScreenCard";
import { landingFontVars } from "@/components/landing/fonts";
import { DISPLAY, MONO } from "@/components/landing/styles";
import { authority } from "@/dojos/authority";
import { dreamJob } from "@/dojos/dream-job";
import { easyMoney } from "@/dojos/easy-money";
import { trustMeBro } from "@/dojos/trust-me-bro";
import { L, T } from "@/i18n/T";
import { APP_HOME, CREDITS_HREF } from "@/lib/routes";

export const metadata: Metadata = {
  title: "Credits | DigiDojo",
  description: "Meet the people behind DigiDojo’s four simulations.",
  alternates: { canonical: CREDITS_HREF },
};

const credits = [
  { dojo: easyMoney, names: ["Abhinay", "Sreeram"] },
  { dojo: dreamJob, names: ["Vasumitra", "Anirudh"] },
  { dojo: trustMeBro, names: ["Subhani", "Ishaan", "Vasumitra"] },
  { dojo: authority, names: ["Sanjay", "Thomas"] },
];

export default function CreditsPage() {
  return (
    <div className={landingFontVars}>
      <HomeShell>
        <ScreenCard>
          <h1 className={`${DISPLAY} text-5xl leading-none sm:text-6xl`}>
            <T k="credits.title" />
          </h1>
          <ol className="mt-4 divide-y divide-black/10" role="list">
            {credits.map(({ dojo, names }) => (
              <li key={dojo.id} className="py-4">
                <p className={`${MONO} text-black/60`}>
                  <T k="simulation.badge" /> {dojo.order}
                </p>
                <h2 className="mt-1 text-lg font-semibold">
                  <L text={dojo.name} />
                </h2>
                <p className="text-black/70">{names.join(", ")}</p>
              </li>
            ))}
          </ol>
          <Link href={APP_HOME} className={`${OUTLINE_BUTTON} mt-4`}>
            <T k="nav.backToHome" />
          </Link>
        </ScreenCard>
      </HomeShell>
    </div>
  );
}
