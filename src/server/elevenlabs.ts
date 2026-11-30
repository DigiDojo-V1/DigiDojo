import "server-only";
import { z } from "zod";
import type { TokenMinter } from "./call-api";
import {
  elevenLabsAgentConfig,
  elevenLabsAgentName,
  type ElevenLabsAgentConfig,
} from "./elevenlabs-agent";
import { elevenLabsSettingsFrom, voiceProvider, voiceStatus } from "./voice-config";

/**
 * ElevenLabs Agents for live voice calls. On with `VOICE_ELEVENLABS=on` and `ELEVENLABS_API_KEY`
 * (which needs the "ElevenLabs Agents: Write" permission). The key stays on the server: the
 * browser gets a signed URL for one conversation with the call's agent.
 */

const API = "https://api.elevenlabs.io/v1/convai";
const REQUEST_TIMEOUT_MS = 8_000;

const AgentList = z.object({
  agents: z.array(z.object({ agent_id: z.string(), name: z.string() })),
});
const CreatedAgent = z.object({ agent_id: z.string().min(1) });
const SignedUrl = z.object({ signed_url: z.string().startsWith("wss://") });

let cached: { minter: TokenMinter } | null | undefined;

export function getElevenLabsVoice(): { minter: TokenMinter } | null {
  if (cached !== undefined) return cached;
  if ("off" in voiceStatus(process.env) || voiceProvider(process.env) !== "elevenlabs") {
    cached = null;
    return cached;
  }

  const apiKey = process.env.ELEVENLABS_API_KEY ?? "";
  const settings = elevenLabsSettingsFrom(process.env);
  /** Agent ids by name, for this server instance. A failed lookup is retried next time. */
  const agents = new Map<string, Promise<string>>();

  async function api<T>(schema: z.ZodType<T>, path: string, init?: RequestInit): Promise<T> {
    const res = await fetch(`${API}${path}`, {
      ...init,
      headers: { "xi-api-key": apiKey, "content-type": "application/json" },
      signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
    });
    if (!res.ok) {
      const detail = (await res.text().catch(() => "")).slice(0, 300);
      throw new Error(`ElevenLabs ${path.split("?")[0]} ${res.status}: ${detail}`);
    }
    return schema.parse(await res.json());
  }

  async function findOrCreate(name: string, config: ElevenLabsAgentConfig): Promise<string> {
    const found = await api(
      AgentList,
      `/agents?${new URLSearchParams({ search: name, page_size: "100" })}`,
    );
    const existing = found.agents.find((a) => a.name === name);
    if (existing !== undefined) return existing.agent_id;
    const created = await api(CreatedAgent, "/agents/create", {
      method: "POST",
      body: JSON.stringify({ name, ...config }),
    });
    return created.agent_id;
  }

  function agentId(name: string, config: ElevenLabsAgentConfig): Promise<string> {
    let id = agents.get(name);
    if (id === undefined) {
      id = findOrCreate(name, config);
      agents.set(name, id);
      id.catch(() => agents.delete(name));
    }
    return id;
  }

  cached = {
    minter: {
      async mint({ scenario, node, nodeId, locale }) {
        const config = elevenLabsAgentConfig(scenario, node, locale, settings);
        const id = await agentId(elevenLabsAgentName(scenario, nodeId, locale, config), config);
        const { signed_url } = await api(
          SignedUrl,
          `/conversation/get-signed-url?${new URLSearchParams({ agent_id: id })}`,
        );
        return { provider: "elevenlabs", signedUrl: signed_url };
      },
    },
  };
  return cached;
}
