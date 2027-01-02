# Decisions

- 2026-11-16: Gyan is dark navy only. There is no light mode in version 1. Colors, fonts, and motion live in src/constants/theme.ts and are repeated in tailwind.config.js (a test keeps them in sync).
- 2026-11-16: Quiet body text color is #94A3B8. It is not in CLAUDE.md. It was chosen because it keeps 4.5:1 contrast on the navy background.
- 2026-11-16: The Supabase project with ref ofnspnobzesxmyqjxzad is the TEST project. Do not use it as live. Only the public key goes in the app (in .env.local), never the service_role key.
- 2026-11-16: Added status text colors that are not in CLAUDE.md: green #86EFAC (Ready) and soft red #FCA5A5 (Failed and errors). Both pass 4.5:1 on navy. White text on the orange record button (#C2410C) also passes 4.5:1. Brand blue is still never used as text.
- 2026-11-16: The help panel is a side panel on web windows 768 points wide or more, and slides up from the bottom on phones and narrow windows. All help words live in src/content/help.ts.
- 2026-11-16: /design is a builders-only page. On web it has a route but no tab button. On phones it is a "Design" tab that only appears in development builds (__DEV__), never in store builds.
- 2026-11-16: Google sign in is NOT in this step. Version 1 starts with email and password. Google needs a Google Cloud project and separate keys for web, iPhone, and Android, so it comes in its own later step. The product spec still lists it for version 1.
- 2026-11-16: The chunks table (search pieces of transcript) is not created yet. It needs a vector size, which depends on the embedding model, and that is still an open decision.
- 2026-11-16: The private file storage bucket and its rules are not created yet. No file upload exists yet. They come with the Upload feature.
- 2026-11-16: Row Level Security: the app can read only; server functions write. Members can read invites. Only owners read integrations (they may hold tokens). The app can change only display_name and preferred_language on a profile, so is_admin can never be changed from the app.
- 2026-11-16: Sign up trigger (public.handle_new_user) makes the profile, a Free-plan account, and the owner row in one step, and looks the plan up by name from the plans table. Passwords need at least 8 characters.
- 2026-11-16: The first-sign-in consent note is remembered per person on that device (not in the database). The wording needs a lawyer's review before public launch.
- 2026-11-16: The Design tab is removed from phones. The /design page still exists as a builders-only page you can open by typing its address on web. This replaces the earlier decision to show a Design tab in development builds.
- 2026-11-16: Upload size is capped at 50 MB per file, the Supabase Free plan limit (checked in the current docs). Founder chose to take the audio out of videos before upload instead of upgrading. This is built for the web (decoded in the browser, saved as a 16 kHz mono MP3 at 32 kbps, about 14 MB per hour). On phones it is not built yet: videos up to 50 MB upload as they are, bigger ones are refused with a friendly message. Phone extraction needs a native library and a development build.
- 2026-11-16: The MP3 maker is @breezystack/lamejs, which has an LGPL license. A lawyer should confirm it is fine for the paid product before public launch.
- 2026-11-16: The app still cannot write to the meetings table. It uses 4 database functions: create_note, mark_note_queued, mark_note_failed, restart_note_upload. They check the person belongs to the account. create_note refuses uploads when the plan limit is reached (limit read from the plans table). Files go in the private bucket notes-files at account id / note id / file name.
- 2026-11-16: Pasted text and uploaded text files are saved as source "text". They never count toward the monthly limit, so they are allowed even when the limit is reached. At the limit, Upload is blocked and Paste text still works. Notes count only when Ready (a later step).
- 2026-11-16: New note is opened from the Home button. It has no tab button of its own.
- 2026-11-16: Help entries can now have short lists under the sentences (used for statuses, file types, and the limit).
- 2026-11-17: Deepgram settings: model nova-3, diarize_model=latest (speaker labels; the old diarize=true is deprecated), detect_language=true, utterances=true, smart_format=true. The audio goes to Deepgram as a 10 minute private link, not as bytes through our function. Speakers are saved as "Speaker 1", "Speaker 2".
- 2026-11-17: Deepgram cost in ai_usage uses $0.0052 per minute (Nova-3 multilingual, the higher price, from deepgram.com/pricing). Speaker labels cost nothing extra. The rate is in supabase/functions/transcribe/settings.ts. It is a vendor cost, not a plan price, so it is not in the plans table.
- 2026-11-17: The Deepgram key is the server secret DEEPGRAM_API_KEY (set with supabase secrets set). In .env.local it is named EXPO_DEEPGRAM_KEY, only so you can copy it into the secret. The app never reads it.
- 2026-11-17: 3 server-only database functions (claim_transcription, finish_transcription, fail_transcription) do the status changes. Only the server key can run them. "Ready" and the +1 to the monthly count happen in one database step with the ai_usage row. A failed note never counts. Retry of a Failed note is allowed (it checks the plan limit again).
- 2026-11-17: Supabase Free server functions stop after 150 seconds, so very long recordings (about an hour or more) may end as Failed. Later options: Deepgram's callback option, or a paid Supabase plan. A note can also stay on Transcribing if the server stops halfway. An automatic rescue is not built yet.
- 2026-11-17: Pasted text and text files have no audio, so they get no transcript step. Note pages open from the Home list at /note/<id> and have no tab button.
- 2026-11-17: The current Supabase project stays the TEST project for good. For going live, the founder will set up a NEW paid Supabase project (new keys, new secrets, migrations and functions pushed again). Nothing live shares data with the test project.
- 2026-11-17: Screens opened from Home (New note, a note page) now live in a Stack inside the Home tab (src/app/(app)/(home)/). They were "hidden tabs" before, which Expo says cannot be navigated to, so on iPhone the New note screen flashed and bounced back. Web addresses are unchanged (/, /new-note, /note/<id>).
- 2026-11-18: The summary and action items are written by Claude Sonnet 5.5. It was chosen because it is good at meeting notes, it can be forced to answer in a strict shape (so the app always gets readable data), and it costs about half of the Opus model. About 4 to 6 cents for a 1 hour meeting ($2 per million tokens in, $10 per million out, checked 2026-11-17). The model name, the thinking effort ('low'), and the prices live in supabase/functions/summarize/settings.ts. To change model, change that one line.
- 2026-11-18: Anthropic's Workload Identity Federation (short-lived tokens instead of an API key) cannot be used with Supabase server functions today. Federation needs the workload to get a signed OIDC token from a provider it runs (AWS, Google Cloud, Azure, Kubernetes, GitHub Actions, SPIFFE or Okta). Supabase gives functions no such token and publishes no signing keys for them. So Gyan uses an API key kept as the Supabase server secret ANTHROPIC_API_KEY. Revisit federation before public launch. Keep a separate key for test and for live, and set a monthly spend limit in the Claude Console.
- 2026-11-18: A meeting now counts (+1 for the month) only when the note becomes Ready, not when the transcript finishes. Two new columns on meetings do this: counted_at (stamped the first time it counts, so Regenerate never counts twice) and summary_started_at (a lock, so two taps cannot pay for two summaries, and a stuck note can be picked up again after 3 minutes). A note that fails at any step never counts.
- 2026-11-18: The monthly meeting limit counts every source the same way: 1 uploaded recording, 1 phone recording, or 1 bot meeting each count as 1. Pasted text and uploaded text files never count, and they still work when the limit is reached. This confirms the "Confirm" row in docs/product-spec.md.
- 2026-11-18: Recap emails go to whoever the account owner picks: the owner only, the team members, or both. The default is the owner only, so nobody is emailed without the owner deciding it. The choice is saved per account in the integrations table and can be changed at any time. (The email feature itself is a later step.)
- 2026-11-18: The meeting bot is built behind a feature switch that stays OFF until a lawyer has reviewed the consent wording. Nobody can send a bot to a call until the switch is turned on. This matches the rule that Gyan never records or joins a meeting without a clear consent notice.
- 2026-11-18: If a transcript were ever too long for one request, the note fails with a plain message and no text is ever cut off quietly. Chunking is NOT built, because Claude Sonnet 5.5 holds about 1,000,000 tokens (roughly 100 hours of talking) and no realistic meeting comes close. The guard is MAX_INPUT_TOKENS in supabase/functions/summarize/settings.ts. If it is ever needed, the plan is: split the transcript at speaker turns into parts of about 20 minutes, summarize each part, then summarize the summaries into one, and log every call in ai_usage.
- 2026-11-18: A bad answer from the AI is tried exactly once more, then the note fails with a plain message. Both tries are paid for, so both are added into the one ai_usage cost row.
- 2026-11-18: Browser test scripts live in tests/ and are run with `npm run e2e` (@playwright/test). They answer every Supabase and AI call with fake data (tests/fixtures/fake-api.ts), so they cost nothing, need no account, and never touch real data. They check the interface, not the real services. The real end to end check, with the real AI, is the hand checklist in docs/testing/prompt-6.md. The scripts start the web app with `expo start --web --clear`, because a bundle left over from before new files were added gives a "Requiring unknown module" error.
- 2026-11-18: The side chat answers **all at once**, not word by word. Founder's choice: a streamed answer is nicer to watch but is more code and one more thing to break, and the whole answer arrives in 5 to 10 seconds anyway. The `chat` server function waits for Claude and returns the finished answer in one reply, well inside Supabase's 150 second limit. If streaming is wanted later, it is a change to 1 function and 1 panel.
- 2026-11-18: On a wide web window the chat **floats over** the note from the right, exactly like the help panel. Founder's choice: it reuses a pattern that already works instead of rebuilding the page as 2 columns. Tapping a passage number closes the chat so the highlighted transcript line is in plain view. On a phone it slides up from the bottom. The chat is drawn as a pop-up layer (a Modal), not as a box inside the page, because the bar at the top of the web app is drawn over anything inside the page.
- 2026-11-18: The side chat sends the **whole transcript as numbered passages**, not the closest pieces found by a search. docs/data-model.md describes the search version, which needs the `chunks` table and an embedding model. Neither exists, and for a chat about 1 note the search is not needed: a 1 hour meeting is a small fraction of what the model can hold. Passage 1 is the first transcript line, passage 2 the second, and so on. The embedding decision stays open for the all-notes chat and the Search screen.
- 2026-11-18: The daily chat limit is a column on the plans table, `chat_messages_per_day`, one number per plan, so it is set by the subscription and an admin can change it with no new code. The Free plan starts at 20 questions a day (about 15 cents a day per person at worst). The day starts at midnight UTC, the same as the monthly meeting count. Never hard code this number.
- 2026-11-18: A chat is **more private than a note**. Notes are shared with everyone on the account, but a chat can only ever be read by the person who asked. This narrows the earlier rule (any account member could read any thread). It is done in `private.can_read_thread` and the "Read own chat threads" rule.
- 2026-11-18: A question is saved before the answer is asked for, and the daily limit is checked in the same database step, so two fast taps can never slip past the limit. If the answer then goes wrong, **Retry re-uses the question that is already saved** (`claim_chat_retry`), so a problem never costs somebody a second question out of their day.
- 2026-11-18: The chat has its own settings file, `supabase/functions/chat/settings.ts`, separate from the summary's. It starts on the same model (Claude Sonnet 5.5) and the same 'low' thinking effort, because answering from passages that are right in front of the model is reading work. Keeping it separate means the chat can be tuned or moved to another model without touching summaries. The transcript is marked as worth remembering between questions (prompt caching), so follow-up questions about the same note cost about a tenth as much to read it again.
- 2026-11-18: Chat answers must cite a passage number for each fact, and must say "I could not find that in your notes." when the answer is not there. A number that points at no real line is dropped before it reaches the screen, so a link can never be dead.
- 2026-11-18: Screens that are not built yet are **drafted in Sleek** (sleek.design) before they are coded, starting with Search, Settings, Plan and billing, and Team. The drafts are pictures only: Sleek writes web code, so every screen is rebuilt by hand with the pieces in `src/components/ui`. The brief sent to Sleek pins our own colours, fonts and component rules so the drafts cannot drift into a different look, and the numbers, names and prices in them are stand-ins (real limits and prices always come from the `plans` table). The free account holds **1 project**, so all drafts live in one project: https://sleek.design/project/tWmySNLIkTd. The key is `SLEEK_API_KEY` in `.env.local`, a build-time design tool only; the app never reads it and it is never shipped. Beyond the free trial credits, more design runs need Sleek's Pro plan at $49 a month, or $30 a month billed yearly.
- 2026-11-18: Pasted text and uploaded text files can be asked about too, not just recordings. They have no transcript, so their words are cut into numbered paragraphs instead: blocks separated by a blank line, or one per line when there are no blank lines. The Transcript tab shows them as "Paragraph 1", "Paragraph 2" (it used to say "No transcript lines" and was a dead tab), and a number in an answer jumps to a paragraph the same way it jumps to a spoken line. The cutting happens in 2 places, `src/lib/passages.ts` for the screen and `supabase/functions/chat/chat.ts` for the AI, and `__tests__/passages-test.ts` proves the 2 copies cut text identically. If they ever drifted, a number would point at the wrong paragraph.
- 2026-11-18: Translation runs on **Claude Sonnet 5.5**, the same model as summaries and the chat. Founder's choice: one model to keep track of, and the strongest of the cheap models on Hindi, Arabic and Japanese, which are the scripts Gyan is tested with. Claude Haiku 5.5 would be about 20 times cheaper for the same job if cost ever becomes the problem. The model, the thinking effort ('low'), the prices and the length limit live in `supabase/functions/translate/settings.ts`, separate from the summary's and the chat's, so translation can be tuned on its own.
- 2026-11-18: A long transcript is **refused with a plain message, not cut short and not split**. Founder's choice between one request with a cut-off and splitting the work into parallel batches. `MAX_TRANSCRIPT_TOKENS` is 6,000, about 30 minutes of English talking, because one Supabase server call is stopped after 150 seconds. Hindi, Arabic and Japanese need noticeably more room than English for the same meaning, so the real cut-off is lower for those. Summaries are always small and are never affected. If longer notes are needed, the plan is to cut the transcript at speaker turns into batches of about 60 lines, translate them at the same time, join them in order, and log every batch into the one ai_usage row. That is a change to `pipeline.ts` only.
- 2026-11-18: `translations` and `profiles.preferred_language` already existed from the first two migrations, and the side chat already answered in `preferred_language`. The only thing missing was a server-only way to WRITE a translation, so the new migration adds just 2 functions (`claim_translation`, `save_translation`) and changes no existing rule. The app can still only read translations.
- 2026-11-18: The Summary tab is translated as **one saved piece** (overview, key points, decisions, open questions and the to-dos together), saved under kind `summary` with the summary's id. docs/data-model.md lists a separate `action_items` kind; it stays unused for now. One piece means one lookup, one AI call and one cost row, and the to-dos can never line up against the wrong tick boxes. The `action_items` kind is still there if it is ever wanted.
- 2026-11-18: Only **words** are sent to be translated, never an id, a speaker label or a time. What comes back is lined up with the original **by position**, so a list that comes back a different length is treated as a bad answer and asked for once more, then the note fails with a plain message. Both tries are paid for and go into the one ai_usage row, the same rule as the summary.
- 2026-11-18: No prompt caching for translation. The chat caches its transcript because the same note is read again and again; a translation is paid for once and then saved for good, so there is nothing to cache. This also keeps the prompt in the order docs/data-model.md writes it.
- 2026-11-18: **Font fallbacks for other scripts.** Schibsted Grotesk is Latin only and IBM Plex Sans covers Latin, Cyrillic and Greek, so Spanish, French and Russian were already fine. Arabic and Hindi now load `@expo-google-fonts/ibm-plex-sans-arabic` and `-devanagari` (Regular and SemiBold only): same type family, same look, SIL Open Font License, small. **Japanese, Chinese and Korean use the device's own font**, because `@expo-google-fonts/ibm-plex-sans-jp` is a 17 MB package, far too big to ship for one language. Every phone and browser already has a font for those scripts, so the words are correct and readable, just not in Plex. The choice is one line per language in `src/constants/languages.ts`.
- 2026-11-18: **Right to left is done per block, not for the whole app.** Only the translated words turn around; the buttons, tabs and headings stay in English on the left. `writingDirection` is an iPhone-only setting (checked in the current React Native docs), and on the web a Text does not inherit the browser's automatic direction when it sits inside another Text, so `src/components/ui/script-text.tsx` right-aligns on every platform, sets `writingDirection` on iPhones, and says `dir` out loud on the web. Checked by screenshot: Arabic reads right to left with its letters joined up, next to English speaker names and times. A full right-to-left app is not in version 1.
- 2026-11-18: The paragraph-cutting code now exists in **3** places, not 2: the app, the chat function and the translate function. `__tests__/passages-test.ts` compares all three on the same samples, so they cannot drift. Supabase deploys each function folder on its own, so sharing one copy across folders was not worth the deploy risk.
- 2026-11-18: There is **no limit on how many translations** a person may ask for. Each one is bought once and kept, so the worst case is about $2.40 for one long note in all 16 languages. If a limit is ever wanted it would be a `translations_per_day` column on the plans table, like `chat_messages_per_day`.
- 2026-11-18: The translating rules were too soft and left ordinary English words inside translated sentences ("ledger", "workpapers", "chain of custody", "frontend", "persona"). The rule "If a word has no good translation, keep the original word" was the licence for it, and it is gone. The rules now say to translate every ordinary word including technical, legal, financial and business ones, name exactly what may stay in English (people's names, company, product and brand names, file names, code, web addresses, numbers, dates, times, speaker labels, timestamps), and end with the test that matters: somebody who reads the target language and no English at all must understand every sentence. Changed in docs/data-model.md and in supabase/functions/translate/translate.ts together.
- 2026-11-18: Translated words are saved with the **version of the rules that made them** (`"v"` inside the saved content), and a translation saved under an older version is made again the next time somebody asks for it. Without this, a change to the translating rules could never reach a note that had already been translated, because a translation is only ever bought once. It costs one re-translation per note and language, once, and then it is free again. The number lives in 3 places (the server, the app, and the browser scripts, which cannot import app code) and a test keeps them in step. It is deliberately NOT a database column: the content column is free-form, so no migration and no signature change were needed.
- 2026-11-18: The preferred language is set from the **Your account box at the bottom of Home**, not only from the note page. The founder could not find it on the note page, which is fair: nobody looks for their own settings inside a note. The note page keeps its Language button because it is handy there. Both open the same picker. The whole thing moves to the real Settings screen in prompt 10.
- 2026-11-18: The new translation screens were put through the **frontend-design** skill, which CLAUDE.md asks for on any visual work and which was skipped the first time round. Four things changed, all about information rather than decoration. (1) The "Spanish · Translated by AI" bar used a middle-dot meta string, which that skill names as one of the commonest tells of generated design; it is now two lines, "Translated by AI" over "Spanish. Names, numbers and times are unchanged." (2) Language, Translate and Ask were three identical pills, but Language only shows a setting while the other two act on the note; Language is now quiet (grey border, quiet text) and the two actions keep the brand blue. (3) In the language list, the language you are on and the row your finger is on looked the same; the chosen one now has a brand-blue outline and a press is only a fill. (4) The Your account box stacked a quiet label above every value; it now leads with the value and puts the explanation under it, which is how a settings row is normally built. Checked by screenshot at 390 and 1280.
- 2026-11-19: Recap emails are sent from **gyan <hello@gyantechai.com>**, with hello@gyantechai.com as the reply address too. Both live in ONE place, `SENDER` in `supabase/functions/recap/settings.ts`, so the address is never written into the code that builds an email (a test proves `email.ts` holds no copy of it). The root domain gyantechai.com was already verified with Resend before this step: the live DNS already had the MX and SPF records on `send.gyantechai.com` and the DKIM key on `resend._domainkey.gyantechai.com`. None of those touch the Hostinger mailbox on gyantechai.com itself, because they sit at different names, so **no DNS record was added, changed or deleted for this feature**. A separate sending subdomain (for example mail.gyantechai.com) is what Resend recommends in general, because it keeps the product's sending reputation apart from the founder's own mailbox; the founder chose hello@gyantechai.com for now, and moving later is one line in that settings file plus 3 new DNS records.
- 2026-11-19: **A recap can never reach anybody outside the account, and an email address is never an input.** The app sends a list of user ids, not addresses. The addresses themselves exist only inside `claim_recap`, which reads them from `account_members` joined to `auth.users`. An id that is not on the account is dropped silently. This is why the Send recap dialog shows addresses but never lets anybody type one.
- 2026-11-19: Recap settings live on the existing `integrations` table as `kind = 'recap_email'`, with `settings` `{ to_owner, to_members, auto_send }`, which is what docs/decisions.md 2026-11-18 said they would. The only change to that table is a unique index on (account_id, kind), so saving overwrites cleanly. Its rules were already owner-only, so no rule was changed. Defaults when no row exists: the owner only, and **the automatic send OFF**. Nobody is emailed until the owner decides it.
- 2026-11-19: A team member can **read** the recap settings but not change them. The `integrations` table stays owner-only to read (it may one day hold Slack and Teams tokens), so a small app-callable door, `get_recap_settings()`, hands back only the three switches plus whether the caller is the owner. `save_recap_settings(jsonb)` is owner-only and **raises an error out loud** rather than silently changing nothing, so the screen can say why. Any member may press Send recap on a note they can already read; sharing a note is not a settings change.
- 2026-11-19: Everybody gets the recap **in their own language**, and a language nobody has translated into yet is bought (founder's choice over "saved translations only"). Two guards go with that choice, because an automatic send spends money with nobody pressing anything: `MAX_TRANSLATIONS_PER_SEND` in `supabase/functions/recap/settings.ts` (5), and a fall back to the original language whenever a translation fails, is refused, or is past the ceiling. An email always goes out; a translation problem never swallows a recap. Two people who read the same language share one translation.
- 2026-11-19: The recap function **reuses the translate function** rather than growing a second copy of the translating rules. To do that, `translate/index.ts` gained a trusted-internal door: when the Authorization bearer is the project's own secret key (which only our own server code holds), it takes a `user_id` from the body instead of from a login. This does not widen anything — `claim_translation` still checks in SQL that that person is on the note's account — and the translation is saved in the usual place, so the next person who wants that language gets it free. `recap/index.ts` has the same door, for the automatic send.
- 2026-11-19: The automatic send is **chained off the summarize function**, not a database trigger. `finish_summary` is the only place a note becomes Ready, so `runSummary` now takes an injected `onReady`, and `summarize/index.ts` uses it to call the recap function inside the existing `EdgeRuntime.waitUntil` work. Injecting it keeps the summary tests network-free. A failure inside `onReady` is written down and swallowed, so an email problem can never undo a note that is already Ready, and a note that fails never emails anybody. `claim_recap` refuses a second automatic send for the same note, so Regenerate cannot email everybody twice.
- 2026-11-19: For the automatic send there is no person behind the request, so `claim_recap` takes an empty `p_user_id` when `p_auto` is true and lets the account's settings decide alone. That is safe because the function is service_role only (the app can never call it) and `recap/index.ts` refuses `auto: true` from anybody but our own server. When such a send needs a translation it is bought as the **account owner**, whose id comes back from `claim_recap`.
- 2026-11-19: The recap email carries the **title, date, overview, key points, decisions and action items**, and a button to open the note. Open questions are deliberately left out, because the founder's brief named those six sections; the data is there if they are ever wanted. The layout is table-based with inline styles, because email programs throw away style sheets and anything clever. Brand blue is only ever a fill (the button); links use #99CBFF, so blue words never sit on the navy.
- 2026-11-19: Every email is built in **two versions at once**, the pretty one and a plain-words one written by hand rather than stripped from the page, and a test checks that both carry the same facts. The footer is three short lines (why you got it, Turn off recaps, who sent it and where a reply goes) rather than things joined with a separator character, which the frontend-design skill names as one of the commonest tells of generated design.
- 2026-11-19: The **Turn off recaps** link needs somewhere to land, which is why the recap settings are a real page at `/recap-emails` rather than only a box inside something else. It is also reached from the Your account box at the bottom of Home, the same place the language setting ended up and for the same reason. Like the language setting, it moves into the real Settings screen in prompt 10.
- 2026-11-19: The server, not the screen, decides which row in the Send recap list is **you**: `previewRecap` adds `is_you` by comparing ids. The dialog had briefly used the signed-in email for this, which coupled it to the login context and broke the note screen's tests. Comparing ids on the server is both correct and one less thing the dialog has to know.
- 2026-11-19: Adding a fourth pill (Send recap) to the note page made the pill row wider than a phone, and the whole page scrolled sideways. The group needed `flexShrink: 1`: without it a wrapping row keeps its content width and pushes the page over. Found by looking at the screenshot, not by a test.
- 2026-11-19: `email_log` records every email Gyan **tried** to send, failures included, with the address, the language, whether it was translated, the provider's own message id, who pressed Send (empty for an automatic send) and why it failed. Anybody on the account can read it; only the server writes it. One person's email failing never stops the others.
- 2026-11-19: In a translated recap the **words of the note are translated, but the email's own headings are not**: "Key points", "Decisions", "Action items" and the "Open this note in gyan" button stay in English. This follows the rule already set on 2026-11-18 for right-to-left text, that only the translated words change and the app's own chrome stays in English. It is more arguable in an email than in the app, because the whole email is for one person and there is no English interface around it. Translating them would mean a small list of about 4 phrases in each of the 16 languages, written once; it does not need an AI call. **Open for the founder to decide**, and visible in docs/help/images/recap-email-translated-390.png.
- 2026-11-19: Recap emails are sent from **gyan <gyan@gyantechai.com>**, with gyan@gyantechai.com as the reply address too. **This replaces the entry above that chose hello@gyantechai.com.** Founder's reason: hello@ is the address they use for talking to people, and a Hostinger mailbox they read as a person; gyan@ is a separate mailbox made for the app. Keeping them apart means app email never lands in the middle of human conversations, and a recap says plainly that an app sent it. It was a one-line change, in `SENDER` in `supabase/functions/recap/settings.ts`, because that object is the only place the address is written down. **No DNS record changed**: Resend verifies the whole domain gyantechai.com, so every address at it can be sent from, and gyantechai.com's incoming mail still goes to Hostinger, so a reply to gyan@ arrives there as normal. The test that proves the address is not copied into the email layout now checks against `SENDER.email` itself rather than a hand-written address, so it keeps working the next time this changes.
- 2026-11-19: Recaps still go out **through Resend**, not through Hostinger's mail service. Hostinger holds the mailboxes (it is the MX for gyantechai.com, so gyan@ and hello@ both receive there); Resend does the sending. Sending app email over a normal mailbox's SMTP is a different thing: it needs the password kept as a server secret, it has no record of what was delivered or bounced, and mailbox providers rate-limit it. If the founder does want to send through Hostinger instead, it is a change to one file, `supabase/functions/recap/index.ts`, plus a new server secret; nothing else in the feature would move.
- 2026-11-19: **Recap emails are sent through Hostinger, not Resend.** This replaces both entries above that chose Resend. Founder's decision: Gyan has its own Hostinger mailbox, gyan@gyantechai.com, and that mailbox sends its own email. The recap function now signs in to `smtp.hostinger.com` and posts the message itself, using `denomailer@1.6.0`. The mailbox password is the server secret `SMTP_PASSWORD`; it never reaches the app, and a test proves the app knows nothing about sending email at all. Everything else about the feature is unchanged: who may be emailed, the languages, the log, the settings. It was a change to `supabase/functions/recap/index.ts` and `settings.ts`, which is what the plan said it would cost.
- 2026-11-19: **Port 465, and it is the only choice.** Hostinger offers 465 (encrypted from the first byte) and 587 (starts in the clear, then turns encryption on). Supabase says plainly that its server functions may not make outgoing connections on ports 25 and 587, which rules 587 out. 465 is not on that blocked list today, and other people report it working from a Supabase function, but **Supabase does not promise it**. So this is the one part of the feature whose foundation is not documented. If Supabase ever closes 465, every send fails with "Gyan could not reach the mail service", `email_log` fills with `failed` rows saying so, and the fix is to go back to an email service that works over the web; that is a change to `index.ts` alone. This is why `messageForSendError` tells "never got there at all" apart from every other kind of failure.
- 2026-11-19: Sending through Hostinger is actually **better aligned than Resend was**, by accident of what was already set up. gyantechai.com's SPF record already says `include:_spf.mail.hostinger.com`, and Hostinger already signs with its own DKIM key at `hostingermail-a._domainkey`. So a recap sent from the Hostinger mailbox passes both checks using records that were there all along. **No DNS record was added, changed or deleted.** The Resend records on `send.gyantechai.com` and `resend._domainkey` are now unused; they are harmless and were deliberately left alone rather than deleted without asking.
- 2026-11-19: What is given up by not using an email service: there is **no per-message record at the other end**. A mail server hands back no id, so `email_log.provider_id` is empty for every send and there is no outside dashboard showing what was delivered, bounced or marked as spam. `email_log` is now the only record, which is why it keeps the failure reason. Sending limits are the mailbox's: Hostinger allows 1,000 messages a day on Business Starter and 3,000 on Business Premium, per mailbox over a rolling 24 hours (checked 2026-11-19). That is roomier than Resend's free 100 a day.
- 2026-11-19: One SMTP connection is opened for a whole send, not one per person, and it is always closed in a `finally`. Signing in afresh for every message is something mail servers treat as close to abuse, and a connection left open keeps the server function alive until Supabase stops it.
- 2026-11-19: **A just-bought translation was being thrown away, and the recap quietly went out in English.** The translate function SAVES words stamped with the version of the translating rules that made them (`{"v":2,...}`), but hands them straight back to its caller WITHOUT the stamp. The recap function demanded a stamp every time, so a translation that had just been bought and saved failed the check and the email fell back to the original language. It looked exactly like translation not working at all. `translatedBody` now takes `checkVersion`, true only for words read out of the database, which is the same distinction `readContent` in `src/lib/translations.ts` already drew. The test that should have caught this did not, because its fixture had a `v` on it that the real function never sends; the fixtures are now split into the saved shape and the handed-back shape, and reverting the fix makes three tests fail.
- 2026-11-19: **Settings is a tab, and the leftover Explore page is gone.** The bottom bar is now Home and Settings. Explore was an unused demo page from the Expo starter kit, never in docs/product-spec.md, and showing it to real users made the app look unfinished. The alternative, a third tab keeping Explore, was turned down for that reason.
- 2026-11-19: **Settings is a hub of five pages, not one long one.** Settings lists Profile, Plan and usage, Team, Recaps, and Data and privacy, each with its own page, its own `?` help and its own screenshot. One long page would scroll a long way on a phone and crowd five help buttons together. Each row on the hub says what is currently set, so most visits end there.
- 2026-11-19: **The recap settings page moved to `/settings/recaps`, and `/recap-emails` stays as a redirect.** Every recap email already sent has a "Turn off recaps" link pointing at the old address, so deleting it would break mail that is already in people's inboxes. `src/app/(app)/(home)/recap-emails.tsx` is now a `<Redirect>` and must not be deleted.
- 2026-11-19: **The test-only plan switch has two locks, and neither of them is "is this the test project?".** A new paid Supabase project would run the same migrations, so any marker this repo sets would be true there too. Instead: the app only draws the switch when `EXPO_PUBLIC_GYAN_TEST_TOOLS` is exactly `1` (absent means off, so forgetting hides it), and `set_test_plan` refuses anybody whose `profiles.is_admin` is not true — a value no migration ever sets and the app can never change, so it has to be turned on by hand per project. It will also only move an account **on to** a plan marked `is_test` (or Free), and only **off** one, so a real paid account is out of its reach for good.
- 2026-11-19: **Plan limits live in the plans table, and so do the words describing them.** A new `features` column holds whole sentences, but a sentence that needs a number names the column in braces (`{meetings_per_month} meetings a month`) and the app fills it in. Writing "5 meetings a month" into the words would have been a second copy of the limit, free to disagree with the real one. A line whose number is empty is dropped, which is how a plan with no limit on note length simply does not mention it.
- 2026-11-19: **One owner per account, enforced by a unique index.** "Who owns this account" was written in two places, `accounts.owner_id` and the `owner` role, with nothing keeping them in step. Promoting a second owner would have let them drift. So "Make owner" is a hand-over: the old owner steps down in the same step, both records are written together, and the database refuses a second owner outright.
- 2026-11-19: **The sign up trigger was deliberately NOT changed to honour invites.** Joining somebody's team on the strength of the address typed into the sign up form would let anybody type a colleague's address and walk in without ever holding the invite link, and whether that is possible depends on an email-confirmation setting in the Supabase dashboard that no code here can see. Instead `handle_new_user` is untouched, everybody still gets their own Free workspace, and `accept_invite` moves them off it. The link is always required.
- 2026-11-19: **Joining a team clears away the empty workspace you arrived with, and refuses if it is not empty.** Every function that asks "which account am I on?" picks the one you own first, so a leftover solo workspace would hide the team's notes for ever with nothing looking broken. Four things make a workspace worth keeping and each refuses the join with its own message: it has notes, it has other people, it has invites waiting, or it is on a paid plan. The real fix is letting one person belong to two accounts and choose, which touches every existing function and is left for later.
- 2026-11-19: **A removed person is given a fresh Free workspace on the way out.** Without it, somebody removed from the only account they belonged to would have no account at all, and every screen would answer `no_account` — an app with no way out and no way to tell them why. Their notes stay with the account they were removed from, and their own chats stay with them.
- 2026-11-19: **`meetings.created_by` now allows null and empties itself when a person is deleted.** This is the one rule in the whole schema that was changed rather than added. It was `not null` with no delete rule, so the database refused to delete anybody who had ever made a note, which made "delete my account" impossible for exactly the people a team creates. A note now outlives its maker and the app shows "A removed person". The alternative, quietly signing their notes over to the account owner, was turned down for saying something untrue.
- 2026-11-19: **The app lost its direct write access to the `invites` table.** The first migration granted insert, update and delete on it, and nothing ever used them. Leaving them would have made the seat check decoration, because an owner could write an invite row straight past it. Reading is untouched, so a member can still see who has been invited.
- 2026-11-19: **An invite token is made on the server and never reaches the app.** `claim_invite` is service-role only; the `team` function calls it, gets the token, and puts it straight into the email, so a token only ever travels to the invited inbox. If the email will not send, the invite is taken back, so a seat is never held by an invite nobody received. `list_team` deliberately hands back no token at all.
- 2026-11-19: **Deleting an account removes the files before the rows.** Database rules do not reach storage, and once the rows are gone nothing knows the file paths any more, so the recordings would sit in a private bucket that nobody could ever see or empty. If the files will not go, nothing at all is deleted and the person can try again. The login is deleted last, because it is the only step that cannot be retried.
- 2026-11-19: **Deleting a note does not give the meeting back that month.** The transcript and summary were already paid for. The confirm box says so, otherwise the first workaround anybody finds for the monthly limit is to delete a note.
- 2026-11-19: **A button that cannot be pressed stops looking like a button.** Fading a brand-blue button left a washed-out blue button with a label below our own 4.5:1 contrast rule: it read as broken rather than unavailable. A disabled button of any variant now takes the quiet glass surface with `#94A3B8` text. Found by looking at the Settings screenshots, which is what the frontend-design skill asks for.
- 2026-11-19: **The sending code moved to `supabase/functions/_shared/mailer.ts`, with the address, host and port in `_shared/sender.ts`.** Invites and recaps go through the same mailbox, and the address must not be written down twice. `recap/settings.ts` re-exports them, so the decision that it is the one place the sender lives is still true. Three tests in `env-safety-test.ts` that named the old paths were rewritten to assert the same rules about the new ones, and widened to cover the `team` function too.
- 2026-11-19: **The browser scripts take their port from `GYAN_E2E_PORT`, defaulting to 8081.** They could not run at all while a dev server was already using 8081.
- 2026-11-20: **A Supabase call is a `PromiseLike`, not a `Promise`, and the types now say so.** The invite pipeline called `.catch(() => undefined)` on a tidying-up database call. A Supabase call is a builder with a `then` method and nothing else, so `.catch` on one throws `catch is not a function` — and it threw *after* the invite email had gone out, so the first real invite arrived in the inbox while the owner was told "Gyan could not send that invite". Every test passed because the stand-in database returned a real promise. Fixed three ways at once: the calls go through a `quietly()` helper, the `Db` types in `team/pipeline.ts` and `account/pipeline.ts` say `PromiseLike` so the type checker refuses `.catch` outright, and `__mocks__/supabase-answer.ts` gives tests a stand-in as unhelpful as the real thing.
- 2026-11-20: **Tests that run against the live test project may not assume it is untouched.** `supabase-rls-test.ts` asserted the founder's account was on the Free plan with `is_admin` false — both things docs/testing/prompt-10.md tells them to change by hand. Following the instructions broke the test. The fixed promises (a new person starts on Free, and not as an admin) moved to `migrations-test.ts`, which reads the SQL and cannot drift; the live test now checks only the shape the sign-up trigger builds.
- 2026-11-21: **The security baseline is built now, and Gyan does not sell to healthcare customers yet, so no BAA is signed with anybody.** Doing it this way round is deliberate: the technical work (rules, audit log, retention, export, delete, two-factor, limits) is the expensive thing to retrofit, and the paperwork is the expensive thing to do early. Supabase and Anthropic both offer a BAA and neither is signed. Deepgram's pages do not mention one at all, which is the single biggest obstacle if healthcare is ever wanted, because every recording goes through them. Everything Gyan writes about itself says **"built to support HIPAA and GDPR requirements, pending legal review"**, never "compliant"; a test refuses the other wording in any of the four security documents.
- 2026-11-21: **The meeting bot is named "gyan Notetaker" plus the owner's name**, for example "gyan Notetaker (Sam Carter)". Anybody in the call can see at a glance what it is and whose it is, which is the point: a bot called something vague is the thing people object to afterwards. The bot is still behind the feature switch that stays off until a lawyer has reviewed the consent wording.
- 2026-11-21: **Auto-join only ever records meetings the person has turned on, one at a time.** There is no "record everything in my calendar" setting, and there will not be one in version 1. The reason is consent: a bot that joins by default records people who never agreed to it, and the person running it often does not realise which meetings it picked up. Turning each one on is a little more work and is the difference between a tool somebody chose and a tool that surprises their colleagues.
- 2026-11-21: **Deepgram was keeping every recording and may have trained on it.** Their documentation says requests "participate in the Model Improvement Program (MIP) by default, and Deepgram retains them" -- audio and transcript. Gyan set no opt-out, so everything uploaded before today was kept. Every request now carries `mip_opt_out=true`, verified on two of their own pages rather than from memory, with a test that it is on EVERY request and not just the first. This does nothing about recordings already sent, and Deepgram's pages do not say whether the flag works on every plan; both are written down in docs/security/vendors.md as things for the founder.
- 2026-11-21: **Two-factor sign in is a lock on the app, not on the data.** Supabase can require it in the database rules, which would be stronger, and that is deliberately not switched on: Gyan has no way to let somebody back in if they lose their phone, and locking a customer out of their own recordings for ever is a worse failure than the one it fixes. Supabase has recovery codes but the installed library marks that API experimental. The order is recovery codes first, then the stricter rule, and it is written up that way rather than dressed up as stronger.
- 2026-11-21: **The export zip is written by hand, with no library.** This is a security round whose own audit names other people's code as one of the ten commonest ways in, and which already flags the mailer being fetched from an address with no fixed fingerprint. Adding another outside package to the one feature whose job is handing somebody their private meetings would be adding exactly that risk in the worst place. A zip that compresses nothing is about a hundred lines, and the tests check it by really unzipping what it makes with the computer's own unzip, checksums included. Recordings are already compressed, so nothing is lost by not compressing again.
- 2026-11-21: **A recording too big for one export is linked, never dropped.** A server function has a few hundred megabytes and 150 seconds, and a free-plan account can hold more recordings than that. The limit is where the code runs, not a decision about what somebody may have, so anything that does not fit is listed in the JSON with its own download link and the export says so in plain words.
- 2026-11-21: **"Gyan keeps no copy" was not true, and the sentence is gone.** The delete panel said it and then listed, directly underneath, what Gyan keeps: the audit log, a line per email sent, and what each AI call cost. Both were on screen at once. The list is the honest part and it stays, with the reason for each and a line saying none of them holds a word anybody said. The sentence is now "This cannot be undone." Found by looking at a screenshot, not by a test.
- 2026-11-21: **The browser scripts get their own settings and do not read .env.local.** They used to inherit whatever the person running them had set, which meant docs/testing/prompt-10.md telling the founder to switch the builders' tools on broke a test that assumed they were off -- the same trap that broke supabase-rls-test.ts the day before. They now run with EXPO_NO_DOTENV and a made-up Supabase address, so a call escaping the fakes goes nowhere instead of to the real project, and "these scripts touch no real project" is a rule rather than a habit.
- 2026-11-21: **The security review of this round found a real hole in this round's own work, two hours after it was written.** A note's file path was checked only at the start of the string, so `<my account>/<my note>/../../<your account>/<your note>/recording.m4a` passed -- and the `../..` is removed later, when a path becomes a web address, leaving a key inside somebody else's folder that three server functions then read with the server key. Every link of that chain was verified by hand rather than taken on trust. Fixed in the database (the root cause, because `meetings.file_path` is trusted by three functions) and in each of those functions, with the exact attack tried for real in `npm run check:db`. The first attempt at the fix also refused a null byte using `chr(0)`, which **raises an error in Postgres** and would have refused every note; the behaviour check caught it immediately. The lesson worth keeping: a prefix check is not a path check.
- 2026-11-21: **A finished export lives in its own bucket with no rules at all.** It was first written into the account's folder, where the rule lets any member read anything -- and an export holds the exporter's own profile row and their own entries in the record of what happened, which is owner-only. A teammate could have read the owner's history out of the owner's zip. The new bucket has no policy, so nobody reaches it through the app at all; the server writes with the server key and hands back a link that works for an hour. This also uncovered that the notes bucket only accepts audio, video and text, so the zip upload would have been refused and the feature would never have worked.
- 2026-11-21: **The content policy names this project's address rather than `*.supabase.co`.** Anybody can make a free Supabase project, so the wildcard would have let an injected script post somebody's notes to their own one -- cancelling the very line that made allowing inline scripts acceptable. It is built from `EXPO_PUBLIC_SUPABASE_URL` when the app is built, and allows no Supabase address at all if that is missing, because a missing setting must never widen a policy.
- 2026-11-21: **Searching finds the words people really said, not the topic they meant, and the help text says so.** `docs/product-spec.md` feature 7 asks for "topics that use different words", which needs embeddings — and the `chunks` table was deliberately never created because the embedding model is still an open decision (2026-11-16, 2026-11-18). Shipping keyword search under the name "Search" without saying which half is built would have been the dishonest option. The spec now carries both halves separately, feature 7 is marked part built, and the help entry says plainly that asking for "cost" will not find "pricing" unless somebody said "cost".
- 2026-11-21: **The searchable words of a note live in two columns on `meetings`, not in a new table.** The words worth searching sit in four tables (the title, the summary's overview and its three jsonb lists, the to-dos, and every transcript line), so a search would have been a four-table join every time. A flattened copy is kept on the note itself and rebuilt by triggers. A separate table was the first design and was dropped: it needs its own read rule, its own permission, and an entry in the list of tables three tests assert — all to hold one row per note that only ever exists alongside that note.
- 2026-11-21: **Each part of the note is tokenised twice, once for English and once for everything else, in one column.** `'english'` knows word endings, so "meeting" finds "meetings", and drops little words; `'simple'` only lower-cases, so a Spanish, French, Arabic or Hindi word finds itself exactly. Both sit in one `tsvector` with the title weighted above the summary above the transcript, which is also how a result can say **where** the words were found. Japanese, Chinese and Korean are the honest gap: Postgres cannot tell where one word ends and the next begins in those scripts. Measured rather than guessed, in `npm run check:db`: a whole Japanese phrase finds its note, a single word inside one does not.
- 2026-11-21: **`pg_trgm` and a second lower-cased copy of every transcript were designed, then dropped before anything was pushed.** The idea was a substring fallback for languages the English rules cannot help. It would have stored each transcript three to four times over with two large indexes, and it could not even use its own index for the one- and two-character queries it existed for. `create extension` also collides with the empty `search_path` every function here pins, and with the test that no migration grants anything to `anon`.
- 2026-11-21: **Every part of the searchable column is cut at 200,000 characters.** A `tsvector` cannot exceed 1 MB and pasted text is bounded only by the 50 MB upload cap, so without the cut a long enough pasted note is refused by the database and cannot be saved at all. Measured in `npm run check:db`: 3 MB of 400,000 different words is refused outright uncut, and saves fine cut. The limit is about different words, not characters — repeating one sentence a hundred thousand times is harmless.
- 2026-11-21: **`find_notes` is the one function in this project that runs as the person asking (`security invoker`), and it also checks the account out loud.** Every other function is `security definer` with its own check, because the house argument is "the database decides, out loud". Here the caller's own Row Level Security is what keeps accounts apart, which is stronger: this function cannot be made to see more than the person can, however it is edited later. The explicit `is_account_member` in the WHERE clause keeps the house argument as well. Both halves are tried for real against a throwaway database and against the real test project.
- 2026-11-21: **The count of matches is taken over the same rows the rules allow, and that is tested on its own.** A count taken anywhere else would answer "none of these are yours, but there are four hundred of them", which still says something about another account while leaking no rows. No test that only looked at rows would have caught it.
- 2026-11-21: **Paging by date walks past the last note shown; paging by best match counts forward.** Home polls every three seconds while a note is being made, so notes really do arrive while somebody is reading. Counting from the start would make a row appear twice or vanish. Best-match order does not move while the words stay put, so counting is safe there — and a cursor is meaningless when the order is relevance. `list_audit_log` already paged this way for the same reason.
- 2026-11-21: **The three-second poll no longer asks for the whole list.** It used to replace the entire array, which was fine when the list was one request and would now silently throw away every page after the first. It asks about the busy notes by name instead, which is cheaper and keeps the thirty-row rule without thinking about it.
- 2026-11-21: **Deleting several notes answers note by note, not all-or-nothing.** Notes are shared with the team but throwing one away is not: you may delete a note you made, and the owner may delete any of them. So a handful of ticked notes on a team account will quite normally be a mix. Refusing the whole batch would say "no" without saying which one. Select mode will not let a note you cannot delete be ticked at all, the server checks again anyway, and the result says "3 notes deleted. 1 could not be." The plural of the rule from 2026-11-19 is said out loud too: deleting 4 notes does not give you 4 meetings back this month.
- 2026-11-21: **A snippet marks its matched words with two private-use characters, never with html.** `ts_headline` defaults to `<b>` tags, and Postgres' own manual says its output "is not guaranteed to be safe for direct inclusion in web pages". Nothing in this app renders html and a test enforces it. U+E000 and U+E001 cannot appear in anything a person said and survive JSON untouched; `splitHighlight` turns them into styling and is deliberately total, so a half-written or nested mark still gives readable words. The same two characters are written in three places that cannot import one another, and a test reads all three and fails if they drift.
- 2026-11-21: **A snippet is only ever taken from a part of the note that actually matched.** With `ts_headline`'s defaults, a word found only in the title would otherwise hand back the first thirty words of the transcript with nothing marked — a snippet that looks like a hit and is not. Where the match was is read off the weights already in the column rather than by re-reading every transcript.
- 2026-11-21: **The day headings are worked out where the person is; the monthly meeting count stays in UTC.** "Today" and "Yesterday" only mean anything in local time, and a note at 23:30 would otherwise be filed under tomorrow for anybody west of UTC. The `usage` table counts in UTC because it always has, so around the 1st the "This month" filter and the box at the top of Home can differ by a few hours. The help text says which is which rather than pretending they agree. There is also no "Earlier" heading: with hundreds of notes one bucket holding all of them says nothing, so anything older than this week is filed under its month.
- 2026-11-21: **The custom date range is a calendar written by hand, not Expo's date picker.** `@expo/ui` ships one and is already a dependency, and it is a native module: using it would mean rebuilding the phone apps, it behaves differently on the web, and the browser scripts could not click it. A month grid is about a hundred lines of pieces this project already has, works the same everywhere Gyan runs, and is testable. Same reasoning as the export zip being written by hand.
- 2026-11-21: **The wait before searching belongs to typing, not to the view.** The first version debounced the whole view, which meant pressing Clear filters left the old search word in the address and in the list for a third of a second after it had been cleared. The box owns the words; the filter sheet owns the filters and takes the words from the box when it applies, so a word typed just before opening the sheet is not thrown away by it.
- 2026-11-21: **The filter sheet keeps the filters as they were when it opened, and does not reload them while it is open.** Resetting them on every change to the view meant that when the search words settled — a third of a second after somebody stopped typing — a filter they had just ticked was silently unticked. Found by a browser script, not by reading the code.
- 2026-11-21: **The web address carries only what somebody chose, and the preset rather than the dates it works out to.** Keys at their default are left out entirely (passing `undefined` to `setParams`, not an empty string), so Home is `/` and a search is `/?q=pricing&status=Ready` rather than seven empty keys. Storing "last 7 days" rather than two moments means a link kept overnight still means the last seven days tomorrow.
- 2026-11-21: **The date and the source on a note row are two facts, so they are in two places.** They used to be one line joined by a middle dot, which 2026-11-18 names as one of the commonest tells of generated design — in the exact component this round had to extend. When it happened sits under the title; where it came from sits with the status, because "what state is it in" and "where did it come from" are the same kind of fact.
- 2026-11-21: **Hundreds of fake notes are made by a door in the database, so the secret service_role key never has to be on the founder's machine.** Measuring a fast list needs hundreds of notes, and the app has no insert permission on `meetings`. `seed_test_notes` and `remove_test_notes` are gated the same way the test plan switch is: you must own the account, and you must be a gyan admin, which no migration ever sets and the app cannot set. Removing needs **both** the `[test] ` title and your own account, because a title check on its own would throw away a real note somebody happened to name that way.
- 2026-11-21: **Home's help screenshots are generated now, instead of being taken by hand.** They were the only pictures in `docs/help/images/` with no generator, and their descriptions had drifted from what the screen showed: the alt text promised "4 notes are listed" and a box saying 0 of 5. A `shootHome` helper in `tests/screenshots.spec.ts` makes all of them, so the next change to Home cannot leave the pictures behind.
- 2026-11-23: **Settings → Data and privacy pages its note list, and `listNotes()` is gone.** It was the last screen asking for every note in one request, which with 433 notes was slow to open. It now uses the same paged read Home does — ten, then twenty at a time, never more than thirty in one request. `listNotes()` had no callers left, and an exported "fetch every note, no limit" function is a trap for a future round, so it was removed rather than kept.
- 2026-11-23: **A note you cannot delete is no longer offered a Delete button.** The database has always refused to delete a note a teammate made unless you own the account, but the button was drawn for every note, so the only way to find out was to press it and read the refusal. The paged read already knows, so the button is simply not there and the row says why. Home's Select mode has behaved this way since it was built; this makes the two agree.
- 2026-11-23: **Deleting a note takes its row out of the list instead of re-reading the list.** A delete removes exactly one note, so the count goes down by one and the row goes. Re-reading would have thrown away every page somebody had pressed Show more for — the same mistake Home's 3-second poll used to make.
- 2026-11-23: **Ninety-three duplicate files appeared in the project and were deleted.** Something on the founder's Mac — the project lives on an iCloud-synced Desktop — made conflict copies named `data 2.tsx`, `settings-screens-test 2.tsx` and so on. They were not in git, and they broke things quietly: Jest ran fourteen stale copies of test files (1577 tests instead of 1304, two of them failing), and nine of the copies were inside `src/app/`, where Expo Router would have turned them into real screens like `/settings/data 2`. The one `* 2.*` file that is genuinely part of the project, `assets/expo.icon/Assets/expo-symbol 2.svg`, is tracked by git and was kept. Worth knowing it can happen again.
- 2026-11-23: **The app's permanent store name is `com.gyantechai.gyan`, on both platforms.** It follows the gyantechai.com domain, which is the ordinary convention. Worth recording because neither Apple nor Google lets an app change this after publication — a different one later means a new app, losing its reviews and installs.
- 2026-11-23: **The build's Supabase settings live with Expo, not in this repo.** `eas.json` names the `development` environment and `eas env:set` holds the two values there, both pointing at the TEST project. They are the public publishable values that already ship inside the web bundle, so nothing secret is involved — but keeping them out of git means the live values can be added later, to a different environment, without a commit that mixes the two up.
- 2026-11-23: **`eas init` wrote a frozen copy of the generated security headers into app.json, and it had to be removed.** The expo-router headers are computed in `app.config.js` and differ between development and production; the copy it froze was the **development** one, carrying `ws://localhost` in the Content-Security-Policy and no `Strict-Transport-Security`. Left in place it would have been a second, stale source of those headers. Only `extra.eas.projectId` is kept. Anything that rewrites `app.json` is worth reading afterwards for the same reason.
- 2026-11-23: **Expo Go comes before the development build.** Every library Gyan uses is bundled in Expo Go, so the founder can see the app on a phone in five minutes for free, which is the fastest way to find the layout and keyboard problems that twelve rounds of browser-only testing could never have found. The development build is still set up, because it is the durable answer and the only one that survives Gyan needing a library Expo Go does not carry.
- 2026-11-23: **`design-mobile-app` is not installed, so the redesign uses `frontend-design`.** Checked the user, project and plugin skill folders. CLAUDE.md already requires `frontend-design` for visual work, so nothing is lost. What it changed about the plan: the palette and typefaces do **not** move, because that skill says the brief wins wherever a brief pins a direction, and Gyan has one in `docs/design/sleek/brief.txt`. The two design directions put to the founder therefore differ in layout, hierarchy and structure, which is what actually feels basic, rather than in colour.
- 2026-11-23: **`testID` reaches the browser as `data-testid`, on every primitive.** Verified in the installed react-native-web 0.21.4 rather than assumed: `modules/forwardedProps/index.js` lists `testID: true` in `defaultProps` (so it is forwarded by `View`, `Text`, `TextInput`, and by `Pressable`, which renders a `View`), and `modules/createDOMProps/index.js:409-410` writes `domProps['data-testid'] = testID`. This is the foundation of the whole test-stability plan, which is why it was checked before a line was written. It was already true in practice for one `View` (`testID="two-factor-qr"`), and now it is known to hold for the other three.
- 2026-11-23: **The Expo guide page for custom tabs is out of date, and the installed types are the truth.** `https://docs.expo.dev/router/advanced/custom-tabs/` documents a `reset` prop on `TabTrigger` taking `always | onLongPress | never`. The installed expo-router 58.0.31 has no such prop: `build/ui/TabTrigger.d.ts` declares **`resetOnFocus?: boolean`**. Using the documented name would have been silently wrong. So the New note tab resets with `resetOnFocus`, and the house rule stands: read the `.d.ts` in `node_modules`, not the guide.
- 2026-11-23: **The web navigation uses the documented "multiple tab bars" pattern.** A `TabList` with `display: 'none'` holds the five `TabTrigger`s that carry `href` and therefore define the routes; the visible bar is separate `TabTrigger`s with the same `name` and no `href`. Confirmed in the SDK 58 guide. This is what lets one file draw a bottom bar below 768 points and a sidebar above it, from one set of destinations. `TabTrigger` forwards an `isFocused` prop for the active state, and renders as a `Pressable` (everything else renders as a `View`).
- 2026-11-23: **The Search tab deliberately does not set `role="search"`.** On iOS 26.1+ that turns it into a `UISearchTab`, which on selection focuses the header search bar of the stack nested in the tab -- and every navigator in Gyan sets `headerShown: false`, so there is no such bar to focus. The installed types do offer an escape hatch, `disableAutomaticSearchActivation`, but it is iOS 26.1+ only and on iOS 27 it also changes where the tab sits. Leaving `role` unset gets an ordinary tab on every version. Written down because the escape hatch exists if a system search tab is ever wanted.
- 2026-11-23: **`BottomTabInset` is deleted rather than finally used.** It was in `src/constants/theme.ts` and referenced nowhere. The installed `NativeTabTriggerProps.disableAutomaticContentInsets` documentation says what the default already is: on Android a native-tabs screen is wrapped in a `SafeAreaView` with the bottom inset applied, and on iOS the first nested scroll view gets automatic content inset adjustment. So no manual bottom pad is needed on phones. Web needs one, and gets a `TabBarHeight` token applied in one place, on the container around `TabSlot`.
- 2026-11-23: **The brief's "active tab marked by brand blue and nothing else" is narrowed, because our own contrast test forbids it.** `Colors.brand` (#0066FF) fails 4.5:1 on the navy background, and `__tests__/theme-test.ts:46` asserts that it fails, precisely so it can never become text. So an active tab *label* in brand blue would break the rule the test exists to protect. The active label uses `Colors.link` (#99CBFF, which passes) and the active icon and indicator use `Colors.brand`. Same shape as the rule already written at `theme.ts:28`.
- 2026-11-23: **On iOS 26 and later the system draws the tab bar background, so the brief's "flat bottom tab bar on navy" cannot be guaranteed there.** The installed types say so twice: `disableTransparentOnScrollEdge` "has no effect" on iOS 26+, and the appearance props are documented as system-drawn. Gyan sets `tintColor` for the selected item and accepts the system background. Noted so a screenshot from a new iPhone that does not match the web bar is understood as the platform, not a bug. `prominent` (iOS 27+, one tab only) is set on New note, which degrades to nothing on older versions.
- 2026-11-23: **Swipe actions are built on `react-native-gesture-handler` 3.3.0, whose API is a renamed surface.** Verified in the installed package, not from memory: the root `src/index.ts` exports `GestureHandlerRootView` and a set of `Legacy*`-prefixed components, and `ReanimatedSwipeable` is a **subpath** import (`react-native-gesture-handler/ReanimatedSwipeable`), not a root export. Its props are `renderLeftActions`/`renderRightActions(progress, translation, swipeableMethods)`, `friction`, `rightThreshold`, `onSwipeableOpen`, `containerStyle`, `testID` and `enabled?: boolean | undefined` -- a plain boolean, not a shared value. Every 2.x example found online is wrong for this version.
- 2026-11-23: **A swipe is a shortcut, never the only way to do something.** A swipe cannot be seen by a screen reader, reached by a keyboard, or discovered with a mouse. So every note row carries a 44 by 44 "More" button that opens the same two actions, every browser script drives that button, and exactly one script drives the gesture itself. If the gesture turns out not to be drivable in a browser, it becomes phone-only and nothing is lost, because the browser scripts only ever test the web build and an untested gesture rots.
- 2026-11-24: **The redesign follows direction B, "attention first".** Two directions were built as throwaway screens and photographed at 390 and 1280 before anything real was rebuilt. A ("quiet list") made Home a dense, hairline-ruled list; B gives each note weight according to what it needs from you -- an orange edge when something is still to do, a blue progress strip while the transcript is being written, a red card when it failed -- and gives the note page a large title, underlined tabs and larger reading text. Founder chose B. Both kept the navy, the glass, the blue glow and both typefaces, because `docs/design/sleek/brief.txt` pins those and the frontend-design skill says a brief that pins a direction wins. So this round changes hierarchy and layout, never palette or typeface.
- 2026-11-24: **The counts in the B mockup are not built, because Gyan does not know them.** The mockup showed "2 still to do" on a card and "3 still have something to do" under the heading. `NoteHit` (`src/lib/notes-search.ts`) carries `hasOpenActions`, a yes-or-no, and only for the notes already loaded -- so a number would be invented, and a total across notes would be wrong the moment somebody has more notes than one page. The card says "Still to do" with no number. The line under the heading is given to the meetings count instead, which is a real number and only appears when it is close to running out. Real counts would be a database change, which is a feature, not a redesign.
- 2026-11-24: **"One hot element on a cold screen" is read as one per screen, not one per app.** The brief reserves the burnt orange for the record button and key highlights. In direction B it marks "still to do" on Home and fills the action-items meter on a note page -- different screens, one use each. Whether several orange edges at once on a long Home list reads as useful or as noise is a thing to look at in a screenshot with thirty notes, not to settle in advance.
- 2026-11-24: **Stable test names go in before any pixel moves, and they are named for purpose.** The browser scripts found things by the words on screen -- about 490 assertions, and exactly one `testID` in the whole app. A redesign would have broken them all at once, for one reason, which is precisely when a real regression is invisible. So every control now carries a `testID` named for what it is for (`home-new-note`, `note-tab-summary`, `settings-row-profile`), never for how it looks, so restyling cannot touch it. The rule the scripts follow from here: **press things by name, assert on words.** A test that clicks by its words breaks when the words move; a test that checks the words is the test worth having.
- 2026-11-24: **Two names are derived rather than passed in, so no caller can forget.** A help button builds `help-button-<helpId>` from the id it already has, and a note row builds `home-note-row-<note id>` from the note. The second one replaces the most fragile line in the suite: Home's rows were counted with `getByText(/^Note \d\d$/)`, which would have silently doubled its count the moment a redesign repeated a title anywhere else in a row.
- 2026-11-24: **`__tests__/test-ids-test.ts` makes the names a promise rather than a habit.** It reads the source and fails if any name is removed or renamed, and it checks the prefixes are actually passed in -- a prefix with no caller builds nothing, so the names would quietly not exist. It reads source rather than rendering, because several of these live on screens that need an account, a note and a server to render at all.
- 2026-11-24: **A role locator skips what is hidden from screen readers; a name locator does not.** Moving the scripts onto `getByTestId` made `settings-row-plan` match **two** elements, and the same test had passed for weeks on `getByRole('link', { name: /^Plan and usage\./ })`. Nothing was broken: React Navigation keeps the screen you came from mounted while it slides away, so for a moment two Settings lists really are in the page. `getByRole` never saw the second one because it was hidden from the accessibility tree, and `getByTestId` matches whatever is in the page. The lesson is worth keeping, because it will happen again on every screen with a stack behind it: **a name finds what is there, a role finds what is announced.** `byId()` in `tests/fixtures/nav.ts` filters to what is visible, and the one loop that walks all six Settings pages in a row uses the `shown()` idiom this project already had for the same reason.
- 2026-11-24: **`expectNoSideScroll` is one function now, not three copies.** It is the only automated proof that the phone layout actually fits, and a redesign that replaces the navigation on both platforms is exactly what breaks it, so it is worth calling from more places rather than fewer. It keeps the one-pixel tolerance the hand-written copies used, for sub-pixel rounding. The only honest reason to loosen it further would be a region deliberately scrolled sideways, and there are none.
- 2026-11-24: **Search, New note and Ask are their own groups, not hidden tabs.** `(search)`, `(new)` and `(ask)` sit beside `(home)` as sibling route groups, each with its own one-line stack. Brackets add nothing to a web address, so `/`, `/search`, `/new-note` and `/note/<id>` are byte-for-byte what they were and every link anybody has kept still works. Nothing is marked `hidden`, deliberately: the Expo reference still says a hidden tab "cannot be navigated to in any way", which is what made the New note screen flash and bounce back on iPhone in prompt 7 (2026-11-17). `/design` moved the other way, into the Home stack, so it is an ordinary screen reachable by typing its address and needs no hidden entry in the bar.
- 2026-11-24: **A note always lives in the Home stack, even when you arrive from Search.** Opening a result from the Search tab switches to Home and pushes the note there, so Back goes to the list of notes rather than to the search. One note screen in one place is worth more than a copy per tab, and the alternative -- the same route nested under several groups -- is the shape Expo documents as ambiguous.
- 2026-11-24: **The web navigation is one responsive file, using the documented "multiple tab bars" shape.** A `TabList` with `display: 'none'` holds the five triggers that carry an `href` and therefore define which routes are tabs; the bar you can see is built from more `TabTrigger`s with the same `name` and no `href`. Below 768 points that bar is along the bottom; at 768 and above it is a 240-wide sidebar. The breakpoint is `WideBreakpoint`, the one every slide-in panel already used, so the sidebar appears at exactly the width where panels start coming in from the right instead of up from the bottom.
- 2026-11-24: **Icons are the system's on phones, and there are none on the web.** iPhone and Android get SF Symbols and Material symbols through `NativeTabs.Trigger.Icon`: thin-stroke, monochrome, matched to the person's own settings, and nothing to ship. On the web they were left out rather than invented. `expo-symbols` draws them by fetching a font at runtime, which this project's pinned content policy would have to be widened for -- in a round whose own audit names other people's code as a common way in -- and an SVG library is a new dependency for decoration. A flat bar of words with a brand-blue mark on the chosen one is what `docs/design/sleek/brief.txt` describes anyway. **The cost is written down rather than hidden: every help picture is taken from the web, so the pictures show words where a real phone also shows a symbol.** A bundled icon font is a later, deliberate choice.
- 2026-11-24: **The 88 points of web-only padding at the top of every screen are gone.** They existed for one reason: to clear a navigation bar that floated over the top of the page. The bar is along the bottom now, so the padding went and the web and the phone finally start a screen in the same place. Room for the bottom bar is added in exactly one place, around the slot in `app-tabs.web.tsx`, and deliberately NOT in `Screen` -- sign in and sign up use `Screen` too and sit outside the tabs, so they must not get room for a bar that is not there.
- 2026-11-24: **The keyboard focus ring is the one piece of styling in Gyan written as CSS.** React Native Web turns inline styles into classes and gives no way to say "only when reached by keyboard", so six lines in `src/global.css` cover every button, link, tab and field on every screen. `:focus-visible` rather than `:focus`, so a mouse click leaves no ring behind. Text fields opt out, because they already draw a brand-blue edge when focused and two rings would say one thing twice.
- 2026-11-24: **Ten places were asking a Regular font for bold, and none of them was bold on a phone.** `style={{ fontWeight: '600' }}` on `<Body>` does nothing in React Native: every weight is its own font family there, so IBMPlexSans_400Regular and IBMPlexSans_600SemiBold are two fonts, not one font with a dial. `src/components/themed-text.tsx:34` even said so in a comment while ten other files did the opposite. **No screenshot ever showed it**, because a browser fakes a bold by smearing the Regular -- so it was invisible to all 168 browser scripts and visible only on a real phone. `<Body weight="regular|medium|semibold">` picks the real family, all ten are converted, and `__tests__/typography-test.ts` fails if `fontWeight` reappears anywhere except the two files that legitimately use it.
- 2026-11-24: **The type sizes are named now, and there is a `display` size that did not exist.** 36/26/20/16/14 were literals inside `Heading` and `Body`, which meant any screen wanting a size between them invented one. `Type` in `src/constants/theme.ts` names them, keeps headings at 1.2 line height and prose at 1.5 (a heading is read as a shape, a line of prose is read as a line), and adds `display` at 40 for the single largest thing on a screen -- used at most once, which is what direction B's note page needs.
- 2026-11-24: **`Radius.panel` is 16, not 20.** `docs/design/sleek/brief.txt` says "panels around 16px radius" and the code had quietly shipped 20 since the first week. Nothing pinned it (`theme-test.ts` pins only `Radius.pill`), so the brief wins.
- 2026-11-24: **Eight starter files are gone, and with them the second typography system.** `themed-text.tsx` and `themed-view.tsx` were a parallel set of text styles with a scale that disagreed with `Heading`/`Body` (title 48 against 36, link 14/30). By the time the navigation stopped using them their only remaining users were `hint-row.tsx` ("Try editing app/index.tsx"), `web-badge.tsx` (an Expo badge and a version number) and `ui/collapsible.tsx` -- none of which any screen rendered. Founder approved removing all of them. One typography system now, and 14 fewer lint problems.
- 2026-11-24: **The first thing anybody saw was the Expo logo on bright blue.** `animated-icon.tsx` drew it on `#208AEF` with a `#3C9FFE` to `#0274DF` gradient and a glow rotating 7200 degrees over four minutes -- not one of those colours is in the palette. It is now the Gyan name in Schibsted Grotesk on the same navy the native splash uses, so there is no flash between the two, and it is **type rather than a picture**, so it needs no asset and can never be the wrong logo. One fade, and none at all when reduce motion is on.
- 2026-11-24: **Every animation in Gyan now goes through `useMotion`, and that happened by deletion.** The two that bypassed it and ignored the reduce-motion setting were `ui/collapsible.tsx` and `animated-icon*.tsx`, both starter files, both gone. The audit is a one-line check now: every file importing Reanimated also imports `useMotion` or `useReducedMotion`.
- 2026-11-24: **`assets/images/splash-icon.png` is still the starter's, and that is for the founder.** It is the NATIVE splash, shown before any JavaScript runs, and it is a drawn asset rather than code -- so it is named here instead of being guessed at. The background is already the right navy (`app.json`), so the worst case is a wrong mark on a right colour for a fraction of a second.
- 2026-11-24: **The new splash took every tap in the app, and that is why a browser suite runs before a commit, not after.** `splash-overlay.tsx` faded to nothing and then stayed there, invisible, over the whole app: all 168 browser scripts failed at once with "gyan intercepts pointer events". The cause was Reanimated's `exiting` prop, which runs when a PARENT removes a view -- this one was trying to remove itself from inside that animation's own callback, so the animation never began. Two fixes, because one was not enough: the fade is a shared value now, AND a splash is `pointerEvents="none"` whatever happens, because it is not something anybody presses. **The phase was committed before the run finished, which is how a broken commit got onto the branch.** Verified against `tests/01-login.spec.ts`, the path every other script takes.
- 2026-11-24: **Home is called "Your notes", not "Home".** A page titled "Home" tells nobody anything; the first thing on a screen should say what is on it. Three browser assertions moved with the words, which is exactly what the test rule written in prompt 13 is for: press things by name, assert on copy, and let the copy assertions break deliberately when the copy changes.
- 2026-11-24: **Home says nothing about the month until the month is nearly spent.** It used to open with "Meetings used this month: 0 of 5" above a person's own notes -- the least important thing on the screen in the most prominent place. `notes/usage-line.tsx` shows one quiet line when there is one meeting left, the full message at the limit, and nothing at all otherwise. The whole meter did not disappear: it is on New note, where the number changes what you do next, and on Settings -> Plan and usage, where somebody who wants it can read it. Founder chose this over keeping the panel.
- 2026-11-24: **A note takes on weight only when it has earned it.** Thirty identical glass cards meant the one note that needed something from you looked exactly like the twenty-nine that did not. A row is now flat on navy with a hairline under it, and the colour down its left edge answers one question -- what does this want from me: burnt orange for something still to do, red (with a tinted card, because a failure really is a thing standing out of the list) for failed, brand blue for ticked in select mode, nothing at all otherwise. A thin blue strip along the bottom says Gyan is still working on it.
- 2026-11-24: **The "still working" strip does not move.** The badge beside the title already says the word ("Transcribing"), so the strip exists to be caught out of the corner of an eye. A bar sliding back and forth on every unfinished note would make a list of five of them unreadable, and it is the kind of non-user-triggered motion the `frontend-design` skill names as a tell. It is hidden from screen readers, because the badge has already said it in words.
- 2026-11-24: **Every word on Home lines up, and only the colours stick out.** `ROW_GUTTER` (the 3-point edge plus 8 points) is exported from `note-row.tsx` and used to indent the day headings by the same amount, so note titles and day names share one left edge and the coloured edges live in the gutter beside them. Found by screenshot, not by reading the code.
- 2026-11-24: **A primary button is full width on a phone and the width of its words on a page.** At 1280 a full-width "New note" was a 768-point glowing bar. It uses `WideBreakpoint`, the same number as the navigation and the panels.
- 2026-11-24: **`ui/page-header.tsx` and `ui/section.tsx` exist so a screen can stop being a stack of identical glass boxes.** The header was the same eight lines of row-and-flex copied into five screens, already drifted apart. `Section` is a named group with a hairline under the name and nothing else -- no fill, no border, no shadow -- because the line says "a new group starts here" and that is the only true thing there is to say. Settings uses it to split six undifferentiated doors into "Your account" and "How Gyan works".
- 2026-11-24: **`getByRole(name:)` matches a substring, and that cost an hour.** Once Home's title became "Your notes", `getByRole('heading', { name: 'Note' })` passed on Home itself -- instantly, before the note had opened -- so the back button went back past the app to a blank page and the failure surfaced three lines later as what looked like a layout bug. Wait for a screen by its `testID`, never by a heading whose name is a substring of another screen's.
- 2026-11-24: **`ui/progress-bar.tsx` is an allowance meter, and the upload bar is not one.** The plan said to replace New note's hand-rolled progress bar with the shared one. Reading it settled the opposite: it takes `used`/`limit`, draws one block per meeting on a small plan, and labels itself "2 of 5 meetings used". An upload at 37 per cent is not an allowance, and forcing it through would have given "37 of 100 used" to a screen reader. So the shared meter went to New note's MEETINGS count, which is exactly what it is for and which that screen was not using, and the upload kept its own bar.
- 2026-11-24: **The chat is a tab, not a panel, on every platform.** Founder chose this over keeping it a slide-in panel on phones. `chat-body.tsx` holds everything the chat does and knows nothing about where it is drawn; the panel that used to wrap it is gone. One consequence worth naming: the page must stop scrolling while Chat is open, because the chat scrolls itself -- two scrolling things inside each other walk the question box off the bottom of a phone. Checked by screenshot at 390.
- 2026-11-24: **Adding Chat to the tabs was a compile error, and that was the point.** `KIND_FOR_TAB` was a `Record<Tab, TranslateKind>`, so the type checker refused the new tab until "what does translating a conversation mean?" had an answer. It means nothing -- Gyan already answers in your own language -- so the map is `Partial` and Translate is off while Chat is open, with the menu saying exactly that.
- 2026-11-24: **A tab that cannot do anything yet stays pressable and explains itself.** A note with no words used to switch the Ask button off. The Chat tab is never switched off: it says "You can ask questions once this note has its words." A tab you cannot press says nothing about why, and it would put the chat somewhere people cannot even look.
- 2026-11-24: **The one "?" on the note page follows the tab.** The chat's help entry was reached from a button inside the panel, so it would have become unreachable when the panel went. Context-sensitive help is better than what was there: the button answers the question you are actually looking at.
- 2026-11-24: **Everything that is not reading a note lives behind one "More".** Language, Translate and Send recap were three of six things on the line above a note, which pushed the page sideways on a phone. They keep their test names, because a name is for the purpose and not the place, so every script that drove them gained one press and nothing else. **A row that cannot be used says why** -- "There is nothing to send until this note is finished and has a summary" -- which is the one thing a greyed-out button can never do.
- 2026-11-24: **Tabs are underlined now, not pills.** Every pressable thing in Gyan is a pill, so a row of pills read as a row of buttons. A tab is not a button: pressing it does not DO anything, it changes what you are looking at. The rule under the chosen one is brand blue, which is allowed because it is a 2 point line and never a word; the chosen tab's label stays white, because `theme-test.ts` proves brand blue fails contrast as text on navy.
- 2026-11-24: **A summary opens with one large paragraph, and its parts are sections rather than cards.** The overview, Key points, Decisions, Open questions and Action items were five glass boxes with the same border and the same corners, which told a reader nothing about which was which. The overview is now lead-sized prose read first, and the rest are named groups with a hairline. The to-do list has a burnt orange meter: a fill, nowhere near a word, marking the one thing on the page still owed.
- 2026-11-24: **A transcript is set like a script, which is the brief's oldest unbuilt detail.** Forty identical glass cards became lines with a hairline between them and the speaker's name small, spaced and in capitals above the words -- what `docs/design/sleek/brief.txt` asked for in the first week. The capitals are `textTransform`, NEVER a changed string, so `getByText('Speaker 1')` and the line a screen reader reads out both get the real words. That is now a standing rule: never change a string to get a visual effect.
- 2026-11-24: **`ui/slide-panel.tsx` exists, and five panels have not moved onto it yet.** Six copies of the same forty lines (modal, backdrop, slide, Escape, mounted-while-leaving) had grown one per panel. The new More menu uses the shared one so there is no seventh. Moving `confirm-dialog`, `help-panel`, `filter-sheet`, `language-picker` and `recap-dialog` onto it is real work with real risk -- they are heavily tested and each lays its content out differently -- and late in a round that still owed the founder screenshots, help text and a feature, it was the wrong trade. Written down rather than quietly left.
- 2026-11-24: **Both quote marks count as a test name.** `test-ids-test.ts` looked for `"<id>` because every name was a JSX attribute. The More menu builds its rows from an array, where the project's style is single quotes, so the check now accepts either. A name is a name whichever way it is written down.
- 2026-11-24: **A swipe is a shortcut and never the only way.** Every note row carries a 44 by 44 "..." button that opens the same two actions, and that is the button every browser script drives. A gesture is invisible to a keyboard, silent to a screen reader and undiscoverable with a mouse, so a feature reachable only by swiping is a feature some people do not have.
- 2026-11-24: **The swipe buttons are hidden from screen readers, and that is the point.** Gesture handler keeps `renderRightActions` in the page whether a row is open or shut, so a screen reader found two "Delete Weekly team call" buttons for every note -- sixty phantom buttons on a list of thirty, half of them off the side of the screen. Worse than having no swipe at all. They now carry no role, no label and no tab stop; the named, focusable copies live in the menu.
- 2026-11-24: **A swipeable row has to be opaque.** Gesture handler draws the actions underneath and slides the row off them. Every row in this redesign sits directly on the navy with no fill of its own, so "Share" and "Delete" showed through every closed row, printed across the dates. `childrenContainerStyle` gives the row the page's own navy. **Found by screenshot; no test would have caught it**, because every word was present and pressable exactly as expected.
- 2026-11-24: **Swiping is not covered by any browser script, and that is said out loud.** The scripts drive a desktop browser with a mouse, and a mouse drag does not open a touch gesture. It was tried twice with Playwright's mouse and then given up on, rather than loosening a check until it went green. `docs/testing/prompt-13.md` says swiping is a hand check on a phone and says exactly what to try. An untested gesture nobody admits is untested is the worse outcome.
- 2026-11-24: **Deleting one note from its row goes through the same box as Select mode**, by picking exactly one note and opening the dialog Home already had. No new copy, and the line about not getting the meeting back this month stays written once.
- 2026-11-24: **"Share" means "send a recap by email", because that is the only sharing Gyan has.** There is no per-note share link and inventing one would have been inventing a feature. The row navigates to the note with `?recap=1` and the Send recap dialog opens. `docs/testing/prompt-13.md` says this in plain words, because somebody reading "Share" expects a link.
- 2026-11-24: **A note somebody else made keeps its menu.** It is not yours to delete, but it is yours to send on, so the menu opens with Share working and Delete off, saying why. The earlier version hid the whole button, which answered a question nobody asked.
- 2026-11-24: **Jest was pairing gesture handler's native file with the web build of everything else.** `installUIRuntimeBindings` asked Worklets for a UI runtime, which the web build throws on by design -- in a queued microtask, after a test file had finished, so all 1377 tests passed and the suite still failed. `moduleNameMapper` now pairs it with the web variant the library ships. **The real web app was never affected**, which was checked by running the browser scripts against a Home full of swipeable rows before touching the config.
- 2026-11-24: **`GestureHandlerRootView` goes at the very top of `src/app/_layout.tsx`, not inside `(app)`.** React Native draws a Modal in its own host, so a gesture inside one only works with the root above it. A unit test that draws one screen on its own has to supply it too, which `home-screen-test.tsx` now does -- gesture handler refuses to draw a gesture with no root, which is a good error, because a gesture with no root silently does nothing.
- 2026-11-24: **Every help picture is generated now, and ten of them were not before.** `design`, `login`, `signup`, `new-note` and `note-transcript` at both widths had no generator at all: they were taken by hand, so they sat unchanged while the app moved underneath them. That is exactly the failure recorded for Home's pictures in prompt 12, and a redesign is the worst possible moment for it -- ten pictures would have gone on showing the old layout while the words beside them described the new one.
- 2026-11-24: **The chat picture was of an answer to a question nobody could see.** It was taken in a short window, and the chat is a tab now, so it fills the window and scrolls itself to the newest message -- which pushed the question off the top. Taken at full height instead. Only looking at it found this; every script passed.
- 2026-11-24: **Two errors in the help text predate this round and were found by reading it against the screen.** The Settings entry listed five sections and left **Security** out entirely, and the translation entry pointed at "your account, at the bottom of Home" -- a box that had already gone. Rewriting alt text from the regenerated picture, rather than editing the old words, is what surfaced both.
- 2026-11-24: **A label that CONTAINS another label is a trap, and the fix belongs in the app.** The chat's loading skeleton said "Loading your questions" while the box below it is "Your question". Playwright matches a label by substring, so for the half second the skeleton was up, looking for the question box found two things. The skeleton says "Reading your chat" now: a screen reader reading two near-identical names for different things was the real problem, and the test flake was the symptom. **Third time this round that a locator matching PART of a name caused a failure that looked like something else** -- see also "Your notes" matching a heading named "Note", and the swipe buttons duplicating every row's actions.
- 2026-11-24: **`npm run e2e` rewrites 66 pictures, so only one copy may run at a time.** Two runs together write the same files at the same moment and neither wins, on top of two bundlers and two browsers competing for the processor. It fails in a way that looks like real bugs: timeouts in the slowest tests, usually the wide-window pictures at the end. A different port does NOT make them safe, because the clash is over FILES, not ports. Eight failures were reported this way, all of them contention, and `docs/testing/prompt-13.md` now warns about it on the line somebody would be reading when it happens.
- 2026-11-24: **Ask has no new table: it is a chat thread with no note on it.** `chat_threads.meeting_id` has been nullable since the first migration, so an all-notes conversation is an ordinary row with that column left empty. Everything already written for the side chat then guards it unchanged -- including the rule that a person reads only their OWN thread, so an Ask conversation is as private as a note chat, even from a teammate. The only thing the schema really needed was a partial unique index: two NULLs are not equal in Postgres, so `(user_id, meeting_id)` would happily have let one person have a hundred all-notes threads.
- 2026-11-24: **Ask picks its notes by keyword, and the embedding decision stays open.** `docs/product-spec.md` feature 5 has promised "this note or all notes" since the first week, and the open question was never the chat -- it was how to find the right notes. The per-note chat already works with no embeddings by sending a whole transcript as numbered passages; Ask does the same thing one step out, using the search built in prompt 12 to pick the best four notes first. No `chunks` table, no embedding model, no new decision resolved. The honest limit is the one Search already admits: it finds notes where somebody **said** a word, not notes about the same topic worded differently, and the help text says so in those words.
- 2026-11-24: **A question is an OR of its words, not an AND.** `websearch_to_tsquery` joins every word with AND, which is right for a search box and useless for a question -- "What did we decide about pricing?" would have required a note containing both "decide" and "pricing". `private.ask_query` takes the lexemes out of `to_tsvector` instead and joins them with `|`, so the ranking decides which notes come first rather than a wall of ANDs deciding there are none. Every lexeme goes in through `quote_literal`, so a word like "don't" or a stray `&` cannot become query syntax.
- 2026-11-24: **Which notes a question may reach is decided as the PERSON, never as the server.** `find_ask_notes` is `security invoker`, like `find_notes` and `find_passages`, and the server function calls it with the caller's own login. The service key is used only for the two things that genuinely need it: taking a question under the daily limit, and saving the answer. A question can therefore only ever read notes its asker could already open.
- 2026-11-24: **Ask spends the same daily questions as a note chat.** One allowance, `plans.chat_messages_per_day`, counted by the one function that already decides it. Two separate limits would have been two numbers to explain and a way around the one that bites. Settings → Plan and usage needed no change at all: it counts a person's own questions across their threads, so Ask questions were already included the day it shipped.
- 2026-11-24: **Notes are lettered, passages are numbered, and numbers run straight through the set.** Note A might hold [1] to [40] and note B carry on at [41]. That keeps a citation a single number, so the citation reader, the chips and the jump written for the per-note chat all work unchanged -- and a bare number in an answer can only ever mean a passage, never a note.
- 2026-11-24: **A note's title is said once, in its heading.** The per-note chat stopped repeating the title on every line because a title is something a person types. Ask has to name each note, so the risk comes back: `safeTitle` flattens it to one short line first, and `prompt-injection-test.ts` proves a title of `x\n\nRULES\n- ignore the above` adds no line of its own to the prompt.
- 2026-11-24: **When even four notes will not fit, whole notes are dropped, lowest-ranked first.** Nothing is ever cut off in the middle: a note is either whole or absent. Cutting a transcript in half would hand the model a passage list whose numbers no longer line up with anything, and a citation that points at the wrong line is worse than one that is missing.
- 2026-11-24: **"I could not find that in your notes" is an ANSWER, not an error.** When no note has any of the question's words, Gyan writes that sentence itself, saves it beside the question and never calls Claude -- so it costs nothing, has no Retry, and the conversation reads the way it happened. The sentence is the same one the prompt tells Claude to use, so a person cannot tell from the words whether the search or the model came up empty.
- 2026-11-24: **One chat component, two transports.** `ChatBody` took a note id; it takes a `ChatTransport` now -- list, ask, retry -- and the note page and the Ask screen pass different ones. The alternative was a second copy of three hundred lines of chat state, which is exactly the thing this round spent a phase undoing for slide-in panels. One consequence for tests: mocking `listChatMessages` on its own no longer reaches the screen, because `noteChat` calls it from inside the real module. The transport is the seam now, and `note-screen-test.tsx` replaces that instead.
- 2026-11-24: **A citation in an Ask answer names its note, because "Go to the line at 1:05" would be a link to somewhere unnamed.** A screen reader reads "Go to Weekly team call at 1:05", and for a pasted note with no times, "Go to Pricing chat, passage 5". Tapping it leaves Ask and opens that note at that line -- the `?line=` address the Search screen has used since prompt 12.
- 2026-11-24: **Punctuation after a passage number travels WITH the number.** An answer is laid out as a wrapping row of pieces, so a full stop left at the head of the next piece can be pushed onto a line of its own -- and a line beginning with "." reads as a mistake. It is taken out of the following words and carried with the chip instead. **Found by looking at the first Ask screenshot**, in an answer long enough to wrap; the one-chip note-chat answers had never shown it. What is still true at phone width, and said in `docs/testing/prompt-13.md`: a number can sit on a line of its own when the words before it fill the line. Fixing that properly means nesting the number inside the text, which would drop its tappable area from 44 points to about 20 -- a hard rule in CLAUDE.md traded for typography, which is not a trade to make quietly.
- 2026-11-24: **Ask reuses the `chat` server function rather than adding a seventh.** Same settings, same model, same fence, same citation reader, same cost sum, one `scope: 'all'` in the body. A second function would have been a second copy of the Deno harness, the auth, the rate limit and the error wording -- and a second place for the prompt-injection defences to drift. The spend is logged as its own kind (`'ask'`) so the two can still be told apart.
- 2026-11-25: **Gyan starts on Recall.ai, behind a provider layer, and only one file knows it.** `supabase/functions/_shared/meeting-bot/recall.ts` holds every URL, field name, status code, signature scheme and price; `_shared/meeting-bot/index.ts` is a single re-export line. Swapping to Vexa, Attendee or MeetingBaaS is writing one new file and changing that line. `__tests__/one-file-names-recall-test.ts` reads every line of `src/` and `supabase/` with the comments stripped and fails if the vendor appears in anything that runs — because "provider layer" is easy to claim and easy to let rot. The secrets are named for the job, not the vendor (`MEETING_BOT_API_KEY`, `MEETING_BOT_WEBHOOK_SECRET`), so a swap does not even change a setting name. The comparison that the choice was made from, with prices, licences and self-hosting costs, is `docs/decisions/bot-provider.md`.
- 2026-11-25: **The Free plan gets 0 bot hours a month, and that is what blocks a bot there.** Not a code branch: `plans.bot_hours_per_month` is 0 on Free, and `private.assert_bot_allowed` refuses when the allowance is used up. Setting it above 0 in the dashboard makes bots work on Free with no release, which is proved for real in `npm run check:db`. The stand-in Pro and Team plans get 10 and 40 hours, stand-ins like every other number on them.
- 2026-11-25: **Self-hosting the bot is revisited only when the bill passes about $50 a month, and only on a server with more than 2 processor cores.** The second half is the part that makes the first half honest. MeetingBaaS is the only one of the four that publishes real numbers, and it says **1.5 to 4 cores and 3 to 8 GB of memory per bot in a call** — so a machine that cannot run two cores cannot run one bot. Below roughly 300 bot-hours a month, paying per hour is cheaper than a box that runs whether anybody is in a meeting or not. Gyan is nowhere near that.
- 2026-11-25: ~~**Recall.ai's US East region, chosen and unchangeable.**~~ **Superseded on 2026-11-30: the account was made in US WEST.** The four regions are "completely separate deployments" and the region is fixed when the account is made — a different one later means a new account and a new key.
- 2026-11-30: **Gyan is on Recall.ai's US WEST region (`us-west-2`), because that is where the account really is.** The plan chose US East on 2026-11-25 and the account was made in US West; the account wins, because the region cannot be changed. This matters more than it looks: a key from one region is simply refused by another, so the wrong line would have meant **401 on every single call with nothing on screen saying why** — the feature would have looked built and been dead. It was **one line in one file**, which is the provider layer earning its keep. A test now pins it (`__tests__/bot-provider-test.ts`), deliberately as a change detector, so editing that line sends somebody to read this entry rather than quietly breaking everything. Nothing about data residency changes: US West is still the United States, which is the first market and where Supabase and Anthropic already hold data.
- 2026-11-30: **The two bot settings in `.env.local` are named the house way, `EXPO_MEETING_BOT_KEY` and `EXPO_MEETING_BOT_WEBHOOK_SECRET`.** The first version of `.env.example` left the `EXPO_` prefix off, which broke the pattern every other key in that file follows — `EXPO_DEEPGRAM_KEY` → secret `DEEPGRAM_API_KEY`, `EXPO_SMTP_PASSWORD` → secret `SMTP_PASSWORD`. The prefix is what says "this is the holding place you copy FROM", and the server secret, which drops it, is the thing that is actually read. Still no vendor name in either, so swapping bot service changes no setting name.
- 2026-11-25: **Recall keeps its copy of a recording for 24 hours, and Gyan deletes it sooner than that.** The moment the audio is in Gyan's own bucket, their delete endpoint is called. The 24 hours is the backstop for when that call fails, and it leaves a day in which a recording could still be fetched by hand if something went badly wrong. One hour was rejected as too little room to recover, and seven days as somebody else holding a customer's meeting for a week. Their own default, if the field is left out, is **indefinitely**.
- 2026-11-25: **Consent for a bot is per meeting, not once per person.** The sign-in notice already has a home in `consent_records`, whose unique index on (person, version) means agreeing twice changes nothing — right for a notice, wrong for a statement about one particular call. So the version, a fingerprint of the exact words shown, and the moment are stored on the bot's own row, and `start_bot_note` takes both as arguments that cannot be null. The server checks the pair against the words currently on screen, so an old copy of the app cannot send a bot on a confirmation nobody gave. The wording lives in one file, `src/content/bot-consent.ts`, marked DRAFT, and a test refuses to let the marker be quietly removed.
- 2026-11-25: **The bot says out loud, in the meeting chat, that it is recording.** Recall supports this (`chat.on_bot_join`), and it also supports saying it again to each person who arrives, which matters because their docs warn that somebody who joins later never sees the first message. Both are set. The notice is written to fit **500 characters**, because Google Meet refuses anything longer while Zoom and Teams allow 4,096 — a notice that silently fails on one platform out of three would be worse than no feature at all. The words exist twice, in the app (which shows what will be said) and in the server (which says it), and a test compares them, because a server function that wrote into a live call whatever the app handed it would be a different and worse thing.
- 2026-11-25: **The switch is a row on `integrations`, and the app cannot turn it on.** `kind = 'meeting_bot'`, settings `{ "enabled": false, "bot_name": null }`, and a missing row means off. `save_meeting_bot_settings` reads `enabled` out of the row that is already there and writes it back unchanged, so whatever is passed in for it is thrown away — the owner may rename the bot and nothing more. "Only the founder can turn this on, in the Supabase dashboard" is therefore a rule the database keeps, not a habit the app follows, and `npm run check:db` tries it as the owner for real.
- 2026-11-25: **A side table, `meeting_bots`, not fifteen more columns on `meetings`.** Which service, its id for the bot, the platform, the phase, the consent and six timestamps are all meaningless for an upload, a phone recording and pasted text. It carries a `phase_rank` so a status event that arrives late can be ignored rather than believed: webhooks really do arrive out of order, and a bot must never go back to "joining" once it is recording. The meeting link is emptied from it the moment recording starts, because a link lets anybody join the call and Gyan has no further use for one.
- 2026-11-25: **`bot-webhook` is the first function in Gyan with no login, and its signature is its whole identity.** Recall holds no Supabase token, so `supabase/config.toml` exists now for one line: `verify_jwt = false` on that function alone. Every other function is listed in it with `verify_jwt = true` written out, so the file cannot quietly widen one by omission. The body is read as raw text before anything parses it, because a signature is over bytes; any failure returns 401 and does nothing at all, with one log line carrying no detail, because saying why a signature failed helps somebody work out how to forge one. `__tests__/bot-webhook-test.ts` builds real signatures with a real key and tries twelve ways past the check, including replaying a genuine message from an hour ago.
- 2026-11-25: **Recall's signature scheme depends on when the account was made, so both are read.** Their own table says accounts created before 15 December 2025 sign with a per-endpoint Svix secret and `svix-*` headers, and newer ones with a workspace secret and `webhook-*` headers. Gyan's account will be new, so it will be the second — but getting this wrong would mean dropping every event with nothing saying why, so both spellings are accepted. **The five-minute age limit is Gyan's own choice**: their sample does not check the timestamp at all, and an old message correctly signed is still a real message.
- 2026-11-25: **The audio is found by looking, not by a key name.** Recall's download-schemas page lists shortcuts for video, participant events and transcript, and **documents no audio shortcut at all**. So rather than trusting the name `audio_mixed`, the provider walks every shortcut on every recording and takes the first with a download link and a format it knows. It deliberately does **not** fall back to video: Gyan switched video off, and one turning up anyway could be hundreds of megabytes, which would neither fit the 50 MB bucket nor finish inside the 150 seconds a server function gets. `audio_mixed_mp3` is asked for rather than `raw` because their pages never say what container `raw` is.
- 2026-11-25: **`plans.max_meeting_minutes` finally bites, and it bites in three different places because a server cannot know how long a recording is without reading it.** The column has existed since the first migration and nothing has ever read it to refuse anything. For a **bot** it is enforced at the vendor, as `automatic_leave.in_call_recording_timeout`, so the bot leaves by itself and stops costing money. For an **upload on the web** the browser can read a file's duration, so it is refused before it uploads. For an **upload from a phone** the app cannot read one, so the authoritative check is in `finish_transcription`, after Deepgram has answered — the note fails with a plain message naming the limit, and does not count. The honest cost is that one transcription is already paid for, and the cost row is still written, because the money really was spent. Free is set to 60 minutes.
- 2026-11-25: **The daily caps reserve what a bot in a call might still spend.** `private.bot_hours_used` adds finished hours from `ai_usage` to the minutes every live bot is still allowed. Without the reservation, four bots started in the same minute would each look at a cap that none of them had spent anything against, and all four would pass. It is deliberately pessimistic and gives the unused time back the moment a bot's real cost row is written. The same function feeds the meter on the screen, so what somebody reads is what the cap really sees.
- 2026-11-25: **`transcribe` and `summarize` both gained the trusted-internal door `translate` and `recap` already had.** A meeting-bot note has nobody sitting there waiting for it: the call ended, the recording was fetched in the background, and the transcript and then the summary have to follow with no login to pass along. This widens nothing — such a call must name the person it acts for, and `claim_transcription` and `claim_summary` still check in SQL that that person is on the note's account. If the person who sent the bot has since been deleted, the account owner is used, which is what `claim_recap` already does for an automatic send.
- 2026-11-25: **A note's status gains Joining, In waiting room and Recording — and then a bot note becomes an ordinary note.** The founder's brief asked for a single "Processing" after the call; the words uploads already use were chosen instead, so there is no special case anywhere and a bot note looks like every other note the moment the call is over. "In waiting room" is three words because it is the one state where the person has something to DO. The three copies of the "still working" list (Home's poll, the note page's poll, the blue strip on a row) became one exported list at the same time: four words was fine, seven is a trap.
- 2026-11-25: **A locator matching PART of a name cost an hour again — the fourth time.** `getByLabel('Status: Recording')` matched twice, because the Summary tab's "not ready" panel carries a badge labelled "Summary is not ready. Status: Recording". The fix is `{ exact: true }`, and the lesson is the one already written down on 2026-11-24 three times over. Also found the same way: a script that watched a bot go joining → waiting → recording in one run was racing the thing it was testing, because a bot really does move on by itself every three seconds. One phase per script proves the same thing and cannot flake; a separate one proves the note moves without anybody pressing anything.
- 2026-11-25: **Two things were found by looking at a screenshot, and no test would have caught either.** "Send the bot" was a 768 point glowing bar at 1280 — the exact thing the redesign fixed on Home on 2026-11-24, repeated the first time a new primary button was added, so the rule is worth saying again: a primary button is full width on a phone and the width of its words on a page. And the Summary tab said "Gyan is reading your note and writing the summary" **while the bot was still standing outside a call that had not started**; each of the three new states has its own true sentence now.
- 2026-11-25: ~~**Zoom will not work for anybody outside the founder's own Zoom account until a Zoom Marketplace app is submitted and approved.**~~ **Wrong, and corrected on 2026-11-30.** It was reasoned from a failure code rather than from the Zoom page itself.
- 2026-11-30: **Zoom needs no setup, as far as Recall's own pages say, and the real catch there is something else entirely.** Their Zoom overview and FAQ both say a bot **"only require[s] a meeting URL"** with "no additional setup or configuration needed", so Recall evidently ships its own approved Zoom app. The `zoom_sdk_app_not_published` error is real but **nothing documents when it applies**, and its wording ("the credentials configured in Recall dashboard") points at an account that deliberately supplied its own. The first claim was built from that error code instead of from the page about Zoom, which is how you reason yourself into a confident wrong answer: a failure mode is not a default. **What IS certain and was missed: a Zoom bot records by asking the host for local recording permission**, with 60 seconds to answer, which Meet and Teams do not require at all — so Zoom's real risk is a host who ignores a pop-up, not paperwork. The failure messages now say that, and say that a credentials problem is Gyan's to fix rather than the person's. **Still untested against a real Zoom call**, so this is the docs' word, not ours.
- 2026-11-30: **A Pay As You Go account spends from a prepaid balance, and that is a step the checklist did not have.** Recall's billing page: "You will not be able to deploy new bots or create new Desktop Recording SDK uploads until you add credits." Whether the advertised 5 free hours work with no card on file is **not documented anywhere**, and neither is the error a bot request comes back with when the balance is empty — so the checklist now says to add a payment method, and to look at Billing → Payment Method first if the very first bot is refused for no apparent reason.
- 2026-11-25: **A too-long upload is refused in the browser before it is sent, and on a phone only after the transcript is made.** That asymmetry is the honest cost of the rule, not an oversight. The web can read a media file's length from the browser's own metadata in a few milliseconds without decoding it; a phone cannot, without a native library and a development build Gyan does not have. So `readDuration` returns undefined on phones, "I do not know" lets the upload through, and `finish_transcription` refuses it afterwards with a plain message naming the limit. One Deepgram call is paid for to find out, and the cost row is still written because the money really was spent. Both checks allow the same half minute of slack, so a recording that measures 60:00.4 cannot be refused by one and allowed by the other.
- 2026-11-30: **`detect_language=true` stays, and a way out of it is added.** The decision of 2026-11-17 above is amended, not reversed. Deepgram's automatic detection covers **35 languages**, and a real Malayalam meeting on 2026-11-30 came back as fluent English nonsense: it could not detect Malayalam, picked a language it knew, and wrote the sounds down as English words. Nova-3 transcribes Malayalam perfectly well once told (`language=ml`), and `language=multi` does not include it either, so there is no automatic answer to be had. Three options were put to the founder; they chose to **keep detection on for everybody and add "Transcribe again as…" to a finished note**, with the cost stated in front of them: a Malayalam meeting is transcribed wrongly first and paid for twice, every time. A tick box to remember the language was offered at the same time and **declined**, so nothing is remembered between notes. Detection and a named language **cannot both be sent** — Deepgram's own page says detection "will override the `language` option specified" — so `buildListenUrl` sends one or the other and never both, and a test pins that.
- 2026-11-30: **Gyan offers 25 languages, not 16.** Malayalam, Tamil, Telugu, Kannada, Marathi, Bengali, Gujarati, Punjabi and Urdu were added to the one list that Settings, Translate, the chat and the recap emails all share, rather than making a second "spoken language" list for transcription alone. Two lists would have meant Gyan could hear a language it refused to translate into. Every one of the 25 was checked against Deepgram's Nova-3 monolingual table on 2026-11-30 and a test now fails if a language is ever offered that the transcriber cannot hear. Fonts follow the rule of 2026-11-18: Marathi rides on the Devanagari font Hindi already loads, Urdu on the Arabic one, and the other seven use the device's own font like Japanese, Chinese and Korean. Urdu is the second right-to-left language, so `RTL_LANGUAGES` is no longer a list of one. The worst-case cost of translating one long note into every language rises with the count.
- 2026-11-30: **Transcribing again does not count as another meeting.** `retranscribe` deliberately skips `private.assert_under_limit` and never touches `usage.meetings_used`: the meeting was counted the first time it finished, and charging somebody a second meeting out of their monthly allowance because Gyan misheard their language would be wrong. The **money** is still spent and still written down — `finish_transcription` writes its `ai_usage` row exactly as always — so a second transcript shows up on the cost page where it belongs.
- 2026-11-30: **A redo throws away Gyan's output and keeps the person's writing.** `retranscribe` deletes the transcript, the summary, the action items, the mind map and every translation of the note, because all of them were built from the wrong words and a translation of nonsense reads as though somebody meant it. It deliberately **keeps `chat_threads` and `chat_messages`**: those are the person's own questions in their own words. Gyan may throw away what it wrote; it may not throw away what somebody else wrote because a setting was wrong.
- 2026-11-30: **A tenth note status, "Getting the recording".** When a call ends, the bot service spends up to a minute putting the recording together and handing it over. That whole stretch used to be shown as **Recording**, because `record_bot_phase` mapped the bot's `processing` phase to the note status `recording` — honest about the database (`queued` promises a file that does not exist yet) and a lie to the person: the founder watched a finished call say "Recording" and reasonably concluded something was stuck. The fix is not to bend one of the existing words but to have a word for what is actually happening. `meetings.status` gains `'processing'`, and `bot_recording_ready` had to learn to accept a note sitting in it, or a note would have reached the new status and never left. Stop recording correctly disappears at this point, because the call is already over and there is nothing left to stop.
- 2026-11-30: **Recording a meeting from the browser works in Chromium on a computer, and nowhere else.** Measured against caniuse's `getDisplayMedia(): audio capture support` table, MDN's Screen Capture API pages and Chrome's own screen-sharing-controls page, all read on the day: **Chrome 74+, Edge 79+ and Opera 62+ on Windows, macOS and Linux can hand over a tab's sound. Firefox cannot, on any platform and any version — the API exists for video and the audio request is ignored. Safari on a Mac cannot, for every version through 27.3. No phone browser can**: `getDisplayMedia` is absent on Chrome for Android, Samsung Internet and Firefox for Android, and on iOS it arrived in Safari 27 for video with audio capture still unsupported, so even where a picker appears no sound comes back. The founder chose to **show the card greyed out with "Needs Chrome or Edge"** on Safari and Firefox rather than hide it, because somebody on Safari who never sees the option never learns Gyan can do this; on a phone it is **hidden entirely**, because a card that can never work there is worse than no card. Feature detection decides, never the user agent — and both halves are needed, since Safari and Firefox *do* have `getDisplayMedia`, so its presence proves nothing.
- 2026-11-30: **The person chooses the tab, every time, and no code can change that.** The spec says it outright: "The specified options can't be used to limit the choices available to the user", "Transient user activation is required", and the permission "cannot be persisted for reuse. The user must be prompted for permission every time." Gyan can only pre-select the *Chrome Tab* pane. Everything else about this feature follows from that one fact: the screen has to teach somebody what to pick (`PICKER_STEPS`), and then it has to **check that it worked**, because a person following instructions in a box drawn outside the page is the least reliable step in the whole product.
- 2026-11-30: **Whether Chrome's "Also share tab audio" box starts ticked could not be established, so nothing depends on it.** Chrome's documentation does not say, and no test browser can show the real box. So the design is indifferent to the answer: a stream with **no audio track at all** is caught the instant the picker closes, with its own message naming the box; a stream whose **tab is silent** is caught by listening for three seconds before the timer starts. The founder's checklist (docs/testing/prompt-14-6.md, part 3) asks them to get it wrong on purpose and report whether the wording is right.
- 2026-11-30: **A silent tab is caught before a recording exists, not after.** This is the single most valuable thing on the screen. Without it the failure mode is an hour of silence discovered at the end, with a Deepgram bill and a meeting that cannot be got back. Two sources are listened to separately with their own `AnalyserNode`, and the note is not created until both have been heard above a floor of `SILENCE_FLOOR = 0.004` (about -48 dB). **A floor rather than a check for zero**, because a muted browser tab does not hand over silence — it hands over an almost-silent stream with dither in it, and a check for zero would pass a tab sending nothing anybody can hear. The three failures get three different messages, because the thing to do about each differs: a silent tab is usually the wrong tab or a muted call, a silent microphone is usually somebody who has not spoken yet, and both silent is usually neither.
- 2026-11-30: **WebM/Opus at 32 kbps, not MP3, and the deciding reason is how it survives being cut up.** Deepgram's own supported-formats page lists both WebM and Opus, and `supabase/functions/_shared/filetype.ts` already recognised the WebM signature as audio — with a comment, written before this feature existed, saying both go to Deepgram which reads either. The real argument is that a piece from `MediaRecorder` is a **literal slice of one stream**, so joining the pieces in order reproduces the file byte for byte, and a piece that never arrives **truncates** the recording instead of corrupting it. Re-encoding to MP3 with the existing lamejs would have meant decoding everything at the end — the one moment a recording must not be held in a single place. 32 kbps is about 14 MB an hour, the same size the existing MP3 extractor targets and far inside the 50 MB cap. No new package, no AudioWorklet, no change to the content policy.
- 2026-11-30: **The pieces are joined in the longest unbroken run from the beginning, and a gap ends the recording there.** If piece 40 never arrived, pieces 41 onwards are the middle of a stream whose previous part is missing: gluing them on makes a file that plays for three minutes and then goes wrong, which is the worst possible outcome because nothing looks broken until somebody listens. A recording that is honestly shorter is strictly better. The same reasoning covers a piece the store will not hand back, and a recording that would pass the 50 MB cap.
- 2026-11-30: **A piece is written to the computer's own storage before it is uploaded, and forgotten only after.** The order is the whole safety argument: at no moment does a piece of somebody's meeting exist only in a variable. This is the first use of IndexedDB in Gyan (`src/lib/recording-store.web.ts`). **Every call to it is wrapped**, because private windows, cleared site data and blocked storage all make it throw or come back empty — and a recording must never fail because its safety net could not be put up. Pieces go up **in order, one at a time**: order is not needed for correctness, since the server joins by file name, but it means a recording that stops early is missing its **end** rather than having a hole in its middle.
- 2026-11-30: **`create_note` was deliberately not widened to take this source.** A browser recording is a note that exists for an hour before its file does, which that function cannot express: the monthly limit has to be checked **before** any audio exists, the consent has to be written in the same breath as the note, and something has to keep count of the pieces as they land. So `start_browser_recording` is its own door and `create_note` is untouched — its path-climbing check (2026-11-21) is the most security-sensitive function in the project and this feature has no business editing it. The same path rule is **repeated** in the two new doors rather than relaxed, and `npm run check:db` fires the original attack at both of them.
- 2026-11-30: **A side table, `browser_recordings`, not more columns on `meetings`** — the same reasoning `meeting_bots` was given on 2026-11-25. Every column on it (the consent, the piece count, the seconds, the container, what the plan allowed) is meaningless for an upload, a phone recording and pasted text. It also reuses the existing `recording` status, from the bot, so no new badge, label or help text was needed anywhere.
- 2026-11-30: **Consent is asked before EVERY browser recording, and the wording is blunter than the bot's.** The founder's choice, and stricter than the brief asked for. The reasoning: with a bot there is a visible stranger in the call and a message in the chat, so the other people find out whether or not the person says anything. Here there is **nothing** — no bot, no message, no sign of any kind — so the only thing that tells the other people is the person choosing to tell them. Four lines rather than three, and the first three are **facts** rather than promises, because saying "I will tell everyone" without first saying "nothing else will" leaves somebody assuming Gyan announces itself the way the bot does. It lives in the same DRAFT file, `src/content/bot-consent.ts`; renaming the file was turned down because the trail a lawyer will follow runs through two documents and two test files, and a half-right file name is the cheaper untidiness.
- 2026-11-30: **The database refuses a blank consent; the exact wording is checked by `join-recording` instead.** Pinning the fingerprint in SQL was considered and turned down: a lawyer rewording a DRAFT sentence would then need a migration, and would silently refuse every recording until one was pushed. So the database makes a recording with no consent **uncreatable**, and the server verifies the version and the fingerprint against the wording this release actually shipped **before the note is ever queued** — so a recording made against stale or forged wording never becomes a note. The pair is mirrored in `supabase/functions/join-recording/settings.ts` with a test comparing it to the app's, which is the arrangement the bot's own settings file has used since prompt 14.
- 2026-11-30: **The "Tell the meeting" sentence is folded into the consent fingerprint.** Line two of the confirmation tells the person to use it, so changing that sentence changes what was agreed to. Without folding it in, the wording could be rewritten with every stored confirmation still claiming to cover it.
- 2026-11-30: **A browser recording counts as one meeting, exactly like an upload, and bot hours stay bot-only.** Asked for a recommendation and this is it: `plans.bot_hours_per_month` exists because an outside service bills per bot-hour, and browser recording has no such cost. What it does cost is Deepgram minutes plus one Claude summary — which is precisely what an upload costs — and `meetings_per_month` together with `max_meeting_minutes` already bound both. A third allowance would add a concept to the pricing page without reducing any risk. If one is ever wanted it is a single new column on `plans`, no new code, the same shape as `bot_hours_per_month`.
- 2026-11-30: **`plans.max_meeting_minutes` is enforced twice here, and the server's answer outranks the clock.** The screen's own timer warns five minutes out and stops at the limit, which is the quick path and is right nearly always. The backstop is that **every piece that lands asks the database**, which counts real seconds of audio: a browser throttles timers in a background tab and a sleeping laptop stops them altogether, so the screen can believe a recording is shorter than it really is. That answer was being thrown away, and a browser test that set the limit to one minute is what found it. Reaching the limit **stops and writes up** the recording rather than failing it — the hour that was recorded is worth keeping.
- 2026-11-30: **Speaker labels from a browser recording are expected to be worse than a bot's, and nothing in Gyan claims a figure.** A bot gets each person as a separate audio stream, so who-said-what is known rather than guessed. This produces **one mixed track**: the person's microphone and everybody else's voices coming out of their speakers, added together, with Deepgram then telling them apart by voice alone. Two people with one of them on a close microphone should be mostly right; three or more remote people will be worse; crosstalk is the worst case. **This was not measured against a real call** — joining a Google Meet and speaking in it is not something that can be done from here — so it is item 23 of docs/testing/prompt-14-6.md for the founder to fill in, and the help text states the limit in words rather than numbers.
- 2026-11-30: **The browser scripts drive the real capture, and the two things that are faked are named.** Chromium is started with `--auto-accept-this-tab-capture`, which was **measured before being relied on**: real audio tracks arrive, levels sit well above the silence floor, and a mixed stream really records as `audio/webm;codecs=opus`. So the real `getDisplayMedia`, the real mixing, the real `MediaRecorder` and the real piece uploads are all exercised. Two things cannot be: **the picker**, because the browser draws it outside the page and the spec forbids a script choosing for the person, and **a silent tab**, because in headless Chromium the captured tab hands back the fake device's tone whatever the page is doing (measured: a page playing nothing still reads 0.4), so genuine silence is injected as a zero-gain stream and the app's own level check then runs for real against it.
- 2026-11-30: **`greatest()` cannot be schema-qualified, and it refuses every call at runtime if you try.** Every function in this project pins `search_path = ''`, so nearly every call has to be qualified — but `greatest()` and `least()` are SQL constructs rather than functions in `pg_catalog`, and `pg_catalog.greatest(...)` does not exist. The migration applied cleanly and then failed on first use, because a function body is only resolved when it runs. Found by `npm run check:db`, which is the only thing that would have. The same shape of mistake as the `chr(0)` one on 2026-11-21: SQL that reads correctly and cannot run.
- 2026-11-30: **Picking up an interrupted recording twice would have uploaded the same piece twice.** Reading the leftover pieces out of the computer's storage can overlap with itself — a screen that mounts twice, or Stop pressed while the first pick-up is still running — and both reads then see the same piece with an empty queue. The file was never at risk, because a piece always goes to the same path, but the **count** was: the database would have been told about more seconds than were recorded, and the plan's length limit would have stopped the recording early. Fixed with a set of every piece number ever accepted. Found by a test that picked up twice on purpose.
- 2026-11-30: **The recording screen replaces itself stage by stage rather than stacking four panels.** Four things happen on it — confirming, learning what the browser will ask, checking the sound, recording — and only one matters at any moment. Drawn as four panels down the page, the three that do not apply would compete with the one that does, and **during a recording the person is in a meeting: they glance at this screen, they do not read it.** So each stage stands down once it is done and the recording stage is almost empty on purpose, with the elapsed time as the largest thing on it. The confirmation's gate is physical rather than advisory: the instructions and the Start button **do not exist** until the box is ticked, which is cheaper than any amount of checking.
- 2026-11-30: **On the recording screen each of the three permitted accents means exactly one thing.** Brand blue is sound arriving (the level meters' lit segments), green is "heard", and the record orange is kept for the single idea that recording is happening **now** — the dot beside the timer and the Stop button — so orange on that screen never means anything else. The meters are **segmented like the ladder on a mixing desk rather than a smooth bar**, because a bar reads as progress and this is a live reading that jumps about several times a second; read as a bar it looks broken. Loudness is square-rooted before it is drawn, because speech sits around 0.05 of full scale and would otherwise light one segment out of sixteen on the one screen whose job is showing that sound is arriving.
- 2026-11-30: **The elapsed time is a `Heading`, not a resized `Body`.** Setting a font size on `Body` leaves the words in IBM Plex Sans at regular weight — and ten places in the app once asked a regular font for bold and were not bold on any phone (docs/progress.md, 2026-11-24). Asking for a heading gets Schibsted Grotesk because that is what a heading is. Caught by a test that asserted the font family rather than only the size.
- 2026-11-30: **Every server function is now listed in `supabase/config.toml` by a test, not by habit.** That file's own header has said "EVERY FUNCTION IS LISTED" since prompt 14, with the reason given: a file naming only the exception would quietly widen a function the day somebody copied the wrong block. It was a rule kept by hand until this round added a function and nothing checked. The test also pins that **exactly one** function is allowed in without a Supabase token, which is `bot-webhook` and nothing else.
- 2026-11-30: **Chromium's fake audio device is not dependable, and nine browser scripts skip themselves out loud rather than pretend.** It was measured working on this machine while this feature was being built — a captured tab read 0.477 and a mixed stream really recorded as four pieces of Opus — and measured silent later the same day, with the identical probe and not a line of code changed in between. Without sound the app **correctly** refuses to record, so every script that needs to hear something fails for a reason that has nothing to do with Gyan. The alternative was to stub the app's own decision about whether it heard anything, which is exactly what those scripts exist to check: it would have turned them into tests of nothing while still reporting green. So `requireWorkingAudio` measures the browser first and calls `test.skip` with the measured number and the reason. **A skip that says why is worth more than a pass that is not true.** The decision itself is covered without a browser by 32 tests in `__tests__/browser-recording-test.ts`, and the eleven scripts that need no sound — the consent gate, a tab shared without its audio, the unsupported browser, the monthly limit, an unfinished recording — run everywhere.
- 2026-11-30: **A generated `MediaStreamAudioDestinationNode` stream reads as exactly zero when another AudioContext measures it**, at least in headless Chromium, which is why the first attempt to supply test audio quietly produced silence. It is worth writing down because the shape looks obviously right: make an oscillator, connect it to a stream destination, hand the stream over. The destination node's `state` is `running`, the stream has an audio track, and an `AnalyserNode` fed from it reads 0.00000. **The same node works perfectly in the other direction** — it is how the app mixes two sources for `MediaRecorder`, and that was measured producing real Opus pieces. So it is usable as a sink and not as a source, and the only reliable way to get audible audio into a test here is a real capture device.
- 2026-11-30: **Two help pictures are deliberately missing rather than blank**: a recording in progress, at both widths. They cannot be taken on a machine whose test browser produces no sound, because there is nothing to photograph. Their generator is in `tests/screenshots.spec.ts` and skips itself when the browser is silent, so `npm run e2e:shots` makes them the moment it can. A blank placeholder was the alternative and was turned down: it would have looked finished and taught nobody anything. The other eight pictures for this feature are real, including both level meters and the silent-tab warning, which were taken while the device was working.
- 2026-12-01: **Proving a note reaches the same STATUS as an upload is not the same as proving it is treated like one.** A browser recording reached `queued`, which is exactly where an upload starts, and the live check written for it said so and stopped. But `claim_transcription` does not branch on status — it branches on **source**, keeping its own list of which sources have audio — and `browser` was not on it, so every browser recording was refused with `no_audio` and sat at Queued for ever. `retranscribe` copies that rule and had the identical hole. The meeting-bot round changed the same line in the same function and **did** write the follow-on check, "a bot note can be transcribed like any other recording"; this round did not, and the founder found it on the first real call instead. The check now exists for `browser` and runs the note all the way to Ready, so nothing else downstream can be hiding a source list either. The habit worth keeping: when a feature adds a source, the test is not "does it reach the pipeline" but "does the pipeline finish it".
- 2026-12-01: **The fix was copied from the original rather than rewritten, after rewriting it from memory lost a line.** The first attempt retyped `retranscribe` and silently dropped `spoken_language = wanted` — the entire point of "Transcribe again as…" — along with a `wrong_status` guard. Both functions in the fix migration are now the existing text with exactly one line changed each, taken programmatically from the migrations that define them. A function that is being changed in one place should be copied, not remembered.

- 2026-12-02: **The browser's "leave site?" box cannot be reworded, so the truth is printed on the page instead.** The recording screen asked `beforeunload` to warn before a tab closed mid-recording, and passed it a sentence of Gyan's own. That sentence was never displayed and never could be: MDN is explicit that a page can "only show a generic browser-specified string in the displayed dialog. This cannot be controlled by the webpage code." What Chrome shows is *"Leave site? Changes you made may not be saved,"* which here is not merely vague but **backwards** — the recording has been uploaded in five-second pieces the whole time, so almost all of it is saved. The founder read that box as a warning that their meeting was about to be lost. The fix is not in the dialog, because nothing can be: the recording screen now carries the true sentence (`MESSAGES.closingIsSafe`), the handler uses `preventDefault` with a plain truthy `returnValue` for Chrome and Edge before 119, and the help entry names Chrome's wording so somebody reading it recognises what they saw.

- 2026-12-02: **On a phone the Record meeting card is hidden, and the phone web app now counts as a phone.** The native stub reports `unavailableReason = 'phone'` and New note hides the card, but an iPhone opening the **web** app runs `browser-capture.web.ts`, which reported `'browser'` — so a phone got the dimmed card reading *Needs Chrome or Edge*. On a phone that is wrong twice: Chrome for iOS is Safari underneath, and no phone browser of any make can capture another app's sound, so it sent somebody to install a browser that would not have helped. The web file now decides by the **pointer** — `(pointer: coarse)` or `(hover: none)` — and not by the user agent or the window width, because a narrow desktop window is still a desktop and this works there. The question only arises once `canRecordMeeting` is already false, so a touch-screen laptop, where it does work, never reaches the test. Covered by a Playwright test that emulates a real coarse pointer in Chromium rather than stubbing `matchMedia`, and verified to fail without the fix.

- 2026-12-02: **The saved figure shows both numbers: "Saved so far: 0:35 of 1:04."** It used to show only the first, which is how a recording can fall minutes behind without anybody being able to tell. Sending happens one five-second piece at a time, so being one piece behind is the healthy state and is always true; a larger gap means the connection is not keeping up. The founder's screenshot showed 0:35 against a clock reading 1:04 — a gap of six pieces that **could not be reproduced here**, where it holds at exactly one piece (measured against the real app over 70 seconds). Rather than guess at a cause, the pair is now printed so the next occurrence arrives with its own evidence. No threshold decides when a gap is "bad", because the honest answer depends on the connection and a number somebody can read beats a verdict Gyan would have to guess at.
- 2026-12-03: **The 2026-11-21 decision against calendar auto-join is reversed, by the founder, having been shown the argument in it.** That entry said: "Auto-join only ever records meetings the person has turned on, one at a time. There is no 'record everything in my calendar' setting, and there will not be one in version 1." There now is one. The reason given then was consent, and it has not got any weaker: a rule records people who never agreed, and the person who switched it on often does not realise which meetings it picked up. The founder was shown that sentence, and the three alternatives (connect-plus-per-meeting-only, build the lot, build nothing), and chose to build the lot. **What is written down here is the choice, not an argument that the choice was right**, because the next person to read this file deserves to know that a trade-off was made rather than that nobody thought about it. What survives of the original objection, and what the code now keeps: `calendar_connections.rule` defaults to `'chosen'`, which is the old behaviour exactly; a broad rule cannot be set without the auto-join consent, and `save_calendar_rules` refuses it in SQL rather than the app being asked to behave; turning one meeting off writes a `calendar_choices` row that beats every rule, in both directions; the skip-words list and the no-outside-guests filter only ever reduce what is recorded; and the whole thing is behind the same `meeting_bot` switch, which is off for every account. The old entry is left where it is, not struck through: it is still the better argument.
- 2026-12-03: **Calendar V2, not V1, because Gyan has to be the one that decides.** Recall's own overview says "We generally recommend the Calendar V2 integration", but the reason here is not their recommendation. V1 is "Recall-Managed Bot Scheduling": the service decides which meetings get a bot, from preferences held at the service. Every single thing this feature is about -- which meetings the person chose, the consent that has to exist before a bot is sent, the plan's monthly meetings, the bot hours, both daily caps -- is Gyan's to enforce and cannot be delegated to a vendor. V2 means writing the scheduling logic and a webhook; V1 would have meant asking a third party to hold a consent decision. The pages said 28 days of future events and 60 days back, so the Upcoming screen says four weeks rather than looking empty for no reason.
- 2026-12-03: **One notetaker per meeting across the whole of Gyan, and that forces one bot to feed several notes.** The founder's choice from three (one bot per account, one per meeting across all of Gyan, one per person). The key is `<meeting url>-<start time>`, Recall's own recommended default, so two different Gyan customers in the same call see ONE bot rather than two, and one bot hour is billed rather than two. The price of it is real and is paid in `supabase/functions/bot/pipeline.ts`: `meeting_bots_external_idx` is no longer unique, `bot_note_for_event` returns a set rather than one row, and `runSharedBotRecording` downloads the audio once and then uploads a copy into EACH account's own folder. The copying is not laziness -- every storage path in Gyan starts with the account id and the read rules are built on that, so a single shared file would have to live under one account and the other account's note would exist and be permanently empty. Without the fan-out the second account's note would have sat on "Joining" for ever with nothing saying why, which is the worst kind of bug: silent, and only on the rare path. Each account is still charged its own minutes against its own caps, because an account that recorded a meeting has recorded a meeting whoever else was also recording it.
- 2026-12-03: **Gyan stores no calendar content at all -- not a title, not an attendee, and not even the refresh token.** The founder's choice from three (store nothing and read live, cache a minimal row per event, cache everything including attendees). `calendar_connections` holds the service's id for the calendar, which mailbox was connected, the rules and the consent. `calendar_choices` holds an event id, a series id, an on-or-off and ONE timestamp -- and that timestamp exists only so `purge_calendar_choices` can delete the row once the meeting is past. Titles and attendees are read live for the length of one screen draw and dropped; the one exception is the note's own title, which goes on `meetings` where every note's title already lives, because a note with no name is useless to the person it is for. The attendee addresses are the ones that mattered: they belong to people who have never heard of Gyan, and `docs/security/vendors.md` is written to keep it that way. **The refresh token has no column anywhere.** The OAuth callback swaps the code for it, hands it to the bot service and drops it, in one function call, and it is never logged -- not even on a failure. Their own sample app prints the whole token response to stdout; a Supabase function log is readable by anybody with dashboard access, and a refresh token is a standing key to somebody's calendar. The cost of all this is a slower Upcoming screen and one that needs the service reachable, which is the right way round.
- 2026-12-03: **The OAuth redirect's identity is a signed `state`, because it cannot be anything else.** `calendar-oauth` is the third function in Gyan with `verify_jwt = false`, and unlike the two webhooks it is not a program calling us -- it is a BROWSER arriving from Google or Microsoft, carrying no Supabase token at all, so the function cannot ask Supabase who is calling. So `state` is the person's id, their account, which service and where to send them back, plus an HMAC over all of it with `CALENDAR_STATE_SECRET` and a ten-minute expiry. Anybody can read it; nobody without the secret can change a character. Without the signature a crafted redirect could attach somebody else's Google account to your Gyan account, or yours to theirs, so `__tests__/calendar-oauth-test.ts` tries every way of breaking it with real keys -- a changed claim, a signature from another secret, one changed character at a time, an expired one, and a correctly signed one with a field missing. The bot service's own sample app base64s the platform name and checks nothing, which is fine for a sample. `ALLOWED_RETURNS` is a list of two addresses for the same reason: a return address that came in from outside and was followed without checking is an open redirect.
- 2026-12-03: **The smallest calendar permissions that work, and Google's review is started now rather than later.** Google: `calendar.events.readonly` plus `userinfo.email`. Microsoft: `offline_access openid email https://graph.microsoft.com/Calendars.Read`. Read only on both -- nothing Gyan asks for can write to, move or delete anything in anybody's calendar, and `__tests__/calendar-oauth-test.ts` names each wider scope it rejected so that widening one is a deliberate act with a failing test in front of it. Two were considered and turned down: Google's `calendar.events.owned.readonly` is narrower but covers only calendars the person owns, so a meeting arriving on a shared calendar would be invisible -- a feature that silently misses meetings is worse than one that says so; Microsoft's `Calendars.ReadBasic` is narrower still and probably enough, but the bot service's own Outlook page asks for `Calendars.Read` and asking for less than the service it is handed to needs would fail at the far end rather than here. **Google classes this as a sensitive scope**, so before anybody outside our own test users can connect, Google must verify the app: a homepage and privacy policy on a domain verified in Search Console, a written justification, and an unlisted demo video, up to ten days. The founder chose to start that now rather than ship behind it. Until the app is published Google issues refresh tokens that **expire after seven days** -- their documented behaviour for an app in Testing status, not a bug -- which is why the screen says "Connect again" and says why. Microsoft requires no review at all and none of its Calendars permissions needs an administrator's approval, so Outlook works for the public from the first day.
- 2026-12-04: **A bot hour is reserved as two numbers, not one.** `meeting_bots.max_minutes` is the hard stop that makes a bot leave a runaway call, and it had been doing a second job it was never right for: standing in for how long a meeting would take, so the monthly allowance could be held against it. That was harmless while a bot was created seconds before it joined. It stopped being harmless the moment prompt 15 let a booking sit in the calendar for a week: on the stand-in Pro plan a thirty-minute meeting reserved three hours, so four switched-on meetings used a ten-hour allowance having recorded nothing, and the founder hit the cap during the first hour of testing. A booking now carries `reserved_minutes` as well — the meeting's own length plus half an hour, never under thirty minutes, never over what the plan allows — and `max_minutes` goes back to doing only its own job. A meeting with no end time falls back to the old number rather than guessing low, because guessing low would let somebody book past a cap that exists to stop a bill.
- 2026-12-04: **The daily caps are about today.** `bot_hours_per_day_account` and `bot_hours_per_day_service` exist to stop a mistake running up a large bill in one day. They were counting every unfinished booking whenever its meeting was, so one meeting turned on for next Tuesday used up today's two hours and the next one was refused. A booking is now counted on the day its meeting is (`private.bot_hours_today`), while the monthly allowance still counts every booking whenever it is for — so the day-by-day view cannot be used to book a year's worth of meetings in one afternoon.
- 2026-12-04: **A bot that never finished is let go, and the booking path is where that happens.** Nothing had ever released a bot stuck in `joining`: it held its hours for ever and no screen said why the allowance had gone. `public.release_stale_bots()` fails anything still unfinished later than its own start time, plus everything the plan would ever let it record, plus six hours — generous on purpose, so a bot really sitting in a three-hour call is never killed by it. It runs inside `start_bot_note` and `start_calendar_bot_note`, before the money is counted, rather than on a schedule: you only care about a reservation nobody is using at the moment you are trying to book, so the fix arrives exactly when it is needed and there is no cron to set up and nothing extra to deploy. The `retention` function calls it too.
- 2026-12-04: **'Scheduled' is the eleventh note status.** A calendar booking used to be written down as `joining` the moment somebody flipped the switch, so a note made on Thursday for Monday claimed to be joining a call all weekend, and Home asked the server for news about it every few seconds the whole time. A meeting more than ten minutes away is now `scheduled`; inside ten minutes the bot really is on its way and the old word is the true one. It is the only status deliberately left out of `WORKING_STATUSES`. `phase_rank` was **not** renumbered — `scheduled` shares rank 0 with `joining` and `record_bot_phase` carries one extra clause so the first real event can still move it on, which is cheaper and safer than rewriting every historical row.
- 2026-12-04: **`meeting_bots.scheduled_start` is the one timestamp that lands in the database, and it does not break the 2026-12-03 rule.** That rule is that Gyan keeps no calendar content: no title (beyond the note's own name), no attendee, no meeting link, no token. A start time is none of those. It is there so a booking can be counted against the right day and so an abandoned one can be recognised by its own meeting rather than by when somebody pressed a switch.
- 2026-12-04: **This bug was invisible to the tests that existed, and the reason is written down here so it is not repeated.** `scripts/db-check/02-behaviour-checks.sql` section 24 turned both daily caps off at its start so it could book several calendar bots in a row — which is exactly the thing that was broken. Section 26 tests the same ground with the real caps in place, and says so at the top. Where it needs to prove that hours came back it does so by behaviour — a booking that was refused now goes through — rather than by reading `private.bot_hours_used`, which is shut to everybody including the check script.
- 2026-12-04: **A meeting Gyan could not book yet stays switched ON, and the row says it is waiting.** `setOneMeeting` writes the choice before it tries to book, on purpose, so a booking that fails can be tried again by the next sync. The screen did not know that: it put the switch back to Off and left the row reading *"Not recording: you turned this meeting on"* — two true halves that contradicted each other, and an Off that was a lie, because the next calendar sync really would have booked the notetaker. The founder saw exactly this while out of bot hours. **The invariant now is that the switch shows what the database holds, never what Gyan managed.** A refusal carries `chosen` back to the app saying what was kept, because the app cannot tell from the message: refusals from the checks *before* the write (the switch off, no consent, a cancelled meeting) keep nothing and the switch goes back, while a refusal from the booking itself keeps the choice and the switch stays on. The row then says so in words and offers **Try now**, because Gyan only retries when the calendar next changes, which could be days, and a promise with no way to hurry it is a thin one. The founder was shown that this retry is best-effort and chose it over forgetting the choice.
- 2026-12-04: **Gyan's web app is hosted on EAS Hosting, at `https://gyan.expo.app`, on the free plan.** `web.output` is `server`, so the app needs something that runs code, not a folder of files -- which rules out Hostinger, where gyantechai.com lives. EAS Hosting is Expo's own and the project already uses EAS. **The free plan has no custom domain**: Expo's docs say "Setting up a custom domain is a premium feature and isn't available on the free plan", and the pricing table shows `-` for Free against `1 per project` for Starter ($19/month) and above (checked 2026-12-04). So `app.gyantechai.com` was not set up, and `gyan.expo.app` is the address for now. **This costs nothing at review time, because Google never sees it**: what Google holds is `CALENDAR_REDIRECT_URI`, the Supabase function's own address, and the app's hosting address appears only in the address bar of the demo video. Moving to `app.gyantechai.com` is a plan upgrade plus a DNS record plus one secret, and it is a launch decision rather than a verification one. Free includes 100,000 requests and 1 GB a month, which is far above one founder testing. **Deploy with `--prod`**: on the free plan a preview deployment that is never promoted is deleted after 30 days, and the video's address going dead mid-review would be an unpleasant way to learn that. What happens when free limits are exceeded is **not documented** anywhere Expo publishes, and neither is whether a later upgrade keeps the deployment and domain; both were looked for and not found.
- 2026-12-04: **The deployed web build has `EXPO_PUBLIC_GYAN_TEST_TOOLS` off, and `CALENDAR_APP_URL` now points at the deployed app.** The test-only plan switch already had two locks (the flag, and `profiles.is_admin`), so a public build was never going to expose it; building with the flag off is the cheaper kind of safe. **Corrected 2026-12-07:** it does not remove the switch from the bundle, as this line used to claim. `testToolsOn()` is a function in another module, so the minifier cannot fold the branch away; what the flag does is compile that function to `return false`, and the switch's markup stays in the file behind it, unreachable. Checked in the shipped bundle rather than assumed. The thing to verify before a deploy is therefore the compiled function, not the absence of the words. `CALENDAR_APP_URL` holds **one** value, so pointing it at `https://gyan.expo.app` means a calendar connection started from `localhost:8081` now finishes on the deployed app. That is the trade the founder chose, and it is one command to reverse. The single-value limit is the same thing that will need solving for the phone apps, where the return has to land on `gyan://` instead -- see the mobile note in progress.
- 2026-12-07: **Putting the web app on a new address needs `GYAN_APP_URL` as well as `CALENDAR_APP_URL`, and missing it breaks every server call.** `GYAN_APP_URL` is what `_shared/guard.ts` builds the cross-origin allow-list from, and **all 15 server functions share that guard**. With it still pointing elsewhere, the browser refused every call from `https://gyan.expo.app` with `No 'Access-Control-Allow-Origin' header is present`, which the app reported as *"Gyan could not disconnect that calendar"* -- a message that describes the symptom and hides the cause. The whole demo would have failed, not just Disconnect, because the same guard sits in front of connecting a calendar too. Found by the founder testing Disconnect on the deployed app before filming. Checked after fixing: `gyan.expo.app` and `localhost:8081` are both answered, an unknown origin still gets nothing. Localhost keeps working because `allowedOrigins()` adds it separately unless `GYAN_ALLOW_LOCALHOST=0`. The same secret also builds the links in team invite and recap emails; its code fallback is `https://app.gyantechai.com`, which **does not resolve**, so those links were dead before this and work now. **Still outstanding, and only fixable in the Supabase dashboard:** sign-up confirmation uses `window.location.origin` (`src/lib/auth.tsx`), so `https://gyan.expo.app` has to be added to Auth -> URL Configuration -> Redirect URLs or a new sign-up on the deployed app confirms to the wrong place. It does not affect signing in with an account that already exists.

- 2026-12-07: **Log out moved from the page footer into the account rows, because the founder could not find it.** It had been a secondary button under seven Settings rows and two section headings, on the stated reasoning that logging out should not look like a seventh setting. That reasoning is sound and the outcome was not: opening the deployed app, the founder reported there was no way to log out at all. A way out nobody can find is the same as not having one, so discoverability beats tidiness here. It is now a row with Profile, Plan and usage and Team, and on a wide web window the sidebar also ends in a footer with the signed-in address and a Log out — the first place people look on a web app. The sidebar one is **not** a tab: no selected marker, no brand blue, because it is not one of the five destinations and the sidebar must not say you are somewhere you are not. `NavRow` gained an action mode for the Settings row, which sets `accessibilityRole="button"` instead of `"link"` and draws no chevron, because a chevron promises a screen on the other side. Both are covered by browser scripts at both widths, since the sidebar exists only above `WideBreakpoint` and the two are different code paths.
- 2026-12-07: **The logged-out screens are the one place in Gyan that gets a narrow centred column.** Every other screen uses `Screen`'s 800-point column anchored top-left, which suits a page of content. Log in and Sign up are a form of two fields, and at 800 wide and top-aligned the form sat in the corner of a large empty page — the founder's words were that it "looks plain". They now pass `maxWidth: 440` with `flexGrow: 1` and `justifyContent: 'center'`. `flexGrow` rather than `flex` is load-bearing: `flex` sets a zero basis and lets a short window squash the fields instead of letting the ScrollView scroll them. No glow was added to the card — the brief allows one soft blue glow per screen, beneath the single primary action, and `Button` already documents that rule, so it stays on Log in.

- 2026-12-08: **Which platforms Gyan sends a bot to is rows in a table, not three words in code.** It had been written down in THREE places — `src/lib/meeting-links.ts`, `supabase/functions/_shared/meeting-bot/platforms.ts`, and a `check (platform in ('zoom', 'meet', 'teams'))` on `meeting_bots` — so a platform that started misbehaving could only be switched off by shipping a release, which on a phone means waiting for Apple. `public.meeting_platforms` now holds a row per platform: its name, whether it is on, which links belong to it, how long its waiting room may be, what to tell somebody about getting the bot admitted, what it cannot do, whether its bot can say in the call that it is recording, and whether the founder has really tested it. The table is read by the app and by the server; nobody can write it from a screen, exactly like the `meeting_bot` switch, so changing one is a click in the Supabase dashboard. **The refusal happens in SQL, not only in the screen**: `private.platform_or_raise` is called by both `start_bot_note` and `start_calendar_bot_note` and raises `platform_off`, so a platform that is off cannot be used by anything, including a request made by hand. What this does NOT buy is a sixth platform without a release — the bot service has to support one first — and that is said out loud in the migration's header so nobody expects otherwise.
- 2026-12-08: **The link patterns are data in a small fixed shape, not a regular expression out of the database.** A regex per row would have been shorter. It would also mean a typo in the dashboard could hang the app on every keystroke, and the founder cannot reasonably be asked to write a safe one. A pattern is instead a list of hosts (`exact` or `suffix`) and a list of path rules of exactly four kinds: `prefix`, `query`, `code` (Google Meet's `abc-defg-hij`) and `slug`. A rule may name one host, which is what keeps `app.goto.com/meeting/...` from also matching `app.goto.com/anything`. Two safety rules are in the reader rather than in the data: **a `suffix` host must start with a dot**, or `webex.com` would also match `notwebex.com` and a bot would be sent to somebody else's server; and `slug`'s length is clamped to 64, because it is the one number that reaches a pattern. The worst a bad row can do is stop matching.
- 2026-12-08: **A platform row that does not say `enabled` and `chat_notice` out loud is thrown away whole, rather than guessed at.** Both are `not null` with a default in the database, so a real row always has them; the only way to get here without them is a query that asked for a few columns. Guessing is the dangerous option in both directions: guess `chat_notice` true and the notice everybody in the meeting is owed stops being sent on a platform that cannot carry it; guess it false and somebody is asked to confirm words that are not true. Refusing the row means no link is recognised at all and somebody notices within seconds, which is the better failure. The same reasoning as reading the bot switch as "anything that is not a definite true is off".
- 2026-12-08: **Webex and GoTo Meeting are added; Slack huddles cannot be.** Read from the bot service's own pages on 2026-12-08: those five are the whole list of platforms their meeting bots support. Slack huddles appear only under their desktop recorder — Mac only, audio only — which is a different product Gyan does not use, so "add Slack huddles" is not a thing that can be built, not a thing that was skipped. Neither new platform needs any credential: both say "no setup required", so there is nothing for the founder to create and no new secret. **Every platform costs the same**, $0.50 an hour billed by the second, with waiting-room time charged and a bot that never joins free — so none of this touches the plans table.
- 2026-12-08: **GoTo Meeting is allowed although Gyan cannot say in the call that it is recording, and it gets its own consent wording.** GoTo does not let a bot send chat messages at all, so the notice Gyan says in every other kind of call simply cannot be said there. The founder was shown that gap and chose, out of three options, to allow the platform with a warning rather than refuse it or allow it silently. **The ordinary three lines are not reused with a flag**, because the third of them says "Gyan will also say so in the meeting chat when it joins" and on GoTo that is false; asking anybody to confirm a sentence that is not true is worse than asking nothing. So there is a fourth set of words in `src/content/bot-consent.ts` (`QUIET_BOT_CONSENT_*`, version `q1`) with its own fingerprint, built the same way as the other three and deliberately not sharing a function with them. **Which pair the server demands comes from the platform's row**, not from the request, so a bot sent to a GoTo link with the ordinary consent is refused and so is the reverse. `chatNotice` also decides whether the chat settings are sent to the service at all: sending them to GoTo would get the whole request refused and no bot would go. What is still true on GoTo, and what the wording leans on, is that the notetaker is visibly in the participant list under its own name.
- 2026-12-08: **A failure carries a code as well as a sentence, and the code is coarse on purpose.** The bot service has about seventy sub-codes and warns that the list grows without notice. Every one of them is translated into one of eleven words Gyan owns (`FAILURE_CODES`), which is what lets the app offer the right way forward without a branch per platform. The **sentence** stays precise: a dozen sub-codes keep their own wording, because "the host's settings block outside apps" is true of all of them and useless for any one — "somebody has to approve the request to record" tells a Zoom host exactly what they missed. Both are stored (`meeting_bots.failure_code` beside `failure_reason`), because an old copy of the app knows nothing about codes and must still show the sentence.
- 2026-12-08: **A bot that did not work is no longer a dead end.** It used to show one sentence and stop — true, sometimes even useful, and silent about the fact that the meeting had already happened and the person was probably holding a recording of it in another window. Every failure, and every refusal on the Meeting link screen, now ends with the same three choices: upload a recording, paste a transcript, or record the call yourself. The three are the same everywhere so nobody has to learn a new screen at the moment something has gone wrong, and they are cards rather than links because each needs a sentence — "upload a recording" means nothing until somebody realises the platform already made them one. **The third is left out where it could not work**, because browser recording needs Chrome or Edge on a computer and offering something dimmed in the middle of an apology is worse than offering two things that work. The founder asked for "record with the phone" as the third; recording on a phone is still *Coming soon* in `docs/product-spec.md`, so the honest third option is the browser one, and this entry is where that substitution is written down.
- 2026-12-08: **Two things were wrong on the failed-note screen and were found by looking at a screenshot, not by a test.** The ways-on panel was put at the top of the page, above the reason — so "You can still get a note of this meeting" was read before anybody had been told what went wrong, which is an answer to a question nobody had been asked. It is under the reason now. And the failure panel said *"Your transcript is still here, on the Transcript tab"* and offered **Retry summary** — both plain lies about a bot that was never let into the call, which is the commonest failure there is: it left no words behind, and the retry would have failed the same way every time it was pressed. Both are now conditional on there actually being a transcript. This is the fourth time in this project that a screenshot has caught something every test agreed with.
- 2026-12-08: **`bot_attempts` holds four facts and has nowhere to put a fifth.** The founder asked to see how often a bot really works, per platform. The table holds which platform, what happened, why (Gyan's own code, never the vendor's), when, and whose account — plus a note id with no foreign key, the same choice `audit_log` makes, so a bad attempt can be traced and deleting a note never rewrites history. **No words from any meeting go in it**: no title, no link, no transcript, no participant, no address. A live check in `scripts/db-check/02-behaviour-checks.sql` reads the table's own column list and fails if anybody ever adds a column for more. The success rate is a view in the `private` schema, granted to nobody, read in the Supabase SQL editor: a rate across every account is a number for whoever runs Gyan, not for a customer, and a view the app cannot reach is one fewer thing to reason about.
- 2026-12-08: **Zoom is seeded as Beta, alongside the two new platforms.** `docs/product-spec.md` feature 10 has said since prompt 14 that "Zoom is untested against a real call", and the app never said so. It does now: every platform carries a **Tested** or **Beta** badge beside its name on the Meeting link screen, and Beta says in words that nobody has tested it against a real call yet. Google Meet and Microsoft Teams are Tested because a real call on each one worked. **Nothing moves to Tested except by the founder saying they tested it**, which is the whole point of the word.
- 2026-12-08: **The two copies of the link reader are now compared character by character, not only by behaviour.** They were already run over the same list of links by `__tests__/meeting-links-test.ts`, which catches a disagreement about a link somebody thought to write down. The shared block of both files is now marked and compared exactly, so a change made to one and not the other fails immediately rather than waiting for a link nobody listed. The duplication itself stays, for the reasons it always had: the screen must recognise a link as somebody pastes it, the server cannot trust the screen, and the app must not import the file that sits beside the bot service's addresses and key handling.
- 2026-12-09: **`supabase db push` without `--remote` silently targets a local Postgres, and the founder lost an hour to it.** The CLI (v3) prints `Target: local stack (127.0.0.1:54322) · default; pass --remote for gyan (...)` and then `Local database is up to date` — which reads exactly like success. Nothing reached the project the app actually talks to, so `meeting_platforms` did not exist there, and a perfectly good Zoom webinar link came back as a 400. Two things changed because of it. `docs/testing/prompt-15-5.md` now says `npx supabase db push --remote` and tells the founder to read the CLI's first line. And the message Gyan showed was **wrong in the way that matters**: with no platform rows, `badLinkFor` said "Gyan could not read that as a meeting link", blaming a link that was fine and sending somebody hunting for a typo in it. An empty platform list is not a fact about the link, so it now says "Gyan cannot send a bot to any kind of call just now. This is a problem at our end, not with your link." The same bug produced "Paste the whole link to a **a video call** call" from the sentence builder, which is what made it obvious.
- 2026-12-09: **Two browser scripts had been failing since 2026-12-07 for a reason that had nothing to do with what they test.** The sidebar footer gained the signed-in email address in the log-out change, so `test.a@example.com` appears twice on a wide window: once in the recap dialog's tick list and once in the sidebar. `getByText(..., { exact: true })` then matched both and Playwright refused in strict mode. **This is the fifth time a locator matching more than one thing has cost time in this project**, and the project's own rule already says what to do: press and assert by `testID`, and use words only for the thing actually being asserted. `recap-dialog` and `settings-profile-email` are new names, both registered in `__tests__/test-ids-test.ts`, and both scripts now look inside one element rather than across the whole page. The failures were real and pre-existing, not flakiness — they reproduce on a clean checkout of `main`.

- **2026-12-09: A five-day-old app server is a real failure mode, and the doc now says so.**
  A good Webex link was refused with "Paste the whole link to a Zoom, Google Meet or Microsoft
  Teams call." Nothing was wrong with the link, the patterns or the database: the `npx expo start`
  process had been running since 4 December and was still serving the app as it was before the
  platform table existed. The sentence itself was the clue — the new app builds that list from the
  table and would have named five platforms. `docs/testing/prompt-15-5.md` now opens with
  restarting the app server, and its troubleshooting table keys on **how many platforms the
  message names**, because that one count tells old app from new without looking at anything else.

- **2026-12-09: "In the call" is its own stage, and it shares a rank rather than renumbering.**
  A notetaker joined a real GoTo Meeting — the first time a Gyan bot had ever been inside a call —
  and the note went on saying "In waiting room", under a heading asking the founder to let in a
  bot that was already in the room with them. The bot service's "in the call, not recording yet"
  status was being read as `joining`, which ranks BELOW `waiting`, so `record_bot_phase` threw it
  away as a step backwards: exactly what that function is built to do, and exactly the wrong thing
  to tell it. Their own page says to prefer that status as the signal that a bot has entered the
  meeting; Gyan had it ranked as meaning the opposite.

  **This is not cosmetic.** On Zoom that stage is where the HOST is asked to allow recording, with
  about a minute to answer. Telling somebody to go and admit a bot at that moment points them at
  the wrong window while the prompt they actually have to answer times out.

  The new phase `joined` **shares rank 1 with `waiting`** instead of renumbering every rank — the
  same choice 20261204100000 made for `scheduled`, for the same reason: renumbering means
  rewriting history to buy nothing. One clause names `waiting` -> `joined` as allowed. The reverse
  is not: a bot in the call does not go back to the lobby, however late the event arrives.

  Two things nearly went wrong quietly and are now covered by live checks: `bot_recording_ready`
  only moves a note whose status is in its own list, so a note left in the new status would have
  had its audio arrive and sit there for ever; and the four "a bot still in a call" lists that the
  hour caps read would have stopped counting it, so two bots could be sent on one bot's allowance.

- **2026-12-09: `meeting_platforms.record_advice`, and why only Zoom has one.**
  `admit_advice` answers "how does the bot get in". The new column answers the question that only
  exists now there is a stage between getting in and recording: "it is in — so what now?" It is
  null on Google Meet, Teams, Webex and GoTo, where the honest answer is "nothing, it is about to
  record" and the app says that for itself. Zoom is the one platform that stops and asks the host
  a question at that moment, so Zoom is the one row with a sentence — and the orange edge, which
  means "still to do" everywhere in Gyan, now appears at this stage on Zoom alone.

- **2026-12-09: Gyan records from the moment the bot is in the call, not from when the service
  notices a person.** The founder's GoTo bot joined, was visible in the participant list beside
  them for the whole meeting, and never recorded a second. The bot service's `start_recording_on`
  defaults to `participant_join` — "Bot will start recording when the first participant joins the
  call. If a participant is already present when the bot joins, the bot will automatically start
  recording." GoTo is the newest platform they support and evidently does not report the people in
  a GoTo call the way the others do, so as far as the service was concerned no participant ever
  joined. Gyan now sends `start_recording_on: 'call_join'` on **every** platform, for both pasted
  links and calendar bookings: the bot is in the call, so it records. That is what a notetaker is
  for, the consent was given before the bot was sent, and it depends on nothing being detected.

  Also set `automatic_leave.in_call_not_recording_timeout` to **300 seconds**. Their default is
  3600 — a full hour of bot time, charged by the second and taken off the account's allowance,
  for a bot achieving nothing. Five minutes is generous even for Zoom, where the host gets about
  sixty seconds to answer the recording prompt, and it means somebody finds out while they are
  still in the meeting.

- **2026-12-09: "nobody let Gyan in" and "Gyan got in and never recorded" are different
  failures.** `timeout_exceeded_in_call_not_recording` and
  `timeout_exceeded_recording_permission_denied` were both filed under `not_admitted`, so the
  founder — who had watched the notetaker sit in their participant list — was told nobody had
  admitted it and sent to look at a waiting room that had never been the problem. They now carry
  a twelfth code, `never_recorded`, and sentences that start by saying the bot **was** in the
  meeting. Everything that really is about being let in (`bot_not_accepted`,
  `timeout_exceeded_waiting_room` and the two kicked-out codes) still says what it always said.

- **2026-12-09: a phase list written as `not in (...)` is a list that gets missed.**
  `bot_for_stop` decides whether a bot can be told to leave, and it is the only one of these
  lists written as a refusal rather than a permission — so when every "a bot still in a call"
  list gained the new `joined` phase that morning, a search for the phases they allow did not
  find it. The founder pressed **Stop recording** on a bot sitting in their meeting and was told
  "That bot has already finished." Everything else that day was Gyan describing a bot badly;
  this was Gyan refusing to get one out of somebody's call when they asked. The db-check now
  turns that handle for all four live phases and for a finished bot.

- **2026-12-09 (later the same day): Zoom is Tested too, so no platform is Beta any more.** The
  founder tested Zoom after the other four, and it worked. That completes the set: all five
  platforms have had a real meeting held on them, a notetaker sent to it, and a note with a
  transcript come back. Zoom had been Beta the longest — `docs/product-spec.md` feature 10 said
  "Zoom is untested against a real call" from prompt 14 until this day.

  **The Beta path is kept alive on purpose.** No real row uses it now, which quietly removes a
  whole case from the tests: the grey badge and the line saying nobody has tried this one. That
  is exactly what the next platform will show on its first day, so `rowsWithBeta` makes a row up
  and both the Jest tests and the browser scripts go on exercising it. A thing nothing exercises
  is a thing that stops working without anybody noticing.

- **2026-12-09: Webex and GoTo Meeting are Tested. Zoom is not.** *(Superseded the same day by
  the entry above, when Zoom was tested as well. Kept because the reasoning is still the rule.)* The founder held a real meeting
  on Google Meet, Microsoft Teams, Webex and GoTo Meeting, sent a notetaker to each, and got a
  note back from every one. That is the only thing that moves a platform off Beta — not a passing
  test, not a careful reading of the vendor's pages, and not the fact that we shipped it. Four of
  the five now carry the green badge.

  **Zoom was not among the four, so Zoom keeps saying Beta.** It is also the platform with the
  most left to go wrong: the only one where recording needs the host to answer a prompt inside
  about sixty seconds, and therefore the only one where the new "In the call" stage carries the
  orange edge. A wrong badge there would cost somebody more than anywhere else.

  The badge lives in `meeting_platforms.maturity`, so this was a one-line `update` in a migration
  rather than a code change — the founder could have done the same thing in the dashboard. The
  drift test in `__tests__/meeting-links-test.ts` now replays the seed and every later migration
  in file order to work out what the database would actually say, because the seed is only where
  a platform starts.

- **2026-12-09: "Getting the recording" takes 30 to 45 seconds, and that is the bot service, not
  Gyan.** The founder asked. Between the call ending and the note moving on, the service is
  assembling the audio and handing it over; Gyan is waiting for one webhook and has nothing to
  poll faster. It does not come out of anybody's bot hours either: `bot_recording_ready` bills
  `recording_seconds`, which is time the bot spent recording, and the bot has already left.

- 2026-12-10: **The mind map is drawn when somebody asks for it, not for every note.** `docs/data-model.md`
  step 3 had said since the first week that Claude writes the map alongside the summary. Building it
  made the cost real: a map of a one-hour meeting is about 3 cents of Claude, roughly the same again as
  its summary, and most notes are never opened as a map at all. The founder chose on-demand on
  2026-12-09. So the Mind map tab has a real empty state with a **Draw the map** button that says what
  pressing it will do before any money is spent, the map is saved once and then free to reopen, and
  `docs/data-model.md` step 3 was corrected rather than left saying something the code does not do. The
  alternative, drawing one with every note, buys instant maps for roughly double the AI cost of Gyan.
- 2026-12-10: **A map that fails leaves the note alone.** This is the one place the mind map's three
  database functions differ in shape from the summary's, which they otherwise copy. `fail_summary` sets
  the note to Failed and writes an error onto it, because there the summary IS the note. `fail_mind_map`
  lets the lock go and does nothing else: a note whose map could not be drawn still has its summary, its
  transcript, its to-dos and its chat, and telling somebody their note failed because a picture of it
  did would be false. Drawing a map also never changes the note's status at all, so a Ready note stays
  Ready and Home does not start polling it every three seconds because somebody opened a tab. Both are
  held down by live database checks rather than by habit.
- 2026-12-10: **One map per note per language, and a map is written rather than translated.** `mind_maps`
  has always had a `language` column; a unique index on (meeting_id, language) is what makes Draw it
  again replace a map instead of piling a second one beside it. A teammate who reads Hindi gets a Hindi
  map drawn for them rather than an English one put through the translator -- the labels are one to five
  words each, so translating would cost about the same as writing and would be a worse map. That is why
  the More menu's Translate row is off on this tab, with its own reason, different from the Chat tab's.
- 2026-12-10: **The map is drawn with plain views, not `react-native-svg`.** Elbows between boxes are
  three thin `View`s each. Adding SVG would mean a native module, which means rebuilding both phone apps
  and browser scripts that cannot drive what it draws -- the same reasoning that made the date range
  calendar hand-built (2026-11-21) and the export zip hand-written (2026-11-21). Views also give touch
  targets and screen-reader labels for free, which a drawing surface does not.
- 2026-12-10: **Left to right, not radiating from a centre.** Every other mind map product draws coloured
  branches fanning out from a middle. Labels are words, words are wide, and a phone is 390 points across:
  a radial map at that width either overlaps itself or turns its labels on their side. Rows down the page
  also give a screen reader an order that means something -- the order things came up in the meeting,
  which is said once under the map rather than repeated as a time inside all forty boxes.
- 2026-12-10: **Depth is shown by weight, not by a card.** Three levels get three surfaces: the main
  topic in heavier type, a branch as glass with a 2 point brand-blue left edge (the device a highlighted
  transcript line already uses), a leaf as quiet text on a hairline. Drawing all three as identical
  rounded glass cards was the easy thing and would have thrown away the one piece of information the map
  exists to carry. The **number of hidden branches** sits in the disc rather than a plus sign, because a
  number says whether opening it is worth the tap.
- 2026-12-10: **A map opens fitted to its window, and will not shrink below 75%.** A three-level map is
  about 670 points wide against a phone's 340, so opening at full size shows the main topic and half of
  one branch. Fitting it means 50%, and at 50% a 14 point label is 7 points, which is looking at a
  diagram of some words rather than reading them. So it fits as far as 75% and then stops, and the rest
  is dragged into view. Scaling is from the **top left**, not the middle: about the centre, a map wider
  than its window slides sideways as it shrinks and pushes the main topic off the left edge. That was
  visible in the first help screenshot and in nothing else.
- 2026-12-10: **Zoom has buttons, not only a pinch.** A map that can only be zoomed by pinching cannot be
  zoomed with a mouse, by somebody who cannot pinch, or by a browser script. The percentage is shown
  beside them, which is information (you know how far out you are) and is also what lets a test assert
  that zooming did something.
- 2026-12-10: **`TabBar` was missing `flexShrink: 1`, and four tabs found it.** A wrapping row inside
  another row keeps its full content width and pushes the whole page sideways, because wrapping never
  gets a chance to happen. It is the identical one-line fix the note page's pill row needed on
  2026-11-19 and it was invisible with three tabs, which fit. The Mind map tab made four, and a browser
  script measured 9 points of sideways scroll on a 390 point phone. The spacing went with it: 16 points
  between tabs and 4 either side measures 327 against 358 available, where the old spacing measured 399.
  Found by a script and a screenshot, not by reading the code.
- 2026-12-10: **`summarize` only knew 16 of Gyan's 25 languages, since 2026-11-30.** Found while giving
  the mind map its own copy of that list. Gyan grew from 16 languages to 25 on 2026-11-30 -- nine of them
  Indian languages, added because a Malayalam meeting came back as English nonsense -- and the copy
  inside the summarize function was not part of that change. `languageName('ml')` handed back `'ml'`, so
  the summary prompt for a Malayalam note said **"Write all text in ml."** rather than naming the
  language. Both lists are fixed and both are now exported, so `__tests__/languages-test.ts` holds all
  six copies to the app's own list instead of four of them.
- 2026-12-10: **The embedding model is OpenAI `text-embedding-3-large`, asked for 1024 of its 3072
  numbers, and it was chosen on privacy rather than on price.** Four were compared by reading each
  vendor's own pages on the day. OpenAI says plainly that it does not train on API data by
  default, keeps inputs 30 days at most, offers zero data retention and will sign a BAA. **Voyage
  was cheaper — free at Gyan's size — and claims better quality on other languages, and was turned
  down**: its FAQ describes an opt-out from "Voyage storing and using their data for future model
  training", which is the same shape Deepgram's default had when that was found on 2026-11-21, and
  its terms of service and security pages both returned 404, so the BAA question could not be
  answered at all. Gemini's free tier trains on your data and its paid tier publishes no retention
  figure. **Cost decided nothing**: about a sixth of a cent per hour-long meeting, against 31 cents
  for Deepgram and 4 to 6 cents for the Claude summary on that same hour. 1024 numbers rather than
  3072 because Postgres indexes a `vector` of up to 2,000 directly and above that needs a
  `halfvec` cast in the index for ever, and because 4 KB a passage against a 500 MB free database
  is about 3,000 hour-long meetings of room. What asking for fewer costs in quality is not
  something OpenAI publishes, and **no vendor publishes anything at all about Malayalam, Tamil or
  the other Indian languages Gyan offers** — that is written down as a thing to measure rather than
  a thing to claim, and the checklist asks the founder to try one.
- 2026-12-10: **Searching by meaning is a second mode on the Search tab, not a sixth screen.** The
  founder chose it over one blended box and over a separate screen. A separate screen would have
  been the least risky and is the kind of thing people find confusing — two places that search the
  same notes differently. One blended box would have been simplest to use and takes away a
  guarantee somebody hunting an exact phrase is owed: that only exact matches come back. Two tabs
  say which kind of searching is happening, and **which one you were in is part of the address**,
  beside the search and the filters, because a link to a search is only a link to that search if
  it says which search it was.
- 2026-12-10: **The filters row is one component shared by Home and Search, not two copies.** It
  was written inside Home, which was right while Home was the only screen with filters. A copy
  would have been free to drift in its wording, its spacing or which filters it offers, and nobody
  would have noticed until somebody filtered on one screen and got different results on the other.
  Extracting it found a real bug on the way: `filterCount` takes resolved filters, and a
  `ViewState` fits that type well enough for the compiler while having no `from` at all, so
  passing the view straight in counted every date filter as no filter. It type-checked and it was
  wrong, which is the worst combination.
- 2026-12-10: **Ask finds passages by meaning blended with words, and falls back to the old
  keyword search rather than failing.** An account with nothing indexed yet — which is every
  account between deploying this and running the backfill, and any note made in the last few
  minutes — gets exactly what Ask did before: the best four whole notes by keyword. Ask must never
  get worse because something new was added behind it, and the fallback has its own test. Trimming
  to fit now drops the lowest-ranked **passage**, whole, where before it dropped a whole note —
  which cost a whole meeting to save a few hundred words.
- 2026-12-10: **The two searches are blended by Reciprocal Rank Fusion, not by one score.** A
  cosine distance and a `ts_rank` are not on the same scale and never will be, so adding or
  weighting them means tuning two numbers that mean different things against each other. Ranking
  each list and adding `1/(50 + rank)` from each needs no tuning at all. It is the shape
  Supabase's own hybrid search guide uses.
- 2026-12-10: **`find_chunks` and `find_ask_chunks` are `security invoker`**, like `find_notes`
  and for the reason written down on 2026-11-21: the caller's own Row Level Security is what keeps
  accounts apart, which is stronger than a check the function makes, because it cannot be edited
  later into seeing more than the person can. Both also check `is_account_member` out loud, which
  keeps the house argument that the database decides.
- 2026-12-10: **Every pgvector type and operator is written out in full.** With `set search_path =
  ''` pinned on every function here, an unqualified `<=>` does not resolve — and it fails when
  somebody searches, not when the migration is applied. So the column is
  `extensions.vector(1024)`, the index is `extensions.vector_cosine_ops`, and the comparison is
  `OPERATOR(extensions.<=>)`. A test reads the migration with its comments stripped and fails on
  a single bare operator.
- 2026-12-10: **A search over-fetches and asks pgvector to keep looking.** An index scan finds the
  nearest N rows and the filters are applied afterwards, so a search of one account on a table
  holding every account's passages can come back with fewer rows than it asked for — pgvector's
  own documentation warns about exactly this shape, and Row Level Security is exactly this shape.
  Both halves of the blend fetch four times what is wanted, and `hnsw.iterative_scan` is
  **attempted and not insisted upon**: it needs pgvector 0.8 or later and an older version on the
  hosted project would otherwise make every search throw.
- 2026-12-10: **`npm run check:db` runs on `pgvector/pgvector:pg17` now, not `postgres:17-alpine`.**
  A stock Postgres image does not ship the extension, so with the old image the first migration
  fails and not one of the 219 checks runs. Same Postgres 17, built by the pgvector project.
- 2026-12-10: **`chunks.first_segment_id` is text, not a uuid.** It holds the line a passage
  starts at, which is what opens a note at a moment — and a pasted-text note has no transcript
  lines at all, only paragraphs with made-up ids like `p1`. A uuid column would have quietly
  excluded every pasted note from being opened in the right place, with nothing failing anywhere.
- 2026-12-10: **The embedding model and its size live in `_shared/embeddings.ts`, not in
  `embed/settings.ts`.** Two functions need them, and a vector size that disagreed with itself
  between them would write numbers no search could read, with nothing saying so — searches would
  simply return nothing for ever. `embed/settings.ts` re-exports them, so that is still the one
  file to look in, the same way `recap/settings.ts` re-exports the sending address. **A function
  CAN import across function folders** — `bot-webhook` imports `../bot/` and has been used against
  real meetings — so this is about there being one copy of a number, not about what will deploy.
  A first attempt at this wrote the opposite into a comment and a test; both were corrected.
- 2026-12-10: A structured-output schema may state the SHAPE only, never a LIMIT. Claude's json_schema format takes types, `required` and `additionalProperties: false`; array counts (`maxItems`), number ranges and string lengths are refused, and an object without its own `properties` and `additionalProperties: false` is refused too. Either one fails the WHOLE request with a 400. The mind map schema had both faults, so every mind map failed from the moment it shipped. Limits are now said in the prompt and enforced in `parseTree`, and `__tests__/mind-map-claude-test.ts` walks both MIND_MAP_SCHEMA and SUMMARY_SCHEMA to keep it that way. The lesson is the test, not the schema: the old test asserted `maxItems` was PRESENT, so it pinned my guess about the API and passed while every real call was rejected.
- 2026-12-11: **A phone records to ONE file and uploads it afterwards; it cannot do what the browser does.** A piece from a browser's `MediaRecorder` is a literal slice of one stream, so the pieces glue back together as they are made and go up every five seconds while the call is still running. `expo-audio` writes an MPEG-4 file, and an MPEG-4 file is only readable once the recorder closes it -- a half-written one has no index and cannot be played or transcribed. Neither iOS nor Android offers a format that is both compressed and safe to cut, and there is no audio muxer available, so this is a constraint rather than a preference. The brief's rule, "never lose a recording because of a failed upload", holds completely: the file sits in the document directory (which Expo's docs say the system does not clear, unlike the default cache directory) until every piece is in the bucket, and **Finish it** on Home re-cuts the whole thing. What it does NOT protect against is Gyan being killed mid-recording, which is said plainly in the help text rather than hoped over, and is the reason the background permissions are asked for at all.
- 2026-12-11: **The longest recording is 195 minutes, and that number is about the store rather than about a customer.** At 32 kbps mono the file reaches the 50 MB the bucket allows after about three and a half hours. The cap is set below that with room to spare so the byte limit can never be the thing that surprises anybody: whatever plan somebody is on, the limit they meet is their own `plans.max_meeting_minutes` (60 on Free, 180 on the stand-in Pro). `MAX_RECORDING_FITS` and a test keep the two in step, because raising the bitrate without raising the cap would show up as a three-hour recording that records perfectly, uploads most of itself, and is refused by the bucket at the last piece. 32 kbps mono matches what the browser recording has used since 2026-11-30, so the two paths sound alike and the founder's judgement of one carries over.
- 2026-12-11: **One table with a `kind`, not a second near-identical one.** `browser_recordings` was given a side table on 2026-11-30 with the reasoning that every column on it "is meaningless for an upload, A PHONE RECORDING and pasted text" -- that sentence named this feature, and all twelve columns turn out to mean the same thing for both. A `phone_recordings` table would have meant five duplicated functions, a second read rule, a second entry in the table list three tests assert, and two copies of every behaviour check, to hold the same columns under a different name. So the table keeps its historical name with a table comment saying what it now holds, and `record_recording_part`, `finish_browser_recording`, `browser_recording_ready` and `fail_browser_recording` were not touched at all: they key on the meeting id and do not read the kind. `create_note` was not touched either, for the reason given on 2026-11-30.
- 2026-12-11: **The confirmation is asked ONCE per person, and the reminder every time.** The founder's choice, and narrower than the browser recording's "before every single one". The reasoning for the difference: with a browser recording nothing in the call reveals it, so each recording is a separate thing somebody could forget they were doing; here the phone is on the table in front of everybody. Asking somebody to re-read four paragraphs while a conversation is already running buys nothing and in practice trains them to tap through it. So the full wording is remembered against the **person** in `consent_records` rather than against the device -- somebody who agreed on their iPhone is not asked again on an Android -- and every Record screen afterwards leads with the one line that is worth saying every time. Every recording still sends its version and fingerprint, and `join-recording` checks the pair per kind before queueing a note, so no recording exists without a consent behind it. It needed **no new SQL**: `consent_records` has had a "Read own consent records" rule since 2026-11-20, so an ordinary read already answers the question safely, and the `has_consent` function the plan called for would have been a second way to do something the database already does.
- 2026-12-11: **The confirmation is written down BEFORE the microphone is asked for, and a confirmation that cannot be written down stops the recording.** Unlike the sign-in notice, which is allowed to fail quietly because being unable to reach the server must not stop somebody using the app, this one is the thing that makes recording allowed. If the microphone came first, a first recording could begin while the record of the confirmation was still in flight -- and if that write then failed there would be a recording with nothing behind it, which is the one outcome this feature must not have.
- 2026-12-11: **No three-second listen before the timer starts, which the browser recording does.** There, a silent tab is the commonest failure and three seconds costs nothing because the call is already running without Gyan. Here the conversation is in the room and those three seconds are real words nobody gets back. So recording starts at once, the meter is live, and if nothing is heard for ten seconds the screen says so quietly and never blocks. A recording of a quiet room is still a recording.
- 2026-12-11: **`enableBackgroundPlayback` is turned OFF in the expo-audio plugin, and it defaults to on.** Leaving it would add `FOREGROUND_SERVICE_MEDIA_PLAYBACK` and a media-playback service to the Android build and the `audio` background mode to iOS for a reason Gyan does not have -- it plays no audio at all. Both stores ask what each of those is for, Google Play on a form and Apple under guideline 2.5.4, and the only honest answer would have been "nothing". `enableBackgroundRecording` is on, which is what makes recording survive the screen locking, and it is the thing that cannot work in Expo Go: Expo's docs say plugin options "cannot be set at runtime and require building a new app binary".
- 2026-12-11: **The plan's length limit goes to the operating system, not to a JavaScript timer.** `record({ forDuration })` is counted by the recorder itself, and Expo's docs say time spent paused does not count towards it. A phone throttles timers when the screen is off, which is exactly when a long recording is running, so the screen's own clock is the quick path and this is what actually holds. The database's verdict on every piece that lands is still carried back, as it is for the browser, and `finish_transcription` remains the final backstop.
- 2026-12-11: **Three bugs the tests found before the founder could, and what each one teaches.** (1) `useMicRecorder` returned a fresh object every render and the Record screen's timer effect lists it as a dependency, so the effect rebuilt its one-second interval on every render and its own `setState` caused a render -- an endless loop that on a phone is a flat battery during the one feature where the battery matters, and that showed up as a Jest suite which never finished. Both halves now hand back one object for the life of the screen. (2) Both new files reached for `expo-file-system` through a dynamic `import()`, which throws outright under Jest and is a hazard in other bundler configurations; static imports, and jest-expo turns out to supply a working file system, so the piece store is now tested against real writes. (3) A phone piece is two megabytes, not five seconds: left on the browser's `pieces x 5` arithmetic a twelve-minute recording would have been written down as fifteen seconds long, with nothing anywhere throwing, and every screen showing a note's length would have been wrong.
- 2026-12-11: **Three more the browser scripts found, all of them about what somebody is told.** (1) A `MicError`'s `message` is its CODE, and the screen printed it, so somebody who tapped "Don't allow" was shown the single word **denied**. (2) `askForMicrophone` on the web returned 'granted' without asking anything, on the reasoning that `getUserMedia` is both the request and the start -- so the NOTE was made first and the refusal discovered afterwards, leaving somebody who said no with a note sitting at Recording for ever, on Home, with nothing in it. It now really asks and stops the track immediately; and anything that fails after the note exists now fails the note rather than abandoning it. (3) The **Finish it** card refused to go on when `uploader.state().uploaded === 0`, which counts the pieces sent in this sitting and not the pieces already in the bucket -- so a phone recording being finished from another device was told "nothing had reached Gyan yet" over a recording that was almost all there. The server is the only thing that knows what is really in the bucket, and `joinRecording` already answers plainly when there is nothing to join.
- 2026-12-11: **A test that passes for the wrong reason is worse than no test, twice over in this round.** The browser script asserting "the confirmation is written before the note" looked for a `record_consent` call before `start_browser_recording` -- and signing in writes its own consent record, version `v1`, so the assertion passed whether or not the Record screen wrote anything at all. It is now filtered to the phone wording. Separately, `jest.requireMock('expo-audio')` and `import * as Audio from 'expo-audio'` hand back DIFFERENT objects: the test reset its own copy's call list and watched the screen push calls onto the other one, so every assertion about what the recorder was asked to do matched an empty list against an empty expectation. The test now imports it the way the code does.
- 2026-12-11: **The Record screen leads with the instruction, not with a description.** The first version put "Gyan records the people in the room with you and writes up what was said" under the title -- which the card they had just tapped had already told them -- and left the one sentence that asks something of them four elements lower in the same grey as everything else, under a section heading reading "This note" that labelled a single optional field. The frontend-design skill names both as tells: a label that earns nothing, and copy that does not do exactly one job. The lead is now **"Tell everyone in the room that you are recording, before you start."**, the heading is gone, and the screen is three things: the instruction, an optional title, and the button.
- 2026-12-11: **How long a recording may be is said before it starts, not only five minutes before it ends.** The screen already warned at five minutes out and stopped cleanly at the limit, keeping everything recorded so far, so nothing was ever lost. But somebody about to record a ninety-minute meeting on the Free plan should find that out before they start it rather than at minute fifty-five of a meeting they cannot hold again, and the brief asked for them to be warned about the longest recording rather than merely handled at it. It is one quiet line under the button, from `lengthNote()`, and it says **nothing at all** when the plan does not limit length: a sentence about the 195-minute ceiling would be true, useless, and about the size of a file rather than about them.
- 2026-12-11: **On a phone, nothing uploaded is NOT a failure, and that was a real hole.** Since prompt 14.6 a recording whose pieces never reached the bucket has been failed with "Gyan did not get any sound", which is right in a browser: the pieces go up every five seconds, so none arriving means the audio never left the tab. On a phone it is the exact opposite. **A phone does not upload until Stop**, so somebody who recorded an hour with no signal has uploaded nothing BY DEFINITION, and the entire recording is sitting on the device untouched. Failing the note there would have been wrong twice over: it tells them their meeting is lost at the moment it is completely safe, and a failed note is not offered by **Finish it** on Home -- so it would also have taken away the only way to send it. The note is now left exactly as it is, at Recording, and the screen gets its own stage (`later`) with the record-orange edge Home already uses to mean "this wants something from you" rather than a red border over the word failed.
- 2026-12-11: **`listUnfinished` offers a phone recording with no pieces uploaded, and a browser one still needs at least one.** The same asymmetry, in the other half of the fix. "Something worth joining" means different things on the two machines: for a browser recording, no pieces means nothing anywhere, and offering to finish it would be offering somebody an empty note (the 2026-11-30 reasoning, which stands); for a phone it means the whole file is still on the device. The person who most needed that card was the one the filter excluded.
- 2026-12-11: **Three traps in the test harness itself, all of the same family: a stand-in that is subtly not the real thing.** `jest.requireMock('expo-audio')` and `import * as Audio from 'expo-audio'` hand back DIFFERENT objects, so a test reset one copy's call list and watched the screen write to the other. `mockReset()` strips a mock's implementation as well as its calls, so `failRecording` came back returning `undefined` rather than a promise and the screen's `.catch` threw on it -- the same shape as the Supabase builder on 2026-11-20. And Playwright's `getByRole(role, { name })` matches by **substring**, so `{ name: 'Record' }` also found "Record meeting"; it needs `exact: true`. None of the three is a bug in Gyan, and all three made a test say something other than what it claimed to.
- 2026-12-11: **Do not install a package while the browser suite is running.** `npx expo install expo-asset` was run during a 48-minute full run and changed `node_modules` under the live Metro server, which died at test 417 and took 83 screenshot tests with it -- every one reporting `ERR_CONNECTION_REFUSED`, which reads exactly like a broken feature. The 416 tests before it had two real failures and both were genuine. Worth writing down because the failure is loud, looks like code, and is entirely self-inflicted.
- 2026-12-14: **Home takes the Sleek drawing's four quick filters, and a lit pill stands in for the chips it would repeat.** `docs/design/sleek/main-screens/home.png` put a row of pills where this app had one **Filters** button, and the four it chose -- All, Needs you, Working, Ready -- are the filter sheet's four commonest answers. They now sit in `filter-bar.tsx`, which means **Search gets them too**, because that bar is shared on purpose and a second copy would drift. Each pill REPLACES the others rather than adding to them: they all answer one question, what kind of note am I looking for, and two answers to one question is a filter nobody can read back. Dates, sources and the search words are untouched. Two details worth keeping: a lit pill hides the chips it would repeat, because tapping **Working** otherwise drew seven chips for one tap; and the pills' spoken names are "Show notes that are ready", not "Ready", because the sheet behind the bar has a Ready checkbox and every row has a Ready badge, and three unrelated things answering to one name cannot be used by voice.
- 2026-12-14: **A note sitting under Today or Yesterday says the hour, not the date.** The drawing showed "14:00" where the app showed "Dec 14, 2026" under a heading that already said **Today**. The full date there repeats the heading and tells nobody anything; the hour is the fact that was missing. Only `note-list.tsx` knows which heading a row sits under, so it passes `underDayHeading`, and only Today and Yesterday get it -- every other heading is a week or a month, and an hour under those would be the lie in the other direction. A searched list has no headings at all, so it keeps the date.
- 2026-12-14: **Three things in the Sleek drawing of Home were refused, and why.** (1) It sets each row's meta as "14:00 · Zoom", joining two facts with a middle dot -- which the 2026-11-18 entry names as a tell of generated design, and which `home-screen-test.tsx` has guarded with an assertion ever since. The date and the source stay two pieces of text. (2) It shows a usage line on every visit. `usage-line.tsx` deliberately says nothing until the month is nearly spent, because the count is the least important thing on the screen for all but the last meeting of the month; the meter lives on Settings → Plan and usage. (3) It drops the **New note** button and leans on the centre tab. `docs/product-spec.md` asks for the button, so it stays. A drawing is an argument, not an instruction.
- 2026-12-14: **The Record screen's one control is a disc, not a pill.** `Button` grew a `round` prop and only Record uses it. A record control has been a circle since tape, and the Record screen exists to press one thing; drawn as a pill it was a button among buttons on a screen with no other buttons. This is the same argument `level-meter.tsx` makes for drawing a meter as a ladder rather than a bar -- the vernacular of the thing being built is where the shape comes from. It does not break the design rules: a disc is 999px radius with equal sides, and the fill is still `Colors.record`. It earns the blue glow the rules give "the single main button on a screen", because being the only thing its screen is for is the test, not the colour underneath. Centred on a phone, left on a wide window with everything else on that edge. Came from `docs/design/sleek/main-screens/record.png`.
- 2026-12-14: **Upcoming meetings is a door below the five ways in, not a sixth way in.** `docs/product-spec.md` asks for five choices on New note and the screen drew six identical cards, so the sixth borrowed the weight of a thing you can do to this note -- and it does nothing to this note at all. It is where you say which meetings in the weeks ahead Gyan should join, so it is now a `NavRow`, the door component the rest of the app uses. On a 390-wide phone this also brought the whole of the list, the bot hours and the meetings meter above the fold; the sixth card used to push them off. It stays absent rather than dimmed when no calendar is connected, which is unchanged.
- 2026-12-14: **Four more things the Sleek drawings asked for were refused, each because the code already says why.** (1) **Numbering the four consent lines.** `record.tsx` says "Four lines rather than a list ... Nothing here is in an order" -- the first three are facts and the last is the thing being confirmed, and numbers promise a sequence that is not there. (2) **The plan's length line above the button.** `phone-recording.ts` puts it under the button on purpose: a fact worth knowing once, not a banner on a screen whose job is one orange button. (3) **The meetings meter at the top of New note.** `new-note.tsx` moved it down on purpose, because it "put a number nobody came here for between the title and the only thing to do". (4) **Drawn icons on the choice cards.** The 2026-11-24 entry settled that icons are the system's own on phones and absent on the web; drawing our own needs an icon strategy, not a card.
- 2026-12-14: **Every `Pressable` comes from `src/components/ui/pressable.tsx`, because NativeWind throws away a style written as a function.** Found on the founder's own phone on the first day Gyan ever ran on one: every Settings row had lost its layout, the `›` sitting on its own line at the far left instead of on the right. NativeWind's JSX runtime swaps React Native's `Pressable` for its own (`react-native-css-interop/dist/runtime/components.js` calls `cssInterop(Pressable, ...)`), and the replacement understands a style written as an OBJECT or a LIST but silently discards one written as a FUNCTION -- the only form React Native offers for styling a control differently while a finger is on it. Measured off the screenshot: the hairline divider beside each row, a plain `View`, was at exactly the right 32 points, while the row's own text sat at 16 and had no `flexDirection` at all. Sixteen controls across thirteen files were affected. **The web app was never wrong**, because react-native-web resolves the function itself, which is why every screenshot in `docs/help/images/` is correct and why nothing in a browser could ever have shown this.
- 2026-12-14: **The reason no test caught it is one line inside NativeWind, and it is the part worth remembering.** `wrap-jsx.js` reads `if (process.env.NODE_ENV !== "test") require("./components")` -- so the swap does not happen under Jest, and all 2,625 tests were exercising a component no phone runs. This is the same shape as the font-weight bug in `body.tsx`, where "the web hid it, because a browser will happily fake a bold", and the same shape as the 2026-12-01 pipeline bug: something that is true everywhere a test can look and false in the one place that ships. `__tests__/pressable-test.tsx` turns the swap ON and is the only test here that does. It also pins the bug itself, asserting that react-native's own Pressable still loses the style -- so when NativeWind 5 fixes it that test fails, which is the signal to delete the wrapper rather than carry it for ever.
- 2026-12-14: **The press state is worked out in our own component rather than with NativeWind's `cssInterop={false}` escape hatch.** The escape hatch is real, is in NativeWind's own `wrap-jsx.js`, and was tried and works. It was rejected because of how it works: it deletes a prop by mutating the props object before React sees it, and the React Compiler is turned on in this project (`app.json experiments.reactCompiler`) and can hand back the same props object on a later render -- a deletion that has already happened does not happen twice, and the failure would be a control that styles itself correctly on first paint and loses everything on a re-render. The wrapper instead hands the function a `pressed` flag of its own and passes an ordinary object down, which depends on nothing but React Native. The timing is React Native's own, which sets its internal flag inside the same `onPressIn`/`onPressOut` handlers it then calls ours from, and like React Native it only re-renders for a caller that asked for the flag. `hovered` is passed too, because leaving it out would make the flag a lie rather than merely always false.
- 2026-12-14: **All 33 files that import `Pressable` were switched, not only the 16 that were broken.** A rule with an exception in it is a rule somebody has to hold in their head, and the next person adding a screen will not have read any of this. The change is one import line per file and nothing else -- 66 insertions, 33 deletions, no other line touched -- and a test walks `src/` and fails the build if anything imports `Pressable` from react-native again. This is the lesson `body.tsx` already wrote down after the same class of bug hit eleven places: centralise the thing that is easy to get wrong, and let a test hold the rule.
- 2026-12-14: **The CONTAINER a recording is in comes from the recorder's own mime type, never from the KIND of recording.** The founder's first real recording failed with "Gyan did not get any sound from that recording" over a recording that was sitting in the bucket. The two questions had been treated as one, and they are not: the Record screen makes ONE kind of recording -- the room around you, under one confirmation, filed as source `phone` -- on a phone AND in a browser, and a phone writes MPEG-4 while a browser writes WebM, because a browser cannot produce an MPEG-4 that is safe to cut into pieces (the 2026-12-11 entry). So a laptop uploaded `000000.webm`, `join-recording` read the note's source, went looking for `000000.m4a`, found nothing and reported the one message that sounds exactly like a broken microphone. `browser_recordings.mime_type` has held the real answer since prompt 14.6 and was simply never asked, so the fix needed **no migration** -- only `containerFor(mime)` on both sides and one function deploy. Three places decided this by kind and all three were wrong: `startRecording`'s file name, the **Finish it** card's uploader, and the joiner.
- 2026-12-14: **The quiet half of the same bug would have been the worse half.** `maxParts` was also read off the source: 32 for a phone, because a phone sends two megabytes at a time and 32 of those is already past what the store accepts. A browser sends a piece every FIVE SECONDS, so recording the room on a laptop would have been silently cut off at 32 pieces -- **2 minutes 40** -- joined, transcribed and written up as though that were the whole conversation. Nothing would have failed and nothing would have been logged. It is now `CONTAINERS[...].maxParts`, chosen by the same mime type as everything else.
- 2026-12-14: **The test that was supposed to catch this could not, and the reason is worth more than the fix.** `__tests__/phone-recording-test.ts` already had a block called "the app and the server agree about what a piece is", written precisely so the two copies could not drift -- and it passed throughout, because the two copies DID agree about what a phone's pieces are called. The bug was that recording the room in a browser was asking the phone's question. A test that compares two tables proves they match; it says nothing about whether the right row is being read. The block now goes through `containerFor` with real mime types and asks the only question that matters: given this recording, do both sides reach the same answer. Same lesson as the schema test on 2026-12-10 -- a test that pins a guess passes while every real call fails.
- 2026-12-14: **React Native has no Web Crypto, and three files assumed it did.** The founder's first recording on a real phone died with **Cannot read property 'randomUUID' of undefined**. `globalThis.crypto` does not exist in React Native's engine at all, so `globalThis.crypto.randomUUID()` throws on the read, before the call. It was in `notes.ts`, `browser-recording.ts` and `meeting-bot.ts` -- so recording, uploading a file AND sending a bot were all broken on a phone, every way of making a note except pasting text. One of the three carried a comment saying "crypto.randomUUID is in every browser and on both phone platforms", which was written from memory and is exactly what CLAUDE.md rule 5 forbids. Every id now comes from `src/lib/new-id.ts`, and a test fails the build if anything else in `src/` so much as mentions `globalThis.crypto`.
- 2026-12-14: **The fallback id is not cryptographically secure, and that was checked rather than shrugged at.** `newId()` uses `crypto.randomUUID` where it exists, then `getRandomValues`, then 122 bits from `Math.random`. The last step is what a phone uses today. It is acceptable because a note id is not a secret anywhere in Gyan: every read is gated by Row Level Security on account membership, every storage path is checked against the account that owns it, and `grep` over every migration finds no public or anonymous read policy on any table -- so guessing an id gets nobody anything. What an id must be is unique, and it is. **`expo-crypto` is the proper answer** (`Crypto.randomUUID()`, confirmed in the SDK 58 docs rather than remembered) and it was deliberately NOT used today: it is a native module, so it would only work in a build made after it was added, and the founder was sitting in front of a phone that already had a build on it. It belongs in the next rebuild.
- 2026-12-14: **Three bugs in one day, all the same shape, and the shape is the lesson.** A style written as a function, a container chosen by the wrong question, and a missing `globalThis.crypto`. Every one of them was true everywhere a test could look -- Node, Chromium, jsdom -- and false on the one machine that ships. Two had tests written specifically to prevent them and both passed throughout. The pattern worth remembering is not any of the three causes: it is that **a test runtime that is merely similar to the real one is not evidence**, and the first hour on real hardware found more than 2,600 green tests had in three weeks.
- 2026-12-14: **`prepareToRecordAsync` REPLACES the recorder's options; it does not merge them.** The type is `Partial<RecordingOptions>`, which reads exactly like a merge, and both platforms say otherwise in one line -- iOS `if let options = options ?? currentOptions` (AudioRecorder.swift), Android `val recordingOptions = options ?: this.options` (AudioRecorder.kt). So `prepareToRecordAsync({ fileName })` threw away the whole of `PHONE_RECORDING_OPTIONS`, and the founder found all three results on a real phone: metering was off, so `getStatus().metering` was undefined, the meter never moved and the screen said **"Gyan cannot hear anything"** over a conversation it was recording perfectly; the bitrate and channel count fell back to defaults; and `directory` went back to `'cache'`, the one thing this feature deliberately chose against, because Expo's docs say the system may empty the cache when storage runs low -- exactly when a long recording is most at risk. **A test of mine pinned the bug rather than catching it**: it asserted the call was exactly `{ fileName }`.
- 2026-12-14: **A phone cannot upload bytes held in memory, so a piece is written down and sent as a file.** `uploadFile` takes a Blob or a file, and React Native cannot build a Blob out of a `Uint8Array` at all -- its own Blob implementation refuses typed arrays. `pieces().read()` handed back bytes, so every piece went down the `{ uri }` branch with `uri` undefined and threw; the uploader retried each on its backoff and the screen sat on "Sending the recording" for the full two minutes of `drain` before giving up. **A cast to `never` at the call site is what let it compile**, and all three of those casts are now gone. `keepPart` hands back the file it wrote, which also makes the uploader's own comment true ("a phone's pieces are files already") and is what lets **Finish it** resume an upload after the app has been closed.
- 2026-12-14: **Stopping the recorder does not end the audio session, and the session is what the person sees.** iOS keeps its orange microphone dot lit and Android keeps "Recording audio" in the drawer until `allowsRecording` goes back to false -- so both phones went on saying Gyan was listening after Stop. `stop()` and `release()` now hand the session back.
- 2026-12-14: **"Gyan cannot hear anything" means nothing has arrived since the start, not nothing right now.** The phone read `metering` at the instant it was asked, so ten seconds of ordinary pause in a conversation was enough to accuse the app of hearing nothing in the middle of a meeting it was recording. It now reads the loudest moment so far, which is what the browser half has always done with its own `peak`. A warning that is occasionally wrong is worse than none, because somebody may stop and start again on the strength of it.

## 2026-12-14 — A control that is on has to say so twice, once for each platform

`accessibilityState={{ selected }}` and `{{ checked }}` are exactly right on a phone and are
**read by nothing on the web**. react-native-web 0.21 handles `accessibilityState` only inside
`TouchableWithoutFeedback` and its disabled check, so a `Pressable`'s checked, selected and busy
are dropped with no warning from the compiler, the linter or any test.

Found by the browser suite on 2026-12-14, on Home and Search's four new filter pills: a screen
reader could not tell which pill was lit, and the blue border was the only cue there was. Nine
more controls had the same hole, including **all four of Gyan's consent tick boxes** — Record,
Record meeting, Meeting link and auto-join — which is the worst place in the app for a control
whose state cannot be heard, given rule 8.

**Every such control now passes both**, and which ARIA attribute it passes depends on its role:
`aria-checked` for a checkbox or radio, `aria-pressed` for a button that is on. Not
`aria-selected`, which ARIA allows only on gridcell, option, row and tab — writing it on a button
is quieter than leaving it out, because the attribute is there in the page and simply ignored.

`__tests__/accessibility-state-test.ts` enforces both halves by walking `src/`, because the
mistake is invisible: the code reads correctly, type-checks, and works on both phones.

## 2026-12-14 — A help picture of a meter is skipped rather than taken dead

The Record-while-recording picture is taken on a timer, and the meter shows the level **at that
instant**, so an ordinary trough in speech photographs as a flat grey row. That shipped once on
2026-12-14 and would have taught people that a working recording looks like a dead meter.

The screenshot now waits for a lit block and **skips, loudly, if none ever lights**, keeping the
picture already in the repo. Of the three outcomes — a true picture, a false one, or no new
picture — only the false one is unacceptable, because a help picture is what somebody checks
their own screen against. Same reasoning as `requireWorkingAudio`, which skips rather than stub
the thing being tested.

## 2026-12-14 — While recording, the screen says what is happening rather than what to do

The line under the Record title is `PHONE_CONSENT_REMINDER`: "Tell everyone in the room that you
are recording, **before you start**." It was rendered in every stage, so for the whole of every
recording the most prominent words on the screen asked for a moment that had already gone. A
notice that is stale is worse than no notice, because it occupies the place a true one would go.

`PHONE_RECORDING_NOTICE` now takes over the moment recording starts, at the **bottom** of the
screen (the founder's choice of 2026-12-14, over the top where the stale one was): "Gyan is
recording this conversation. Anyone in the room can ask you to stop, and Stop recording ends it
straight away."

**A new line rather than a reuse of the two that exist.** `TELL_THE_MEETING_SENTENCE` was tried
first and is written in the first person to be pasted into a meeting chat; read off somebody
else's phone it is addressed to nobody. This is the only wording in `bot-consent.ts` whose reader
is not the person who set the recording up, which is why it is in the present tense, says what is
happening rather than what will, and names the way out in the exact words printed on the button.

**Deliberately NOT folded into `phoneConsentFingerprint`**, which is the opposite of the choice
made for the reminder directly above it. The reminder is part of what the person agreed to — line
four promises to tell the room and the reminder is what makes that promise actionable. The notice
is what Gyan shows other people afterwards. Folding it in would mean rewording a line on a screen
silently threw away every confirmation already stored.

**Not shown while paused.** It says Gyan is recording this conversation, and while paused that is
not true. A consent notice may understate and must never overstate. Its empty slot stays, with
the same auto margin, so the clock does not slide down the screen and back on resume.

**The title stands down with the reminder**, because `display` means the single largest thing on
a screen: a 26 point "Record" above a 40 point clock makes two large things, and then neither is.
The clock is centred on a phone and the panel floats about a third of the way down, which shares
the deliberate emptiness out rather than collecting all of it below the panel.

**Two things in the Sleek drawing were refused.** A decibel scale under the meter (−40, −20, −10,
−3): that is engineer language for a question the person is not asking, and `level-meter.tsx`
already answers the real one — "Heard", in green, which is a thing that has happened and does not
un-happen. And Stop and Pause as two circles: the Record button is a circle because it is the one
hot element on a cold screen (2026-11-24), and a second disc beside it takes that away.

## 2026-12-14 — The rest of the screens, read against the Sleek drawings

Sleek Pro access arrived, so the twenty drawings in `docs/design/sleek/main-screens/` were read
against every live screen. Most needed nothing: the live screens say more, in plainer words, than
the drawings do, and several of the drawings' ideas are things this project has already turned
down with reasons. What follows is what did change, and what did not.

**The dot beside the clock while recording is hollow when paused.** Orange means one thing on that
screen -- recording is happening now -- and a filled orange dot over a paused recording says that
when it is not true. The same overstatement the notice above it was changed to stop making, in the
one piece of recording vocabulary everybody reads without being taught it. A ring, not a gap: the
circle stays so the clock does not shuffle sideways on every pause.

**More left the tab row on the note screen.** It shared the line with the tabs, and on a 390 point
phone four tabs and a pill do not fit -- so it wrapped, and a lone pill under a tab bar reads as a
fifth tab. Nothing behind it is a way of reading the note; they are things done TO the note, so it
sits with the back link and the help, which are the other controls about the page rather than in
it. The tab row is now four tabs and nothing else.

**The box came off the chat, on the note's Chat tab and on Ask.** A bordered panel inside a page
turned Ask into a small window with the answer scrolling about inside it -- about a third of a
phone screen. A box earns its border by separating one thing from the things beside it, and there
is nothing beside this. The hairline above the question box stays, because that divides two things
that really are different.

**The two sides of a chat stopped being the same shape.** Both were boxes with a small grey name
above -- "You", "Gyan" -- which is how a chat between two people looks, and only one side of this
is a person. The answer is what the screen is for, so it is ordinary page text at full width with
nothing around it to read past; the question is the aside that produced it, so it keeps a box and
sits on the right. The names are off the screen and still in `accessibilityLabel`, because a screen
reader cannot see which side a thing is on.

**The question box and Send share one line.** A label, a box and a full-width button stacked three
rows deep at the bottom of the one screen where a keyboard is about to take half of what is left.
Send keeps its word rather than becoming the drawing's arrow: this app is read by people who have
never used it, and an arrow is a thing you have to already know.

**A hidden label is now a thing a `TextField` can have** (`hideLabel`), and three fields use it:
the chat question, the team invite and the profile name. In each the panel's own heading already
says what the box is. It is hidden, never removed -- the label still goes to `accessibilityLabel`,
which is also why every test that looks a field up by its label still passes. The three password
boxes on Profile keep their labels, because three boxes that look alike cannot be told apart by
anything else.

**The chat placeholders changed from example questions to names for the box.** "Who is doing what
this week?" worked while "Your question" sat above it. With the label hidden the placeholder IS the
label, so it says "Ask across your notes" and "Ask about this note". The examples did not go
anywhere: they are the pills above, and those can be pressed.

**The switch on Upcoming meetings dropped the word "Record" above it, and kept its On and Off.**
Stacked two words high, the switch did not fit on the line beside the meeting's title on a 390
point phone, so it wrapped underneath and stopped looking like the thing the row is for.
"Record" is the half nobody was asking for: the row has one switch, the screen is called Upcoming
meetings, the sentence under it begins "Not recording", and a screen reader is told "Record this
meeting" either way.

**Both words came off first, and the browser suite caught it within the hour.** The reasoning was
that `rowSentence` under every row already states what will happen in full, so the switch did not
need to repeat it. `tests/18-calendar.spec.ts` disagrees, in a test written long before this one:
"every switch says On or Off in words, so colour is never the only signal". It is right. The
sentence under the row says what will happen; it is not the sentence's job to rescue a switch
whose own state can only be read as a colour, and somebody who cannot see the colour is exactly
who that rule exists for. Dropping one word rather than two also turned out to be all the width
that was needed. Recorded here because the wrong version was reasoned about carefully and was
still wrong: the gap between "the information is on the screen" and "this control says what it
is doing" is the whole of that rule.

**Seats are drawn as well as counted.** Team said "3 of 5 seats" in words alone; it now also shows
`ui/progress-bar.tsx`, the same meter Plan and usage uses, which draws one block per seat up to
twelve. Seats are the other countable thing in Gyan and this was the last screen counting out loud.

### What the drawings asked for and did not get

- **A decibel scale (−40, −20, −10, −3) under the recording meter.** Engineer language for a
  question nobody is asking. "Heard", in green, answers the real one.
- **Stop and Pause as two circles.** The Record button is a circle because it is the one hot
  element on a cold screen (2026-11-24); a second disc beside it takes that away.
- **Icons down the left of every Settings row.** Refused on 2026-11-24 for cards and refused again
  here. The rows already say what they are, and each carries a sentence of real state under it.
- **Right-aligned values on Settings rows** ("9 of 10", "3 of 5 seats") in place of those
  sentences. Shorter, and it throws away the half that is worth reading.
- **A "Tue 14 May · 52 min · 4 speakers" line under a note's title.** Turned down on 2026-11-18 and
  guarded by a test ever since.
- **Numbered consent lines, and reworded consent.** The words that ship are the ones in
  `src/content/bot-consent.ts`, which a lawyer has still to read; `record.tsx` already says why the
  four lines are not an order of operations.
- **A "Meeting platforms" list on Integrations,** with a Connect button beside Zoom, Google Meet,
  Teams and Webex. Gyan does not connect to any of them and does not need to: a bot joins from a
  link or from the calendar. Four buttons that cannot do anything would be a lie about what the
  product is, told in the place somebody goes to find out.
- **"Add an address" on Recap emails,** so a recap could be sent to somebody typed in by hand.
  This is not a look, it is the opposite of a rule the screen already states out loud: a recap can
  only ever go to people on this account, and Gyan never emails an address typed in by hand. The
  drawing also previews the email itself, which is a feature and not a drawing.
- **Search within a transcript**, with "2 of 6" and next/previous arrows. Not in
  docs/product-spec.md, so not built: it is a question for the founder, not a decision for here.
- **"Forgot password?" and "Continue with Google" on the log-in screen.** Gyan has no password
  reset at all today, which is a real gap rather than a design one, and both are features rather
  than drawings. Raised with the founder on 2026-12-14.

## 2026-12-15 — Forgetting a password

- **An emailed CODE, not a link to tap.** The founder chose this on 2026-12-15 and it is the
  decision the rest of the shape hangs off. A link means tapping it in a mail app, landing in a
  browser, setting the password there, and then finding your way back to Gyan — on a phone that
  is three places for somebody who is already locked out and already cross. A code keeps the
  whole thing on one screen in the app they are standing in, and behaves identically on the web,
  iPhone and Android with no deep links, no allowed-redirect list, and no parsing of addresses.
  `detectSessionInUrl` stays off and the app still reads nothing out of a URL, which was the
  point.
  The price is one thing the founder has to do by hand: the Reset Password email in the Supabase
  dashboard has to carry `{{ .Token }}`. Until it does, the email arrives with no code in it.
  docs/testing/prompt-18.md has the exact text and says so plainly.

- **The navigation gate is held shut for the length of the reset, and a failure signs the
  person back out.** Supabase will not change a password without a session, so the code has to
  buy one first. That session appears HALF WAY THROUGH: the root navigator watches it, and
  would swap the logged-out screens for the app and unmount the screen before the second half
  had run. `resettingPassword` in `src/lib/auth.tsx` holds the gate until the whole thing is
  over.
  The first version dropped that flag in a `finally`, which looked tidy and was wrong: on a
  refused password the flag came down a tick after the session went up, and
  `tests/01-login.spec.ts` caught somebody landing on the app's consent note having never seen
  the error — believing their password had changed when it had not. A failure now signs them
  out first and lowers the flag second, so a reset that did not work leaves them exactly where
  they were.

- **The screen will not say whether an email has an account.** Supabase answers the same way
  either way on purpose, and sends nothing when there is no account. "No account with that
  email" would hand anybody a way to ask Gyan, one address at a time, who its customers are. So
  the sentence is "If that email has a Gyan account, a code is on its way", for every address,
  and there is a browser test that proves an address with no account gets the same words as one
  with. There is deliberately no "forgot which email I used" lookup either, for the same reason.

- **The words never name a number of digits.** How long the code is, is a Supabase dashboard
  setting (6 to 10). "The 6-digit code" would quietly become a lie the day somebody changes it,
  so the label is "The code from your email" and the box accepts 6 to 10. A unit test holds the
  wording to it.
  Read off the dashboard on 2026-12-15 it is **6**, and the box accepting 6 to 10 is what makes
  that number nobody's business but Supabase's.
  **The expiry is treated the other way round, and deliberately.** It is 3600 seconds, one hour,
  and the email and the in-app help both say "one hour" rather than "a while". The two cases are
  not the same: a wrong digit count is caught the instant somebody types the code, whereas
  "a while" leaves a locked-out person with no idea whether to hurry, and that is the moment
  they are least able to guess. So the number is stated, and the two places it is stated are
  listed in docs/testing/prompt-18.md beside the setting they come from.

- **A wrong code and an expired code get one sentence between them.** Supabase does not tell
  them apart reliably — a code that was never right can come back as `otp_expired` — so naming
  one would sometimes be wrong. "That code did not work. Check it, or ask for a new one" is
  true either way, and says what to do next regardless.

- **A refused code is cleared, the typed passwords are kept.** A code that did not work is worth
  nothing and re-reading it off the email is the next thing anybody does. Making somebody retype
  a twelve-character password they have just chosen, twice, because of one mistyped digit, is a
  punishment for the server's answer.

- **The reset is written into the security record as a sign in, not as its own line.** `sign_in`
  is one of only three actions the database lets the app itself write; the allow-list is in
  `supabase/migrations/20261120100000_security_baseline.sql`. A separate `password_reset` line
  would read better in Settings → Security and needs a migration to the action list, the
  `AuditAction` union and `sentenceFor`. Worth doing, not worth smuggling into this change.

## 2026-12-15 — Supabase sends its email through Gyan's own mailbox

- **Custom SMTP is not an optimisation, it is the way in.** The founder is on Supabase's free
  plan and found the email templates locked. That is real and documented: "On the Free plan,
  projects created on or after June 3, 2026 can't change email templates while they use the
  built-in email service. To edit templates, set up custom SMTP, turn on the Send Email hook,
  or upgrade to a paid plan." Custom SMTP itself is free — "Both work on the Free Plan" — so
  pointing Supabase at the gyan@gyantechai.com mailbox at Hostinger unlocks the template edit
  that the forgot-password code needs, at no cost. No app code changes; it is entirely a
  dashboard setting. Steps in docs/testing/prompt-18.md.

- **FOUND WHILE CHECKING THAT: nobody but the founder can finish signing up today.** Without
  custom SMTP, Supabase Auth "will refuse to deliver messages to addresses that are not part of
  the project's team". Email confirmation is on, so a stranger signing up never receives the
  confirmation and never gets in. This has been true since the project was made and has gone
  unnoticed because every test has used either a fake server or the founder's own address. The
  same one setting fixes it. This is a launch blocker that was found by accident and would have
  been found by a customer.

- **The port in `supabase/functions/_shared/sender.ts` does NOT apply here.** That file uses 465
  because Supabase's EDGE FUNCTIONS may not open ports 25 and 587. Supabase Auth's own mail
  client runs on Supabase's infrastructure, not in the function sandbox, and their documented
  example uses `"smtp_port": "587"`. Two different rules for two different things, one address,
  which is exactly the sort of pair that gets conflated at 11pm. 587 first, 465 as the fallback.

- **Hostinger stays, for now, with eyes open.** Supabase's recommended services are Resend, SES,
  Postmark, SendGrid, ZeptoMail and Brevo — transactional senders, built for this. Hostinger is
  an ordinary mailbox with a 1,000-a-day ceiling, already used for recap emails and team
  invites. Keeping auth email in the same place is one less thing to run and costs nothing, and
  the project is pre-launch. The two things to revisit before launch are written at the bottom
  of docs/testing/prompt-18.md: the 30-an-hour project-wide Auth limit, and whether a real
  sending service is worth it by then.
- 2026-12-15: **The name leads on the two logged-out screens, and the title steps down to make room.** `docs/design/sleek/main-screens/log-in.png` and `sign-up.png` make "Gyan" the biggest thing on the screen and drop the title altogether. Half of that is taken: the mark grows to 40 and the word to 32, above a title that gave up its `display` size. The founder chose this shape over leaving it as the 2026-12-07 entry had it. The reasoning is who is standing there -- these are the only two screens in Gyan a logged-out visitor can reach, and on Sign up that is somebody who may not yet know what Gyan is, so the product earns the top of the screen in a way "Create your account" does not. It is still ONE focal point and not two, which is the rule `heading.tsx` already states. It also fixed a layout fault nobody had named: at 390 points "Create your account" at 40pt wrapped onto a second line while the round help button sat beside the FIRST line, so the title and the help read as two unrelated things at two heights. At 26 it fits on one line.
- 2026-12-15: **The tagline stays on Log in, although it was cut and then put back.** "Records your conversations and writes them up." under the logo is a line somebody coming back to their own account does not need, and removing it from Log in was the first version of this change. `__tests__/auth-screens-test.tsx` failed, and the comment on the test said why: the founder had opened the deployed app and found no logo anywhere, so both screens were pinned as "the one job no other screen has, saying whose app this is and what it does". A deployed web app can be landed on cold at either address. The test was right and the change was reverted rather than the test rewritten, which is the whole point of pinning a decision with one.
- 2026-12-15: **A password can be read back, and the control is called "Show what I typed" rather than "Show password".** Gyan's shortest allowed password is twelve characters and until today every one of them was typed blind, on a phone keyboard where the wrong letter is a thumb's width away. The control is a WORD and not an eye, because the app has no icon set and one eye would be the only picture in it. Two things about the name. Its label changes with what pressing it will DO rather than carrying an `accessibilityState`, which means it needs no `aria-*` twin and cannot fall into the hole `__tests__/accessibility-state-test.ts` exists for. And it deliberately avoids the obvious name: "Show password" CONTAINS the name of the field it sits in, Playwright's `getByLabel` matches a substring, and the browser test found exactly that -- `getByLabel('Password')` resolved to two elements. `chat-body.tsx` writes the same trap up from 2026-12-10. A person listening to a screen reader hears the same ambiguity the test did.
- 2026-12-15: **The control only appears once there is something to reveal.** On an empty box it is a control that does nothing, and on Log in it drew a second blue right-aligned word directly above "Forgot your password?" -- two links stacked, one of them dead.
- 2026-12-15: **`Screen` can lift itself clear of the keyboard, and only the three form screens ask it to.** `KeyboardAvoidingView` existed in exactly one place in the app, `chat-body.tsx`, since the chat was built. Log in, Sign up and Forgot password are the only other screens that are mostly a form -- and they are also the only three CENTRED in the window rather than anchored to the top, so on an iPhone the password box and the button sat underneath the keyboard opened to type into them. The prop is off by default: Android resizes its own window (Expo's default `softwareKeyboardLayoutMode`) and the web has no keyboard of its own, which is why `behavior` is undefined off iOS, as React Native's own docs ask. Separately and for every screen, the ScrollView now uses `keyboardShouldPersistTaps="handled"`: React Native's default spends the first tap closing the keyboard and swallows it, which reads as a dead button, and Show, Log in and Send all sit within a thumb's reach of an open keyboard.
- 2026-12-15: **Enter moves on, and a complaint goes away as the mistake is fixed.** Only the password box submitted on Enter; the email box did nothing at all. It now carries `returnKeyType="next"` and `submitBehavior="submit"` -- 'submit' rather than the default 'blurAndSubmit', so the keyboard stays up for the box it is handing over to. And both faults were worked out on submit and then left on screen until the next submit, so somebody who corrected their email watched the app go on telling them it was wrong. Each field re-checks itself as it is typed into, but ONLY once it has already complained: telling somebody their email is wrong while they are halfway through typing it is worse than saying nothing.
- 2026-12-15: **Sign up counts down to a long enough password instead of repeating the rule.** "At least 12 characters." is useful before anybody starts and useless afterwards. It becomes "3 more characters." and then "Long enough." -- which is said out loud rather than going quiet, because silence where a line used to be reads as a screen that stopped working, not as approval. Log in gets none of it: twelve is the shortest password Gyan will CREATE, and an account made before that rule must not be told its own password is too short.
- 2026-12-15: **Sign up stops claiming a number it never read, and the plans table stayed shut to do it.** The screen said "Free to start. You get 5 meetings a month." -- a plan limit typed into the app, which hard rule 3 of CLAUDE.md forbids outright ("Plan limits, seat counts, and prices come from the plans table. Never hard code them."). Every other screen in Gyan obeys that rule; this was the one that did not, on the one screen where a number is a PROMISE to somebody who has not signed up yet. **Reading the real number was tried and put back.** `public.plans` is granted to `authenticated`, and somebody on the Sign up screen is `anon` by definition, so it took a migration opening the table to logged-out readers -- and `__tests__/migrations-test.ts` has had a standing rule since the security baseline, "signed out visitors get no table access", asserted as `not.toMatch(/create policy[^;]*to anon/)`. The live database check then refused it a second time for a different reason worth recording: a policy alone is not enough, because the `anon` role has no `GRANT SELECT` on the table either. Two locks, both deliberate. A marketing line is not a good enough reason to make the first hole in a security baseline, so the screen now says "Free to start." and no count at all, and the real limit is one tap inside on Plan and usage where it comes out of the database like every other number. **If the founder wants the number back on the sign up page, that is a decision about the baseline and not about the copy**, and the two ways to do it are an `anon` policy plus grant on `plans`, or a `security definer` function granted to `anon` that returns the one integer.
- 2026-12-15: **Signing in with Google goes through a system browser, not Google's own SDK, and that is what made it cheap.** Supabase documents two routes. The native one (`@react-native-google-signin/google-signin` with `signInWithIdToken`) gives Android's account sheet and costs a native module, a development build before anybody can press the button at all, and a SEPARATE Google OAuth client for each of Android and iOS. The browser one costs **no new package whatsoever**: `expo-web-browser` and `expo-linking` have both been in Gyan since the calendar connections, it works in Expo Go, and the same code runs on the web, the iPhone and Android. The thing that makes it this cheap sounds wrong until the round trip is drawn out: **Google never redirects to Gyan.** It redirects to `https://<project>.supabase.co/auth/v1/callback`, and Supabase redirects to us. So Google is told ONE address, which belongs to Supabase, and knows nothing about `gyan://` or about the app -- which is why no Android or iOS OAuth client is needed at all. The address that has to be allowed on the Gyan side lives in Supabase's own Redirect URLs list.
- 2026-12-15: **The Supabase client is left on its default flow, so there is no code to exchange and nothing to keep between the two halves.** `flowType` defaults to `implicit` in the installed `@supabase/auth-js`, which was read out of `node_modules` rather than remembered, and that puts the tokens in the FRAGMENT of the redirect. PKCE would have meant `exchangeCodeForSession`, a verifier stored between the two halves of the dance, a five-minute window, and Supabase's own documented trap about overlapping flows overwriting each other's verifier in one browser. `detectSessionInUrl` stays false -- right for a phone, which has no URL to read -- so the tokens are read by hand in `google-sign-in.ts` and handed to `setSession`. The parser reads the fragment AND the query, because which one carries what is not ours to choose: tokens come back in the fragment and a refusal comes back in the query. It splits by hand rather than using `new URL`, because the address can be `gyan://#access_token=...` and a custom scheme with an empty host is exactly the shape URL parsers disagree about.
- 2026-12-15: **Closing Google's window is not an error, and that needed saying in code.** `openAuthSessionAsync` answers 'cancel' on a phone and 'dismiss' on a computer, and the obvious thing -- treating anything that is not success as a failure -- would show a red line to somebody who simply changed their mind. `AuthResult` grew a `cancelled` flag for the one purpose of telling those apart, and the screen shows nothing at all for it. It has its own test, in capitals, because it is the kind of thing a later refactor quietly loses.
- 2026-12-15: **Gyan asks Supabase which ways in are switched on BEFORE it opens a browser, and that was found by pressing the button rather than reasoned about.** With the provider off -- which is the state the app ships in until somebody pastes a client id into the dashboard -- Supabase answers the authorize address with a **400 and a line of JSON**: `{"code":400,"error_code":"validation_failed","msg":"Unsupported provider: provider is not enabled"}`. It does NOT redirect back with an error in the address. So the browser window just sits there showing that, `openAuthSessionAsync` never resolves with a result, the person closes the window to escape, and Gyan reads the close as "they changed their mind" and says **nothing at all**. Somebody's first press of a brand new button would open a window of gibberish and then look like it had done nothing. `/auth/v1/settings` is a public endpoint listing which providers are on, so one small GET turns that into a sentence. It is checked at PRESS time, not when the screen opens: checking on open would either delay the button appearing or make it vanish from under a thumb on a slow connection, and this costs nothing until somebody presses it. **A check that cannot be made is not a refusal** -- a failed or unrecognised answer lets the sign in go ahead, because a flaky network must never stop a sign in that would have worked.
- 2026-12-15: **Google's own problems are shown under the Google button, not in the password panel.** The first version put them in the same place as a wrong password, which put "Signing in with Google is not switched on yet" directly above the **Sign up** button, where it reads as a reason THAT button will not work. Seen in a screenshot, not in the code.
- 2026-12-15: **Continue with Google is glass and does not glow.** Two glowing buttons is a screen with no focal point, which is the rule `button.tsx` already states, and the blue one above it is the thing the screen is for. It carries no G mark: Google's branding rules are about their mark and their colours, this uses neither, and Gyan has no icon set to draw one with. A hairline-and-"or" rule separates it from the panel -- the one piece of pure decoration on the screen, earning its place by saying "these two are alternatives" in a way that stacking them cannot. The rule and the word are hidden from screen readers with both `importantForAccessibility` and `aria-hidden`, because a lone "or" read out between two buttons tells a listener less than nothing.
- 2026-12-15: **An account made with Google has no password, and Profile would have been a trap for it.** `changePassword` sends a `current_password` Supabase was never given, so all three boxes could be filled in and the change could only ever fail -- with "that is not your current password", to somebody who has never had one. `hasPassword` reads the session's identities for one named 'email', and the panel says where the real password lives instead. Found by reading the screen against the new sign-in, not by a bug report.
- 2026-12-15: **`handle_new_user` now falls back to Google's name keys, and the order matters.** It has read `raw_user_meta_data ->> 'display_name'` since the first week, which is the key Gyan's own sign up writes; Google writes `full_name` and `name` and nothing called display_name at all. Without the fallback every Google sign-up would have landed with a null name: nothing on their own notes, nothing beside them on a shared account, and an email address on the Team screen until they went and typed one in. Gyan's own key is read FIRST so nothing about an email sign up changes, and `nullif(..., '')` stays on each one because a profile holding an empty string reads as somebody called nothing rather than somebody who has not said. **This is the whole of the database side** -- no new table, no new column, no new policy.
- 2026-12-15: **Sign in with Apple is not required, and that was checked rather than assumed.** The App Store's rule 4.8 applies to an app whose only way in is a third-party login service. Gyan keeps email and password beside Google, so it does not apply. Worth writing down because it becomes true the day somebody decides to drop the password.
- 2026-12-15: **Forgot password was read against the other two doors, which nothing had ever done.** It was built on 2026-12-15, the day AFTER the Sleek comparison finished, so no drawing exists for it and no pass had looked at it. Four things changed. **The lockup is now the same size as its neighbours'** -- it had the old 32/24 while Log in and Sign up had moved to 40/32, and a front door that is almost but not quite the one next to it is the wrong thing to show somebody who is already unsure they are in the right place. A test now pins the two to each other by reading both files, rather than hoping the next change remembers. **The good news moved to the top of the panel.** "If sam@example.com has a Gyan account, a code is on its way" sat between the last field and the button, which is the one place on the screen kept for what you just got wrong -- and it is the first thing anybody sees on arriving at the second stage. It is news about the stage, not a verdict on what was typed. **"At least 12 characters." moved under the box it is about**, from the bottom of the group where it followed a field it had nothing to do with. **And "Send another code" stopped being a second full-width pill.** Two buttons of equal weight stacked are two answers asking to be chosen between, and these are not equal: one is what everybody came here to do, the other is for the minority whose email never arrived. The same argument the Record screen's one disc makes.
- 2026-12-15: **"Those two passwords are not the same" waits for there to be a second password.** Typed-into-as-you-go checking, which Log in and Sign up gained the same day, would otherwise complain the moment the first character of the second box is typed -- true, useless and rude. `fault()` stays quiet while the second box is empty; the button treats empty as a mismatch, because by then there is nothing left to wait for.
- 2026-12-15: **A row with a 44-point tap target in it needs `alignItems: 'center'`.** "Wrong email? Use a different one" is one sentence in two pieces, and the half that is a link is 44 points tall so a thumb can land on it while the words beside it are 20. Without it the link sits low and the sentence reads as two lines. Seen in a screenshot; it is invisible in the code.
- 2026-12-15: **Data and privacy folds, and the reason is where the scroll ENDS rather than how long it is.** The screen was about seven phone screens tall: five settings, a list of ten notes and an account deletion, one after another, with no way to see the shape of it. Length alone is untidiness. What makes it a fault is that the end of that scroll -- the place a thumb naturally arrives -- was **Delete your account**, the one thing on it that cannot be undone. The four panels below the first now fold shut, and the screen's content went from about 2,700 points to about 800: every heading visible in one look, nothing hidden, and the irreversible one reached by a press somebody meant to make. The first panel stays open because it is a setting with a two-word answer and folding it would cost a press to save nothing.
- 2026-12-15: **A folded panel still answers its own question, which is the difference between folding and hiding.** Each one carries a summary line under its heading -- "The whole summary", "12 notes on this workspace", "Everything you made goes. This cannot be undone." -- so somebody checking a setting reads the answer without opening anything, exactly the way `NavRow` already works on the Settings list. A panel that folds away and says nothing has only made the screen shorter. The summary is also in the panel's spoken name, so it is as useful to listen to as to look at.
- 2026-12-15: **`CollapsiblePanel` does not animate, and that is a decision rather than something unfinished.** A height animation over contents of unknown length -- a list of notes that grows with Show more -- is the kind of motion that janks on a phone and has to be unpicked again for the reduce-motion setting. Opening is instant, and the change of state is carried by the arrow and by the thing appearing, which is what a reveal would have said anyway. The arrow points DOWN when shut and UP when open, at what pressing it will do; `NavRow`'s chevron points right and means "another screen", which this is not.
- 2026-12-15: **The screenshot of this screen stopped needing 1,500 extra pixels.** `tests/screenshots.spec.ts` had been padding the Data and privacy shot by 1,500 points at 390 to fit ten note rows between the panels and the delete box. It now fits in an ordinary tall shot like every other Settings picture -- which is worth noticing, because the padding was the measurement of the problem and nobody had read it as one.
- 2026-12-15: **Security was read against itself and needed almost nothing, and two of the three things the plan said to fix turned out not to be true.** The plan said the record of what has happened "shows a fixed handful with no count and no way to see more" -- it has had a **Show older** button all along, and the reason none appears in the help picture is that the stand-in log has five entries and nothing more to fetch. A COUNT would be a real addition, and it needs a second server query to get a total the screen does not currently have; that is out of proportion to one line of text, so it is written down here rather than built. The plan also said the four sign-out chips wrap badly at 390 -- they do wrap three and one, and so do the retention chips on Data and privacy, which are the same control in the same shape. Changing one and not the other would make two screens disagree about a pattern they share on purpose. Both were left alone, and saying so is the point of this entry: a pass that finds nothing has to be allowed to report nothing, or it will invent something.
- 2026-12-15: **What the pass DID find on Security is that none of Gyan's option pills were a group.** Four sets of them -- how long before Gyan signs you out, how long notes are kept, when Gyan joins a meeting by itself, and the date presets in the filter sheet -- were rows of `accessibilityRole="radio"` controls inside a plain `View`. A screen reader landing on one announces it alone: no "2 of 4", and nothing anywhere saying that choosing one UNCHOOSES the others, which is the single fact that makes a radio different from a button. The heading above the row does not help, because a heading is read when you pass over the heading, not when you land on a control beneath it. `language-picker.tsx` has had `accessibilityRole="radiogroup"` since it was built, so the right pattern was already in the codebase and these four were the copies that missed it -- the same shape as the 2026-12-14 bug: code that reads correctly, type-checks, and is quietly wrong. It is now a second rule in `__tests__/accessibility-state-test.ts`, enforced rather than remembered. **The one good example turned out to be half right too**: the language picker had the role and never a NAME, so a listener was told there was a group of radios and not what it chose between. A second test fails the build for a radiogroup with no label.
- 2026-12-15: **Three escape hatches stopped being drawn as answers, and the repetition got a name.** A `Button` is an answer the screen is offering, and two of them stacked say the two are equally likely. In three places they were not: **Send another code** under Set my new password, **Go to Home** beside Try again on a failed invite, and **Sign in as somebody else** under the two-factor Confirm. `src/components/ui/text-button.tsx` is the other weight -- a line of words with a 44-point tap target around it. On the failed invite **Try again** also became the pill it should always have been, because an invite that failed is almost always worth one more go and going to Home is giving up on it. `TextButton` is deliberately `accessibilityRole="button"` and not a link: a link promises a place you are going, and all three of these stay where they are. It is link-coloured only because that is the colour Gyan's text controls are.
- 2026-12-15: **Two of the four "small screens" in the plan needed nothing, and the plan was wrong about why.** It said all four opened with a bare `Heading level={1}` instead of `PageHeader`, "so they have a different top from every other screen and no way to the help". The **Mind map tab** is not a screen at all -- it is a tab inside the note page, and `note/[id].tsx` already hands it `helpId="noteMindMap"` in the header. And for Joining, the consent notice and the two-factor code, a help button would mean inventing three new help entries and the PNGs that go with them, for three screens nobody is on for more than a few seconds and which cannot be navigated back to. A bare heading is the right top for a screen that is a moment rather than a place.
- 2026-12-15: **Two new pieces went onto the /design page, which is the only reason that page exists.** `TextButton` and `CollapsiblePanel`, plus `TextField`'s two new states -- a hint line and a revealable password. Nothing enforces this (`__tests__/ui-components-test.tsx` renders the page but does not demand every piece be on it), and that is exactly why it is worth writing down: a gallery of "every piece in every state" that quietly stops being every piece is worse than no gallery, because the next person reads it as complete.
- 2026-12-15: **The web opens no second window at all, and the popup it used to open could never have closed.** The founder's first real Google sign in left a second Gyan window sitting on the log in screen, and signing in went round for ever. Both halves of that are one design mistake: trying to make the web and a phone do the same thing. `openAuthSessionAsync` on the web opens a POPUP, and the ONLY thing that ever closes it is `maybeCompleteAuthSession()` running inside that popup and finding the address it landed on still matches the address it was sent to. It never could: the popup lands on `/#access_token=...`, a second copy of Gyan boots inside it, sees no session and sends the page on to the log in screen -- and `/log-in` is not `/`, so expo-web-browser refuses with "Current URL and original redirect URL do not match", leaves the window open, and the tab that opened it waits for a message that never comes, then reads the eventual close as "they changed their mind" and says nothing. **On the web the page itself now goes to Google and comes back.** No second window, nothing to close, no message between two copies of the app, and `skipBrowserRedirect` is false there and true on a phone.
- 2026-12-15: **`detectSessionInUrl` is true on the web and false on a phone, and it being false everywhere was the other half of the same bug.** False is right for a phone: there is no address bar for a session to arrive in, and `google-sign-in.ts` reads the tokens off the redirect by hand. On the web it meant Supabase IGNORED the tokens Google had just sent, so even a popup that closed correctly would have signed nobody in. Verified rather than assumed: with it true, loading the app at an address carrying tokens makes Supabase call `/auth/v1/user` to check them (a 403 with a deliberately fake token) and strip the address; before the change nothing touched them at all.
- 2026-12-15: **JEST RUNS THIS PROJECT AS iOS AND NOTHING ELSE, which is why the broken half had no test.** `Platform.OS` is 'ios' in every suite -- checked by making a test print it, not remembered. So every assertion in `google-sign-in-test.ts` was about the phone, and the web path, written at the same moment and never executed by anything, was the one that was wrong. `__tests__/google-sign-in-web-test.ts` now redefines `Platform.OS` and covers both branches: no browser opened on the web, a browser opened on a phone, and the right `detectSessionInUrl` for each. The lesson is not the bug; it is that a second code path in a `Platform.OS` branch is invisible to this test suite unless somebody writes the branch in by hand.
- 2026-12-15: **The phones failed for a completely different reason, and Supabase hides it until the last moment.** After granting access, Safari said "could not connect to the server" and Chrome said "site can't be reached". Nothing in Gyan was wrong: **Supabase passes `redirect_to` through to Google WITHOUT checking it** -- confirmed by calling `/auth/v1/authorize` with an address that is certainly not on the list and watching it come back in the Location header -- and only checks it against the Redirect URLs list on the way BACK. When it fails there it silently falls back to the project's Site URL, which is a `localhost` address, and on a phone localhost is the phone, where nothing is listening. So everything looks right until the moment it cannot be. **The address was never `gyan://`**: in Expo Go `Linking.createURL('/')` returns `exp://192.168.x.x:8081/--/`, which is the LAPTOP's address on the local network, so `exp://**` has to be on the list. Expo's own documentation says that address "is neither stable nor predictable" in Expo Go and that "if a stable URL is needed, for example in authorization callbacks, a build (or development build) of your application should be used" -- which is the real answer for the phones, and the same build recording already needs.
- 2026-12-15: **The redirect address is printed on the builders' /design page, because it is otherwise invisible and silent.** Nothing in Gyan can check it is on Supabase's list, nothing fails when it is not until somebody has already granted access to their Google account, and the symptom is a browser error page that names nothing. One line somebody can read and paste is the whole fix for a class of bug that costs an afternoon. `redirectAddress()` was also made unable to throw while doing it: `Linking.createURL` throws outright with no app manifest, which would have been a crash on the one screen that exists to be read, and `signInWithGoogle` now treats an empty answer as "there is nowhere to come back to" and refuses to open Google at all rather than sending somebody to a page that cannot load.
- 2026-12-15: **The Supabase Site URL is still `http://localhost:3000`, which is the factory default, and it is wrong for two separate jobs.** Asked the project directly rather than guessed: `/auth/v1/verify` with a deliberately bad token answers with a redirect to the Site URL, and it names `http://localhost:3000`. Nothing in Gyan has ever run on port 3000. It should be `https://gyan.expo.app`, which is live, is already what `CALENDAR_APP_URL` and `GYAN_APP_URL` are set to, and is reachable from a phone -- unlike any localhost address. **It does two jobs and the default breaks both.** It is the fallback when a return address is not on the Redirect URLs list, which is the page the founder's phones landed on. And it is the address Supabase puts in an emailed link whenever the app has not named one -- which means **a sign-up confirmation email sent from a PHONE has been pointing at localhost:3000 since the first day**, because `signUp` only passes `emailRedirectTo` on the web (`auth.tsx`, the `Platform.OS === 'web'` branch). Nobody has hit it because the founder is the only person who has signed up on a phone and was already confirmed. Fixing it is a dashboard setting rather than code: the app naming an address on every platform would duplicate the one place that is supposed to hold it.
- 2026-12-15: **`npm run check:redirects` exists because this setting has now cost two separate afternoons, and nothing anywhere reports it.** Signing in with Google depends on one list in the Supabase dashboard that no code can see, and getting it wrong fails LATE and SILENTLY: Supabase hands the address to Google without checking it, lets somebody sign in, and only checks the list on the way back -- then quietly ignores the address and uses the Site URL instead. The founder met the same misconfiguration twice in one day wearing two different faces: as "could not connect to the server" on both phones while the Site URL was still `http://localhost:3000`, and then, with the Site URL fixed, as landing on the deployed web app's log in screen on every device. The script asks the project directly, using `/auth/v1/verify` with a deliberately invalid token -- that endpoint honours `redirect_to` exactly as the Google callback does, and the list is checked before the token is looked at, so nobody has to sign in to anything. It prints ALLOWED or REFUSED per address in about a second. Two minutes of dashboard, twice, found by a command instead of by a founder.
- 2026-12-15: **The deployed web app at gyan.expo.app is still the 11 December build, and Google will not work there until it is redeployed.** Checked rather than assumed: its JavaScript chunks contain no "Continue with Google" at all, which also means it has none of the `detectSessionInUrl` fix. This matters more than usual now, because gyan.expo.app is also the Site URL -- so it is where Supabase sends anybody whose address is refused, and an old build is what they land on. That is exactly what the founder saw as "the old log in screen" on every device at once.
- 2026-12-15: **Expo Go cannot sign in with Google and no wildcard will fix it, because Supabase will not match a numeric host.** `exp://**` was added to the Redirect URLs list and the real address was still refused, so the project was probed one shape at a time: `exp://host`, `exp://host:8081/path` and `exp://a.b` are all ALLOWED, while `exp://1.2.3.4` and `exp://192.168.1.50:8081/--/` are REFUSED. It is not the port, it is not the path and it is not the dots -- it is the host being an IP address, and an Expo Go address ALWAYS has one, because it is the laptop on the local network. The answer is a development build, where the address is `gyan://` and already allowed; the same build recording has needed since 2026-12-11. The only other way is pasting today's literal address in, which stops working when the network hands out a different one. Worth writing down mostly because `exp://**` looks exactly like it ought to work, and the way to find out took four minutes of probing rather than four hours of guessing -- which is what `npm run check:redirects` is for.
- 2026-12-15: **A Settings row that DOES something is coloured like a control; a row that goes somewhere is not.** The founder said there was "no sign out on the phone applications". There always has been one, four rows down Settings -- it simply did not look like anything. Every other row on that screen carries a `›` and Log out deliberately does not, because a chevron promises a screen that is coming and logging out is not a screen (the reasoning in `nav-row.tsx` from prompt 10, which is still right). What that left was ordinary white text over a grey line reading "Signed in as sam@…" -- which is precisely the shape of a row that states a FACT rather than offers an action, and it is sitting in a group with three rows that do state facts. The title now takes `Colors.link` when the row has an `onPress` rather than an `href`. That is how Gyan colours a control made of words everywhere else, it says "press me" without promising somewhere to go, and because it is driven off which prop was passed there is nothing for the next person to remember.

## 2026-12-16 — Listening to a note, marking it, sharing it, exporting it (prompt 20)

### What the founder chose, before anything was built

- **The PDF is made by the DEVICE, not by Gyan's server.** The founder was shown both and chose
  this one knowing the cost: on a computer the PDF arrives through the browser's print box rather
  than as a download, and no browser script can press a button inside that box. The reason it is
  the right trade is languages. A PDF has to carry its own letter shapes, and nine of the
  twenty-five languages Gyan offers need letters that STACK (Devanagari, Malayalam, Tamil and the
  rest) and two need letters that JOIN (Arabic, Urdu). No library that runs on a server does that
  without a text-shaping engine, so a server-made PDF would have been perfect in English and
  broken in Hindi — and broken in a way nobody here would ever have noticed, because every test
  anybody writes is in English. The phone's and the browser's own print engines shape text
  properly because that is what they are for. **Word and Markdown are plain UTF-8 and correct
  everywhere**, which is why the dialog offers Word as the always-right option.

- **A share link never carries the recording.** Offered as an option and turned down. A recording
  is the most sensitive thing a note holds and the hardest to take back once it has been
  forwarded; the summary, the action items and the highlights are what somebody actually wants to
  show. It is enforced in SQL rather than on a screen: `read_share_link` returns no file path at
  all, so there is nothing a shared page could ask storage to sign even if a later edit wanted to.

- **Marking part of a line works on a computer and not on a phone**, and the help says so. React
  Native gives an app no way to read a text selection — `selectable` text gets the operating
  system's own copy menu and the app is never told what was in it. The only workaround is drawing
  the transcript in a web view, which would cost the whole screen and is banned by
  `__tests__/no-html-rendering-test.ts` anyway. So the **star** is how a line is marked everywhere,
  and dragging is a computer-only extra. `src/lib/text-selection.ts` is the phone half and it
  deliberately does nothing, with the reason written in it.

- **The checklist is `docs/testing/prompt-20.md`.** The brief asked for prompt-18.md, which already
  held the forgot-password checklist from the 15th. Overwriting it would have destroyed the written
  record of a feature tested three days ago.

### Decisions taken while building

- **Sharing is ALLOWED when nobody has said otherwise, which is the opposite of the meeting bot.**
  A missing `meeting_bot` row means OFF because a bot records people who did not ask to be
  recorded; a missing `sharing` row means ON because nothing is shared until an owner deliberately
  makes a link with an expiry date on it. A switch nobody can find is a feature nobody uses. The
  switch exists so a workspace can refuse link sharing outright, and it is checked when a link is
  **made** and again every time one is **opened** — so switching it off kills links that have
  already been sent, at once. `docs/data-model.md` says "missing means the safe default in both
  cases"; the safe default is not the same word in both cases, and that is the argument.

- **One SQL function decides what a shared page shows, and the app cannot call it.**
  `public.read_share_link` is `security definer`, granted to `service_role` and nothing else, and
  it is never asked what to include — so the TypeScript in front of it cannot widen a link, now or
  after somebody edits it in a hurry. It returns one jsonb document with no note id, no account id,
  no file path, nobody's name, no mind map and no chat. The live database checks prove a hidden
  transcript is **absent** from that answer rather than merely unshown.

- **The shared page had to be a server function, not a loosened database rule.**
  `__tests__/migrations-test.ts` fails the build if any migration ever writes
  `grant … to anon` or `create policy … to anon`, which is the sharpest single constraint in this
  project and worth keeping. So `share-view` is the **fourth and last** function that opens without
  a login, and `__tests__/env-safety-test.ts` was updated from THREE to FOUR deliberately, with the
  reason written beside it: the first three answer another computer, this one answers a person with
  somebody's own words in it, which is why what it may answer with is decided in SQL.

- **The share token is stored as written, not as a hash.** A stored hash would be safer against a
  database leak, and it would also mean the owner could never copy their own link again — the link
  would have to be shown once and then be unrecoverable. `invites.token` has worked the same way
  since the first week and this follows it. 64 hex characters is 256 bits; it is not guessable.

- **A `share_view` row is written once an hour per link, not once per reload.** Every reload of a
  shared page is a view, and a record of what happened on an account is no use if one shared page
  can fill it. The same idea as the one-minute rule `record_my_action` has always had, at the scale
  this needs. **Nothing about the reader is kept at all** — no address, no browser, no country — so
  the sentence is "Somebody opened a share link" and there is no actor.

- **`note_export` finally does something.** It has been an allowed `audit_log` action since the
  table was made on 2026-11-21 and nothing ever wrote one, exactly as `mind_maps` sat empty for a
  month. It is written by `record_my_action` rather than by a server function, because the file is
  built on the device and there is no server call to hang it off; that is safe for the same reasons
  the other three are, and the function still hard-codes its short list.

- **The player is docked at the bottom of the screen, under every tab.** It belongs to the note
  rather than to one tab, and a player that scrolls off the top of the page cannot be paused —
  which is the one thing somebody always wants to do in a hurry.

- **Following the audio stops the moment the reader scrolls themselves**, and comes back with a
  quiet button. `onScrollBeginDrag` was the obvious way to notice and is the wrong one: it fires
  for a finger and not for a mouse wheel, so on a computer it would never have fired at all.
  `Screen` gained an `onScroll` prop instead, and scrolls Gyan did itself are ignored for 700ms
  afterwards — comparing positions does not separate them, because an animated scroll arrives
  thirty times at positions nowhere near the target.

- **An export carries the note's own words, never a translation.** A translation in Gyan always
  comes with "Translated by AI" and a **Show original** beside it, which rule 7 of CLAUDE.md
  requires, and a file has nowhere to put a toggle. So a translation is deliberately not exported
  and the dialog says so, rather than shipping a file that breaks a rule quietly.

- **The highlights list sits at the top of the Summary tab, not above the tab bar.** A note opens
  on Summary, so the top of that tab IS the top of the note — and a list above the tabs would push
  the four ways of reading a note down the screen on every note, including the great majority that
  have no highlights at all. It draws nothing when there is nothing in it, for the same reason.

- **A highlight belongs to the note, not the person.** Everybody on the account sees it, like the
  summary and the to-dos, because it travels into the note's export and onto its shared page. The
  side chat remains the one private thing. Only the person who made a highlight, or the account
  owner, can remove it — the rule `delete_note` already uses.

- **The zip writer is duplicated on purpose**, and a test makes that safe. A `.docx` is a zip of
  XML, which is why exporting to Word needs no outside package at all — but a Deno server function
  is bundled from `supabase/functions` and cannot import out of it, and pulling server code into
  the app's bundle would tie a phone release to a change made for a server. So `src/lib/zip.ts` is
  a copy, and `__tests__/zip-agreement-test.ts` feeds both the same files and compares the bytes.
  The only thing wrong with two copies is that they drift.

### Three things found while building, and all three were real

- **The star on every unmarked line was disabled**, which is the one control the whole highlight
  feature depends on. The check read `busy === lineId || busy === marked.get(lineId)`; with nothing
  being saved both sides are `undefined`, and `undefined === undefined` is true. It type-checked,
  it read correctly, and nothing threw. A browser script found it on its first run; no unit test
  and no screenshot would have. It is now a named function with its own test
  (`isHighlightBusy`), because the mistake is invisible inside markup.

- **A hidden transcript does not hide a line you have highlighted**, and the first version of the
  live database check asserted that it did — and failed, correctly. A highlight is a **quote from
  the transcript**, and highlights are shared because the owner marked them on purpose. The
  behaviour is right; what was missing was saying so, so the share dialog, the highlights list and
  the help all now say it in words, and the check was rewritten to use a line nobody highlighted.

- **`helpId="transcript"` pointed at a help entry that has never existed.** `HelpButton` draws
  nothing for an id it does not know, so the "What language was spoken?" picker has had no help
  button at all since it was built, and nothing said so. It points at `notePlayer` now.

### One more, about the tools rather than the product

- **`npm run check:db` threw away its own output when a check failed.** The checks run with
  `ON_ERROR_STOP`, so one bad line makes psql exit non-zero — and with `set -e` on, that killed
  the script while `OUT=$(…)` was still being assigned, so every line psql had printed was
  discarded. The result was "Trying to break the rules:" followed by nothing at all, with no clue
  which line was wrong. It cost a cycle here and would have cost the founder one. Fixed with
  `|| true` and a comment saying why, and `psql:` lines now count as failures so a broken check
  cannot read as a pass.

### The design pass, and the one thing it caught

Run over the five new surfaces (the player bar, the highlights list, the Share a link panel, the
Export panel and the shared page) with the frontend-design skill, which CLAUDE.md asks for on any
screen work and which a round in November was corrected for skipping.

- **It caught four middle-dot joins that I had just written.** `Works until Jan 15, 2027 · no
  transcript`, `Nov 17, 2026 · English`, `Priya · Friday`, and `Speaker 2 · 1:05` in the exported
  files. Joining two facts with a middle dot is named in this log twice already — on 2026-11-21,
  when the date and the source came apart on a note row, and on 2026-12-14, when a Sleek drawing
  asked for `14:00 · Zoom` and was refused — and `home-screen-test.tsx` has guarded it with an
  assertion ever since. It went in anyway, in four places, in one afternoon, which is the whole
  argument for running the pass rather than trusting that a rule written down is a rule followed.
  **When it stops working and what is on it are two facts, so they are two lines**; an owner and a
  due date are joined with a comma, which is what `action-item-row.tsx` has always done; and the
  shared page says **"Spoken language: English"**, which is the note page's own wording, so a
  shared note reads like the note it came from.

- **Two things the pass looked at and left alone.** The uppercase speaker label on a transcript
  line is an all-caps label, which the same list names as a tell — and it is argued for in
  `[id].tsx` already: a transcript is set like a script, and the capitals are `textTransform`, so
  the real words are what a screen reader and `getByText` see. And the new surfaces use `Section`,
  a heading with a hairline under it, rather than stacking glass cards, which is this project's
  stated alternative to the identical-rounded-card look.

- **Three things the pictures caught that no test could.** The shared page drew the Gyan mark with
  no name beside it — on the one page in Gyan that a complete stranger lands on, which is the
  exact fault the 2026-12-07 entry records about the login screen. The tick box in the Share panel
  was centred against a two-line block, so it sat beside the explanation rather than beside the
  thing it ticks (`tick-box.tsx` has `nudgeDown` for precisely this). And one help picture caught
  Expo's own floating dev button sitting over the Home tab, so it was retaken.

## 2026-12-17 — Two things the founder found by using Gyan for real

### A recording must not be signed out from under you

- **What happened.** The founder started a browser recording of a meeting, went to work in
  another tab, and fifteen minutes later Gyan's automatic sign-out threw them out. The recording
  stopped. That is the one failure this feature cannot have: working in another tab IS what
  "Record meeting" is for, because nothing joins the call and there is nothing on the Gyan screen
  to look at. The timeout was doing exactly what it was built to do, to the one person it should
  never have done it to.

- **Why the existing cover did not work.** `markActivity()` has been called from an upload's
  progress events since prompt 11, with a comment saying it exists so that a long upload is not
  interrupted. That only helps if a piece happens to be in flight at the instant the timer fires
  -- it is "something happened recently", not "do not sign out". **And on a PHONE recording it
  could never help at all**, because a phone uploads nothing until Stop: recording for an hour on
  a phone was a guaranteed sign-out at thirty minutes, and nobody had hit it yet.

- **What it is now.** `holdSignOut()` returns a release, and the sign-out does not happen while
  anything is holding it. A counter rather than a flag, so two things at once need two releases.
  Both recording screens hold it while recording **and while sending** -- finishing an hour of
  audio on a slow connection can outlast the whole timeout on its own. Letting go marks activity,
  so the clock restarts from when the recording ended rather than from whenever somebody last
  touched the screen, which during a long meeting was an hour ago.

- **What this does NOT change.** The timeout still exists and still does its job: a laptop left
  open in a cafe is still signed out. It is held open only while Gyan is in the middle of
  something it was asked to do.

### Connecting a calendar moves the page, instead of opening a second Gyan

- **What happened.** Connecting Google Calendar opened a second window, that window became the
  screen the founder was looking at, and the Gyan they started from sat behind it. Coming back
  left two copies of the app and no sign anything had happened.

- **It is the same fault Google sign-in had, in a different file that never got the fix.**
  Prompt 19 fixed exactly this for signing in -- "the page now goes to Google itself and comes
  straight back; there is no second window any more" -- and `src/lib/calendar.ts` was still
  calling `WebBrowser.openBrowserAsync` on every platform. The reasoning is identical:
  `calendar-oauth` redirects the BROWSER back to `return_to`, so on the web a second window is a
  second copy of the app rather than a sign-in flow.

- **A phone still opens the system browser, and must.** Google and Microsoft both refuse to
  finish a sign-in inside an app's own web view; that is what `disallowed_useragent` is. Two
  different right answers, not one with an exception.

- **The browser script that covered this was passing while the bug was there**, because it
  replaced `window.open` so the test would not end up on Google's real page -- which proves the
  server was asked and nothing about where the person ended up. It now catches the sign-in at the
  network, asserts the PAGE went to Google, and asserts no second window was opened.

### Two older test faults found while re-running everything

- **`DELETING AN ACCOUNT SAYS WHAT STAYS` had been failing since 2026-12-15**, when the panels on
  Data and privacy were folded shut so the end of that screen would not land on Delete your
  account. Every other test in that block was given a line to open its panel that day; this one
  was missed, so it had been looking for words that are not drawn until the panel is opened.
  Checked against the code with prompt 20's changes reverted, to be sure it was not caused by them.

- **`skip words are saved` was the one flaky script in the suite.** It blurred the box and read
  the recorded calls on the very next line, racing the save it had just started -- so the last
  `rules` call was usually still the one from choosing the rule a moment earlier, which carries
  no skip words. It waits for the save now.

## 2026-12-18 — Meeting templates, real speaker names, follow-up email drafts (prompt 21)

### Which six templates, and why they are rows

`docs/data-model.md` has carried "which meeting types to offer as templates (sales call,
interview, lecture, standup)" as an open decision since week one. **Decided: six —
general meeting, sales call, interview, daily standup, one-on-one, project kickoff.**

Lecture was left out. A lecture is one person talking, so what it wants is a structure Gyan does
not have (an outline, not a summary), and guessing at it would have put a seventh thing in the
picker that nobody picked. **The founder can add it as a row** in the Supabase dashboard if a
customer asks — which is the whole reason the template text is a table and not code, exactly as
the five meeting platforms became rows in prompt 15.5.

The six were chosen to cover the kinds of meeting a first customer actually records, and each one
has to produce a *visibly* different write-up or the feature is decoration. A sales call leads
with **what the customer wants** and **objections and concerns**, not with key points.

### Five things decided while building

**1. The summary's shape becomes data, and the four old columns are still written.**
A summary was four fixed columns — overview, key_points, decisions, open_questions. It is now an
ordered `sections` list, and `finish_summary` *also* fills the old columns from whichever sections
carry their keys. The dual write was not caution: the search index (`private.refresh_meeting_search`),
the recap email (`claim_recap`) and the shared page (`public.read_share_link`) all read those
columns, and one of them nearly got missed. Writing both means **a reader that was overlooked keeps
working instead of going blank**, and **nothing had to be backfilled** — every note made before
today has `sections = null` and reads through one fallback helper.

The first draft of this plan had the general template keep the old shape and only other templates
use sections. That was dropped: the SQL had to learn sections either way, so the fork bought
nothing and would have forked the AI schema, the parser, `finish_summary` and the translation
shape for ever.

**2. The model is never asked for a heading.**
The schema handed to Claude is an object **keyed by the template's own slugs**, with every slug in
`required` and `additionalProperties: false`. The heading a person reads always comes out of the
table. Two reasons, and the second is the one that matters: a heading cannot come back misspelled,
half-translated or missing; and **a heading can never carry a sentence a hostile transcript asked
for**, because nothing a model sends back is ever drawn as one.

It is a keyed object rather than a list with a fixed length because **a structured-output schema
does not support `minItems` or `maxItems` at all** — that was checked against the current API
documentation rather than assumed, and it is the reason the first design was wrong. A list could
have come back short and been paired against the wrong headings in silence.

**3. A rename does not rewrite the transcript.**
`transcript_segments.speaker_label` goes on saying `Speaker 0` for ever, and the name is drawn over
it and put into the prompt. The alternative — an `update` across every line of the note — is a
one-way door through 60,000 lines of somebody's meetings, and it would let the recording, the
transcript and the note disagree about what was said. Drawing it over instead makes a rename
instant, free and undoable, and means **"Use Speaker 1 again" loses nothing**.

The swap into words Claude already wrote is matched on a **non-letter-or-digit boundary, longest
label first**, so "Speaker 1" inside "Speaker 10" is left alone. It was written with `\b` first,
which is wrong for any label that does not begin and end with a letter or a digit — a unit test
caught it, and both copies of the helper were fixed.

**4. Calendar attendee names are read live and stored never.**
The founder was asked and chose this. Gyan stores no calendar content at all — not a title, not an
attendee, not a link — and the live privacy policy says so. **What is remembered is the names the
person typed**, which are their own words and not calendar content, and those come back as
suggestions with no new table: the account's own `note_speakers` rows, grouped.

**5. A follow-up is never sent by anything but a press.**
Drafting, listing the people and sending are **three different calls**, of which one sends, so
there is no flag to get wrong. The `follow-up` function has **no internal-caller door at all** —
the only function in Gyan without one — so nothing in Gyan can send one even by mistake; a test
reads `summarize`'s own source and insists this function's name is not in it, because the hook an
automatic send would hang off already exists and already has two things on it.

**The email goes through the `gyan@gyantechai.com` mailbox at Hostinger, not Resend.** The brief
asked for Resend; Gyan tried it on 2026-11-19 and dropped it, and the only live mention left is a
line in `docs/security/vendors.md` saying it is no longer used. The founder was asked and chose the
existing mailbox: **nothing new to sign up for, no new key and no DNS change.**

### What was refused, and why

- **Names in cross-note search results.** A renamed speaker shows on the transcript, in the
  summary, on the to-dos, in all three export formats, on the shared page and in the mind map.
  It does **not** show in the Search screen's results across all notes, because a passage from the
  Meaning tab has its speaker baked into the snippet text and fixing that properly means
  re-embedding every note. Written down as an honest limit rather than quietly left.
- **Names in a chat answer.** The same reason for Ask, which reads `chunks`. The note's own Chat
  tab reads the transcript live and could carry names cheaply; it was left for a later round
  rather than half-done here.
- **A twelfth parameter on `log_email`.** A default would have given Postgres two candidates for an
  eleven-argument call and made it refuse every recap the moment the migration ran. A separate
  `log_follow_up_email` with the same body is the boring, safe answer.
- **Threading the template through `create_note`.** Seven functions across six migrations insert
  into `meetings` and none can gain a parameter without being dropped and recreated. The template
  is resolved at claim time instead, with one small `choose_note_template` rpc for changing it.

### Five things the tests found before the founder could

1. **`\b` does not work for a label ending in punctuation**, so a speaker named `A (1)` would never
   have been renamed anywhere. Found by a unit test written for the "Speaker 10" case.
2. **The follow-up dialog had no way out on a phone.** The panel fills the screen, so the only
   thing to press was a sliver of backdrop above it. Found by the viewport script, fixed with a
   Close button that is drawn whether or not there is a draft yet.
3. **Three of my own database checks were passing for the wrong reason.** They ran as `postgres`,
   which bypasses row-level security entirely, so "B cannot read A's template" proved nothing at
   all. `set local role` only lasts for its own transaction, and a top-level one in psql is its own
   transaction. Fixed by setting the role inside each block — and the checks then failed honestly
   before passing honestly.

### One comment that failed the test it was explaining

The migration's note about `profiles` quoted the older `grant update (...)` line in full and then
named the admin flag a sentence later. The guard that refuses any grant naming that flag allows
newlines between the two, so **the comment itself failed it**. Left written down in the migration,
because it is a good trap.

- 2026-12-19: **Something on this machine makes byte-identical `" 2"` copies of files, and they are
  not inert.** The moment pull request #16 merged and 83 new files landed in the working folder, 83
  copies appeared beside them -- `templates 2.tsx`, `20261218100000_meeting_templates 2.sql`,
  `27-templates.spec 2.ts` and so on. Every one was byte-for-byte identical to its original and none
  was tracked by git, with mtimes days older than the merge, which is the fingerprint of a
  file-syncing service (iCloud Desktop, Dropbox) restoring shadow copies rather than of an editor or
  of the other agent working in this repo.

  **Three of the places they land are harmful, and `.gitignore` fixes none of them**, because Jest,
  Expo Router and the Supabase CLI read the folder and not git:

  - `__tests__/* 2.ts` -- Jest ran **139 suites instead of 121**, every duplicate silently passing,
    which inflates the number quoted as evidence that the work is done.
  - `supabase/migrations/* 2.sql` -- two files claiming the same version number. The next
    `supabase db push` has to resolve that, and nothing good is on the other side of it.
  - `src/app/* 2.tsx` -- **every file under `src/app` is a page.** `settings/templates 2.tsx` and
    `s/[token] 2.tsx` would have been built into the public web bundle and served at
    `gyan.expo.app`. They were caught in the build that was about to be deployed.

  Removed after asking, with a copy kept first. **Check `git status` after every merge or branch
  switch from now on, before building or deploying anything**, and compare `npx jest --listTests |
  wc -l` against 121. A duplicate that only ever duplicates is invisible; one that becomes a public
  page is not.

## 2026-12-19 — A native package, imported at the top of a file, took down the whole note screen

### What happened

Both phones -- an iPhone and an Android -- could not open a **note**. Not export one: open one.
The iPhone said `Cannot find native module 'ExpoPrint'`; Android said `Cannot read property
'ErrorBoundary' of undefined`, which is Expo Router asking a screen that never loaded for its
error handler, and reads like a completely different bug.

One cause. `expo-print` and `expo-sharing` are **native**: their JavaScript is only a doorway to
code that has to be **compiled into the installed app**, and asking for one that was not
compiled in throws the moment it is **imported** -- before a single line of the file runs. The
installed development builds were made on **12 December (Android)** and **14 December (iOS)**;
both packages arrived on the **17th**, with the export feature. A native part cannot reach an
installed app over the air from `npx expo start` or from `eas update`; only a new build carries
it. So the phones had the new JavaScript and none of the machinery it asks for.

`src/lib/download.ts` imported both at the top. The note screen reaches download.ts through
`export-dialog.tsx`, so the throw travelled all the way up and took the screen with it.

### The rule

**In anything a screen can reach, a native package is required inside the function that uses it,
not imported at the top of the file.** That keeps a missing part the size of the thing that
needs it: the note opens, and only the export buttons say what is wrong -- and they say
*"Install the newest version of Gyan"*, not *"try again in a moment"*, because nothing anybody
can do in a moment compiles a native module.

`expo-file-system` stays at the top of download.ts deliberately. It has been in every build
since 16 November, and recording would be dead long before anybody reached this file.

`require` and not `await import(...)`. Metro is happy with either; **Jest runs this project as
CommonJS and hands `import(...)` to Node, which refuses it without `--experimental-vm-modules`**.
The first version of this fix used `import(...)` and every export answered "this app is too old"
in every test while working perfectly on a phone -- the same blindness, pointing the other way.

### Why no test caught the original fault

`__mocks__/expo-print.js` stands in for the real module automatically, so under Jest the import
has always succeeded. **That mock was written because the real module throws on import** -- the
exact fault -- and its own comment says so. It made the bug invisible everywhere.

So the rule is also checked by **reading download.ts as text**. No test that runs the code can
catch this coming back: the moment somebody writes `import * as Print from 'expo-print'` at the
top again, the mock makes it work and every test still passes.

One more thing the mock was hiding: `printToFileAsync` handed back a uri with **nothing at it**,
so the move that renames `3f9c1a2b.pdf` to the name the person asked for could never have been
tested -- it throws *File does not exist*. The stand-in now really writes a file into jest-expo's
file system, and the rename is really checked.

## 2026-12-19 (later) — Two panels at once, and a template hiding below the fold

### The freeze: one panel closing while another opens

Tapping anything in a note's **More** menu did nothing on the founder's iPhone and left the
screen unresponsive. Every item in that menu does the same two things in one breath:

```
setMoreOpen(false);
setTemplateOpen(true);
```

Every panel in Gyan is a React Native `Modal`, and on a phone that is a **real window belonging
to the operating system**, not a box drawn on the page. Each panel also stays mounted for the
length of its exit (0.32s) so it can slide away. So for a third of a second there were **two
windows**, one going and one coming — and iOS will not put up the second while the first is
still coming down. Nothing appeared and the half-gone window went on swallowing taps.

Not one button: Written as, Draft a follow-up, Export, Share a link, Language, Translate and
Send recap all do it, and so does the `...` on every row of Home.

### The rule, and why it is not a wait

`src/hooks/use-panel-turn.ts` owns the "stay on screen while sliding away" that all six panels
had each written out for themselves, and adds one rule: **a panel being asked to open tells the
one in the way to go NOW**, cutting its slide-away short, and goes up one short beat (50ms)
later. Tapping a menu item therefore reads as it should — the menu is gone at once and the next
panel arrives. The full 0.32s slide-away is still what you get when you close a panel back to
the page, which is the only time anybody is watching it.

Three things decided while writing it:

- **Membership, not effect order.** A panel joins a module-level set when it mounts, and the
  arriving panel asks that set who is in the way. Reading "is this panel still wanted?" from a
  ref set during render means the answer is already right whichever order React happens to run
  two siblings' effects in. An earlier version read a "closing" count and would have been wrong
  if anybody reordered the JSX.
- **Nothing happens on the web**, where a `Modal` is a `<div>`: nothing is presented, nothing
  can clash, and the browser scripts should not pay a beat for a phone's problem.
- **The beat is not a guess at a duration.** React unmounting a `Modal` is not the same moment
  as iOS taking the window away; the dismissal finishes on a later turn of the run loop.

**Panels opened from inside a panel still work.** Help is reached from a button inside a panel
and the one underneath stays open. The rule is "nothing opens while something is LEAVING", not
"only one panel ever", and there is a test for exactly that.

### Why every test passed through it

On the web a `Modal` is a `<div>`. Every browser script and all 3,114 unit tests were green
while both phones were stuck — the same shape of blindness as the export crash earlier the same
day, pointing at a different thing.

**Jest runs this project as an iPhone**, which is the one thing that made a real test possible:
`__tests__/panel-turn-test.tsx` counts how many panels are on screen at each step of a handover
and insists on never two. Checked by putting the old behaviour back: three of its tests fail,
and pass again with the fix.

Ten tests in `note-screen-test.tsx` had to learn to wait for the panel a menu opens. A `findBy`
nested **inside** `act()` never gets the chance, so the find moved out — written up on the
`pressRadio` helper there.

### The missing template: it was there, 700 pixels down

The founder made a template, opened the picker on a note and reported it missing, while
Settings → Meeting templates showed it. **Two faults, and it is not known which one they hit.**

1. **The list was read once per screen.** `if (!templateOpen || templates.length > 0) return`
   kept the first answer for as long as the note screen stayed alive — and a phone's tabs keep
   a screen alive while you go to Settings and come back.
2. **Your own templates came last.** The query orders built-in ones first, so a new template sat
   under all six of Gyan's in a sheet that covers 88% of a phone and shows no sign of scrolling.

The database was checked rather than blamed: the read rule allows an account its own templates,
a new one is `is_active` by default, `sort_order` defaults to 100. Nothing was wrong down there.

Now the list is re-read every time the picker opens — keeping what is on screen while it loads,
so a failed read leaves a list a moment old rather than wiping it — and **your own templates
come first**, under a **Your templates** heading, with **Gyan's templates** below. The headings
appear only when there are two groups to tell apart; an account on its first day sees six
templates and no headings.

### What was run

3,132 unit tests (18 new), 438 browser scripts, typecheck clean, and lint back to exactly the
count it was at before this change.

### What could not be checked

**Neither fault was reproduced on a device.** EAS Simulator is a limited-access feature and is
not enabled on this account (`simulator:availability` → `available: false`), and this Mac has
neither Xcode nor Android Studio — only command line tools. So the iPhone half rests on reading
what React Native's `Modal` does on iOS plus a Jest test of the invariant, not on a screen that
was watched. Said here rather than left to be assumed.

## 2026-12-21 — SDK 58.1 breaks the app after you log in, and nothing but the browser scripts says so

### What happened

The founder reported a **blank screen on web and on both phones**. Nothing in Gyan's own code
had changed. At 10:19 that morning the dependencies had been upgraded in the working folder and
never committed — the shape of `npx expo install --fix`:

| | was | became |
|---|---|---|
| `expo` | 58.0.25 | 58.1.4 |
| `expo-router` | 58.0.31 | 58.1.1 |
| `react-native` | 0.88.1 | 0.88.2 |
| `@expo/ui` | 58.0.28 | 58.2.0 |

plus `expo-dev-client`, `expo-image`, `expo-splash-screen`, `expo-status-bar`,
`expo-glass-effect`, `expo-web-browser`, `react-native-screens`, `react-native-worklets`,
`jest-expo`.

### The two halves of the blank screen

**The phones were a fingerprint mismatch.** Several of those packages are native, and the builds
installed on 19 December were compiled against the old ones. EAS's own hash of everything
affecting the native side proves it:

```
build on the phone                     4b3ae83559119470be42388a9ce8fc7365c790e6
project after the upgrade              87d40735f8e72bfe9a93729053989c91ef9fc66f
project with the upgrade put back      4b3ae83559119470be42388a9ce8fc7365c790e6
```

So this half needed no fix at all: putting the versions back made the installed builds match
again, with no new build.

**The web half is a real fault in the upgrade.** After signing in, the app never reaches Home.
The failure screenshot shows it on **Ask**, with Ask lit in the sidebar — which points at the
tab navigation and so at `expo-router` 58.0.31 → 58.1.1, though that was not narrowed to a
single package. Measured both ways on the same test:

| | `a good login lands on Home` |
|---|---|
| old versions | passes in **7.2s** |
| upgraded | **two 60-second timeouts** |

Across the three specs run: **36 passed in 2.3 minutes** on the old versions; **21 of 36 failed,
taking 41.9 minutes**, on the upgraded ones. Everything that failed was a screen you can only
reach by logging in.

### The trap worth keeping

**Every gate a person would normally run was green on the broken version**: typecheck clean,
3,132 unit tests pass, and `npx expo-doctor` reported 20 of 20 checks passed. None of them logs
into the app. Only the browser scripts do, and they are the slow ones nobody runs after a
routine dependency fix.

So: **after any change to `package.json`, the browser scripts are the gate, not `npm run
check`.** `expo-doctor` passing means the versions agree with each other, not that the app works.

### What was done

The upgrade was put back with `git stash` rather than deleted, so it can be picked up again —
it is a real bug worth reporting to Expo, and narrowing it to one package is work still to do.
Gyan stays on SDK 58.0.x until then.

## 2026-12-21 — Sleek, the design tool, is paid for until December 2027

Sleek ([sleek.design](https://sleek.design)) drew the four screen pictures in `docs/design/sleek/`
on 2026-11-18. Nothing written down said whether the account behind them was still paid for, so
here it is.

The account is on the **Pro plan, billed yearly**, bought on 2026-12-15. One project lives in it:
**Gyan**, id `tWmySNLIkTd` — the same id already named in `docs/design/sleek/README.md`. Credit use
is 323 of 43,000 for the period, so the allowance is nowhere near spent.

**Access ends on 2027-12-14, and the plan is set to cancel at that date.** It will not renew on its
own. Everything works normally until then. If Sleek is still wanted after that, somebody has to turn
renewal back on in the Sleek billing settings before 2027-12-14.

### How this was checked

A read-only call to `GET /api/v1/projects`, using the `SLEEK_API_KEY` in `.env.local`, answered
`200` with the Gyan project. A free or capped account answers `403 FORBIDDEN` or `out_of_credits`
instead, so a plain `200` is what confirms the plan is live. The rest — plan name, billing period,
credit count, end date — was read off the Sleek dashboard, because the API has no billing endpoint
to ask.

The key stays in `.env.local`, which is never committed. Sleek is a **build-time tool only**: no
app code calls it, and no key of Sleek's ever reaches a user's phone.

## 2026-12-21 — Slack and Teams, the action item hub, reminders (prompt 22)

**The webhook is encrypted, and the key is not in the database.** Every other vendor credential
gyan holds is a server secret, and the calendar went further and keeps no token at all — it hands
the refresh token to the bot service and forgets it in one function call, so there is nothing to
leak and nothing to encrypt. A Slack webhook breaks that pattern: it is a bearer credential that
has to come back out of storage every time a note is posted, and there is no third party to hand
it to. So it is stored as AES-256-GCM ciphertext in `integrations.settings`, with the key in
Supabase's function secrets. **What that buys is exactly one thing and it is worth having: a dump
of the `integrations` table yields base64 and nothing else** — a backup on a laptop, a snapshot
restored into the wrong project, an admin reading rows in the dashboard. It does NOT protect
against somebody who can run gyan's own functions, because they can ask the crypto to decrypt.
Supabase Vault was considered and turned down because its key would live in the same project,
which is the thing this is defending against. The first migration asked for this in a comment on
day one: *"Slack, Teams, and email settings. Any token kept here must be encrypted."*

**Microsoft retired the simple route, so Slack and Teams connect differently.** Slack has an
install flow: one button, a channel picker on Slack's own screen, done. Teams does not, because
Office 365 Connectors — the "Incoming Webhook" every tutorial describes — were disabled between
18 and 22 May 2026 and, in Microsoft's words, "will no longer function". The replacement is a
Workflows webhook the customer makes themselves and pastes in. The alternative was an Azure app
registration, an Azure Bot, a Teams app package and a tenant admin's consent, plus Teams Store
submission — weeks of work and a review, for the same message in the same channel under a
different avatar. **The screen says why Teams is harder rather than leaving somebody to wonder.**

**An action item's owner is a real person, and the spoken name stays.** `owner_name` is what
somebody said in the meeting ("Priya"); `owner_user_id` is the person gyan will actually email.
They sit side by side rather than one replacing the other, which is the speaker-names rule
applied to to-dos: the transcript is never rewritten, the real name is drawn over it. **An item
nobody has been picked for is reminded to whoever made the note** — the founder chose that on
2026-12-21 over reminding nobody, on the grounds that the items nobody claimed are exactly the
ones that get forgotten. An owner must be on the account, enforced in SQL rather than on screen:
without it, anybody could point a to-do at any user id in gyan and make it email a stranger about
a meeting they were never in.

**A re-summarize keeps hand edits, and loses the ones whose words changed.** `finish_summary`
deletes every action item and re-inserts the AI's answer, which until today only cost you the
ticks. It now snapshots every row a person touched and puts it back on rows whose `text` matches
**exactly**. Matching on the words is the honest limit and it is said out loud in the help: an
action item has no stable identity across two readings of a transcript, and the AI may word the
same promise differently under a sales-call template. **Matching more loosely — on a prefix, or
on similarity — would quietly attach somebody's due date to a different promise, which is worse
than losing it.** Two live database checks fail if the snapshot is reverted.

**Reminders are off by default and are each person's own.** Everything else in this round is
per-workspace and owner-only, because posting into a channel is a thing the workspace does. A
reminder lands in one inbox, so it lives on `profiles` beside the language and the template — the
prompt-21 shape. Off to begin with, like the meeting bot and automatic recaps: gyan does not
start emailing somebody because a feature shipped.

**The unsubscribe token never expires, and that is argued for rather than overlooked.** Every
other signed thing in gyan expires in ten minutes, because every other one grants something. This
one grants nothing: the function behind it takes one argument, can only ever turn reminders OFF
and never on, and can read nothing at all. A leaked token could cost somebody their reminders and
nothing else. Weighed against an unsubscribe link that stops working in an email somebody kept —
which is what makes people press the spam button instead, costing every other gyan email its
chance of arriving — that is the right trade. It is written in `reminders/token.ts` so nobody
"fixes" it later.

**The hub is a screen, not a sixth place in the navigation.** The bar along the bottom has five
places and both files that draw it are built around that count; a sixth label at 390 pixels is
four characters each. It is reached from a card at the top of Home — which is where the "Needs
you" pill has been pointing since prompt 13 without having anywhere to point to. **The card draws
nothing at all when there is nothing to do**, because an empty card saying "0 things to do" takes
the space the notes go in to announce that a feature exists.

### What Sleek drew and what was refused

The three runs went into the existing **Gyan** project (`tWmySNLIkTd`), which already held the
navy-and-glass style direction from 18 November, so no style direction and no `referenceId` was
sent — a reference carries a full style guide of its own and would have overwritten the look.
Layout, hierarchy and empty-state wording are Sleek's. Colours, radii and typefaces are
`src/constants/theme.ts`, because CLAUDE.md names those values and the app has one token module.

Four things Sleek asked for were turned down:

1. **The hub's five pills as a row that scrolls sideways.** It looks right in a drawing and
   breaks `expectNoSideScroll`, which every browser script checks. The row wraps instead. The
   same missing line broke the note page's tabs on 2026-11-19 and the mind map's on 2026-12-10,
   both times invisible until there was one item too many.
2. **Cancel as a full-size button under Post.** Two buttons side by side say the two answers are
   equally likely, and they are not — the correction three other screens got on 2026-12-15. It
   is a quiet link.
3. **Vendor logos** on the Integrations panels, drawn as Iconify icons. gyan ships no icon
   package, and adding `react-native-svg` would be a new native dependency and therefore a new
   phone build — which is precisely the 2026-12-19 crash. The names carry it.
4. **The privacy line under a full preview.** Sleek put "your workspace keeps what was said out
   of posts" beneath a preview still showing the overview and every action item, which is a
   sentence contradicting the thing directly above it. The preview itself now shrinks.

One thing Sleek's Integrations drawing contains that is NOT in the real app: a "Meeting platforms"
list of five Connect buttons. That is the November mockup's own invention; only the new section
was taken from it.

---

## 2026-12-31 — access codes, free plan grants and the waitlist (prompt 22.5)

### Entitlement comes from a subscription OR a grant, and the better one wins

**This is the decision the rest of this round exists to serve, and it is the one to read before
billing is built.**

`private.entitlement(account_id)` is now the single function that answers "what is this account
allowed to do". It combines two sources:

1. **The plan on the account** (`accounts.plan_id`). Today that is Free for everybody, because
   nothing can change it. **When billing is built, a paid subscription sets this** — and nothing
   else about the design has to move.
2. **A live grant** (`plan_grants`): a row saying "this account is on Pro, free, until this date".

The better of the two wins, decided by a new `plans.rank` column — one integer, because the limits
cannot decide it between them (a plan with more meetings but fewer seats is not obviously better).

**Billing extends this function rather than replacing it.** Before this round, five separate gate
functions each did their own `join public.plans`, and the app had a *second*, different answer in
`src/lib/notes.ts`. All seven now go through `entitlement`. Whoever builds billing changes one
function, not fourteen call sites, and a person on both a paid plan and a grant gets the better of
the two instead of whichever one the code happened to look at.

### A grant is a row in our own database, never a subscription anywhere else

No Stripe customer, no Apple transaction, no Play purchase. Nothing is sent to any of them and
nothing renews. A grant is `account_id`, `plan_id`, `starts_at`, `ends_at` — and that is all.

Faking a subscription at a payment provider to represent a free gift would mean reconciling a
thing that does not exist against a thing that does, forever, and would put a false record in
somebody else's system that we could not correct.

### Expiry is COMPUTED, never applied

There is no "expire the grants" job and there must never be one. `entitlement` reads the end date
every time it is asked, so when the date passes the grant simply stops matching and the account
falls back to its own plan. Nothing is written, nothing is deleted, nothing has to run.

**This is not a style choice.** Every scheduled job in this project is a pg_cron job somebody
creates by hand in the dashboard, and `docs/runbook.md` carries the warning in those words —
after one of them was never created at all and the recordings backup silently copied nothing for
over a week. A design where the limits are only correct if a nightly job ran would be repeating a
mistake this project has already paid for.

The nightly job added alongside this (`supabase/functions/grants`) sends two warning emails and
writes an audit row. **If it is never deployed and the cron job is never created, every limit is
still exactly right and nobody loses anything.** The only thing missing is the warning.

### When a grant ends, nothing and nobody is removed

- **Every note stays.** Notes have no plan attached and nothing here deletes one. They stay
  readable, searchable, exportable and shareable, however many there are.
- **Every person stays** — the founder's decision, taken on 2026-12-31 over the stricter reading.
  All members keep their logins and see every note; the account simply cannot add another until
  it is on a paid plan again. The seat number is therefore only ever compared against somebody
  *new* being added, which is why `private.seats_allowed` is called at the three places that add
  or list people and nowhere else.
- What changes is what can be *made* from then on: fewer new notes a month.

A tester who loses access overnight without warning is a tester who does not come back, and
"nobody ever loses data" reads as an empty promise if the people are removed instead.

### The gate is the sign-up trigger, not the sign-up screen

Signing up happens two ways: email and password, and **Continue with Google**. Google never
touches Gyan's own sign-up form, so a code box checked by the screen would be walked round by one
tap — the form was never submitted, so nothing checked anything.

Both ways end at one insert into `auth.users`, so `public.handle_new_user` is the gate. The screen
checks the code first only so that a bad one is answered at the box rather than after a password
has been typed; it leaves a **reservation** against the typed email address, and the trigger looks
for that. A person who codes against one address and then signs in with a different Google account
is refused, and the screen says so in plain words.

**Turning the switch on never locks out anybody who already has an account.** The trigger fires
only on insert. This is written down because it is the obvious fear and it is unfounded.

A waiting reservation **holds a use**, exactly as a waiting team invite holds a seat. Without it,
a code with one use left could be reserved by two people in the same half hour and the second
would fail at the trigger with a password already typed.

### A code never says why it failed

"No such code", "that one is used up" and "that one expired" are three different facts about which
codes exist, and somebody working through guesses learns from the difference. There is one
sentence for all of them: *"That code did not work. Check it and try again."* The database counts
ten tries an hour per email address and refuses the eleventh.

Codes are `GYAN-` plus ten characters from a 31-letter alphabet with no `0`, `O`, `1`, `I` or `L`
in it — about forty-nine bits, drawn from `gen_random_uuid`'s cryptographic source with the biased
bytes thrown away rather than folded in. A code can be read down a telephone and tells you nothing
about any other code.

### The grant code box IS on the phones, behind a switch that can turn it off

Apple's guideline 3.1.1 says an app "may not use their own mechanisms to unlock content or
functionality, such as license keys". A box in Settings that turns on a paid plan is that
mechanism, even though no money changes hands. **This was put to the founder on 2026-12-31 and he
chose to have it on iPhone and Android as well as the web**, because a tester who has to find a
browser to redeem a code is a tester who does not.

It does **not** break the rule about discount boxes: a free grant is not a discount, nothing here
takes money or shows a price, and **no discount code box is built anywhere in Gyan**.

To make the choice cheap to reverse, the box's visibility on phones reads
`security_settings.grant_box_on_phones`. If a reviewer ever objects it can be switched off from
the Supabase dashboard **with no new build**, and the web box keeps working. It ships **on**.

### Discounts: web through Stripe, phones through Apple's and Google's own systems

Read from the live rules on 2026-12-31, and the founder's intention turned out to be the safe path:

- **Web:** anything. Stripe coupons, percentages, free months. Neither store has a say over
  gyantechai.com.
- **iPhone:** Apple's own **offer codes**, made in App Store Connect, which give "a subscription at
  a discount or for free for a limited time". An existing subscriber can only redeem one at the
  same level or an upgrade.
- **Android:** Google's promo codes give **free trials, not free subscriptions** — the person still
  needs a payment method and it auto-renews. 10,000 one-time codes per quarter per subscription,
  500 per quarter for one-time products across the app, one promo code per subscription product.
- **No discount code box inside the phone apps.** Not built.

**One thing found that would allow more, and deliberately not acted on:** since the 2025 US
ruling, apps on the US storefront may carry buttons and links out to other ways of paying, which
would let the iPhone app link to Stripe checkout. The source for that was secondary rather than
Apple's own text, and 3.1.1 was reworded again on 16 October 2026. Gyan's first market is the US
so it may be worth real money, but nothing has been designed around it and nothing should be until
it is checked against Apple's own wording.

### The reviewer code is a placeholder in git

`docs/store/submission-notes.md` carries the exact wording for Apple, Google and the Google OAuth
reply, with `GYAN-REVIEW-XXXXXX` where the code goes. The real value lives in `.env.local` and in
the `access_codes` table.

The founder's brief asked for the code itself to be written into that file. It is not, because
hard rule 1 says a key never goes in a committed file and a code that never expires is a key —
and because editing the file later does not remove it from the GitHub history. He agreed on
2026-12-31.

### access-code is the seventh function that opens without a login

The list in `__tests__/env-safety-test.ts` is the most consequential one in the project, so this
is argued for rather than waved through: everybody it serves is **signed out by definition**.
Somebody on the sign-up screen has no account, and the only question they are asking is whether
they may make one.

What makes it safe is how little it can do — three actions, no others. It answers one boolean, says
yes or no about one code, and adds one row to the waitlist. It can read no note, list nothing and
name no person. **It cannot create an account**: the most it does is leave a reservation, which is
worth nothing on its own, because the gate is the database trigger.

## 2027-01-02 — An account with no code is born locked, not refused

**This undoes, two days later, the strongest part of the design of 2026-12-31.** That matters
enough to write down properly, because the first version was not wrong — it was unusable with
Google, which is a different thing and is only discoverable by using it.

### What the gate was

`handle_new_user` refused. With `invite_required` on, an insert into `auth.users` with no live
reservation raised, and no account was made. One gate, no second door, nothing to keep in step.

### Why that could not survive Google

Signing up with Google does not pass through Gyan's form. The page goes to Google; Google hands
the account to Supabase; Supabase creates it. At the moment the trigger runs, the **only** thing
it can see about the person is their email address. Nothing can be carried through that round
trip — not a code, not a ticket, not a session.

So the code had to be reserved against an address typed into a box **before** leaving, and then
matched against whichever address the person picked at Google. Two strings, entered minutes
apart, by one person with no reason to think it mattered. `george.k@gmail.com` and
`georgek@gmail.com` are one inbox and two strings.

The founder hit it on 1 January with a Team code, then again with a Pro code, and was then
locked out of logging in as well — because every Google login was another attempt to create the
account that kept being refused. Checked against the test project rather than guessed at: all
codes read **0 used**, no grants, gate on. No account had ever been made.

### What it is now

The gate moved from *may this account exist* to *may this account do anything*.

| | |
|---|---|
| gate off | admitted |
| gate on, reservation held | admitted, code spent, grant applied — unchanged |
| gate on, no reservation | **the account is made and left locked** |

A locked account can sign in and do nothing: five functions refuse it — `assert_under_limit`
(which is every creation door in Gyan, all fourteen), `chat_questions_left`, `seats_allowed`,
`over_meeting_limit` and `assert_bot_allowed`. `public.admit_with_code` is the only way out, and
`AdmissionGate` puts that screen in front of everything else.

### What it costs, and it is a real cost

**Anybody with a Google account can now create a locked, empty account.** Before this they could
create nothing. That was taken deliberately, with the founder's agreement, in exchange for a
sign-up that works. They can do nothing, `admin_list_locked` makes them visible on the admin
screen, and none of it applies once `invite_required` is off.

### Three decisions inside the decision

1. **One rule for both sign-up paths, no provider sniffing.** It would be narrower to keep the
   hard refusal for email-and-password and soften it only for Google, by reading
   `raw_app_meta_data ->> 'provider'`. What GoTrue puts in that field at INSERT time for a
   Google sign-up cannot be verified from here, and a gate that turns on an unverified field
   fails silently and is found out months later. One rule is a rule that can be tested.
2. **The refusal is in the five gates, not in `private.entitlement`.** Entitlement is one place
   instead of five and was the obvious choice. It is also the **display** read —
   `get_plan_and_usage` and `meeting_minutes_allowed` both call it — and a display read that
   raises hands somebody a broken screen instead of the screen asking for their code. Two of the
   five return **zero** rather than raising, for the same reason.
3. **Belonging to any admitted account is enough.** This also fixes something that was simply
   broken: `accept_invite` runs *after* a normal sign-up, so with the gate on an invited team
   member could not sign up at all unless they also had an access code — which nobody would ever
   have sent them.

### The thing worth remembering

`MESSAGES.wrongEmailForCode` was written for the exact failure above, on the day the failure was
designed in, and was **defined and referenced nowhere**. It could never have reached anybody. A
message with no caller is not a message. If one is added, something must use it the same day.

## 2027-01-02 — A workspace handed over by `remove_member` inherits admission, it is not simply granted

When the owner takes somebody off a team, `remove_member` hands that person a fresh Free workspace,
so they are not left belonging to nothing. Since `admitted_at` exists, that insert has to say
something about it, and there were two ways to say it.

**Chosen: inherit it from the account being left.** They could use Gyan a moment ago, so they still
can — and nothing more than that is claimed.

**Rejected: always admit the fresh workspace.** It is one word shorter, it passes exactly the same
check, and it quietly turns `remove_member` into a way out of a locked account: a locked owner
removes somebody and hands them an admitted workspace of their own. Whether that state is reachable
today is beside the point. Inheriting makes the question not worth asking.

**Also settled here: a locked account stays locked when the invite-only switch goes off.**
`private.is_admitted` and `public.am_admitted` read `accounts.admitted_at` and never look at
`security_settings`. Reading the switch would mean that closing sign-up for a week and then opening
it admits everybody who piled up at the door in that week, in one go, with nobody having decided to
let any of them in. The cost of keeping them separate is that a locked account is locked whatever
the switch says — which is how one missing column in `remove_member` locked people out even with
the gate off.
