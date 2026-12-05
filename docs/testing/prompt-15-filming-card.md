# Filming card — Google Calendar demo video

Print this, or open it on your phone. **Do not have it open on screen while you record**: the
recording captures your whole screen, and the reviewer sees everything on it.

Full detail is in `prompt-15.md` steps 50 to 61. This is the short version for while you film.

---

## Before you press record

- [ ] Gyan's access removed at **https://myaccount.google.com/connections** — if the account has
      already said yes, Google skips the consent screen and the video loses its main scene
- [ ] Google account language is **English**
- [ ] Every other browser tab closed. Mail, messages, bank — all closed
- [ ] Browser window wide enough that a long web address reads end to end
- [ ] Signed in to Gyan at **https://gyan.expo.app**, sitting on **Settings → Integrations**
- [ ] Notifications off (macOS: Do Not Disturb)

---

## The eight shots, one unbroken run, about two minutes

**Do not edit it afterwards. Google wants one continuous take.**

| | Where | What you do | Hold |
|---|---|---|---|
| 1 | Settings → Integrations | Just be there. The name **Gyan** and the logo are on screen | 5 sec |
| 2 | same | Press **Connect Google Calendar**, then **take your hand off the mouse**. Click once into the address bar so the full `accounts.google.com/o/oauth2/...` shows | **5 sec, still** |
| 3 | Google | Choose your account. On **"Google hasn't verified this app"** press **Advanced**, then **Go to Gyan** | — |
| 4 | Google | **The consent screen.** Must show Gyan, the logo, the one permission line, and **English** bottom-left | **5 sec, still** |
| 5 | Google → Gyan | Press **Continue**. You land back in Gyan; Integrations says connected | 3 sec |
| 6 | Upcoming meetings | Let your real list appear, titles and times visible | **5 sec** |
| 7 | same | Turn one meeting's **Record** switch **On** → the row says a notetaker is booked | 3 sec |
| 8 | Integrations | Press **Disconnect**, let the box list what goes | 3 sec |

**Shots 2, 4 and 6 are the ones that fail a submission.** Shot 2 is the only moment the client ID
is readable. Shot 4 is what Google compares against what you submitted. Shot 6 is the proof the
permission is actually used for something. Everything else is supporting material.

---

## Say this out loud as you go

Google's own page: *"Voice or text narration highlighting the points above can greatly help
facilitate our review."* You do not have to be smooth.

> This is Gyan, an AI note-taker. I am connecting Google Calendar.
>
> This is the consent screen for Gyan, asking to read my calendar events.
>
> The permission is: see the events on all my calendars.
>
> Now I am back in Gyan, and these are my upcoming meetings, read from that calendar.
>
> I am turning the notetaker on for this one meeting.
>
> And this is disconnecting, which takes Gyan's access away again.

---

## If it goes wrong

| What happened | What it means | Do this |
|---|---|---|
| No consent screen — it just signs in | That account already approved Gyan | Remove it at myaccount.google.com/connections and start again |
| No "Google hasn't verified this app" page | You are a Test user on the project, or it is already published | Fine. Carry on filming |
| Upcoming meetings is empty | No meetings with a **video link** in the next four weeks | Put two fake meetings with Meet links in your calendar first |
| Address bar too short to read | Window too narrow | Widen it and start again |
| Something personal appeared on screen | The reviewer would see it | Start again. Do not try to trim it out |

**Mac recorder:** Shift + Cmd + 5 → Record Entire Screen → Record. Stop with the ■ in the menu bar.
The file lands on your Desktop.

---

## Straight after filming

- [ ] Watch it back once, the whole way through
- [ ] Upload to **https://youtube.com/upload**
- [ ] Title: **Gyan — Google Calendar OAuth demo**
- [ ] **No, it's not made for kids**
- [ ] Visibility: **Unlisted**. **Not Private** — Private means the reviewer opens it and sees
      nothing, and this is the commonest way a submission stalls with no explanation given
- [ ] Open the link in a private window where you are not signed in to YouTube, and watch it play
- [ ] Copy the link

Then `prompt-15.md` step 58 for the written reason, and step 59 for **publish first, then submit** —
that order matters, because Google will not review an app that is still in testing.
