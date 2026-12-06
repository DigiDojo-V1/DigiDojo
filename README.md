<div align="center">

<a href="https://digidojo.vasumitragajbhiye.com"><img src="docs/readme/banner.png" alt="DigiDojo: practise against real scams, inside fake versions of the apps they happen in." width="100%"></a>

### Get scammed here, so you don't get scammed out there.

**[Play it live →](https://digidojo.vasumitragajbhiye.com)**

![Next.js](https://img.shields.io/badge/Next.js-16-000?logo=nextdotjs&logoColor=white)
![TypeScript](https://img.shields.io/badge/TypeScript-strict-3178c6?logo=typescript&logoColor=white)
![Tailwind CSS](https://img.shields.io/badge/Tailwind-v4-38bdf8?logo=tailwindcss&logoColor=white)
![Gemini Live](https://img.shields.io/badge/Voice-Gemini%20Live-6872ff)
![Vercel](https://img.shields.io/badge/Deployed%20on-Vercel-000?logo=vercel&logoColor=white)

</div>

---

Indians lost **₹22,495 crore** to cyber fraud in 2025. Most awareness efforts are ads and videos: they tell you scams exist, but never let you practise spotting one.

**DigiDojo** is a mobile-first web app where 15 to 25 year-olds live through the scams that actually target them, inside realistic fake versions of the apps those scams happen in. You read the messages, flag what feels off, make the call, and see what it costs you. Then a debrief shows every red flag you caught or missed, and the trick behind each one.

<p align="center">
  <img src="docs/readme/home.jpg" alt="DigiDojo home: the Easy Money dojo" width="100%">
</p>

## How a round works

|                        |                                                                                                                                                           |
| ---------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **1 · Live it**        | Messages arrive in real time, in a chat, inbox or call that looks like the real app.                                                                      |
| **2 · Flag it**        | Select any words that seem suspicious and say why. Nothing marks where the red flags are.                                                                 |
| **3 · Decide**         | At each turn, pick a reply. Pay the "VIP task fee"? Share the OTP? Walk away?                                                                             |
| **4 · Face it**        | Every path ends somewhere real: safe, a missed opportunity, or the exact rupees you lost.                                                                 |
| **5 · Rewind & learn** | Jump back to the moment you slipped, then get a 60-second debrief: your spotting score, whether you lean too trusting or too jumpy, and one rule to keep. |

Not everything is a scam. Every dojo mixes in genuine messages, and false alarms cost points, so the game trains judgement, not blanket suspicion.

<table>
  <tr>
    <td width="50%"><img src="docs/readme/chat-telegram.jpg" alt="A task scam playing out in a fake Telegram group"></td>
    <td width="50%"><img src="docs/readme/job-recruiter.jpg" alt="A recruiter message in a fake professional-network inbox"></td>
  </tr>
  <tr>
    <td align="center"><sub>A task scam escalates in a group chat</sub></td>
    <td align="center"><sub>A recruiter who checks out, until the dates don't</sub></td>
  </tr>
  <tr>
    <td width="50%"><img src="docs/readme/outcome.jpg" alt="Outcome screen: ₹32,370 lost"></td>
    <td width="50%"><img src="docs/readme/debrief.jpg" alt="Debrief: spotting skill, lean meter and rank"></td>
  </tr>
  <tr>
    <td align="center"><sub>The cost, in rupees, and what to do in the first hour</sub></td>
    <td align="center"><sub>The debrief: what you caught, and why it worked on you</sub></td>
  </tr>
</table>

## The four dojos

| Dojo                | The trap                                        | Scenarios                                                                                                                                              |
| ------------------- | ----------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------ |
| 💸 **Easy Money**   | _Earning from home? Check this first._          | Like-videos task scam · renting out your bank account · a paid user study (legit)                                                                      |
| 💼 **Dream Job**    | _Is that offer letter real or a trap?_          | Pay-to-join internship · recruiter whose dates don't add up · "continue on WhatsApp" · credential-stealing login · inbox triage · a real offer (legit) |
| 🫂 **Trust Me Bro** | _A friend's voice, a scammer's plan._           | Voice-cloned "bhai, urgent" · free gaming gems · a friend who really needs help (legit)                                                                |
| 🚔 **Authority**    | _An officer is calling? Don't let fear decide._ | KYC "account frozen in 2 hours" · "digital arrest" video call · a genuine bank fraud alert (legit)                                                     |

## What makes it different

- **Real-feeling apps.** Instagram, Telegram, WhatsApp, Gmail, a professional-network inbox, SMS and phone calls, each with its real desktop layout on laptops and a phone layout on mobile.
- **Live AI phone calls.** In the Authority dojo the scammer calls you. You talk back with your own voice, and the caller adapts, pressures and improvises in real time (Gemini Live). Afterwards, an AI review rates how you handled it.
- **Voice cloning, demonstrated.** In Trust Me Bro, a "friend" in trouble sends voice notes that can be cloned from a few seconds of _your own_ voice (with the local voice server), to show how little audio a scammer needs.
- **Explain it in your own words.** When you flag something, you can say why in a sentence, and AI marks it for bonus points.
- **English and Hinglish**, switchable at any moment.
- **Safe by design.** Every person, company and number is fictional. Nothing asks for a real OTP, PIN, card number or password, and nothing you type is stored.

<p align="center">
  <img src="docs/readme/phone.jpg" alt="The same scenario on a phone" width="300">
  <br><sub>Built mobile-first, at 390 px</sub>
</p>

## Built with

Next.js 16 (App Router) · TypeScript · Tailwind CSS v4 · shadcn/ui · Motion · Zustand · Zod · Vitest · Gemini Live API · OpenAI · Upstash Redis · Vercel

Every scenario is plain typed data, validated by a Zod schema and played by one shared engine, so a new scam is a new file, not new code. 400+ tests check every scenario's structure, paths and red flags.

## Run it locally

```bash
git clone https://github.com/DigiDojo-V1/DigiDojo.git
cd DigiDojo
npm install
npm run dev      # http://localhost:3000
```

Needs Node 22 or newer. The AI features are optional: without API keys, calls fall back to reply options and everything else works. See [`docs/DEPLOY_AI.md`](docs/DEPLOY_AI.md) to turn them on.

## Docs

- [`docs/CONTEXT.md`](docs/CONTEXT.md): the product, learning design and architecture
- [`docs/DEVELOPING.md`](docs/DEVELOPING.md): scripts, folder map, adding a scenario
- [`docs/HOW_WE_WORK.md`](docs/HOW_WE_WORK.md): team workflow
- [`docs/DEPLOY_AI.md`](docs/DEPLOY_AI.md): live calls, AI marking and rate limits

## About

Built by a team of eight as a course project for _Digital Literacy_ at IIM Bangalore.

> If you've lost money to a scam in India, call **1930** right away and report it at **[cybercrime.gov.in](https://cybercrime.gov.in)**.
