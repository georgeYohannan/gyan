# Prompt 19 — Signing in with Google

**What changed:** both Sleek drawings of the way in put a **Continue with Google** button under
the main one, and Gyan did not have it. Now it does, on Log in and on Sign up, on the web, the
iPhone and Android, from one piece of code.

**What you have to do:** three things in two dashboards, below. Nothing goes in a file and no key
comes anywhere near the app — which is worth saying plainly, because it is the part that makes
this cheaper than it sounds.

---

## Before you start, two pieces of good news

**The hard part is already done.** Signing in with Google needs a Google Cloud project with a
consent screen on it. You already have one — it is the project the Google Calendar connection
uses, set up in prompt 15. You are adding one client to it, not starting again.

**Gyan needs no Android or iOS Google client**, which is the thing that usually makes this a day's
work. The reason is the shape of the round trip:

```
  you press the button
        │
        ▼
  Google                 ← knows ONE address, and it belongs to Supabase
        │
        ▼
  https://<project>.supabase.co/auth/v1/callback
        │
        ▼
  Gyan   (gyan:// on a phone, your web address in a browser)
```

**Google never sends anybody to Gyan.** It sends them to Supabase, and Supabase sends them on. So
Google only ever needs to know the one Supabase address, and nothing about phones at all.

---

## Step 1 — a Web client in the Google Cloud project you already have

Go to [console.cloud.google.com](https://console.cloud.google.com), pick the **same project** the
calendar uses, then **APIs & Services → Credentials**.

1. **Create Credentials → OAuth client ID**.
2. Application type: **Web application**. (Not Android. Not iOS. See the picture above.)
3. Name it something you will recognise in a year — `Gyan sign in` will do.
4. Under **Authorised redirect URIs**, add exactly this, with your project's own name in it:

   ```
   https://ofnspnobzesxmyqjxzad.supabase.co/auth/v1/callback
   ```

   That is the **test** project, which is the one to use until launch. Supabase shows you this
   same address on the Google provider page in step 2, so you can copy it from there instead of
   trusting this file.
5. Create it, and keep the **Client ID** and **Client secret** on screen for the next step.

> **Do not paste either of them into a Gyan file.** Nothing in the app reads them. If you ever
> find yourself putting a Google secret into the project, something has gone wrong.

---

## Step 2 — switch Google on in Supabase

Supabase dashboard → the **test** project → **Authentication → Providers → Google**.

1. Turn **Enable Sign in with Google** on.
2. Paste the **Client ID** and **Client secret** from step 1.
3. Save.

**This is the step that makes the button work.** Until it is done, pressing Continue with Google
says *"Signing in with Google is not switched on yet. Use your email and password for now."* and
opens no window — Gyan asks Supabase which ways in are switched on before it opens anything.

---

## Step 3 — let Supabase send people back to Gyan

Supabase dashboard → **Authentication → URL Configuration → Redirect URLs**. Add these three:

| Address | What it is for |
| --- | --- |
| `gyan://**` | The iPhone and Android app |
| `https://gyan.expo.app/**` | The deployed web app |
| `http://localhost:8081/**` | Your own computer while testing |

**The second one has been outstanding since 11 December** for a different reason — brand-new
sign-ups on the deployed web app — so this clears two things at once.

If this list is wrong, the sign-in works right up to the last hop and then dumps somebody on a
Supabase error page instead of in Gyan. It is the commonest way this goes wrong.

---

## Then check it, in four places

Tick these off. The first two are the ones that matter.

- [ ] **On your computer.** `npx expo start --web`, go to Log in, press **Continue with Google**.
      A Google window opens, you pick your account, the window closes by itself, and you land on
      Gyan's Home screen.
- [ ] **On your phone.** `npx expo start --go`, open Gyan, press **Continue with Google**. The
      phone's own browser opens over the app, and closes again when you are done.
- [ ] **With a Google account that has never used Gyan.** You should get a brand new Gyan account
      on the Free plan, with the recording notice shown once, exactly like an email sign-up —
      **and your name already filled in** on Settings → Profile, taken from Google.
- [ ] **Press it and then close the window without signing in.** Gyan should say **nothing at
      all**. No red line, no "something went wrong". You changed your mind; nothing broke.

### One thing that will look odd, and is correct

Sign in with Google using **the same email address as an existing Gyan password account**, and
Supabase joins them to one account rather than making a second. After that you can get in either
way. That is Supabase's own behaviour and it is the right one — but it is worth seeing once so it
does not surprise you later.

### And one screen that changes for a Google account

Settings → Profile normally offers to change your password. For somebody who only ever pressed
Continue with Google there is no Gyan password to change, so that panel says so instead of
offering three boxes that could never work.

---

## What is already done, so you do not go looking

- The database needed **one change**, deployed with `npx supabase db push --remote`: a Google
  sign-up arrives with its name under a different key than Gyan's own sign-up uses, so without it
  every Google account would have landed nameless.
- There is **no new table, no new policy and no new secret**.
- There is **no new package**. The two pieces this needed, `expo-web-browser` and `expo-linking`,
  were already in Gyan for the calendar connections.
- **Expo Go can do it.** Unlike recording, this needs no new build of the app.

## What you do not need to do

- **Sign in with Apple is not required.** The App Store only forces it on an app whose *only* way
  in is a third-party login. Gyan keeps email and password, so it does not apply. If you ever drop
  the password, it does.
- **No Android or iOS OAuth client**, for the reason in the picture at the top.
