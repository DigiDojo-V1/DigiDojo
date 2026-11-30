import { getScenario } from "@/dojos/registry";
import { handlePretrainedClip, pretrainedAudioOn, pretrainedRoot } from "@/server/pretrained-audio";

export const dynamic = "force-dynamic";

/** A voice note made ahead of time (PRETRAINED_AUDIO=on only). Never cached. */
export async function GET(request: Request) {
  const result = await handlePretrainedClip(new URL(request.url).searchParams, {
    on: pretrainedAudioOn(process.env),
    root: pretrainedRoot(),
    getScenario,
    warn: (message) => console.warn(message),
  });
  if (!result.ok) {
    return Response.json(
      { error: result.error },
      { status: result.status, headers: { "Cache-Control": "no-store" } },
    );
  }
  return new Response(result.wav, {
    headers: { "Content-Type": "audio/wav", "Cache-Control": "no-store" },
  });
}
