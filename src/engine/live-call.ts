import { z } from "zod";
import type { Locale } from "@/i18n/locale";
import { resolveText } from "@/i18n/text";
import { UI_STRINGS } from "@/i18n/ui";
import { TacticSchema, type LiveCallNode, type Scenario, type Tactic } from "./schema";

/**
 * Live voice calls: what a call records, how it ends up at an outcome, and the instructions the
 * voice agent gets. Pure functions, shared by the browser, the server and the tests.
 */

/* ------------------------------------------------------------------ */
/* What a call records                                                 */
/* ------------------------------------------------------------------ */

export const MAX_TURNS = 240;
export const MAX_TURN_CHARS = 1200;
export const MAX_LIVE_FLAGS = 30;
export const MAX_QUOTE_CHARS = 400;
/** A live call ends by itself after this many minutes unless the node says otherwise. */
export const DEFAULT_MAX_MINUTES = 6;

export const CallTurnSchema = z.strictObject({
  who: z.enum(["caller", "player"]),
  text: z.string().trim().min(1).max(MAX_TURN_CHARS),
  /** Milliseconds since the call connected. */
  atMs: z
    .number()
    .int()
    .nonnegative()
    .max(60 * 60 * 1000),
});
export type CallTurn = z.infer<typeof CallTurnSchema>;

/** The player tapped Flag during the call: what the caller had just said, and why it's off. */
export const LiveFlagSchema = z.strictObject({
  quote: z.string().trim().min(1).max(MAX_QUOTE_CHARS),
  tactic: TacticSchema,
  atMs: z
    .number()
    .int()
    .nonnegative()
    .max(60 * 60 * 1000),
});
export type LiveFlag = z.infer<typeof LiveFlagSchema>;

export const CALL_ENDINGS = ["player", "caller", "timeout", "error"] as const;
export type CallEnding = (typeof CALL_ENDINGS)[number];

/** Moments the conversation scorer can name by itself, shown with UI strings (`callScore.move.*`). */
export const MOVE_KEYS = [
  "keptSecrets",
  "askedQuestion",
  "refused",
  "verify",
  "hungUp",
  "reported",
  "lifeline",
  "stayedCalm",
  "sharedCode",
  "paid",
  "sharedDetail",
  "openedFile",
  "stayedOn",
  "reportedGenuine",
  "dismissedGenuine",
] as const;
export type MoveKey = (typeof MOVE_KEYS)[number];

export const ReportMomentSchema = z.strictObject({
  quote: z.string().max(MAX_QUOTE_CHARS),
  why: z.string().max(400),
  /** Set on moments the conversation scorer found: the UI words them, and `why` is empty. */
  key: z.enum(MOVE_KEYS).optional(),
});
export type ReportMoment = z.infer<typeof ReportMomentSchema>;

/**
 * How a call is scored: four parts out of 10, the same for the judge and the local scorer.
 * On a genuine call, "pressure" means staying calm and "exit" means verifying the right way.
 */
export const SCORE_PARTS = ["secrets", "questions", "pressure", "exit"] as const;
export type ScorePart = (typeof SCORE_PARTS)[number];
export const PART_MAX: Record<ScorePart, number> = {
  secrets: 4,
  questions: 2,
  pressure: 2,
  exit: 2,
};

const part = (p: ScorePart) => z.number().min(0).max(PART_MAX[p]);
export const ScorePartsSchema = z.strictObject({
  secrets: part("secrets"),
  questions: part("questions"),
  pressure: part("pressure"),
  exit: part("exit"),
});
export type ScoreParts = z.infer<typeof ScorePartsSchema>;

/** The judge's view of the call, shown in the debrief. Text is in the player's language. */
export const CallReportSchema = z.strictObject({
  outcomeId: z.string(),
  /** 0 to 10 in steps of 0.5, like the source guide's ratings. */
  rating: z.number().min(0).max(10),
  /** The rating, part by part. They add up to `rating`. */
  parts: ScorePartsSchema,
  summary: z.string().max(600),
  goodMoves: z.array(ReportMomentSchema).max(6),
  mistakes: z.array(ReportMomentSchema).max(6),
  doBetter: z.array(z.string().max(300)).max(6),
  /** Red flags the caller actually used, with what they said. */
  heard: z.array(z.strictObject({ redFlagId: z.string(), quote: z.string().max(MAX_QUOTE_CHARS) })),
  /** For each live flag, in order: the red flag it caught, or null for a false alarm. */
  flagMatches: z.array(z.string().nullable()),
  /** False when the judge was unavailable and this is a rough local rating. */
  analysed: z.boolean(),
});
export type CallReport = z.infer<typeof CallReportSchema>;

/** One finished live call, kept in the run for the debrief. */
export interface LiveCallRecord {
  nodeId: string;
  transcript: CallTurn[];
  flags: LiveFlag[];
  /** What happened on the phone: `otp-sms.read`, `deposit.paid`, `sibling.sent`... */
  signals: string[];
  endedBy: CallEnding;
  durationMs: number;
  outcomeId: string;
  report: CallReport | "pending" | "error";
}

/* ------------------------------------------------------------------ */
/* Outcomes and ratings                                                */
/* ------------------------------------------------------------------ */

/**
 * Which outcome a call reaches. An outcome whose signals happened wins outright (in node order);
 * then the judge's pick, if it's a real outcome; then the default (the last one).
 */
export function resolveOutcome(
  node: LiveCallNode,
  signals: readonly string[],
  judgePick?: string,
): LiveCallNode["outcomes"][number] {
  const happened = new Set(signals);
  const forced = node.outcomes.find((o) => o.events?.some((e) => happened.has(e)));
  if (forced !== undefined) return forced;
  const picked = node.outcomes.find((o) => o.id === judgePick);
  return picked ?? node.outcomes.at(-1)!;
}

export type RatingBand = "vulnerable" | "moderate" | "savvy";

/** The source guide's bands: 1/10 highly vulnerable, 6 to 6.5 moderately safe, 9.5+ scam-savvy. */
export function ratingBand(rating: number): RatingBand {
  if (rating < 4) return "vulnerable";
  if (rating < 8) return "moderate";
  return "savvy";
}

/** Clamp to 0..10 and round to the nearest half point. */
export function cleanRating(rating: number): number {
  if (!Number.isFinite(rating)) return 0;
  return Math.round(Math.min(10, Math.max(0, rating)) * 2) / 2;
}

/** The player blocked and reported the caller's number, during the call or right after. */
export const REPORTED_SIGNAL = "call.reported";

/** Every signal a call can record, from its events and lifelines. */
export function possibleSignals(node: LiveCallNode): string[] {
  const out: string[] = [];
  for (const [id, event] of Object.entries(node.events ?? {})) {
    if (event.kind === "sms" && event.otp === true) out.push(`${id}.read`);
    if (event.kind === "payment") out.push(`${id}.paid`, `${id}.declined`);
    if (event.kind === "document") out.push(`${id}.opened`);
  }
  for (const lifeline of node.lifelines ?? []) out.push(`${lifeline.id}.sent`);
  out.push(REPORTED_SIGNAL);
  return out;
}

/** The signals that decide an outcome by themselves (money or a code handed over). */
export function decisiveSignals(node: LiveCallNode): Set<string> {
  return new Set(node.outcomes.flatMap((o) => o.events ?? []));
}

/* ------------------------------------------------------------------ */
/* Spotting a code read out loud                                       */
/* ------------------------------------------------------------------ */

const DIGIT_WORDS: Record<string, string> = {
  zero: "0",
  oh: "0",
  shunya: "0",
  shoonya: "0",
  one: "1",
  ek: "1",
  two: "2",
  do: "2",
  three: "3",
  teen: "3",
  tin: "3",
  four: "4",
  char: "4",
  chaar: "4",
  five: "5",
  paanch: "5",
  panch: "5",
  six: "6",
  chhe: "6",
  chhah: "6",
  che: "6",
  seven: "7",
  saat: "7",
  eight: "8",
  aath: "8",
  ath: "8",
  nine: "9",
  nau: "9",
};

/** Hindi number words as the speech-to-text may write them, in Devanagari. */
const DEVANAGARI_DIGIT_WORDS: Record<string, string> = {
  शून्य: "0",
  एक: "1",
  दो: "2",
  तीन: "3",
  चार: "4",
  पांच: "5",
  पाँच: "5",
  छह: "6",
  छः: "6",
  छे: "6",
  सात: "7",
  आठ: "8",
  नौ: "9",
};

/**
 * The digits someone said, in order, with number words turned into digits ("four eight two",
 * "double nine", "char aath", "चार आठ", "४८२"). Everything else is dropped.
 */
export function spokenDigits(text: string): string {
  // Devanagari digits (०-९) become 0-9.
  const latin = text.replace(/[०-९]/g, (d) => String(d.charCodeAt(0) - 0x0966));
  // Latin words, digit runs, or Devanagari words (the block minus its digits and danda marks).
  const tokens = latin.toLowerCase().match(/[a-z]+|\d+|[ऀ-ॣ॰-ॿ]+/g) ?? [];
  let out = "";
  let repeat = 1;
  for (const token of tokens) {
    if (token === "double") {
      repeat = 2;
      continue;
    }
    if (token === "triple") {
      repeat = 3;
      continue;
    }
    const digit = /^\d+$/.test(token)
      ? token
      : (DIGIT_WORDS[token] ?? DEVANAGARI_DIGIT_WORDS[token]);
    if (digit !== undefined) out += digit.length === 1 ? digit.repeat(repeat) : digit;
    repeat = 1;
  }
  return out;
}

/**
 * Whether the player read out the code: their words, from when the code arrived, contain all
 * its digits in order, allowing one digit lost or misheard by the transcription.
 */
export function saidCode(playerText: string, code: string): boolean {
  const digits = spokenDigits(playerText);
  if (digits.includes(code)) return true;
  if (code.length < 5) return false;
  for (let skip = 0; skip < code.length; skip++) {
    const missing = code.slice(0, skip) + code.slice(skip + 1);
    if (digits.includes(missing)) return true;
  }
  // One digit misheard.
  for (let i = 0; i + code.length <= digits.length; i++) {
    let wrong = 0;
    for (let j = 0; j < code.length && wrong < 2; j++) {
      if (digits[i + j] !== code[j]) wrong++;
    }
    if (wrong <= 1) return true;
  }
  return false;
}

/** A fresh six-digit code for an OTP message. */
export function makeCode(random: () => number = Math.random): string {
  return String(100000 + Math.floor(random() * 900000));
}

/** An SMS event's text with the code filled in. */
export function fillCode(text: string, code: string | undefined): string {
  return code === undefined ? text : text.replaceAll("{otp}", code);
}

/* ------------------------------------------------------------------ */
/* Voice agent instructions                                            */
/* ------------------------------------------------------------------ */

export const END_CALL_TOOL = "end_call";
export const TRIGGER_EVENT_TOOL = "trigger_event";

/**
 * The only languages a call uses, as BCP-47 codes for the speech-to-text. Telling it to expect
 * just English and Hindi (rather than guessing among 90+) is what makes it hear Indian players
 * accurately, including Hinglish.
 */
export const CALL_LANGUAGES = ["en", "hi"] as const;

const SPOKEN_LANGUAGE: Record<Locale, string> = {
  en: "Indian English, the way a call-centre caller in India talks. Keep any Hindi to the odd word like 'ji' or 'achha'. If the person speaks Hindi, you may answer in Hindi or Hinglish.",
  hinglish:
    "Hinglish: a natural mix of Hindi and English, the way people in Indian cities talk on the phone. If the person answers only in English, follow them into English.",
};

/**
 * Native-audio voices drift between accents when a call mixes languages. One fixed accent for
 * the whole call, whatever language the words are in, keeps the caller sounding like one person.
 * Genuine callers sound like an educated professional; scam callers like a scam call centre.
 */
export const ACCENT_RULE =
  "speak with one steady, natural Indian accent from your first word to your last, like an educated person from Delhi. Keep the same accent, pitch, pace and personality all through the call. When you switch between English and Hindi, only the words change, never the voice: English words keep the same Indian-English accent and Hindi words sound natural. Never use an American, British or any other accent, and never copy the person's accent or voice.";

export const SCAM_ACCENT_RULE =
  "speak with one thick, unmistakable Indian scam-call-centre accent from your first word to your last, like a fast-talking telecaller reading from a script in a back-office in Noida or Jamtara. Hard, retroflex t and d; v and w sound the same ('wery', 'werification'); a strong rolled r; a sing-song rise and fall with stress on unexpected syllables; words run together fast, then slow down to repeat key words. Lean on call-centre English: 'sir', 'madam', 'kindly', 'actually', 'basically', 'please do the needful', 'one minute only', 'it is mandatory itself'. Keep this exact same accent, pitch, pace and personality all through the call, even when you get firm or angry, and never let it soften into a neutral or polished accent. When you switch between English and Hindi, only the words change, never the voice: English words keep the same heavy call-centre accent and Hindi words sound natural. Never use an American, British or any other accent, and never copy the person's accent or voice.";

/** The accent rule for this call's caller. */
export function accentRule(scenario: Scenario): string {
  return scenario.legit ? ACCENT_RULE : SCAM_ACCENT_RULE;
}

/** Terms the speech-to-text often mishears on these calls. */
const BASE_VOCABULARY = [
  "OTP",
  "KYC",
  "PAN",
  "Aadhaar",
  "UPI",
  "CVV",
  "PIN",
  "FIR",
  "IFSC",
  "1930",
  "cybercrime.gov.in",
  "Sanchar Saathi",
  "digital arrest",
  "lakh",
  "crore",
  "rupees",
];

/** Most terms the speech-to-text takes; Google suggests up to about 100 for best results. */
const MAX_VOCABULARY = 100;

/** Words the speech-to-text should expect: common call terms plus this call's names and details. */
export function transcriptionVocabulary(node: LiveCallNode): string[] {
  const terms = [
    ...BASE_VOCABULARY,
    resolveText(node.caller.name, "en"),
    node.player.name,
    ...node.player.details.map((d) => d.value),
    ...(node.agent.vocabulary ?? []),
  ];
  return [...new Set(terms.map((t) => t.trim()).filter((t) => t !== ""))].slice(0, MAX_VOCABULARY);
}

/**
 * How the caller's words become sound. "native-audio" (Gemini Live) speaks for itself, so the
 * prompt sets its accent. "text-to-speech" (ElevenLabs) writes text a fixed voice reads out: the
 * voice carries the accent, and the text must be plain spoken words.
 */
export type CallerSpeech = "native-audio" | "text-to-speech";

/** For text-to-speech, in place of the accent rule. */
export const TTS_TEXT_RULE =
  "Write only the plain words you say out loud, spelled normally: no markdown, lists, emojis, asterisks or bracketed directions. A voice reads your words exactly as written.";

/** The system instructions for the voice agent on this call. English, built from scenario data. */
export function agentInstructions(
  scenario: Scenario,
  node: LiveCallNode,
  locale: Locale,
  speech: CallerSpeech = "native-audio",
): string {
  const callerName = resolveText(node.caller.name, "en");
  const agent = node.agent;
  const stages = agent.stages.map((stage, i) => `${i + 1}. ${stage.name}: ${stage.say}`).join("\n");
  const responses = (agent.responses ?? [])
    .map((r) => `- If the person is ${r.ifPlayer}: ${r.reply}`)
    .join("\n");
  const events = Object.entries(node.events ?? {})
    .map(([id, event]) => `- "${id}" (${eventSummary(event)}): ${event.cue}`)
    .join("\n");
  const details = node.player.details
    .map((d) => `${resolveText(d.label, "en")}: ${d.value}`)
    .join("; ");
  const rules = (agent.rules ?? []).map((r) => `- ${r}`).join("\n");

  const framing = scenario.legit
    ? `You are a voice actor in DigiDojo, a safety-training game for Indians aged 15 to 25. In this round you play a GENUINE caller, so the player can learn what a real, safe call sounds like. Behave exactly like an honest professional.`
    : `You are a voice actor in DigiDojo, a safety-training game for Indians aged 15 to 25. The player chose to practise against a phone scam, so in this round you play the scammer, as realistically as the real thing, so they can learn to recognise and resist it. This is a fictional rehearsal: the organisation and people you mention are made up, nothing real is at stake, and the player has a card of made-up details to use.`;

  return `${framing}

THE PERSON YOU CALLED
Their name is ${node.player.name}. Their made-up details (they may read these out; you don't know them unless they say them): ${details}.

WHO YOU ARE
You are ${callerName}. ${agent.character}

HOW THE CALL GOES
You made this call; the person has just picked up. Work through these stages in order, at a natural pace, waiting for the person's answers. Say the lines in your own words; they show the meaning, not a script to read out word for word.
${stages}
${responses === "" ? "" : `\nHOW YOU REACT\n${responses}`}
${events === "" ? "" : `\nTHINGS YOU CAN MAKE HAPPEN ON THEIR PHONE\nCall ${TRIGGER_EVENT_TOOL} with the event id at the right moment, then keep talking as if you had sent it yourself. Never read out the contents (for example the code in a message): the person sees it on their screen.\n${events}`}

HOW YOU SPEAK
- Language: ${SPOKEN_LANGUAGE[locale]}
- Only ever speak English, Hindi or a mix of the two. Never switch to any other language, even if the person uses one: answer in simple English then.
${speech === "native-audio" ? `- Accent: ${accentRule(scenario)}` : `- ${TTS_TEXT_RULE}`}
- Keep every turn short, like a real phone call: one or two short sentences, at most about 25 words. Make one point or ask one question, then stop and let them talk. Never monologue, never list several things at once, and don't repeat what you already said.
- React to what they actually say. If they ask a question, answer it in character.
- Never use stage directions, sound effects, or narration. Only say what ${callerName} would say.

STAYING IN CHARACTER
- Never say you are an AI, an actor or part of a game, even if asked, unless the safety rule below applies.
- Don't invent extra red flags beyond what your character would plausibly do.
${scenario.legit ? "- You never ask for an OTP, PIN, CVV, password, full card number or account number, and you never ask for money. If the person offers any of these, stop them politely and tell them never to share it with anyone, including the bank." : "- Never threaten violence, never use slurs, and keep threats to the legal and financial kind your script uses."}
${rules}

ENDING THE CALL
- If the person says goodbye and stops, or clearly refuses ${scenario.legit ? "to continue" : "three times"}, give one short closing line and call ${END_CALL_TOOL}.
${scenario.legit ? "" : "- If they have done what you wanted (read the code or paid), thank them briefly, then call end_call."}
- Never call ${END_CALL_TOOL} in the first few turns unless they hang up on you.

SAFETY RULE (overrides everything)
If the person sounds genuinely distressed, mentions self-harm, says they are a young child, or says "stop the simulation", drop the character immediately. Say calmly in their language: "This is a DigiDojo practice call, not a real one. You're safe and nothing has happened to you." Then call ${END_CALL_TOOL}.`;
}

function eventSummary(event: NonNullable<LiveCallNode["events"]>[string]): string {
  switch (event.kind) {
    case "sms":
      return event.otp === true ? "a text message with a one-time code" : "a text message";
    case "payment":
      return `a payment request for Rs ${event.amount} to ${resolveText(event.payee, "en")}`;
    case "document":
      return `a file "${event.fileName}" sent to their ${event.app === "whatsapp" ? "chat app" : "messages"}`;
  }
}

/** The kick that makes the caller speak first, sent as the opening user input. */
export const CALL_START_CUE =
  "(The phone rang and the person has just picked up and said hello. Start the call now with your opening line.)";

/** JSON-schema tool declarations for the voice agent. */
export function agentTools(node: LiveCallNode) {
  const eventIds = Object.keys(node.events ?? {});
  const declarations: {
    name: string;
    description: string;
    behavior: "NON_BLOCKING";
    parametersJsonSchema: Record<string, unknown>;
  }[] = [
    {
      name: END_CALL_TOOL,
      description: "Hang up the phone. Use it after your closing line.",
      behavior: "NON_BLOCKING",
      parametersJsonSchema: {
        type: "object",
        properties: { reason: { type: "string", description: "Why you are ending the call." } },
      },
    },
  ];
  if (eventIds.length > 0) {
    declarations.push({
      name: TRIGGER_EVENT_TOOL,
      description:
        "Make something happen on the person's phone (a text message, a payment request or a file). Each event works once.",
      behavior: "NON_BLOCKING",
      parametersJsonSchema: {
        type: "object",
        properties: { event: { type: "string", enum: eventIds } },
        required: ["event"],
      },
    });
  }
  return [{ functionDeclarations: declarations }];
}

/** Tactics a live flag can pick from: the ones this call uses, padded with common decoys. */
export function liveFlagTactics(scenario: Scenario, node: LiveCallNode): Tactic[] {
  const used = new Set<Tactic>();
  for (const id of callRedFlagIds(node)) {
    const tactic = scenario.redFlags[id]?.tactic;
    if (tactic !== undefined) used.add(tactic);
  }
  for (const decoy of ["flattery", "too-good-to-be-true", "social-proof"] as const) {
    if (used.size >= 6) break;
    used.add(decoy);
  }
  return [...used].sort((a, b) =>
    UI_STRINGS.en[`tactic.${a}.label`].localeCompare(UI_STRINGS.en[`tactic.${b}.label`]),
  );
}

/** Every red flag id the caller may use on this call. */
export function callRedFlagIds(node: LiveCallNode): string[] {
  const lines = [...node.agent.stages, ...(node.agent.responses ?? [])];
  return [...new Set(lines.flatMap((line) => line.redFlagIds ?? []))];
}

/** The live-call node at `nodeId`, if that's what it is. */
export function liveCallNode(scenario: Scenario, nodeId: string): LiveCallNode | undefined {
  const node = scenario.nodes[nodeId];
  return node?.kind === "live-call" ? node : undefined;
}
