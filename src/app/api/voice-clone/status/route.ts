import { voiceCloneReady, voiceCloneUrl } from "@/server/voice-clone";

export const dynamic = "force-dynamic";

/** Whether the local clone model is running, so the record step knows what to offer. */
export async function GET() {
  return Response.json({ ready: await voiceCloneReady(voiceCloneUrl(process.env), fetch) });
}
