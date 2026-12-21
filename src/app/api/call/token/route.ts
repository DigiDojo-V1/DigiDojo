import { getScenario } from "@/dojos/registry";
import { handleCallToken } from "@/server/call-api";
import { getElevenLabsVoice } from "@/server/elevenlabs";
import { callerKey, getDailyCap, getLimiter } from "@/server/ratelimit";

export const maxDuration = 10;

/** What the browser needs for one optional ElevenLabs call, config locked in. */
export async function POST(request: Request) {
  const body: unknown = await request.json().catch(() => null);
  const caller = callerKey(request);
  const voice = getElevenLabsVoice();
  const result = await handleCallToken(body, {
    minter: voice?.minter ?? null,
    allow: () => getLimiter("callToken").allow(caller),
    withinDailyCap: () => getDailyCap("callToken").take(),
    getScenario,
  });
  return Response.json(result.body, { status: result.status });
}
