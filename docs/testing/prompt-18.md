# Prompt 18 — Forgot password

**What changed:** somebody who has forgotten their password can now get back in by themselves.
Before this, they could not: there was no reset anywhere in Gyan, and no way for you to give
them one either.

---

## The one thing you have to do, before this works at all

Gyan emails a **short code**, not a link. The code only reaches people if the reset email
carries it, and that email lives in the Supabase dashboard, not in the app. Until you do this,
the app works perfectly and the email arrives with **no code in it**.

1. Open the Supabase dashboard for the **test** project (not the live one).
2. Go to **Authentication → Emails** (it may be called Email Templates).
3. Choose **Reset Password**.
4. Set the subject to: `Your Gyan code`
5. Replace the message with exactly this:

```html
<h2>Reset your Gyan password</h2>
<p>Somebody asked to reset the password for this Gyan account. Type this code into Gyan:</p>
<p style="font-size:28px;letter-spacing:4px;"><strong>{{ .Token }}</strong></p>
<p>The code works for a short while, and only once.</p>
<p>If this was not you, you can ignore this email. Your password has not changed.</p>
```

`{{ .Token }}` is the code. Keep those two curly braces exactly as they are.

6. Save.

### Two things to tell me afterwards

- **How long a code lasts.** In the dashboard, under **Authentication → Sign In / Providers →
  Email**, there is a setting called **Email OTP Expiration**, in seconds. Tell me the number
  and I will put the real figure into the email instead of "a short while".
- **Whether the reset emails are going through your own mailbox.** Supabase's built-in mail
  sends **2 emails an hour, for the whole project**, which is fine for you testing and nowhere
  near enough for real customers. Gyan's own gyan@gyantechai.com mailbox at Hostinger is
  already used for recap emails; the Supabase sign-in emails are a separate setting
  (**Project Settings → Authentication → SMTP**). This needs to be filled in before launch.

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
  minutes, then try again" rather than anything technical.
- **Check it on a phone**, not only in the browser. The whole thing happens inside the app —
  you should never be thrown out into a browser.

### What is deliberately not there

- No way to ask Gyan which email you signed up with. That would be the same leak as above.
- The reset shows up in **Settings → Security** as a sign in, not as its own line. A line of its
  own needs a database change; it is written down in docs/decisions.md.
