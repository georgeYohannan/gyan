# Prompt 18 — Forgot password

**What changed:** somebody who has forgotten their password can now get back in by themselves.
Before this, they could not: there was no reset anywhere in Gyan, and no way for you to give
them one either.

---

## Two things to set up, in this order

Yes — your own mailbox is the answer, and it solves more than the one problem.

You are on the free Supabase plan, so you cannot edit the reset email while the project uses
Supabase's built-in mail. Supabase's own words:

> On the Free plan, projects created on or after June 3, 2026 can't change email templates
> while they use the built-in email service. To edit templates, **set up custom SMTP**, turn on
> the Send Email hook, or upgrade to a paid plan.

So setting up SMTP is not a workaround. It is the door that unlocks the template edit, and it
is free. Do step 1, and step 2 becomes possible.

**It also fixes something you did not know was broken.** Without custom SMTP, Supabase "will
refuse to deliver messages to addresses that are not part of the project's team". That means
right now, today, a confirmation email can only reach you — nobody else can finish signing up
for Gyan at all. Step 1 fixes that too, for every email Supabase sends, not just this one.

And the sending limit goes from **2 emails an hour** to **30 an hour** for the whole project.

---

### Step 1 — point Supabase at the gyan@gyantechai.com mailbox

Open the Supabase dashboard for the **test** project (not the live one), go to
**Authentication → SMTP Settings** (dashboard → your project → Authentication → the SMTP
Settings page), turn custom SMTP on, and fill it in:

| Field | What to put |
| --- | --- |
| Sender email | `gyan@gyantechai.com` |
| Sender name | `gyan` |
| Host | `smtp.hostinger.com` |
| Port | `587` — see the note below |
| Username | `gyan@gyantechai.com` (the whole address, not just "gyan") |
| Password | the mailbox password. It is the one already in your `.env.local` as `EXPO_SMTP_PASSWORD`. Copy it from there — do not type it into a chat or a file that gets committed |

Save.

**About the port.** Supabase's own example uses **587**, so try that first. If mail does not
arrive, try **465** instead. Hostinger offers both.

Ignore what `supabase/functions/_shared/sender.ts` says about port 587 being blocked — that is
a rule about Gyan's *server functions*, which run somewhere else. This setting is Supabase's own
mail server and is not subject to it. The two are genuinely different things, which is exactly
why it is written down here.

### Step 2 — put the code into the reset email

Gyan emails a **short code**, not a link. The code only reaches people if the reset email
carries it. This step is not possible until step 1 is saved.

1. Go to **Authentication → Emails** (it may be called Email Templates).
2. Choose **Reset Password**.
3. Set the subject to: `Your Gyan code`
4. Replace the message with exactly this:

```html
<h2>Reset your Gyan password</h2>
<p>Somebody asked to reset the password for this Gyan account. Type this code into Gyan:</p>
<p style="font-size:28px;letter-spacing:4px;"><strong>{{ .Token }}</strong></p>
<p>The code works for one hour, and only once.</p>
<p>If this was not you, you can ignore this email. Your password has not changed.</p>
```

`{{ .Token }}` is the code. Keep those two curly braces exactly as they are.

5. Save.

### The two settings this depends on, as they stand

Read off the dashboard on 2026-12-15, under **Authentication → Sign In / Providers → Email**:

| Setting | Value | What depends on it |
| --- | --- | --- |
| Email OTP Expiration | `3600` seconds, so **one hour** | The sentence "The code works for one hour" in the template above, and the same line in the in-app help |
| Email OTP Length | `6` digits | Nothing in the app names a number. The box accepts 6 to 10 on purpose, so changing this setting cannot break anything |

**If you ever change the expiry, change the email and the help to match.** They are the only two
places a number is written down, and both are listed above so they can be found again.

---

## Two things for before launch, not for today

- **30 emails an hour is for the whole project, not per person.** Fine for you testing. At
  launch, every sign-up confirmation and every password reset for every customer shares that
  one allowance. It can be raised, and should be looked at before real customers arrive.
- **Hostinger is a mailbox, not a sending service.** It works, and Gyan already sends recap
  emails and team invites through it, so this keeps everything in one place. But Supabase's
  recommended services are Resend, Amazon SES, Postmark, SendGrid, ZeptoMail and Brevo — built
  for this, with better deliverability and far higher limits. The mailbox also has its own
  ceiling: 1,000 emails a day on Hostinger Business Starter, which is written down in
  `supabase/functions/_shared/sender.ts`. Worth revisiting before launch, not worth changing now.
- Supabase also advises setting up **SPF, DKIM and DMARC** for the sending domain, to stop the
  emails landing in spam. Hostinger sets these up for mail on your own domain; worth confirming
  they are there when you check the first real email arrives.

---

## What to check in the app

1. Open Gyan and go to the **Log in** screen. Under the blue Log in button there is now a pale
   blue **Forgot your password?** link. Tap it.
2. Type your email and tap **Send me a code**. The screen becomes **Check your email**.
3. Read the code out of the email and type it in, then pick a new password and type it twice.
   It has to be at least 12 characters.
4. Tap **Set my new password**. You should land straight on your notes, already signed in.
5. Sign out, and check the **old** password no longer works and the **new** one does.

### Worth trying on purpose

- **Type the wrong code.** You should see "That code did not work. Check it, or ask for a new
  one", the code box empties, and the two passwords you typed stay where they are.
- **Use an email that has no Gyan account.** You get exactly the same answer as an email that
  does: "If … has a Gyan account, a code is on its way." That is deliberate. If it said "no
  account with that email", anybody could use this screen to find out, one address at a time,
  who uses Gyan.
- **Tap Send me a code several times quickly.** You should see "Too many tries. Wait a few
  minutes, then try again" rather than anything technical. The allowance is 30 an hour for the
  whole project once step 1 is done, so this takes a while to trigger on purpose.
- **Check the email really came from gyan@gyantechai.com**, and that it did not land in spam.
  That is the thing step 1 changed, and it is worth seeing with your own eyes once.
- **Check it on a phone**, not only in the browser. The whole thing happens inside the app —
  you should never be thrown out into a browser.

### If you test it on one of the two test users, update .env.local

Resetting the password of `TEST_USER_A` or `TEST_USER_B` really does change it, which is the
whole point — and it leaves the password in your `.env.local` stale. The next `npm test` then
fails about 57 tests in `supabase-rls-test.ts` and `notes-storage-test.ts` with
**"Test user could not log in: Invalid login credentials"**.

Nothing is broken. Those are the tests that sign in to the real test project to prove one
person cannot read another person's notes, and they are reading the old password.

**The fix:** open `.env.local` and set `TEST_USER_A_PASSWORD` (or `TEST_USER_B_PASSWORD`) to the
new password you chose. Nothing else. `.env.local` is never committed, so the new password stays
on your machine.

It is worth knowing that this failure is itself proof the reset worked: the old password really
did stop working, which is step 5 of the check above.

### What is deliberately not there

- No way to ask Gyan which email you signed up with. That would be the same leak as above.
- The reset shows up in **Settings → Security** as a sign in, not as its own line. A line of its
  own needs a database change; it is written down in docs/decisions.md.
