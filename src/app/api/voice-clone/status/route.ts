import { pretrainedAudioOn } from "@/server/pretrained-audio";
import { voiceCloneReady, voiceCloneUrl } from "@/server/voice-clone";

export const dynamic = "force-dynamic";

/**
 * Which voice mode is on and whether it can run, so the record step knows what to offer.
 * Pretrained clips need no model, so that mode is always ready.
 */
export async function GET() {
  if (pretrainedAudioOn(process.env)) return Response.json({ ready: true, mode: "pretrained" });
  const ready = await voiceCloneReady(voiceCloneUrl(process.env), fetch);
  return Response.json({ ready, mode: "live" });
}
