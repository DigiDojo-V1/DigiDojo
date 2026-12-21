# DigiDojo: Scam Season, project context

Course project for "Digital Literacy" (Information Systems, IIM Bangalore). Brief: build one digital artifact that improves digital literacy for Indians aged 15 to 25. 8-person team, organised as 4 pairs, one dojo per pair. Graded on effort, creativity, potential impact and quality, with a 5-minute live demo.

## 1. What the app is

DigiDojo is a webapp where young Indians live through the scams that actually target them, inside realistic fake versions of WhatsApp, Telegram, Instagram, SMS, UPI apps and phone calls. They make the decisions, see the consequence, rewind to the moment they slipped, and get a debrief naming the exact red flags and the manipulation tactic behind each.

Why it matters: Indians lost ₹22,845 crore to cyber fraud in 2024 across 36 lakh incidents. Existing Indian efforts (RBI Kehta Hai, CyberDost, NPCI, WhatsApp Scam Se Bacho) are ads and videos. None let people practise.

## 2. The four dojos

| Order | Dojo id        | Name         | Scenarios (planned)                                                                                                                                     |
| ----- | -------------- | ------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 1     | `easy-money`   | Easy Money   | Task scam (Instagram ad → Telegram "prepaid tasks"), money-mule recruitment ("rent your UPI"), "sent by mistake, please refund" + UPI collect request   |
| 2     | `dream-job`    | Dream Job    | Fake internship with a "laptop and training fee", including a live AI voice call from "HR"; fake offer letter                                           |
| 3     | `trust-me-bro` | Trust Me Bro | Voice-cloned friend ("bhai urgent ₹5k bhej"); free gaming currency → fake login page                                                                    |
| 4     | `authority`    | Authority    | Live AI voice calls: fake KYC "account frozen in 2 hours"; "digital arrest" video call from a fake narcotics officer; a genuine card-fraud call (legit) |

Every dojo also contains at least one **legit** scenario (a real internship, a real bank message) that the player should engage with normally. Rejecting everything must not win.

## 3. How a scenario works (the learning loop)

0. **How to play (first scenario only, ~40 s).** A hands-on walkthrough in `src/engine/HowToPlay.tsx`: flag a practice message with the real sentence flagging and reason sheet, judge one genuine message and one scam ("not everything is a scam"), then see how a run is scored. Unlike the game it gives instant feedback. It shows once (`tutorialSeen` in persisted progress, cold runs included, since it teaches controls, not the scam) and can be replayed from the intro's "How to play" button.
1. **Primer (optional, ~20 s).** The intro screen (`src/engine/ScenarioIntro.tsx`): one card with the scenario's title, **your situation** (`setup`; falls back to the primer `body`), three fixed instructions (play it out, flag what's suspicious knowing some messages are genuine, make your call) and a big Start button. The trick's `title`/`body` aren't shown here: they land in the debrief as "the trick revealed", after the player has lived it. `watchFor` stays in the data but is not shown. A **cold run** scenario skips the primer and any hints, to show players they are vulnerable.
2. **Simulation (2 to 3 min).** Messages arrive in real time (typing indicator, delays) inside a fake app shell. The player **taps any sentence** that looks suspicious (nothing marks where the red flags are), or taps the flag next to a detail such as a Reply-To line, then picks **why** from 4 reason chips and, when AI marking is on, can explain in their own words for bonus points. At 3 to 4 **decision points** the player picks a reply.
3. **Consequence.** Each path ends in an outcome: safe, a money loss, a partial loss, or a missed opportunity (for legit scenarios the player wrongly rejected). Losses show exact rupee amounts.
4. **Rewind.** Loss outcomes offer "Rewind" back to the decision node where the player could have stopped.
5. **Debrief (`src/engine/Debrief.tsx`, parts in `src/engine/debrief/`).** Three short beats, under a minute by default, with Next/Back, swipe on phones and arrow keys on desktop:
   1. **What happened.** What the player caught first, then **spotting skill** (0–100), the **lean** meter (Too trusting · Balanced · Too jumpy) and the rank (Rookie, Sharp, Eagle eye). Live calls show their call report; legit scenarios show "Why this was safe" from `debrief.greenFlags`.
   2. **Why it worked on you.** The trick revealed (the primer's `title` and `body`), then one tactic sticker per red flag, one at a time ("Next flag", "Skip to summary"): caught fills in, missed stays an outline, each with the quote and a 12-word explanation (`tactic.<id>.short`). False alarms are grey "This one was fine" chips.
   3. **Next time.** The rule as the hero, an exit line the player can edit and save (persisted as `exitLines`), the real-life action, the First-Hour card after a loss, and Replay / Back to dojo / Rewind.

   "See all flags" opens a sheet with every detail: flag cards with the player's reason and note verdict, false alarms, didn't check, the triage table, the points, `debrief.summary` and red flags on paths not taken.

Later (not in the scaffold): a **belt test** per dojo (6 quick "scam or legit?" cards with confidence ratings, half legit), a before/after test for the pilot, a Day-7 rematch, and a share card.

Design rules from the research, which every dojo follows:

- Teach techniques, not facts. Each scenario centres on one named trick.
- Every interaction is a decision followed by instant, specific feedback on the exact cue.
- Always mix in legit content and score false alarms, so the app trains judgment, not blanket suspicion.
- Realism over cartoon villains: scam scripts are based on real reported scams, with slow trust-building and real payouts early on.

## 4. Architecture

```
src/
  app/
    layout.tsx                         # fonts, providers (each screen picks its own frame)
    page.tsx                           # home: dojo path
    dojo/[dojoId]/page.tsx             # dojo intro + scenario list
    dojo/[dojoId]/[scenarioId]/page.tsx  # scenario player
    not-found.tsx
  dojos/
    registry.ts                        # ordered list of dojos (imports each dojo's index.ts)
    easy-money/
      index.ts                         # defineDojo({...}) with its scenarios
      content/                         # shared world, red flags, evidence panels, emails
      scenarios/                       # task-scam, mule-recruitment, paid-user-study
      components/                      # dojo-only components, if any
    dream-job/   index.ts  scenarios/
    trust-me-bro/ index.ts scenarios/
    authority/   index.ts  scenarios/
  engine/
    schema.ts                          # zod schemas + inferred types
    define.ts                          # defineScenario(), defineDojo() helpers (validate in dev)
    store.ts                           # zustand: current run (node, flags, history) + persisted progress
    ScenarioPlayer.tsx                 # renders the current node with the right shell
    PlayerFrame.tsx                    # phone column, or desktop app + docked Dojo panel (choices, flags, exit)
    Debrief.tsx
  shells/
    ChatShell.tsx                      # generic chat: header, bubbles, typing indicator, flag-on-tap; theme: whatsapp | telegram | instagram | linkedin
    ChatDesktop.tsx                    # ChatShell's desktop web layout (chat list, thread, evidence column)
    instagram/                         # Instagram replica (real logo and UI, by request): web inbox on desktop, DM thread on phones
    whatsapp/                          # WhatsApp replica (real logo, UI and classic doodle wallpaper, by request): Android chat on phones, WhatsApp Web on desktop
    MailShell.tsx                      # Gmail replica (real logo and UI, by request): Android app on phones, Gmail web on desktop
    gmail/                             # Gmail logo, fonts and attachment icons
    PhoneFrame.tsx                     # phone mockup (Dynamic Island, no logo) for phone-only apps on desktop
    panel-slot.tsx                     # <DojoPanel> / useInDojoPanel(): render game controls (or a call's transcript, slot="feed") into the docked panel
    SmsShell.tsx                       # placeholder in scaffold
    UpiShell.tsx                       # placeholder in scaffold
    CallShell.tsx                      # placeholder in scaffold
    SimulationBadge.tsx
  i18n/
    locale.ts                          # Locale = "en" | "hinglish", default "hinglish"
    ui.ts                              # every UI string (incl. tactic labels/explanations); "en" complete, "hinglish" partial
    text.ts                            # resolveText(text, locale), falls back to en
    hooks.ts                           # useLocale(), useT(), useText()
    LanguageToggle.tsx                 # "EN | Hinglish" segmented toggle
    coverage.ts                        # counts text fields missing Hinglish (npm run i18n:report)
  components/ui/                       # shadcn
  components/layout/                   # chrome-data (dojo summaries for the home and dojo pages)
  lib/                                 # useIsDesktop(), placePopover()
tests/
  scenarios.test.ts                    # validates every registered scenario
```

Progress (completed scenarios) and the chosen language live in localStorage via zustand `persist` for now. A database comes later.

## 5. Scenario format

Write in `src/engine/schema.ts` with zod, then infer the TypeScript types. Shape:

```ts
// Authors write a plain string (English) or { en, hinglish? }.
// The zod schema normalises both to { en: string; hinglish?: string }.
type LocalizedText = string | { en: string; hinglish?: string };

type AppTheme = "whatsapp" | "telegram" | "instagram" | "sms" | "upi" | "call";

type Tactic =
  | "small-win-first"
  | "pay-to-earn"
  | "urgency"
  | "social-proof"
  | "sunk-cost"
  | "authority"
  | "isolation"
  | "too-good-to-be-true"
  | "flattery"
  | "impersonation";

interface Scenario {
  id: string; // kebab-case, unique within the dojo
  dojoId: DojoId;
  title: LocalizedText;
  summary: LocalizedText; // one line for the dojo page
  legit: boolean; // true = a real message the player should trust
  coldRun?: boolean; // true = no primer, no hints
  primer?: {
    title: LocalizedText;
    body: LocalizedText;
    setup?: LocalizedText; // "Your situation"
    watchFor?: LocalizedText[]; // "Ask yourself", 1 to 4, easy scenarios only
  };
  startNodeId: string;
  nodes: Record<string, ScenarioNode>;
  redFlags: Record<string, { label: LocalizedText; tactic: Tactic; explanation: LocalizedText }>;
  debrief: {
    rule: LocalizedText;
    summary?: LocalizedText;
    realWorldAction: LocalizedText;
    exitLine?: LocalizedText; // a line to get out, e.g. "I don't pay to work. Not interested."
    greenFlags?: LocalizedText[]; // legit scenarios only, 2 to 4 reasons it was safe
  };
}

type ScenarioNode =
  | {
      kind: "thread";
      app: AppTheme;
      contact: { name: LocalizedText; subtitle?: LocalizedText; avatar?: string };
      messages: Message[];
      choices: Choice[]; // at least one
    }
  | {
      kind: "outcome";
      result: "safe" | "loss" | "partial-loss" | "missed-opportunity";
      title: LocalizedText;
      body: LocalizedText;
      moneyDelta?: number; // rupees, negative = lost
      rewindToNodeId?: string;
      // The money drain before the outcome card (loss, partial-loss, compromised only):
      cascade?: { text: LocalizedText; amount?: number }[]; // 1–4 phone alerts, see below
      balanceBefore?: number; // the player's balance before the loss, if the story gives one
    };

interface Message {
  id: string; // unique within the scenario
  from: "them" | "me" | "system"; // system = credit alerts, "X joined the group", etc.
  sender?: LocalizedText; // display name inside group chats
  text: LocalizedText;
  delayMs?: number; // default 800
  redFlagId?: string; // set only if this message carries a red flag
}

interface Choice {
  label: LocalizedText;
  nextNodeId: string;
}
```

### The money drain and the First-Hour card

When an outcome loses money (`moneyDelta < 0`) or has a `cascade`, the player sees a short drain before the outcome card: a "Payment successful" tick, the cascade's alerts stacking in like phone notifications, the rupees rolling, then the camera pulls back and the loss shows large in red. A tap skips it; with reduced motion it shows still.

- **`cascade`**: one to four alerts, written as the fake phone would show them. Use fictional banks (Nimbus Bank) and masked numbers (`A/c XX4821`).
  - A debit has an `amount` in rupees: `{ text: "Nimbus Bank: A/c XX4821 debited ₹1,000 by UPI to TASKEARN VIP.", amount: 1000 }`.
  - Money that came back earlier (a bait payout) is a negative amount, so the total still matches `moneyDelta`.
  - An access alert has no amount: `{ text: "Your recovery email was changed." }`. Compromised outcomes use these.
- **`balanceBefore`**: if set, the drain rolls the balance down from it; otherwise the lost amount counts up from ₹0.
- With no `cascade`, a money loss shows one generic debit banner for the full amount.

Loss, partial-loss and compromised outcome cards also show the First-Hour card (call 1930, file at cybercrime.gov.in, tell the bank, keep evidence). It's UI, not scenario data; `debrief.realWorldAction` stays as it is.

### Evidence, email and triage (added for Dream Job)

Scenarios can do more than chat. All of it is data, checked by the same schema.

```ts
// A message can be split into phrases, each flaggable on its own (exactly one of text / segments).
interface Message { /* … */ text?: LocalizedText; segments?: Segment[] }
interface Segment { id?: string; text: LocalizedText; redFlagId?: string } // redFlagId needs an id

// Panels the player can open and inspect. A PDF is a "document"; each page is a section.
scenario.evidence: Record<string, {
  kind: "profile" | "company" | "web-page" | "document";
  title: LocalizedText; subtitle?: LocalizedText;
  sections: { heading?: LocalizedText; fields: Field[] }[];
}>;
interface Field { id: string; label?: LocalizedText; value: LocalizedText; redFlagId?: string; finePrint?: boolean }

// Extra node kinds next to "thread" and "outcome".
| { kind: "email"; app: "gmail"; email: Email; evidence?: string[]; choices: Choice[] }
| { kind: "compose"; app: "gmail"; to: Address; subject: LocalizedText; body: LocalizedText; choices: Choice[] } // reply preview
| { kind: "triage"; app: "gmail"; items: { id; email: Email; correct: "legit" | "scam" | "needs-checking"; explanation }[]; nextNodeId: string }

interface Email {
  displayName: LocalizedText;
  from: Address; showFromAddress?: boolean; // otherwise tap the sender to see it
  replyTo?: Address; to: Address;
  date; subject; preview: LocalizedText;
  body: Segment[][];                       // paragraphs of phrases
  attachments?: { id; shownName; fullName; actualType; sizeLabel?; documentId?; redFlagId? }[];
  links?: { id; text: LocalizedText; actualUrl: string; redFlagId? }[]; // inert, never opened
}
interface Address { id: string; address: string; redFlagId?: string }
```

- Voice notes: a thread message may set `voiceNote: { durationSec }` (not on `system` messages). The shell draws a play button, waveform and length, and the message text becomes the transcript under it, highlightable as usual. Optional `voice` (`male` | `female`) and `mood` (`casual` | `urgent` | `pleading`) pick the recorded voice. Recordings are pre-generated MP3s in `public/voices/<dojo>/<scenario>/<message>.mp3` (plus `.hinglish.mp3` once the transcript has Hinglish), made with `npm run voices` (free Microsoft neural voices via `edge-tts`, no API key). If a file is missing or fails, the browser's own speech voice reads the transcript.
- Display hints (optional, visual only, never scored): `Message.time` ("09:14") shows next to the sender in card-style chats; `Field.slot` (`name | headline | location | connections`, profile panels only) draws a field in the profile header; `EvidencePanel.variant: "official-record"` (company panels only) draws a registry record card; `ThreadNode.layout: "split"` shows the messages and the node's evidence panels as two panes with a switch.
- Threads and email nodes take `evidence: [panelId, …]`: buttons such as "View profile" or "Check careers page".
- Every flaggable item (message, red-flag phrase, address, attachment, link, panel field) shares one id space per scenario. Phrases matter only as hidden answer spans: a segment without a `redFlagId` needs no id. `src/engine/evidence.ts` (`collectFlaggables`) is the one place that lists them.
- New tactics: `no-real-process`, `data-harvest`, `malicious-file`, `disguised-link`. New outcome result: `compromised` (identity, device or account harm with no money moved).
- A dojo may set `takeaways: LocalizedText[]`, shown on the dojo page.
- **Seen** means revealed: a message appeared, the sender was tapped, a panel or attachment was opened. The debrief splits red flags into **caught**, **missed** (seen, not flagged), **didn't check** (on a screen the player reached but behind an inspection they skipped), **not reached**, plus false alarms and a per-email triage table.

Validation (in `defineScenario` during dev and in `tests/scenarios.test.ts`):

- `startNodeId`, every `nextNodeId` and every `rewindToNodeId` points to an existing node (rewinds point to a non-outcome node).
- An outcome's `cascade` is for loss, partial-loss and compromised outcomes only. When every item has an `amount`, the amounts add up to `-moneyDelta`. `balanceBefore` needs a negative `moneyDelta` and must cover it.
- Every `redFlagId` exists in `redFlags`, and every red flag is used by at least one flaggable item.
- Every `evidence` id and attachment `documentId` is a panel.
- Every scenario can reach at least one outcome.
- Flaggable ids (messages, phrases, addresses, attachments, links, panel fields) are unique within a scenario.

Engine behaviour:

- Messages in a thread reveal one by one using `delayMs`, with a typing indicator before each `them` message. Choices appear after the last message.
- **Flagging is by sentence** (`src/engine/highlight.ts`). Every sentence in other people's messages and email paragraphs is a tap target: it turns red on hover (desktop) and a click or tap opens the reason sheet at once. `splitSentences()` breaks after `.`, `!`, `?` or `…` (with closing quotes) followed by a space, and at blank lines; a single line break doesn't, so a bullet list stays with its lead-in. Every sentence looks the same, so nothing marks where the red flags are. A flagged sentence catches a red flag when it holds at least half of the hidden span (`sentenceCatches`). The server accepts only exact sentence ranges. `tests/scenarios.test.ts` checks that every red-flag span in every scenario can be caught by one sentence. Short items (addresses, attachments, links, panel fields, the compose To) are flagged whole with their flag button.
- Every flag opens **"Why is this suspicious?"** with 4 built-in options from `reasonChips()`: the right tactic (if the sentence caught a red flag) plus decoys from the scenario's other tactics, shuffled with a fixed seed. No network call, so they appear instantly.
  - **Own words:** with `FLAG_AI=on` (and `OPENAI_API_KEY`), an "In your own words" box shows too. A note of at least 10 characters saves a flag without a chip, and tapping a picked chip unpicks it. The AI (`POST /api/flag/judge`) marks the note in the background for the debrief; a note-only flag judged "good" counts as the right reason, otherwise as spotted. This is the only AI call. The page reads `FLAG_AI` on the server and passes `notesGraded` to the player.
  - With `FLAG_AI` off, a chip is required and the note box is hidden. See `docs/DEPLOY_AI.md`.
- **No feedback during play.** Chips never show whether a reason is right; everything is graded in the debrief, so playing never reveals where the red flags are.
- Flags (`FlagRecord` in `src/engine/flags.ts`) persist across nodes for the whole run, including after a rewind. Tapping a flagged sentence reopens it to change the reason or remove it.
- Debrief: **caught** = flagged with the right reason; **spotted** = flagged with the wrong reason; **missed**, **didn't check**, **not reached** as above; **false alarms** = flags that catch no red flag. Score: right reason +3, wrong reason +1, false alarm −1, explanation graded "good" +1; the rank (Rookie, Sharp, Eagle eye) is the share of the maximum for red flags on screens the player reached. Flagging everything scores low. (Not "Scam-proof": a rank that reads as invulnerability breeds overconfidence.)
- **Discernment** (`src/engine/scoring.ts`), the debrief's headline:
  - **Spotting skill**, 0–100: with R = red flags reached, H = caught + 0.5 × spotted and FA = false alarms, skill = clamp(round(100 × (H − 0.5 × FA) / R), 0, 100). With nothing to catch (R = 0, e.g. a legit scenario) it's restraint: 100 − 35 per false alarm. An inbox triage folds in, each email label worth one red flag.
  - **Lean**, −1 (too trusting) to +1 (too jumpy): false alarms / clean items seen − (missed + didn't check) / R, then −0.3 for losing money or access in a scam, +0.3 for turning down a legit scenario. |lean| < 0.2 is Balanced. A "Too jumpy" run never gets the top rank.
- `debrief.exitLine` (optional, every scam and legit scenario in the playable dojos has one): a short line a 19-year-old would really send or say. `debrief.greenFlags` (optional, legit scenarios only, 2 to 4): why it was safe, e.g. a known number, an expected request, no money or code asked for, a channel you can verify.
- Rewind keeps flags but returns to the target node.
- Finishing a scenario (reaching the debrief) marks it complete in persisted progress.

### Live voice calls (added for Authority)

A `live-call` node is a phone call the player answers with their own voice. With optional ElevenLabs calls enabled, an AI plays the caller in real time, from a script that is scenario data. Calls use reply options by default. Source for the Authority dojo: `docs/scenarios/authority/voice-call-scam-awareness-guide.pdf`.

```ts
| {
    kind: "live-call"; app: "call"; video?: boolean;   // video = the "digital arrest" look: an illustration, never the player's camera
    caller: { name: LocalizedText; number: string; label?: LocalizedText };
    player: { name: string; details: { label: LocalizedText; value: string }[] }; // made-up identity, shown on a card
    agent: {                                          // English, never shown to the player
      voice: string;                                  // Gemini prebuilt voice, e.g. "Orus"
      character: string;
      stages: { name: string; say: string; redFlagIds?: string[] }[];
      responses?: { ifPlayer: string; reply: string; redFlagIds?: string[] }[]; // the guide's "response paths"
      rules?: string[];
      vocabulary?: string[];                          // names, ids and jargon the speech-to-text should expect
    };
    events?: Record<string, CallEvent>;               // things the caller makes happen on the phone
    lifelines?: { id; name; message; reply }[];       // someone the player can quietly text mid-call
    rubric: { goodMoves: string[]; mistakes: string[]; examples?: { player: string; rating: number }[] };
    outcomes: { id; when: string; events?: Signal[]; nextNodeId }[]; // priority order, last = default
    scriptedNodeId: string;                           // the same call with reply options (no mic, or voice off)
    declineNodeId?: string;                           // where Decline goes
    maxMinutes?: number;                              // default 6
  }

type CallEvent =
  | { kind: "sms"; sender: string; text: LocalizedText; otp?: true; cue: string } // "{otp}" in text: a fresh code per call
  | { kind: "payment"; payee: LocalizedText; amount: number; note?: LocalizedText; cue: string }
  | { kind: "document"; app: "whatsapp" | "sms"; sender: LocalizedText; fileName: string; panelId: string; cue: string };
// Signals: "<smsId>.read" (the player said the code out loud), "<paymentId>.paid" / ".declined",
// "<documentId>.opened", "<lifelineId>.sent", and "call.reported" (the player blocked and reported the number).
```

- **Flow.** Ringing screen (Answer with voice / Answer without mic / Decline) → a "Connecting your call" loading screen (mic, setting up, connecting; Cancel goes back to ringing) → the call (captions, mute, a "My details" card, Flag, Report, lifelines, hang up; texts, files and payment requests drop in when the caller calls `trigger_event`) → "Call ended" (with "Block & report this number") → a "Reviewing your call" loading screen while the judge works → the outcome's next node → … → debrief. On desktop the phone shows only a plain call screen (caller, timer, Speaker / Mute / End; the other buttons are for looks), and the Dojo panel holds the transcript with its Captions switch, Flag, lifelines, My details and Report. On phones there is no panel, so the call is exactly one screen tall: captions scroll between the caller and the buttons, which never move.
- **Reporting.** Report (during the call, or on the "Call ended" screen) blocks and reports the number, records `call.reported` and hangs up. On a scam call it's a full-marks exit; on a genuine call it's a mistake (check the number on your card first). The call is only saved and reviewed when the player leaves "Call ended", so a report made there counts. When optional live voice calls are unavailable, or without a mic, Answer goes to `scriptedNodeId`.
- **Scripted calls** are ordinary `thread` nodes with `app: "call"` (`CallShell`): caller lines are captions the player can highlight (on desktop, in the Dojo panel's transcript), optionally read aloud by the browser. A choice with `hangUp: true` is the red button; give every call screen exactly one. Long `system` lines (a text arriving mid-call) are drawn as flaggable notification cards. `app: "sms"` threads use `SmsShell`.
- **Where a call leads.** An outcome whose `events` signals happened wins outright (reading out the OTP, paying). Otherwise the call judge picks by `when`, falling back to the last outcome.
- **Call judge** (`POST /api/call/report`, `src/server/call-api.ts`). After an optional live call, an OpenAI model can read the transcript, the rubric (calibrated with the guide's example users) and the signals, and scores the player in four parts that add up to the rating out of 10 (Highly vulnerable < 4 ≤ Moderately safe < 8 ≤ Scam-savvy): kept their details safe (4), questioned the caller (2), didn't give in to pressure (2; "stayed calm" on a genuine call), ended it safely (2; "verified the right way" on a genuine call). It also returns what the player did well and wrong (quoting them), what to do better, which red flags the caller actually used, and which red flag each in-call Flag caught. The conversation scorer (`src/engine/call-score.ts`) scores the same four parts from the transcript itself: questions asked, refusals, a trusted channel named, card details said aloud, the code or money handed over, who hung up, a report filed. Its hard facts bind the judge (a detail said aloud caps "details safe", a code or payment caps the call at 2.5, a report lifts the exit on a scam call), and when the judge fails it gives the whole report, with moments worded by UI strings (`callScore.move.*`). The debrief shows it all as "Your call": the score, the part-by-part breakdown, the moments and the transcript.
- **Scoring.** Red flags heard on a call join the normal debrief (`where: "call"`): flagged with the right reason = caught, wrong reason = spotted, heard but not flagged = missed. In-call flags that match nothing are false alarms. Every red flag still needs a carrier in the scripted call (the "every red flag is used" rule still applies).
- **Security.** Gemini is disconnected. `POST /api/call/token` builds the ElevenLabs agent config (system prompt, voice, tools) from scenario data and returns a signed conversation URL. The browser connects to ElevenLabs with that URL; the API key stays on the server. Both endpoints are rate limited. Our server never stores or logs audio or transcripts. See `docs/DEPLOY_AI.md`.
- **English and Hindi only.** The speech-to-text is told to expect only `en` and `hi` (`CALL_LANGUAGES`) for both sides, with a vocabulary of call jargon (OTP, KYC, Aadhaar…), both names, the player's made-up details and the node's `agent.vocabulary`, so Indian players are heard accurately. The caller is told never to speak any other language, and to keep one steady Indian accent for the whole call whatever language the words are in (`ACCENT_RULE`); the voice runs at temperature 0.7 so it drifts less. OTP detection also reads Devanagari digits and Hindi number words.
- **Never collect real secrets.** The player gets a made-up identity card, every OTP is generated per call, payments are simulated, and the ringing screen says never to say real details.
- New tactics: `fear`, `blocks-verification`, `fake-proof`, `secret-code`, `small-ask`, `pay-to-clear`.

### Language

Scenarios are written in **English**. Every player-facing field above is a `LocalizedText`: write a plain string, which counts as English, and leave Hinglish to the translation pass. `/translate-hinglish <scenario file>` turns each string into `{ en, hinglish }` and never changes `en`. Dojo `name` and `tagline` are `LocalizedText` too.

- The app has two locales, `en` and `hinglish`, and defaults to `hinglish`. Where a field has no Hinglish yet, the player sees the English.
- Every screen has a small **EN | Hinglish** toggle: in the top bar of app screens, and in the strip above each fake app (next to the Simulation label) in the player. The choice is saved with progress in localStorage, so it survives a reload, and `<html lang>` follows it (`en` / `hi-Latn`).
- Switching mid-scenario re-renders the current screen in the other language. The run, flags and history stay as they are.
- Components never read `.en` / `.hinglish`. Scenario text goes through `useText()` and UI strings through `useT()` (`src/i18n/ui.ts`, where `en` must have every key). Both fall back to English.
- `npm run i18n:report` lists, per scenario, how many fields still lack Hinglish. Missing Hinglish never fails tests or the build.

## 6. Scaffold spec (build this now)

Goal: anyone on the team can `git pull`, `npm install`, `npm run dev`, open the app, and start building their dojo by copying the example scenario.

Build:

1. Next.js (latest, App Router, TypeScript strict, `src/` dir, Tailwind v4, ESLint) in the existing repo root. If the folder isn't empty, generate in a temp folder and move the files in without overwriting `.git`.
2. Prettier, `.nvmrc` (current Node LTS), `.editorconfig`, `.env.example` (empty for now), scripts: `dev`, `build`, `lint`, `typecheck`, `test`, `format`.
3. shadcn/ui initialised. Add `button`, `card`, `badge`, `progress`. Install `zustand`, `zod`, `motion`, `vitest`.
4. The engine (§5): schema, `defineScenario`, `defineDojo`, store, `ScenarioPlayer`, `Debrief`, tactic labels (now in `src/i18n/ui.ts`).
5. `ChatShell` with three themes (WhatsApp green, Telegram blue, Instagram gradient-free purple). Use our own simple look, not copies of the real apps' branding. Placeholder components for `SmsShell`, `UpiShell` and `CallShell` that render "Coming soon: <name> shell".
6. Registry with the 4 dojos in §2, each with a `index.ts`. Easy Money contains the example scenario below. The other three each contain one placeholder scenario with a single outcome node, titled "Coming soon".
7. Screens:
   - **Landing** (`/`): placeholder hero ("digi dojo") until the real landing page; its call to action will link to `/digidojo`.
   - **Home** (`/digidojo`): app name, a one-line tagline, and the 4 dojos as a vertical path of cards (order number, name, tagline, scenario count, progress). All clickable for now.
   - **Dojo** (`/digidojo/dojo/[dojoId]`): dojo name and tagline, list of scenarios with completed ticks, back button. Unknown id → 404.
   - **Player** (`/digidojo/dojo/[dojoId]/[scenarioId]`): how to play (first visit only) → intro (if the scenario has a primer) → threads → outcome → debrief → "Back to dojo". Unknown id → 404.
   - Every simulation screen shows the `SimulationBadge`.
8. Example scenario `easy-money/task-scam-starter` (keep it short, it's a pattern to copy). Since replaced by the full Easy Money dojo (`task-scam`, `mule-recruitment`, `paid-user-study`, scripts in `docs/scenarios/easy-money/`):
   - `dm` (instagram, "Priya · HR"): "Hi! Saw your profile. Part-time work from home, earn ₹3,000/day just by liking YouTube videos" (red flag `pay-far-above-work`, tactic `too-good-to-be-true`), "No experience needed. Interested?". Choices: "Yes, interested!" → `task`; "Ignore and block" → `safe-early`.
   - `task` (instagram): "Task: like 3 videos, send screenshots. ₹50 per like.", system "₹150 credited to your UPI" (red flag `instant-small-payout`, tactic `small-win-first`), "More tasks in our Telegram group". Choice: "Join the group" → `group`.
   - `group` (telegram, "Earn Daily VIP · 1,204 members"): sender Rahul "Got ₹2,800 today [screenshot]" (flag `payout-screenshots`, `social-proof`); sender Mentor "Prepaid task: send ₹1,000, receive ₹1,300 in 10 min" (flag `pay-to-earn`, `pay-to-earn`); Mentor "Only 3 slots left!" (flag `slots-left`, `urgency`). Choices: "Pay ₹1,000" → `lost`; "Leave and report the group" → `safe-late`.
   - Outcomes: `safe-early` (safe), `safe-late` (safe, kept the ₹150 bait), `lost` (loss, moneyDelta −12550, body "You paid ₹14,000 over three 'tasks' and got back ₹1,450.", rewindToNodeId `group`).
   - Debrief rule: "If you have to pay to get paid, it's a scam." Real-world action: "Lost money? Call 1930 right away and report at cybercrime.gov.in."
9. `tests/scenarios.test.ts` validating every registered scenario (§5 rules).
10. GitHub Actions workflow on pull requests and pushes to `main`: install, lint, typecheck, test, build.
11. `.github/CODEOWNERS` (lead owns `src/engine/`, `src/shells/`, `src/app/`, `src/dojos/registry.ts`; each pair owns its dojo folder; use placeholder usernames to fill in), and a PR template (what changed, screenshots, checklist: lint/typecheck/test/build pass, no real brands, no real secrets asked).
12. README: what the app is (2 lines), setup (Node version, `npm install`, `npm run dev`), folder map, **"How to add a scenario" in under 10 steps**, branch and PR rules.

Acceptance:

- `npm run dev`: home shows 4 dojos → Easy Money → the example scenario plays end to end with delays, typing indicator, flag-on-tap, choices, outcome, rewind and debrief (caught, missed, false alarms).
- The other 3 dojos open and show their "Coming soon" scenario.
- Looks right at 390 px, 768 px and 1280 px (desktop: the app's desktop layout with the Dojo panel).
- `npm run lint && npm run typecheck && npm test && npm run build` all pass.

Not in the scaffold (later phases): database and auth, the belt test, the before/after pilot test, Day-7 rematch, share card, PWA, analytics (PostHog), final visual design.

## 7. Ownership

| Area                                                             | Owner            |
| ---------------------------------------------------------------- | ---------------- |
| Engine, routes, registry, `ChatShell`, CI, reviews               | Lead (Vasumitra) |
| Easy Money dojo + `UpiShell`                                     | Pair 1           |
| Dream Job dojo + `CallShell` (voice integration with the lead)   | Pair 2           |
| Trust Me Bro dojo + Instagram theme polish and voice-note player | Pair 3           |
| Authority dojo + `SmsShell` and video-call screen                | Pair 4           |

## 8. Guardrails

- All people, companies, agencies and apps in scenarios are fictional. No real logos or brand names.
  - Exception agreed by the lead: Dream Job's player-facing text keeps the blueprint's platform names (LinkedIn, Gmail, WhatsApp, `@gmail.com` addresses, an `@okaxis` UPI handle), because spotting a free-mail sender is the lesson. All companies, people and domains stay fictional (`*.example`).
  - Desktop layouts may closely copy the real apps' desktop structure and colours (webmail, professional network, messengers), so the practice transfers. Never their logos, wordmarks or brand icons: app names in the chrome are generic ("Mail", "Messaging") and marks are plain shapes. Exceptions: the Instagram shell uses Instagram's real UI and logo, the WhatsApp shell uses WhatsApp's real UI, logo and classic wallpaper, and the mail shell uses Gmail's real UI and logo, as the product owner asked.
- Never ask players for real OTPs, PINs, card numbers or passwords.
- No "play the scammer" mode. Sextortion appears only as a text guidance card, never a simulation.
- No political content.
