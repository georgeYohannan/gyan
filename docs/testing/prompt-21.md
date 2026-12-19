# Prompt 21: templates, real speaker names, follow-up emails

Three things landed together:

1. **Meeting templates.** A sales call is written up differently from a standup.
2. **Real speaker names.** "Speaker 1" becomes "Priya", everywhere on the note.
3. **Follow-up email drafts.** Gyan writes the email you send afterwards. It never sends it
   until you press Send.

This checklist takes about **thirty minutes** and needs nobody but you.

---

## Part A — what you have to do before you can test (3 things)

Do these in order. Nothing else is needed: **no new key, no new account, no DNS, no dashboard
setting.** The emails go through the `gyan@gyantechai.com` mailbox you set up in prompt 18.

1. **Push the database.**

   ```
   npx supabase db push --remote
   ```

   **The `--remote` matters.** Without it the command pushes to a copy of Postgres on your own
   laptop, prints *"Local database is up to date"*, and changes nothing in the project the app
   talks to. This has caught us out before.

2. **Deploy seven server functions.** One command, all seven. It will ask you to confirm.

   ```
   npx supabase functions deploy summarize translate recap calendar mind-map follow-up summary-template
   ```

   `summarize`, `translate` and `recap` changed because a summary now has its own headings.
   `calendar` and `mind-map` changed for speaker names -- `calendar` suggests the people who were
   invited, `mind-map` draws the names on the lines behind a topic. `follow-up` and
   `summary-template` are new.

   **Deploy every one of them.** A function you miss does not break loudly. It is simply not
   there, so the app asks for it, Supabase says there is no such thing, and the screen shows the
   quiet "Gyan could not do that just now" message that every one of these screens falls back to.
   That is exactly what happened on 2026-12-19: `summary-template` was missed, and "Add your own"
   failed with no clue as to why. If something new does nothing, check this list first.

   To see what is actually deployed, and when each one last went up:

   ```
   npx supabase functions list
   ```

3. **Start the app.**

   ```
   npx expo start --go
   ```

   (The `--go` is so the QR code is one your iPhone camera can read.)

**If you only have five minutes, do steps 1 and 2 and then just part B.** That is the one thing
that proves the whole round.

---

## Part B — the one test that matters (5 minutes)

**A sales call should give a different summary from a general meeting, for the same recording.**

1. Open any finished note that has a transcript.
2. Read the Summary tab. It will say **Key points**, **Decisions**, **Open questions** — the
   headings every Gyan note has always had.
3. Tap **More** at the top of the note, then **Written as: General meeting**.
4. Pick **Sales call**.
5. Wait a few seconds for the note to be written again.

**What you should see:** the headings have *changed*. Instead of Key points you should see
**What the customer wants**, **Objections and concerns**, **Decisions** and **Next steps** — and
the words under them should be different words, not the same list under a new title.

**What to check beyond that:**

- It did **not** use up another meeting. Look at Settings → Plan and usage before and after: the
  number of meetings used this month should be the same.
- Tap **More** again. It now says **Written as: Sales call**.
- Pick **General meeting** and it goes back.

If the headings did not change, the most likely reason is step A2 — the `summarize` function is
still the old one.

---

## Part C — templates, the rest (8 minutes)

6. On **New note**, tap **Paste text**. Below the box there is a quiet line:
   **Written up as General meeting · Change**. Tap **Change**.
7. All six templates are there, and **each one lists its own sections underneath its name** —
   that is deliberate, because "Sales call" tells you nothing until you can see
   "Objections raised".
8. Pick **Interview**, paste a few sentences, and add the note. When it is Ready, its summary
   should have the interview headings.
9. Go to **Settings → Profile**. There is a **New notes** box saying which template you start on.
   Change it to **Daily standup**.
10. Go back to **New note**. The quiet line should now say **Written up as Daily standup**.
    **This is yours, not the workspace's** — a teammate can have a different default.
11. Go to **Settings → Meeting templates**. The six are listed with their sections.
12. In **Add your own**, describe what you want in your own words. Try:

    > A section for what the client asked for, one for what we promised, and one for anything we
    > could not answer.

13. Tap **Turn this into sections**. **Nothing is saved yet.** You get the sections in boxes.
14. **Change one of the headings.** This is the point of the step: those words go into the
    instructions of every summary this template writes, so they should be yours.
15. Give it a name and tap **Save this template**.
16. Open any note → More → Written as. **Your template is in the list.**

---

## Part D — real speaker names (7 minutes)

17. Open a note that has a transcript and go to the **Transcript** tab.
18. At the top there is a row: **WHO IS SPEAKING**, with a pill for each speaker
    (*Name Speaker 1*, *Name Speaker 2*).
19. Tap **Name Speaker 1**, type a real name, tap **Save the name**.

**Now check it shows everywhere.** This is the thing to be fussy about:

- **The transcript** — every line that was Speaker 1 now says the name.
- **The Summary tab** — the overview and the sections say the name instead of "Speaker 1".
- **The to-dos** — a to-do owned by Speaker 1 now says the name.
- **Export** (More → Export → Markdown is quickest) — the file says the name.
- **A share link** (More → Share a link) — open it in a private window; the shared page says the
  name in both the summary and the transcript.
- **The mind map** — tap a topic and the lines behind it say the name.

20. Tap the pill again and press **Use Speaker 1 again**. The name comes off everywhere, at once.
    **Nothing was lost** — the transcript always said Speaker 1 underneath.
21. Name a second speaker. When you open the box for them, **the name you used before is offered
    as a pill** — one tap instead of typing it again.
22. If you have a note that came from a calendar meeting of your own, open the naming box on it.
    **The people who were invited should be offered too.** Gyan stores none of that — the names
    are read at the moment you open the box and then forgotten — so three things make the list
    come back empty, and none of them is a fault: the note came from an upload, it came from a
    teammate's calendar rather than yours, or the meeting is more than about three months old.
    An empty list is just the typed names, with nothing on screen saying anything went wrong.

**One thing that is deliberately NOT done, so you are not surprised:** a renamed speaker does
**not** show in the Search screen's results across all your notes, or in a chat answer. That is
written down in `docs/decisions.md` and is work for a later round.

---

## Part E — follow-up emails (10 minutes)

22. Open a finished note. **More → Draft a follow-up email**.
23. Pick a tone. Try **Brief** first.
24. Tap **Write the email**. You get a subject and a body.
25. **Read it properly.** The thing to look for: has it invented anything? It is told not to add
    a fact, a date, a price or a promise, and not to invent who agreed to do something. If it has,
    tell me — that is the one failure that matters for this feature.
26. Change the tone to **Formal** and tap **Write it again**. The same facts should come back in
    noticeably different words — full sentences, "Dear", "Kind regards".
27. **Edit the subject and the body.** Type anything.
28. Close the dialog and reopen it. **Your edit should still be there.**
29. Tap **Write it again**. It warns you first that it will replace what you changed.
30. Tick yourself in **Who should get it?** Then press **Send**.
31. **It does not send.** You get a confirm step that **names the address** and says it will come
    from `gyan@gyantechai.com`. Press **Not yet**.
32. Press **Send** again, then **Send it**. Now it goes. Check your inbox.
33. Go to **Settings → Security** (or look at the record of what has been sent) — the follow-up
    is written down beside your recaps.
34. Try **Copy it instead**. Paste it somewhere. Nothing is sent.

**Two things to notice about who can receive it:**

- Everybody offered is somebody on your own account, with their address shown.
- **There is nowhere to type an address.** That is on purpose: the app sends ids and only the
  server can turn one into an address, and only for a member of your account.

---

## Part F — the things only you can answer

Please tell me about these, because no test here can:

1. **Does a sales call summary actually read better than a general one** for a real sales call?
   The headings being different is easy; the words being *more useful* is the real question.
2. **Is "brief" brief enough, and is "formal" too stiff?** The three tones are three rules I
   wrote, and they are a guess until you have read one of each.
3. **Would you send the follow-up Gyan wrote, or would you rewrite it?** If you would rewrite it
   every time, the draft is not earning its cost and the prompt needs changing.
4. **Does naming speakers in a four-person meeting work?** Gyan is good at telling two people
   apart and nobody has measured three or four.

---

## If something goes wrong

| What you see | What it probably is |
| --- | --- |
| The headings do not change when you pick a template | `summarize` was not redeployed (step A2) |
| "Gyan could not load your templates just now" | `npx supabase db push --remote` was not run, or ran without `--remote` |
| The follow-up button says there is nothing to write from | The note has no summary yet |
| "Gyan cannot write follow-up emails yet" | The `ANTHROPIC_API_KEY` secret is not set on the project |
| The email never arrives | The `SMTP_PASSWORD` secret — the same one recaps use. Check Settings and look at the record of what was sent: a failure is written down with its reason |
| A translated summary has English headings | `translate` was not redeployed |

**One thing to expect and not worry about:** any note you had already translated will be
translated again, once, the next time you open it in that language. The translating rules changed
to include the headings, so the words saved under the old rules are remade. It costs a fraction of
a cent per note.
