import { getScenario } from "@/dojos/registry";
import { handleCallReport } from "@/server/call-api";
import { getCallJudge } from "@/server/openai";
import { callerKey, getDailyCap, getLimiter } from "@/server/ratelimit";
import { voiceStatus } from "@/server/voice-config";

export const maxDuration = 30;

/** Reviews a finished live call. The transcript is never stored or logged. */
export async function POST(request: Request) {
  const body: unknown = await request.json().catch(() => null);
  const caller = callerKey(request);
  const judge = "on" in voiceStatus(process.env) ? getCallJudge() : null;
  const result = await handleCallReport(body, {
    judge,
    allow: () => getLimiter("callReport").allow(caller),
    withinDailyCap: () => getDailyCap("callReport").take(),
    getScenario,
  });
  return Response.json(result.body, { status: result.status });
}
