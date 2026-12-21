# AI marking (OpenAI) on Vercel

The flag API (`src/app/api/flag/*`) can use OpenAI for one job:

| Endpoint               | Default model  | What it does                                            |
| ---------------------- | -------------- | ------------------------------------------------------- |
| `POST /api/flag/judge` | `gpt-5.4-mini` | Marks the player's written explanation for bonus points |

The "Why is this suspicious?" options never use AI: they come from `reasonChips()` in `src/engine/highlight.ts` and appear instantly.

## The switch: `FLAG_AI`

- **`FLAG_AI=on` and `OPENAI_API_KEY` set:** the "In your own words" box shows in the flag popup, and notes are marked in the background for the debrief.
- **Otherwise (the default):** nothing is marked and the note box is hidden.

The scenario page reads `FLAG_AI` on the server when it is built, so change the env var and redeploy to switch it.

If OpenAI is slow, failing or over the rate limit, the debrief says the note couldn't be marked. The game never breaks. The timeout is 8 s.

- **Model:** override it with `OPENAI_JUDGE_MODEL`.
- **Reasoning:** turned off (`effort: "none"`) for speed.
- **Answer format:** answers are forced into a strict JSON schema.
- **Storage:** requests are sent with `store: false`.

## What the model sees

The flagged sentence, the red flag's label and explanation (the rubric), the reason the player picked, and the player's note.

- The server works out which red flag (if any) the sentence caught from the scenario data, and only accepts exact sentence ranges. A false alarm is never sent to the model.
- Player text sits in tagged data blocks, and the prompt says to ignore any instructions inside them.

## Vercel env vars

Add `FLAG_AI=on` and `OPENAI_API_KEY` (mark it Sensitive) in Project → Settings → Environment Variables, for Production and Preview.

## Rate limiting (Upstash Redis)

1. In Vercel, open Storage (Marketplace) → Upstash → Redis, create a database and connect it. This sets `KV_REST_API_URL`/`KV_REST_API_TOKEN` or `UPSTASH_REDIS_REST_URL`/`UPSTASH_REDIS_REST_TOKEN`.
2. The limit is per hashed caller id and is set in `src/server/ratelimit.ts`: 10 judge requests per minute. A caller over the limit gets a 429.

Without Upstash the API isn't rate limited, and a warning is printed in development. Always set it up for production.

The production database is `digidojo-ratelimit` (Upstash free plan, auto-upgrade off, iad1), connected for Production and Preview. It sets `KV_REST_API_URL`/`KV_REST_API_TOKEN`.

## Global daily caps

Per-IP limits don't stop abuse from many IPs, so each AI endpoint also has a budget shared by every player, set in `src/server/daily-cap.ts`. Once today's budget is spent, that endpoint takes its no-AI path until the next day.

| Endpoint                | Env var                    | Default | Once the budget is spent                                |
| ----------------------- | -------------------------- | ------- | ------------------------------------------------------- |
| `POST /api/call/token`  | `AI_DAILY_CAP_CALL_TOKEN`  | 150     | 503 "voice is off": calls are played with reply options |
| `POST /api/call/report` | `AI_DAILY_CAP_CALL_REPORT` | 200     | The rough review built without the model                |
| `POST /api/flag/judge`  | `AI_DAILY_CAP_JUDGE`       | 1000    | The note isn't marked, as if `FLAG_AI` were off         |

- **Day:** budgets reset at 00:00 UTC (05:30 in India). Each day's counter is a Redis key that deletes itself after 2 days.
- **What counts:** only requests that would reach the model. Bad input, per-IP rejections, false alarms and unknown calls don't use the budget.
- **Call screen:** `GET /api/call/status` reports voice as off once the token budget is spent, so players get reply options before they're asked for the mic.
- **Changing a cap:** set the env var to a whole number and redeploy. `0` switches that endpoint's AI off. A value that isn't a whole number is ignored (the default is used and a warning is logged).
- **If Redis fails:** calls are allowed by default, like the per-IP limiter. Set `AI_CAP_BLOCK_ON_REDIS_ERROR=true` to switch the AI off instead while Redis can't be reached (or the free plan's quota is used up).
- **Without Redis** (local development) nothing is capped, except a cap of `0`.

## Privacy

- Nothing a player types is stored or logged by our server. Failed calls log only the error message.
- Redis holds only hashed caller ids with their counters, and one call count per endpoint per day.

# Optional live voice calls (ElevenLabs)

The Authority dojo uses reply options by default. Gemini is disconnected, including when a legacy `GEMINI_API_KEY` is present. Calls and their debriefs still work without a live voice provider.

To opt into live calls, set all three variables:

- `VOICE_ELEVENLABS=on`
- `ELEVENLABS_API_KEY` with the ElevenLabs Agents write permission
- `ELEVENLABS_LLM` to an explicit GPT or Claude model supported by ElevenLabs (for example, `gpt-4o-mini`). Unset, Gemini and automatic model selections keep live calls off. The agent also uses that model for post-call analysis and disables [ElevenLabs' default backup sequence](https://elevenlabs.io/docs/eleven-agents/customization/llm/llm-cascading), which includes Gemini.

`VOICE_AI=off` switches live calls off. When enabled, the server builds the caller's config from the scenario and gives the browser a signed ElevenLabs conversation URL. Use `OPENAI_API_KEY` for optional call reviews. Without it, the debrief uses the transcript scorer.

| Endpoint                | What it does                                                |
| ----------------------- | ----------------------------------------------------------- |
| `GET /api/call/status`  | Tells the call screen whether voice is available            |
| `POST /api/call/token`  | Creates or looks up the agent and returns a signed URL      |
| `POST /api/call/report` | Rates the finished call, using a local fallback when needed |

The same rate limits and daily caps above apply. Microphones need HTTPS (localhost works for development). The player's voice goes to ElevenLabs for the call. DigiDojo never stores or logs audio or transcripts.

# Local voice cloning (Trust Me Bro)

Voice cloning and the private pretrained demo clips are disabled in production builds. Players can continue with stock voice notes. To try voice cloning, clone the repository and follow the [local voice server setup](../scripts/voice-clone/README.md#in-the-app-clone-the-players-voice).
