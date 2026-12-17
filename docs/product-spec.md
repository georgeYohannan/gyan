# gyan product spec

This spec says what gyan does in version 1, screen by screen. Save it as docs/product-spec.md in your code folder and add it as knowledge to your Product, Design, and Build projects. When a decision changes it, update this tab first.

## Goals

- Turn any conversation into a transcript, summary, action items, and mind map in under 1 sitting, without the user typing notes.
- Let users ask questions about their notes in a side chat, and read answers in their own language.
- Ship 1 codebase that runs on the web, iPhone, and Android, with a dark, glowing look that matches gyantechai.com.

## Roles and plans

| Role | Can do | Notes |
| --- | --- | --- |
| Free user | Create notes, use side chat and translation, up to the free monthly limit | Free limit starts at 5 meetings per month |
| Paid owner | Everything a free user can do, plus a higher limit, team seats, and billing | Owner pays. Owner invites team members |
| Team member (seat) | Create and read notes under the owner's plan | Uses 1 seat |
| Admin (you) | Change plan limits, seat rules, and see usage and cost | Internal admin page, not shown to customers |

Plan limits live in a database table. The numbers below are proposed rules to confirm in the decision log:

| Rule | Proposed | Status |
| --- | --- | --- |
| What counts as 1 meeting | Each uploaded recording, phone recording, browser recording, or bot meeting counts as 1. Pasted text and text files never count, and still work at the limit. A meeting counts only when the note reaches Ready | Set |
| Free plan limit | 5 meetings per month, resets on the 1st | Set |
| Max length of 1 meeting | 60 minutes on the Free plan, from `plans.max_meeting_minutes`. Applies to every source: a bot leaves the call at the limit, and a longer upload is refused. Changing the number in the plans table changes what the app allows, with no new code | Set |
| Paid plan limits and seat price | To be decided | Open |

## Screens

| Screen | Purpose | Key parts | Key rules |
| --- | --- | --- | --- |
| Sign up and log in | Create an account and enter | Email and password, sign in with Google. **Forgot password since prompt 18**: Gyan emails a short code, which is typed in along with the new password on one screen | Show a short note about recording consent on first sign in. The forgot-password screen never says whether an email has an account, so it cannot be used to find out who uses Gyan |
| Home | See and find notes | Note list, search bar, Filters, big New note button, meetings used this month | The 10 newest first, then 20 more at a time, never all at once. Grouped under Today, Yesterday, This week and the month. Each note shows its status |
| New note | Add a conversation | 5 choices: Record, Record meeting, Upload, Paste text, Meeting link. **Record is live since prompt 17**; it is dimmed only in Safari, where it names the browsers that work | Block with a friendly message when the monthly limit is reached |
| Note detail | Read and work with 1 note | Tabs for Summary, Transcript, Mind map and Chat (the Mind map tab was added in prompt 16; it had said "comes later" since prompt 5). The Summary tab has the overview, key points, decisions, open questions, and the action items as a checklist, with Copy and Regenerate. **Since prompt 20 a note with a recording carries a player docked at the bottom of the screen**, and the Summary tab leads with the note's highlights when it has any. Language, Translate, Share a link, Export and Send recap sit behind one More menu | The chat is a TAB on every platform, not a side panel or a bottom sheet (changed 2026-11-24, prompt 13). Regenerate asks for confirmation first, because it costs money |
| Search | Find words across all notes, line by line | Search box, results with matching line, speaker and time | Tapping a result opens the note at that moment. Two tabs since prompt 16: Words, and Meaning (see feature 7) |
| Ask | Ask one question of all your notes | One chat, a question box, three suggested questions. Answers name the notes they used and carry numbered citations | The same chat as a note's Chat tab, reading several notes instead of one. A citation opens that note at that line. Which notes are read is decided by keyword search, so it finds notes where a word was SAID, not a topic worded differently |
| Settings | Account and preferences | Preferred language, name, email, integrations, delete account | Delete account removes all notes |
| Plan and billing | See plan and upgrade | Current plan, meetings used, upgrade button | Payments go through RevenueCat. Web uses Stripe |
| Team | Manage seats | List of members, invite by email, remove | Only the paid owner sees this |
| Admin (internal) | Change limits and see cost | Plan table editor, usage and AI cost per user | Only admin accounts can open it |

Every screen has 4 states: empty, loading, error, and success. See the Design project for how each looks.

## Version 1 features and when each is done

| # | Feature | How it works | Done when |
| --- | --- | --- | --- |
| 1 | Upload files | User picks audio, video, or text files, or pastes text. The note appears at once with a status | A test file appears in the note list and moves to Ready |
| 2 | Record (phone and computer) | Big record button, timer, a live level meter, Pause, Resume and Stop. The recording saves and processes like an upload: same transcript, summary, action items, chat, mind map and translation, and it counts as 1 meeting. **Built in prompt 17.** It keeps recording when the screen locks or another app is opened, which needs a real build of the app and does NOT work in Expo Go. The confirmation is asked **once per person** and remembered in `consent_records`; every Record screen then carries one line telling them to tell the room. The recording is kept on the phone in one file and uploaded in two-megabyte pieces afterwards -- a phone cannot upload while it records, because an MPEG-4 file is only readable once the recorder closes it -- so a bad connection costs nothing and **Finish it** on Home recovers the whole thing. `plans.max_meeting_minutes` is handed to the operating system as `forDuration`, so it holds even with the screen off. Also works in Chrome, Edge and Firefox on a computer, where the pieces go up live as they are made; not Safari, which cannot produce a container that is safe to cut | **Tested on a real iPhone and a real Android phone on 2026-12-14**, which found six faults no test had: see docs/decisions.md for all six. The founder confirmed sections A to G of docs/testing/prompt-17.md by hand, including the screen-lock test. **Speaker separation was good with two people in the room** -- the only figure anybody has, and it is two voices, not the three or four the checklist asked for, so the help text's caution about three or more and about people talking over each other stands unproven and unchanged. 2,656 unit tests and 241 live database checks pass; the browser scripts drive the real microphone, the real recorder and the real uploads |
| 3 | Transcript with speakers | Each line shows speaker label, time, and text. Tapping a line plays the audio from that moment | **The playing half was built in prompt 20**, having been promised since the first week: a note with a recording has a player docked at the bottom of the screen with play, pause, 15 seconds either way and five speeds, the line being spoken carries the blue edge and is scrolled into view, and tapping any line jumps the audio to that moment. Following stops the instant the reader scrolls somewhere themselves. A video is played as **sound only**. The playing address is signed for ten minutes and renews itself at eight, so a fifty-minute meeting does not stop dead at minute ten |
| 4 | Summary and action items | A short overview, key points, and action items with an owner and due date when one is said | A test meeting gives a summary the user calls useful and action items that match the call |
| 5 | Side chat | Ask about this note or all notes. Answers use only the user's notes and show which note and moment they came from. When nothing matches, say so. **Both halves built.** One note: the Chat tab on a note (prompt 7). All notes: the Ask destination (prompt 13), which picks the best 4 notes by keyword search and shares one daily question allowance with the note chat | "What did we decide about pricing?" returns the right answer with a link to the moment |
| 6 | Mind map | Topics and subtopics from the transcript. Zoom, pan, and tap a topic to see the lines behind it. **Built in prompt 16.** A map is drawn when somebody opens the Mind map tab and asks for one, not for every note, because it costs about the same again as a summary. Three levels at most, seven branches under any topic, drawn left to right with plain views rather than SVG. It is written in the language the reader has chosen, so there is nothing to translate | A test note shows a readable map that opens the right transcript lines |
| 7 | Search | Find things across all notes. Home finds whole NOTES by their words, and says where the words were found. The Search screen does both halves, as two tabs: **Words** finds the matching LINES with the speaker and the moment, and **Meaning** finds the PASSAGES that are about what you typed, blended with the ones holding its words. **Built in full on 2026-12-10**, when the embedding model was chosen and the `chunks` table was created. The honest limit now: a note Gyan has not read through yet is reachable by its words only | Keyword half: searching a word finds every note and line that holds it, in under a second with hundreds of notes. Topic half: searching a topic finds notes that never use that exact word |
| 7a | Narrowing the list | Filters for when (Today, Last 7 days, Last 30 days, This month, or a custom range picked on a calendar), what state, where it came from, and whether anything is still to do. They work together and with the search words. The count of matches is shown, with a way to clear them. The search and the filters live in the web address | Picking two filters and a word narrows the list to notes that meet all three, the count is right, and a refresh or the back button brings back the same view |
| 7b | Deleting several notes | A Select mode ticks notes and deletes them together, after one box that lists what will go. Deleting removes the recordings too, and does not give the month's meetings back. A note somebody else made cannot be ticked unless you own the account | Two notes are deleted in one go, their files are gone from storage, and a teammate's note is refused by name |
| 8 | Preferred language | Set in Settings and during first sign in. Summaries, action items, chat answers, and recap emails use it | Switching to Hindi shows the same answer in Hindi |
| 9 | Translate on request | A Translate button on any transcript, summary, or chat answer. Pick any language. The result is saved | A second request for the same language loads at once and costs nothing |
| 10 | Meeting bot | Paste a link to a call and a bot joins it with a clear name, announces that it is recording, and sends notes when the call ends. **Five platforms since prompt 15.5**: Google Meet, Microsoft Teams, Zoom, Webex and GoTo Meeting. **The list is rows in `meeting_platforms`, not code**, so the founder can switch one off in the Supabase dashboard without a release — and `start_bot_note` refuses a platform that is off, so it is not only the screen being polite. Each one shows **Tested** or **Beta** beside its name, and only a real meeting the founder has held moves it to Tested. **Built behind the switch (prompt 14)**, which is off for every account until the founder turns it on by hand, and stays off until a lawyer has reviewed the consent wording in `src/content/bot-consent.ts`. Hours come from `plans.bot_hours_per_month`, which is 0 on Free. **Two platform catches worth knowing: a Zoom bot records by asking the host for permission, with 60 seconds to answer; and GoTo Meeting will not let a bot write in the meeting chat at all, so there the bot cannot say it is recording and a different, blunter confirmation is asked for.** Slack huddles cannot be added: the bot service has no huddle bot. **Every failure ends with three other ways to get a note**: upload a recording, paste a transcript, or record the call yourself | **All five platforms are Tested.** A real meeting was held on Google Meet, Microsoft Teams, Webex, GoTo Meeting and Zoom on 2026-12-09, a notetaker was sent to each, and a note with a transcript came back from every one. Zoom was the last and had been untested since prompt 14. No platform says Beta now; the word is kept because it is what the next platform added will show on its first day. The switch is off until the wording is signed off |
| 11 | Share out | Email a recap to attendees. Post to a Slack or Teams channel. The account owner chooses who gets recap emails: the owner only, the team members, or both. The default is the owner only | A test recap arrives by email and in a Slack channel, and only to the people the owner chose |
| 12 | Free and paid plans | Check the limit before processing. Show an upgrade screen when it is reached. An admin changes limits without new code | Changing the free limit from 5 to 3 in the admin page takes effect right away |
| 13 | Team seats | The owner invites teammates by email. Members use the owner's plan | A teammate accepts an invite and sees shared notes |
| 14 | Record meeting (no bot) | The person records a call from their own browser: the meeting tab's sound and their microphone, mixed into one file, then the ordinary pipeline. Nothing joins the call and nobody else sees a notetaker, so the consent screen is stronger than the bot's and is shown before **every** recording. A **Tell the meeting** button copies one sentence to paste into the meeting chat. The audio is uploaded in five-second pieces as it is made, so a closed tab or a dropped connection costs the last few seconds rather than the meeting. **Chromium on a computer only** (Chrome, Edge, Opera): Safari and Firefox hand over no tab audio and no phone browser can capture another app's sound. Counts as 1 meeting like an upload; bot hours are not touched; `plans.max_meeting_minutes` stops it and writes up what it has | A real two-person Google Meet call records for 2 minutes with no bot in it, a silent tab is refused before anything is recorded, and a tab closed mid-recording can be finished from Home |
| 16 | Highlights | A star on every transcript line marks it; on a computer, dragging across a few words marks just those. Each highlight can carry a note. They appear in one list at the top of the note, and tapping one opens that line and plays from it. **Built in prompt 20**, and not in the spec before then -- the founder asked for it on 2026-12-15. A highlight belongs to the NOTE, not the person, so everybody on the account sees it and it travels into an export and onto a share link. The quote is checked against the line it claims, in SQL, so a highlight cannot put words into somebody's mouth. **A phone cannot read a text selection at all** (React Native gives no way), so dragging is a computer-only half and the help says so | A line is starred, appears in the list, carries a note, and opens the right moment. Starring it twice leaves one highlight, not two |
| 17 | Share one note by link | The owner makes a view-only address for one note, with an expiry date, an option to hide the transcript, and a way to turn it off at any moment. The account owner can switch link sharing off for the whole account, which stops links that already exist. Every create, open and turn-off is in the record of what happened. **Built in prompt 20.** The link is 64 random hex characters. **The recording is never shared** (the founder's choice, 2026-12-15) and neither is the mind map, the chat, any Gyan id or anybody's name. What a shared page may show is decided by ONE SQL function granted to the server alone, so the page in front of it cannot widen a link; it is the fourth and last function in Gyan that opens without a login | A link opens with nothing signed in and shows only what the owner allowed; an expired one, a turned-off one and one on an account with sharing switched off all stop working at once, each with its own words; and there is no route from that page to any other note |
| 18 | Export a note as a file | PDF, Word (.docx) or Markdown, with the summary, the action items and the highlights, and the transcript when asked for. **Built in prompt 20.** Every file is made **on the device**, so nothing is uploaded to make one. Word and Markdown download on every platform. **The PDF is rendered by the device's own print engine** -- the phone's, or the browser's print box on a computer -- which is the only thing that shapes Arabic and Devanagari correctly; the founder chose that on 2026-12-15 over a server-made file that would be right in English and broken in nine Indian languages. An export carries the note's own words, never a translation, because a file has nowhere to put the "Show original" that rule 7 requires | All three open correctly, in English and in a language that does not use the Latin alphabet |
| 15 | Connect a calendar | Connect Google Calendar or Outlook and Gyan sends a notetaker to meetings in the calendar. An **Upcoming meetings** list shows the title, time, platform and attendees for the next four weeks, with a **Record this meeting** switch on each, **off by default**. Three auto-join rules: only meetings I turn on (the default), meetings I organise, every meeting with a video link. Two brakes that only ever reduce recording: skip words in a title, and skip meetings with no outside guests. **The broad rules reverse the 2026-11-21 decision, on the founder's instruction (2026-12-03)**, and asking for a one-time auto-join consent is the condition. Behind the SAME `meeting_bot` switch as feature 10: with it off, nothing is scheduled. Read only -- Gyan can never change a calendar. **Gyan stores no calendar content at all**: not a title, not an attendee, and not the refresh token. Moving or cancelling a meeting moves or cancels the notetaker. A meeting that is turned on shows as **Scheduled** until it starts, and reserves its own length against the plan's bot hours rather than the longest meeting the plan allows (2026-12-04) | A calendar connects, one meeting is turned on, the bot joins by itself at the right time and the note appears. Moving the meeting moves the bot. Disconnect removes Gyan's access |

Upload size: Supabase free plans cap each uploaded file at 50 MB ([source](https://dev.to/0012303/supabase-has-a-free-postgres-auth-storage-edge-functions-and-realtime-for-zero-dollars-4id4)). Meeting videos are often larger, so decide before building feature 1 whether to extract audio on the phone or upgrade the Supabase plan.

## Note statuses

Every note moves through these statuses, in this order. The app shows the current one with a
progress animation, except where noted. The one list lives in `src/components/ui/status-badge.tsx`.

1. **Scheduled.** A meeting in the calendar that has been turned on but has not started. Only a
   calendar booking reaches this (feature 15), and it can sit here for weeks. **It is the only
   status that is not work in progress**: no screen polls it and nothing is animated, because
   nothing is happening. A meeting less than ten minutes away starts at Joining instead. Cancelled
   from Upcoming meetings, not from the note. Added 2026-12-04.
2. **Joining.** The notetaker is asking to be let into the call (features 10 and 15).
3. **In waiting room.** Nobody has admitted the bot yet. **A status that asks something of the
   person**, so it says so in words and the note carries an orange edge.
4. **In the call.** The bot is inside the meeting but has not started recording. On four of the
   five platforms there is nothing to do and the note says it is about to record. **On Zoom this
   is the moment the host is asked to allow recording**, with about a minute to answer, so Zoom
   alone carries the orange edge here and says what Zoom is asking. Added 2026-12-09, after a
   notetaker sat in a real GoTo call while the note went on saying "In waiting room" under a
   heading asking the founder to let in a bot that was already in the room with them: the state
   had no word of its own, so it was written down as Joining, which ranks below In waiting room
   and was therefore thrown away as a step backwards.
5. **Recording.** The bot is recording the call.
6. **Getting the recording.** The call has ended and the audio is being collected. Shown as
   Recording until 2026-11-30, which told somebody their finished call was still being recorded.
7. **Uploading.** The file is being sent (an upload, or a recording made in the browser).
8. **Queued.** Waiting to be processed. From here a bot note is an ordinary note.
9. **Transcribing.** Speech is being turned into text.
10. **Summarizing.** The summary and action items are being written. (The mind map is **not** written here. It is drawn when somebody opens the Mind map tab and asks for one -- see feature 6.)
11. **Ready.** Everything is available. **A meeting counts toward the monthly limit only here.**
12. **Failed.** Something went wrong. Show a plain message and a Retry button. A failed note does
    not count toward the monthly limit.

## Translation rules

- The transcript stays in the language people spoke. Translations are separate saved copies.
- Gyan works the spoken language out by itself, and cannot always tell: its detection knows 35 languages. When it gets one wrong, **Transcribe again as…** under the transcript listens to the recording again in a language you name. It costs money, asks first, and replaces the summary and to-dos as well. Your chat questions are kept. Added 2026-11-30.
- Every translation is labeled "Translated by AI" and has a "Show original" toggle.
- Each translation is saved once per note and language, so the same request is never paid for twice.
- Chat answers are written in the user's preferred language by default. The user can ask for another language in the chat.
- Names, numbers, and dates must not change in translation.

## Recording consent rules

- The meeting bot has a clear name, and it announces that it is recording when it joins.
- **One platform cannot carry that announcement, and it gets its own wording rather than a silent exception.** GoTo Meeting does not let a bot send chat messages at all, so on GoTo the notice cannot be said. The founder chose on 2026-12-08 to allow the platform with a warning rather than refuse it. There, the confirmation is four lines instead of three and says plainly that the bot cannot say it is recording, that its name in the list of people is the only notice, and that telling the room is the person's own job. **Which wording is asked for comes from the platform's own row, on the server**, so a request carrying the ordinary confirmation for a GoTo link is refused. The bot is still visibly in the call under its own name: nothing is recorded in secret.
- The meeting bot sits behind a feature switch that stays off until a lawyer has reviewed the consent wording. Nobody can send a bot to a call before then.
- **Recording the room on a phone or computer asks a four-line confirmation ONCE per person, and reminds them every time.** Built in prompt 17. The founder chose "once" on 2026-12-11, which is weaker than the browser recording's "every time" and is argued for rather than assumed: with a browser recording nothing in the call reveals it, so each one is a separate thing somebody could forget they were doing; here the phone is on the table in front of everybody and the person is in the room, and re-reading four paragraphs while a conversation is already running buys nothing and trains people to tap through it. So the full wording is asked once and remembered against the PERSON in `consent_records` (not the device, so a second phone does not ask again), and every Record screen afterwards leads with **"Tell everyone in the room that you are recording, before you start."** -- which is the short reminder this line has always asked for. Every single recording still sends its consent version and fingerprint to the database, and `join-recording` checks the pair against the shipped wording before a note is ever queued, so no recording exists without a consent behind it. Same DRAFT file, same lawyer review. Some US states require everyone to agree, and the second of the four lines says so.
- **Recording a meeting from the browser has no bot and therefore no notice to anybody else**, so the confirmation is stronger than the bot's and is asked before every single recording, not once. It says in plain words that nobody else in the call will see a notetaker, that telling them is the person's own job, and that some places need everyone's permission. The confirmation is stored against that meeting with the version and a fingerprint of the exact words. The wording is in the same DRAFT file as the bot's and needs the same lawyer review.
- **A calendar rule that joins meetings by itself asks for its own confirmation, once, before any broad rule may be chosen.** It is the weakest of the three confirmations and the wording says so: it covers meetings that do not exist yet rather than one the person is looking at. So its five lines lead with the facts -- that a rule will pick up forgotten meetings, that a single meeting can be turned off and that always wins, that a skip word keeps a meeting out, and that everybody in the call sees the notetaker by name -- and only the last line is something the person undertakes. It is stored on the calendar connection and copied onto every bot the rule creates, so no recording exists without a consent behind it. Same DRAFT file, same lawyer review.
- **A share link is the only way anything in Gyan leaves the login, and it carries no recording.**
  Added prompt 20. The owner chooses how long it lasts and whether the transcript is on it, and
  nothing else; there is no option to share the audio, the mind map or the chat, and the page holds
  no Gyan id of any kind. The account owner can refuse link sharing outright for the whole
  workspace, and switching it off stops links that have already been sent.
- First sign in includes a short note on consent.
- A lawyer reviews the consent wording before public launch.

## Not in version 1

Live notes during a call, CRM and task tool links, phone call recording, named speakers, clips, offline recording, API and Zapier, and white-label. See the project plan for the full list of later ideas.

**Calendar auto-join used to be on this list and is now feature 15.** It was excluded on consent grounds (docs/decisions.md, 2026-11-21: a bot that joins by default records people who never agreed, and the person running it often does not realise which meetings it picked up). The founder was shown that argument and chose to build it anyway on 2026-12-03. What is left of the original objection: the safest rule is still the default, a broad rule asks for a one-time consent that says plainly what is being given up, any single meeting can be turned off and that always wins, and the whole feature sits behind the same switch as the bot.

## Open questions

- [x] Max length of 1 meeting on the free plan. Decided 2026-11-25: 60 minutes, in the plans table, enforced for every source.
- [ ] Paid plan limits and seat price.
- [x] Confirm what counts as 1 meeting. Decided 2026-11-18: see the limits table above and docs/decisions.md.
- [ ] Which languages to test translation with first, for example Spanish and Hindi.
- [ ] Audio extraction on the phone, or a bigger Supabase plan, for large video files.
