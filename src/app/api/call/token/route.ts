import { getScenario } from "@/dojos/registry";
import { handleCallToken } from "@/server/call-api";
import { getElevenLabsVoice } from "@/server/elevenlabs";
import { getVoice } from "@/server/gemini";
import { callerKey, getDailyCap, getLimiter } from "@/server/ratelimit";
import { voiceProvider } from "@/server/voice-config";

export const maxDuration = 10;

/** What the browser needs for one call (a Gemini token or an ElevenLabs signed URL), config locked in. */
export async function POST(request: Request) {
  const body: unknown = await request.json().catch(() => null);
  const caller = callerKey(request);
  const voice = voiceProvider(process.env) === "elevenlabs" ? getElevenLabsVoice() : getVoice();
  const result = await handleCallToken(body, {
    minter: voice?.minter ?? null,
    allow: () => getLimiter("callToken").allow(caller),
    withinDailyCap: () => getDailyCap("callToken").take(),
    getScenario,
  });
  return Response.json(result.body, { status: result.status });
}
