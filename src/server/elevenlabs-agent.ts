import { createHash } from "node:crypto";
import {
  agentInstructions,
  agentTools,
  DEFAULT_MAX_MINUTES,
  transcriptionVocabulary,
} from "@/engine/live-call";
import type { LiveCallNode, Scenario } from "@/engine/schema";
import type { Locale } from "@/i18n/locale";
import { LIVE_TEMPERATURE } from "./call-api";
import type { elevenLabsSettingsFrom } from "./voice-config";

/**
 * The ElevenLabs agent for one live call, built from scenario data on the server. Each call
 * config gets its own agent, named with a hash of that config: a signed URL can't carry a
 * prompt, so this is how the server keeps the browser from changing what the caller says.
 * Free of server-only imports so tests can use it.
 */

export type ElevenLabsSettings = ReturnType<typeof elevenLabsSettingsFrom>;

/** The server events the browser session handles (see `src/lib/voice/elevenlabs-session.ts`). */
const CLIENT_EVENTS = [
  "conversation_initiation_metadata",
  "ping",
  "audio",
  "interruption",
  "agent_response",
  "user_transcript",
  "client_tool_call",
  "client_error",
];

/** The call's tools as ElevenLabs client tools. They never block the caller, as with Gemini. */
function clientTools(node: LiveCallNode) {
  return agentTools(node).flatMap((tool) =>
    tool.functionDeclarations.map((f) => {
      const schema = f.parametersJsonSchema as {
        properties?: Record<string, Record<string, unknown>>;
      };
      // ElevenLabs wants every parameter described.
      const properties = Object.fromEntries(
        Object.entries(schema.properties ?? {}).map(([key, value]) => [
          key,
          { description: key === "event" ? "The id of the event to trigger." : key, ...value },
        ]),
      );
      return {
        type: "client" as const,
        name: f.name,
        description: f.description,
        expects_response: false,
        parameters: { ...f.parametersJsonSchema, properties },
      };
    }),
  );
}

/** The `POST /v1/convai/agents/create` body for one call, without its name. */
export function elevenLabsAgentConfig(
  scenario: Scenario,
  node: LiveCallNode,
  locale: Locale,
  settings: ElevenLabsSettings,
) {
  const minutes = node.maxMinutes ?? DEFAULT_MAX_MINUTES;
  return {
    tags: ["digidojo", scenario.dojoId],
    conversation_config: {
      agent: {
        // Empty: the browser sends the start cue, so the opening line fits the call as with Gemini.
        first_message: "",
        language: locale === "en" ? "en" : "hi",
        prompt: {
          prompt: agentInstructions(scenario, node, locale, "text-to-speech"),
          llm: settings.llm,
          // The provider's default backup sequence includes Gemini.
          backup_llm_config: { preference: "disabled" as const },
          temperature: LIVE_TEMPERATURE,
          tools: clientTools(node),
        },
      },
      tts: {
        voice_id: settings.voiceId,
        model_id: settings.ttsModel[locale],
        agent_output_audio_format: "pcm_24000",
      },
      asr: {
        user_input_audio_format: "pcm_16000",
        keywords: transcriptionVocabulary(node),
      },
      conversation: {
        // A minute past the browser's own limit, which hangs up first.
        max_duration_seconds: (minutes + 1) * 60,
        client_events: CLIENT_EVENTS,
      },
    },
    // Only signed URLs from our server can open a conversation.
    platform_settings: { auth: { enable_auth: true }, analysis_llm: settings.llm },
  };
}

export type ElevenLabsAgentConfig = ReturnType<typeof elevenLabsAgentConfig>;

/** A name that changes whenever the config does, so an edited scenario gets a fresh agent. */
export function elevenLabsAgentName(
  scenario: Scenario,
  nodeId: string,
  locale: Locale,
  config: ElevenLabsAgentConfig,
): string {
  const hash = createHash("sha256").update(JSON.stringify(config)).digest("hex").slice(0, 8);
  return `digidojo-${scenario.dojoId}-${scenario.id}-${nodeId}-${locale}-${hash}`;
}
