# Prompt 24 — testing the live site yourself

**Written 2026-12-23.**

This is the round that made production exist. Up to now everything Gyan has ever done ran against
one Supabase project, the test one. There is now a second, separate one, a real web address, a
thing that emails you when something breaks, and a backup of the recordings that Supabase does not
back up.

**Step 16 of the brief asked for this to be called `prompt-22.md`. It is not, because that file
already exists** — it is the Slack and Teams checklist from the day before — and writing over it
would have destroyed it. Same for `prompt-23.md`. This is the next free number.

**If you only have twenty minutes, do Part A and then Part C.**

---

## Part A — what only you can do, before anything can be tested

Nothing below Part A works until these are done. They need your card, your passwords and your
dashboards, and I cannot do any of them for you.

**Where this costs money, it says so before the step, not after.**

### A1. Pay for two things (about $44 a month in total)

```
 1. Expo: upgrade THE ACCOUNT THAT ALREADY OWNS gyan.  $19/month, cancel any time
    https://expo.dev/accounts/kygeorge/settings/billing
    That is `kygeorge` -- app.json says "owner": "kygeorge". Do NOT make a new Expo
    account or move the project first.
    WHY THAT ONE: Expo bills per ACCOUNT, and the custom domain is unlocked for the
    projects that account owns. A plan on any other account does nothing for gyan.
    WHY AT ALL: a custom domain is not on the free plan, and the paid plan keeps every
    old version of the website for 90 days instead of 30 -- which is the thing that
    makes "put it back" take thirty seconds.
    IF YOU WANT A COMPANY STRUCTURE LATER: convert the personal account into an
    Organisation (Settings -> Advanced -> Convert your account into an organisation).
    Expo say the subscription, the credentials, updates and push notifications all
    continue without interruption. That is the tidy route. Creating a separate
    organisation and TRANSFERRING gyan into it is the route to avoid -- a project can
    only ever be transferred four times.

 2. Supabase: create a NEW ORGANISATION, and put it on Pro.   $25/month
    https://supabase.com/dashboard
    Your plan, from 2026-12-24: organisation `gyantech-prod`, holding the project
    `gyan-prod`, with the gyantechai.com website's project added to the SAME
    organisation later. Same Supabase login throughout -- you are not making a second
    account, and you cannot "upgrade an account" in Supabase at all. You upgrade an
    ORGANISATION. Your existing organisation keeps gyan-test and stays free.
    WHY THIS IS RIGHT: Supabase bills per organisation, and the quotas for egress,
    storage, edge function calls and monthly active users are POOLED across every
    project in one. Two projects in one Pro organisation is about $35/month; the same
    two in separate Pro organisations is $50. (Database size is NOT pooled: 8 GB per
    project.)
    WHY PRO AT ALL: the free plan has NO BACKUPS. None. That is the only thing on this
    page that cannot be fixed after the fact.
    AND THE ONE THING IT COSTS YOU -- read this before you add anybody:
      On Pro, a person you add to an organisation gets their role on EVERY project in
      it. Supabase's own words: "If a member has an organization-level role, they will
      have the corresponding permissions across all current and future projects within
      that organization." Even their lowest useful role, Developer, can read a
      project's service key, run SQL, delete storage files and restore backups.
      Limiting somebody to one project needs PROJECT-SCOPED ROLES, and those are
      "only available on the Team and Enterprise plans" -- Team is $599/month.
      SO: while you are the only person with dashboard access, this costs you nothing.
      The day you give a web designer access to the gyantechai.com project, you have
      given them the customer meeting database too. On that day, move the website into
      its own organisation.
    ONE MORE THING WORTH KNOWING: the free-project allowance is TWO IN TOTAL, counted
    across every organisation where you are Owner or Administrator -- not two per
    organisation. gyan-test is one of them.
```

### A2. Make the live project

```
 3. Inside `gyantech-prod`, create a project called  gyan-prod
 4. Region: pick one in the United States.
 5. Save the database password somewhere you will still have it in a year.
    Not in a chat message. You cannot look it up again later.
 6. Copy the project reference -- the bit in the middle of the address:
       https://THIS-PART-HERE.supabase.co
    Send it to me. It is not a secret; every visitor's browser sees it.
```

### A3. Turn on the four settings that are different in production

In the gyan-prod dashboard:

```
 7. Authentication -> Sign In / Providers -> minimum password length: 12
 8. Authentication -> turn ON "require current password to change password"
    WHY: until this is on, the "current password" box on the Profile screen is a speed
    bump and not a lock. That was TESTED, not assumed -- a password change sent with a
    deliberately wrong current password was accepted.
 9. Authentication -> turn ON leaked password protection (paid plans only)
10. Authentication -> Emails -> SMTP: point it at the gyan@gyantechai.com mailbox,
    the same settings the test project uses.

11. Authentication -> URL Configuration -> Site URL:   https://gyan.gyantechai.com
12. Authentication -> URL Configuration -> Redirect URLs, add all FIVE:
       https://gyan.gyantechai.com/**
       https://gyan.expo.app/**
       https://gyan--next.expo.app/**
       gyan://**
       exp://**
```

> **The last two were missing until 2026-12-30, and they are the phone half of this.**
> `gyan://` is how a store or development build comes back from Google, and `exp://` is how
> Expo Go does. Without them, signing in with Google ON A PHONE against the live project
> works right up to the end and then drops the person on the WEBSITE instead of back in the
> app -- the exact failure of 2026-12-15. It is invisible on the web, because the address the
> web comes back to is the Site URL anyway. The test project has had both for weeks; the live
> project was made from this list, and this list did not say.
>
> `exp://**` is a wildcard over every address Expo Go can have, because that address is the
> laptop's address on the local network and changes. Expo's own documentation calls it
> "neither stable nor predictable" and says to use a development build when a stable address
> is needed. Keep `exp://**` for as long as you test in Expo Go and no longer.
>
> **How to check it rather than believe it**, with an invalid token, which creates nothing:
>
> ```
> curl -s -o /dev/null -w '%{redirect_url}\n' \
>   'https://<ref>.supabase.co/auth/v1/verify?token=invalid&type=signup&redirect_to=gyan%3A%2F%2F' \
>   -H 'apikey: <publishable key>'
> ```
>
> It must print an address starting `gyan:`. If it prints the website address instead, the
> entry is not on the list -- Supabase throws an address it does not recognise away silently
> and falls back to the Site URL, which is why nothing ever LOOKS wrong.

> **Steps 11 and 12 were missing from this list until 2026-12-30, and their absence broke the
> very first sign-up on the live site.** A new Supabase project's Site URL is
> `http://localhost:3000`. The founder signed up, got the email, clicked the link -- and landed
> on **Open WebUI**, unrelated software that happened to be running on port 3000 of their own
> computer. Nothing in Gyan was wrong. One box had never been filled in.
>
> **Both boxes matter, for different reasons.** Gyan asks to be sent back to whatever address
> the person signed up from (`emailRedirectTo: window.location.origin`, `src/lib/auth.tsx`), and
> Supabase honours that **only if the address is on the Redirect URLs list**. If it is not, it
> falls back to the Site URL without saying so.
>
> `gyan--staging.expo.app` is deliberately NOT on that list: staging runs against the test
> project, so its address belongs in the test project's settings.
>
> **How to check it rather than believe it**, with an invalid token, which creates nothing:
>
> ```
> curl -s -o /dev/null -w '%{redirect_url}\n' \
>   'https://<ref>.supabase.co/auth/v1/verify?token=invalid&type=signup' \
>   -H 'apikey: <publishable key>'
> ```
>
> It prints the Site URL. If that says `localhost`, no confirmation email on that project can
> work for anybody.

### A4. Make a new key for every vendor — never reuse a test key

Each one of these is a **new** key, made fresh for production. I will give you the exact command
to store each one. **Do not paste any of them into a chat, including to me.**

```
11. Deepgram          console.deepgram.com
12. Anthropic         console.anthropic.com      <- and set a spend limit while you are there
13. OpenAI            platform.openai.com        <- and set a spend limit
14. Recall            their dashboard. NOTE: the key is tied to ONE region and a key
                      from another region is refused outright. Gyan is on US West.
15. Hostinger mailbox password -- the same mailbox, because there is only one mailbox.
16. Four new random secrets, which are not copies of anything:
      CALENDAR_STATE_SECRET   CHANNEL_STATE_SECRET
      CHANNEL_SECRET_KEY      REMINDER_TOKEN_SECRET
17. Google, Microsoft and Slack: each needs its OWN app registration pointing at the
    production addresses.
```

> **`CHANNEL_SECRET_KEY` is the one that cannot be lost.** It is the key the Slack and Teams
> webhook addresses are encrypted with, and it is deliberately **not** in the database. Lose it
> and every connected channel has to be reconnected by hand. Keep it where you keep things you
> cannot work out again.

**The brief listed Resend here. There is no Resend key**, because Gyan stopped using Resend on
19 November and sends through the Hostinger mailbox now.

### A5. Free things that make the difference between knowing and not knowing

```
18. Sentry, free plan:  sentry.io       -> make a project, copy the DSN, send it to me.
                                           5,000 errors a month, and it emails you.
19. UptimeRobot, free:  uptimerobot.com -> watch https://gyan.gyantechai.com every 5 min.
20. Cloudflare R2, free: make a bucket for the recordings backup, and an API token.
                                           10 GB free. Send me the endpoint and bucket
                                           name; send the keys nowhere.
```

### A6. The DNS, at your domain provider

**Three records get ADDED. Nothing existing is touched, changed or removed.**

```
21. Add them ONE AT A TIME, in this order, waiting for each to be confirmed:
      a. TXT    _cf-custom-hostname.gyan.gyantechai.com   (value from the Expo dashboard)
      b. CNAME  _acme-challenge.gyan.gyantechai.com       (value from the Expo dashboard)
      c. CNAME  gyan.gyantechai.com         ->  origin.expo.app
```

**Your `hello@gyantechai.com` email cannot be affected by this, and here is why rather than just
the reassurance.** What decides where your email goes is four records, and none of the three above
is one of them:

| | Today | After |
|---|---|---|
| MX (where mail is delivered) | `mx1.hostinger.com`, `mx2.hostinger.com` | **unchanged** |
| SPF (who may send as you) | `v=spf1 include:_spf.mail.hostinger.com ~all` | **unchanged** |
| DMARC | `v=DMARC1; p=none` | **unchanged** |
| Your website at `gyantechai.com` | `194.195.84.168` | **unchanged** |

`gyan.gyantechai.com` is empty today, so nothing is being displaced.

> **Two things I noticed and did NOT touch, because they are yours to decide.**
>
> 1. **Two leftover Resend records still exist** on `send.gyantechai.com` and
>    `resend._domainkey.gyantechai.com`, from before the move to Hostinger. They are harmless,
>    but they are one more thing able to send email that looks like it came from you. **Tell me if
>    you want them gone and I will tell you exactly what to remove. I will not do it unasked.**
> 2. **DKIM is missing.** Your email passes its checks today because SPF does, so this is not a
>    hole anybody can walk through — it is the difference between landing in somebody's inbox and
>    landing nowhere at all. Turning it on at Hostinger is a DNS change and an afternoon. Say the
>    word and it is a separate, small job.

### A7. The ones that protect everything else

```
22. Turn on two-factor sign-in on your SUPABASE account.
23. And on GitHub, Expo, and your domain provider.
```

The strongest database rules in the world do not help if somebody opens your dashboard. This has
been on the list since 21 November.

---

## Part B — what I do once you have done Part A

Nothing here needs you. It is listed so you know what is happening and can ask about any of it.

```
 - Apply all 41 database files to gyan-prod, through three gates
 - Deploy all 25 server functions (six of them need a special flag; the list and the
   reason for each is in supabase/config.toml, and I use that file rather than memory)
 - Show you a side-by-side comparison of the two projects and confirm they match
 - Confirm there is NO test data in the live one
 - Confirm the meeting bot is off for every account
 - Build and deploy the website, in three stages, to gyan.gyantechai.com
 - Turn on the nightly recordings backup
 - Send a deliberate error so you can see a real alert arrive
```

---

## Part C — the test that matters (about 20 minutes)

**Do this yourself, in your own browser, on your own phone. Not on my say-so.**

### C1. The site is there, and it is safe

```
 1. Open  https://gyan.gyantechai.com
    EXPECT: the Gyan log-in screen. Dark navy, not an error page.

 2. Look at the address bar. There is a padlock, and it says https.

 3. Type  http://gyan.gyantechai.com  (http, no s) and press enter.
    EXPECT: it changes itself to https. You never see an unencrypted page.
```

### C2. A brand new person can actually sign up

Use a **real email address you have never used with Gyan**, on a real provider.

```
 4. Press Sign up. Fill it in. Press Create account.
    EXPECT: "Check your email."

 5. Go to that inbox. CHECK THE SPAM FOLDER TOO -- that is the half of this test
    that counts.
    EXPECT: an email from gyan@gyantechai.com.

 6. Press the link in it. EXPECT: you are signed in.
```

> **Do this on Gmail, on Outlook and on iCloud, with a different new address each time.** They
> each make their own mind up. It is the only email test that means anything.

### C3. A note, and a real summary

```
 7. Press New note -> Paste text.
 8. Paste a few sentences from a real meeting. Press Add note.
 9. Open the note. Wait.
    EXPECT: a summary appears, with Key points, Decisions, Open questions and
    Action items. The words will be different every time -- that is Claude writing it.

10. Tick an action item. EXPECT: the count underneath changes.
```

**If this works, the whole chain works**: the website, the live database, the rules on a brand new
account, and the Claude key. That is what C3 is really testing.

### C4. On your phone

```
11. Open https://gyan.gyantechai.com on your phone's browser.
12. Do steps 7 to 9 again on it.
    EXPECT: everything fits. Nothing slides sideways. Buttons are big enough to hit.
```

### C5. The alarm actually reaches you

```
13. Ask me to send a deliberate test error.
14. EXPECT: an email from Sentry, within a couple of minutes, to your address.
```

**Do not skip this one.** An alert nobody has ever received is a belief, not an alert. The whole
reason this round added monitoring is that until now the first you heard of a problem was a
customer telling you — which is how the blank screen, the frozen More menu and the stuck
13-minute recording were all found.

### C6. The backups are real

```
15. In the Supabase dashboard for gyan-prod: Database -> Backups.
    EXPECT: a backup from last night. If it says "no backups", the plan is wrong.

16. Ask me to run:   select * from private.backup_health();
    EXPECT: files_waiting is small, and last_copy_at is within the last day or two.
```

**Understand what each one covers, because they are not the same thing:**

- The Supabase backup covers your **notes, summaries and accounts**. Daily, kept 7 days.
- It does **not** cover **a single recording**. Supabase say so themselves. That is what the
  second backup in step 16 is for, and it is new in this round.

---

## Part D — things to know before they worry you

| What you see | What it means |
|---|---|
| "Too many tries. Wait a few minutes." | A second confirmation email to the same address inside 60 seconds is refused. **Working as intended.** |
| No sign-up emails for a while | The project may send 30 auth emails an hour. **Working as intended.** |
| The site looks like an old version just after a deploy | Promotion can lag by a few minutes. **Wait, do not deploy again.** |
| Upgrade is greyed out | Gyan cannot take money yet. There is no payments code at all. |
| The meeting bot is not there | Off for every account on purpose, until a lawyer reads the consent wording. |
| An error on your phone is not in Sentry | Phones are not watched yet. Only the website and the server are. See `docs/runbook.md`. |

---

## Part E — when it goes wrong

**`docs/runbook.md`.** It opens with a box that tells you which of two things is broken and sends
you to the right page. The one worth knowing by heart:

```
1. Open  https://expo.dev/accounts/kygeorge/projects/gyan/hosting  -> Deployments
2. npx eas-cli@latest deploy:alias --prod --id=THE-LAST-GOOD-ONE
```

Thirty seconds, and it cannot lose anybody's work.

**Corrected 2026-12-30.** Step 1 used to read `npx eas-cli@latest deploy:list`. That command does
not exist and never did -- eas-cli ships `deploy`, `deploy:alias` and `deploy:delete` only -- so
the rollback would have failed at its first line, at the exact moment it was needed.
