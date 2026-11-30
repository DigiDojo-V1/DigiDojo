/**
 * Prints every voice-cloned scenario's record script and clone lines as JSON, for the lab's
 * pretrained pipeline (pretrained.py), so the scenario data stays the one source of the text.
 *
 *   node --import ./scripts/ts-resolve.mjs scripts/voice-clone/clone-lines.ts
 */
import { DOJOS } from "@/dojos/registry";
import { cloneLines } from "@/engine/voice-clone";

const scenarios = DOJOS.flatMap((dojo) =>
  dojo.scenarios.flatMap((s) =>
    s.voiceClone === undefined
      ? []
      : [
          {
            dojoId: s.dojoId,
            scenarioId: s.id,
            script: s.voiceClone.script,
            lines: cloneLines(s).map((m) => ({ messageId: m.id, ...m.voiceNote!.clone! })),
          },
        ],
  ),
);
process.stdout.write(`${JSON.stringify({ scenarios }, null, 2)}\n`);
