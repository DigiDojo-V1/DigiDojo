import { getScenario } from "@/dojos/registry";
import { pretrainedAudioOn } from "@/server/pretrained-audio";
import { handleVoiceClone, voiceCloneUrl } from "@/server/voice-clone";

export const dynamic = "force-dynamic";
export const maxDuration = 120;

/** One voice note in the player's own voice, from the local clone model. Nothing is stored. */
export async function POST(request: Request) {
  const form = await request.formData().catch(() => null);
  if (form === null) return Response.json({ error: "bad request" }, { status: 400 });
  const result = await handleVoiceClone(form, {
    url: voiceCloneUrl(process.env),
    fetch,
    getScenario,
    pretrained: pretrainedAudioOn(process.env),
  });
  if (!result.ok) return Response.json({ error: result.error }, { status: result.status });
  return new Response(result.wav, {
    headers: { "Content-Type": "audio/wav", "Cache-Control": "no-store" },
  });
}
