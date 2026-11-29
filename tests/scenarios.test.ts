import { existsSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { z } from "zod";
import { DOJOS } from "@/dojos/registry";
import {
  answerSpans,
  sentenceCatches,
  splitSentences,
  targetText,
  textTargets,
} from "@/engine/highlight";
import { DOJO_IDS, DojoSchema, ScenarioSchema } from "@/engine/schema";
import { LOCALES } from "@/i18n/locale";

describe("registry", () => {
  it("has every dojo exactly once, with unique orders", () => {
    expect(DOJOS.map((d) => d.id).toSorted()).toEqual([...DOJO_IDS].toSorted());
    expect(new Set(DOJOS.map((d) => d.order)).size).toBe(DOJOS.length);
  });

  it("lists dojos in order", () => {
    const orders = DOJOS.map((d) => d.order);
    expect(orders).toEqual(orders.toSorted((a, b) => a - b));
  });
});

describe.each(DOJOS.map((d) => [d.id, d] as const))("dojo %s", (_id, dojo) => {
  it("is valid", () => {
    const result = DojoSchema.safeParse(dojo);
    expect(result.success ? "" : z.prettifyError(result.error)).toBe("");
  });

  it.each(dojo.scenarios.map((s) => [s.id, s] as const))("scenario %s is valid", (_sid, s) => {
    const result = ScenarioSchema.safeParse(s);
    expect(result.success ? "" : z.prettifyError(result.error)).toBe("");
  });

  it.each(dojo.scenarios.map((s) => [s.id, s.image] as const))(
    "scenario %s: its card image, if set, exists in public",
    (_sid, image) => {
      if (image !== undefined) expect(existsSync(`public${image}`), image).toBe(true);
    },
  );

  it.each(dojo.scenarios.map((s) => [s.id, s] as const))(
    "scenario %s: every red-flag phrase can be caught by flagging one sentence",
    (_sid, s) => {
      const uncatchable: string[] = [];
      for (const target of textTargets(s)) {
        for (const locale of LOCALES) {
          const sentences = splitSentences(targetText(target, locale));
          for (const span of answerSpans(target, locale)) {
            if (!sentences.some((r) => sentenceCatches(span, r.start, r.end)))
              uncatchable.push(`${target.id} (${locale}): ${span.redFlagId}`);
          }
        }
      }
      expect(uncatchable).toEqual([]);
    },
  );
});

const PLAYABLE = ["easy-money", "dream-job", "authority"];

describe.each(DOJOS.filter((d) => PLAYABLE.includes(d.id)).map((d) => [d.id, d] as const))(
  "debrief content in %s",
  (_id, dojo) => {
    it.each(dojo.scenarios.map((s) => [s.id, s] as const))("%s has an exit line", (_sid, s) => {
      expect(s.debrief.exitLine?.en.trim()).toBeTruthy();
    });

    it.each(dojo.scenarios.filter((s) => s.legit).map((s) => [s.id, s] as const))(
      "%s (legit) says why it was safe",
      (_sid, s) => {
        expect(s.debrief.greenFlags?.length).toBeGreaterThanOrEqual(2);
      },
    );
  },
);
