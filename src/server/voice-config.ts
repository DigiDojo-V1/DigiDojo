/**
 * Whether optional ElevenLabs voice calls are on, and which models they use.
 * Free of server-only imports so tests can use it.
 */
import type { Locale } from "@/i18n/locale";

/** ElevenLabs Agents defaults. The voice is "Vasanth - Clear and Natural" (Indian English, male). */
export const DEFAULT_ELEVENLABS = {
  voiceId: "mZO7j3iU8BBwauLBkYSi",
  /**
   * Low-latency speech, per call language. ElevenLabs only lets English agents use the v2
   * turbo or flash models; Hinglish calls (agent language "hi") need a multilingual one.
   */
  ttsModel: { en: "eleven_flash_v2", hinglish: "eleven_flash_v2_5" },
} as const;

export type VoiceProvider = "off" | "elevenlabs";

type Env = Record<string, string | undefined>;

const isOn = (value: string | undefined) => (value ?? "").trim().toLowerCase() === "on";

/** Gemini is disconnected. ElevenLabs is an explicit opt-in. */
export function voiceProvider(env: Env): VoiceProvider {
  return isOn(env.VOICE_ELEVENLABS) ? "elevenlabs" : "off";
}

export function voiceStatus(env: Env): { on: true } | { off: string } {
  if ((env.VOICE_AI ?? "on").trim().toLowerCase() === "off") return { off: "VOICE_AI is off" };
  if (voiceProvider(env) === "off") return { off: "live voice calls are off" };
  if (!env.ELEVENLABS_API_KEY)
    return { off: "VOICE_ELEVENLABS is on but ELEVENLABS_API_KEY is not set" };
  // The old default routed ElevenLabs through Gemini. Require an explicit non-Google model.
  if (!/^(gpt|claude)-[a-z0-9.-]+$/i.test(elevenLabsSettingsFrom(env).llm))
    return { off: "ELEVENLABS_LLM must name a GPT or Claude model" };
  return { on: true };
}

export function elevenLabsSettingsFrom(env: Env) {
  return {
    voiceId: env.ELEVENLABS_VOICE_ID || DEFAULT_ELEVENLABS.voiceId,
    llm: env.ELEVENLABS_LLM?.trim() ?? "",
    ttsModel: {
      en: env.ELEVENLABS_TTS_MODEL_EN || DEFAULT_ELEVENLABS.ttsModel.en,
      hinglish: env.ELEVENLABS_TTS_MODEL_HINGLISH || DEFAULT_ELEVENLABS.ttsModel.hinglish,
    } satisfies Record<Locale, string>,
  };
}
