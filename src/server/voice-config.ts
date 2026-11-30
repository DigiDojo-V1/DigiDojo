/**
 * Whether live voice calls are on, which provider runs them (Gemini Live or ElevenLabs Agents),
 * and which models. Free of server-only imports so tests can use it.
 */
import type { Locale } from "@/i18n/locale";

export const DEFAULT_VOICE_MODELS = {
  /** Real-time voice for the caller. */
  live: "gemini-3.8-live",
  /** Reviews the call transcript afterwards. Flash-Lite answers in 2 to 3 s; 3.8 Flash often missed the 25 s timeout. */
  judge: "gemini-3.5-flash-lite",
} as const;

/** ElevenLabs Agents defaults. The voice is "Vasanth - Clear and Natural" (Indian English, male). */
export const DEFAULT_ELEVENLABS = {
  voiceId: "mZO7j3iU8BBwauLBkYSi",
  /** The agent's brain: fast enough for natural turn-taking. */
  llm: "gemini-3.5-flash",
  /**
   * Low-latency speech, per call language. ElevenLabs only lets English agents use the v2
   * turbo or flash models; Hinglish calls (agent language "hi") need a multilingual one.
   */
  ttsModel: { en: "eleven_flash_v2", hinglish: "eleven_flash_v2_5" },
} as const;

export type VoiceProvider = "gemini" | "elevenlabs";

type Env = Record<string, string | undefined>;

const isOn = (value: string | undefined) => (value ?? "").trim().toLowerCase() === "on";

/** `VOICE_ELEVENLABS=on` moves live calls (and their review) off Gemini entirely. */
export function voiceProvider(env: Env): VoiceProvider {
  return isOn(env.VOICE_ELEVENLABS) ? "elevenlabs" : "gemini";
}

export function voiceStatus(env: Env): { on: true } | { off: string } {
  if ((env.VOICE_AI ?? "on").trim().toLowerCase() === "off") return { off: "VOICE_AI is off" };
  if (voiceProvider(env) === "elevenlabs") {
    if (!env.ELEVENLABS_API_KEY)
      return { off: "VOICE_ELEVENLABS is on but ELEVENLABS_API_KEY is not set" };
    return { on: true };
  }
  if (!env.GEMINI_API_KEY) return { off: "GEMINI_API_KEY is not set" };
  return { on: true };
}

export function voiceModelsFrom(env: Env) {
  return {
    live: env.GEMINI_LIVE_MODEL || DEFAULT_VOICE_MODELS.live,
    judge: env.GEMINI_JUDGE_MODEL || DEFAULT_VOICE_MODELS.judge,
  };
}

export function elevenLabsSettingsFrom(env: Env) {
  return {
    voiceId: env.ELEVENLABS_VOICE_ID || DEFAULT_ELEVENLABS.voiceId,
    llm: env.ELEVENLABS_LLM || DEFAULT_ELEVENLABS.llm,
    ttsModel: {
      en: env.ELEVENLABS_TTS_MODEL_EN || DEFAULT_ELEVENLABS.ttsModel.en,
      hinglish: env.ELEVENLABS_TTS_MODEL_HINGLISH || DEFAULT_ELEVENLABS.ttsModel.hinglish,
    } satisfies Record<Locale, string>,
  };
}
