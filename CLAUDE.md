# gyan

## What this project is
Gyan is an AI note-taker app made by GyanTech AI. Users record in person, upload audio, video, or text, or send a bot to Zoom, Google Meet, and Teams. Gyan makes a transcript with speakers, a summary, action items, and a mind map. A side chat answers questions about notes. Users pick a preferred language and can translate any transcript, summary, or chat answer.
One Expo codebase makes the web app, iOS app, and Android app. The web app lives on a gyantechai.com subdomain. The first market is the United States.

## The person you are working with
A non-technical founder who has never built a mobile app. Explain what you are doing in plain, short sentences. Explain tech terms the first time you use them. Ask before you delete anything.

## Read these first
- docs/product-spec.md: what each screen and feature does
- docs/data-model.md: database tables and the AI prompts
- docs/progress.md: what is done and what is next
- docs/decisions.md: decisions already made

## Stack
- App: Expo (React Native) with Expo Router, NativeWind, Reanimated
- Backend: Supabase (Postgres, login, storage, server functions, pgvector)
- Speech to text: Deepgram Nova-3
- Meeting bot: Recall.ai
- AI: Claude API for summaries, action items, mind map data, side chat, and translation
- Payments: RevenueCat with Stripe
- Email: the app's own gyan@gyantechai.com mailbox at Hostinger, over SMTP (see supabase/functions/_shared/sender.ts)
- Builds: EAS Build and EAS Submit

## Commands
- Start the app: npx expo start
- Start the web version: npx expo start --web
- Build for stores: eas build
- Submit to stores: eas submit
- Run tests: npm test (Jest with jest-expo). Watch mode: npm run test:watch
- Type check: npm run typecheck
- Run type check and tests together: npm run check. Run it before saying work is done
- Is the live website up to date? npm run check:deployed. **Nothing connects GitHub to
  gyan.expo.app** -- merging changes the live site not at all, and it is rebuilt by hand with
  `EXPO_PUBLIC_GYAN_TEST_TOOLS=0 npx expo export -p web` then `npx eas-cli@latest deploy --prod`.
  This has cost time four times, most recently on 2026-12-23. The command asks the live site for
  every screen this code has and prints PRESENT or MISSING.
- Lint: npm run lint. **It really runs as of 2026-12-22, and it did not before.** This line used
  to say "the Expo starter code has known lint warnings that are not fixed yet", which was not
  true: there was no eslint config and eslint was not installed, so nothing had ever looked. The
  second audit found it. It now reports **178 problems (35 errors, 143 warnings)**, which is a
  measured number rather than a claim. 35 are React's new compiler rules
  (`react-hooks/set-state-in-effect` and its relatives) -- a round of work on their own, and not
  bugs; the handful that were genuinely mechanical are fixed. **So `npm run lint` does not pass
  today.** The gate before saying work is done is still `npm run check`.

## Folder map
- src/app: screens. Each file is a route (Expo Router). _layout.tsx is the outer frame
- src/components: reusable pieces of screens
- src/constants: design tokens (colors, spacing, fonts) in theme.ts
- src/hooks: small shared helpers, such as the color scheme
- src/global.css: Tailwind styles for NativeWind (use className on components)
- assets: images and icons
- __tests__: all tests. Name files like feature-test.tsx
- __mocks__ and jest-setup.js: test helpers. Jest settings are in jest.config.js
- docs: product spec, data model, decisions, progress
- scripts: helper scripts (reset-project.js is from the Expo starter)
- Config files at the top: app.json (app settings), babel.config.js, metro.config.js, tailwind.config.js (NativeWind), tsconfig.json
- .env.example: shows which env settings exist, with no real values. Real .env files are never committed

## Hard rules
1. Secret keys live only in Supabase server functions or in env files that are never committed. Never put a key in app code.
2. Row Level Security is on for every table. A user can only read their own notes and their team's notes.
3. Plan limits, seat counts, and prices come from the plans table. Never hard code them. The free plan starts at 5 meetings per month, and an admin can change it.
4. Use the Supabase test project, never the live one, until the founder says it is launch time.
5. Never guess package names, versions, or API details. Read the current docs first, using the Expo MCP server and the vendor docs.
6. Every new feature gets a test. Run it before you say the work is done.
7. Translated text is always labeled "Translated by AI" and has a "Show original" toggle.
8. Never record or join a meeting without a clear consent notice for the people in it.

## Screens
- Any new screen, or a change to an existing screen's layout, goes through Sleek first. Design it there, then build the code to match it.
- The Sleek project is the record of what each screen looks like. When a screen changes in code, update Sleek too, so the 2 never drift apart.
- Every Sleek design must follow the brand in the Design section of this file: the dark navy background, glass panels, the blue glow, Schibsted Grotesk and IBM Plex Sans, and the colours listed there. A design that ignores the brand is wrong even if it looks good.
- Reuse the existing components from the design system. Sleek decides the layout, not a new set of buttons.
- The SLEEK_API_KEY lives in .env and stays on the server. Never put it in app code, in GitHub, or in chat.
- Small changes inside an existing component, such as wording, a spacing fix, or a colour already in the tokens file, do not need a Sleek round trip.
- If Sleek cannot be reached, tell me before designing the screen another way.

## Design
- Dark navy theme. Use the design tokens in the code, not loose color values.
- Background #0B1220. Panels #0F172A. Glass is white at 6% to 14% opacity with a 14% white border.
- Brand blue #0066FF for glows, buttons, and borders. Never use it as body text on navy. Use #99CBFF for blue text and links.
- Headings #FFFFFF in Schibsted Grotesk Bold. Body text #E2E8F0 in IBM Plex Sans.
- Record button and highlights #C2410C, as a fill only.
- Pill buttons (999px radius). UI transitions 0.2 seconds. Reveals 0.32 seconds. Easing cubic-bezier(.16, 1, .3, 1).
- Body text needs at least 4.5:1 contrast. Respect the reduce motion setting. Phone touch targets are at least 44 by 44 points.
- For any screen or visual work, use the frontend-design skill and check the result with a screenshot.

## How to work
1. Start in plan mode. Show the plan and wait for approval.
2. Build 1 small feature at a time.
3. Check your work: run the tests, and for screens, look at web and phone sizes.
4. Commit to GitHub with a clear message.
5. Add 1 line to docs/progress.md.
6. Tell the founder what to check, in plain words.

## Do not
- Do not add features that are not in docs/product-spec.md. Ask first.
- Do not run commands that delete data without a warning and a backup step.
- Do not paste real keys into chat or into files that get committed.
- Do not use the live Supabase project for tests.

---

# Expo rules (from the Expo starter)

@AGENTS.md
