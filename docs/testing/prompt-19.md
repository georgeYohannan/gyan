# Prompt 19 — Signing in with Google

**What changed:** both Sleek drawings of the way in put a **Continue with Google** button under
the main one, and Gyan did not have it. Now it does, on Log in and on Sign up, on the web, the
iPhone and Android, from one piece of code.

**What you have to do:** four things in two dashboards, below. Nothing goes in a file and no key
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

## Step 3 — set the Site URL, which is almost certainly still wrong

Supabase dashboard → **Authentication → URL Configuration → Site URL**.

Set it to:

```
https://gyan.expo.app
```

**It is `http://localhost:3000` today.** That is Supabase's factory default and nothing in Gyan
has ever run on port 3000 — I asked your project directly rather than guessing.

Site URL does two jobs, and the default is wrong for both:

1. **It is where Supabase sends anybody whose return address it does not recognise.** That is
   the page your phones landed on: `localhost:3000`, loaded *by the phone*, where nothing is
   listening. Pointing it at the real web app means a mistake lands somebody on Gyan instead of
   on a browser error.
2. **It is the address in links Supabase emails**, whenever the app has not named one itself.
   Gyan names one on the web, and **cannot on a phone** — so right now somebody signing up with
   an email address on a phone gets a confirmation link pointing at `localhost:3000`. It goes
   nowhere. This has been true since the first day and nobody has hit it, because you are the
   only person who has signed up on a phone and you were already confirmed.

`https://gyan.expo.app` is the right value because it is reachable from anything — a phone, a
laptop, somebody else's computer — and it is already what `CALENDAR_APP_URL` and `GYAN_APP_URL`
are set to, so the whole project agrees about where Gyan lives.

> When the web app moves to its own **gyantechai.com** subdomain, this is one of the places that
> has to change with it. The live Supabase project will need its own value too; this one is the
> test project.

Changing it does **not** on its own fix the phones — step 4 is what does that. It makes the
failure land somewhere sensible instead of somewhere baffling.

---

## Step 4 — let Supabase send people back to Gyan

**This is the step that goes wrong, and it goes wrong late.** Read it twice.

Supabase dashboard → **Authentication → URL Configuration → Redirect URLs**. Add these:

| Address | What it is for |
| --- | --- |
| `gyan://**` | The iPhone and Android app, built properly |
| `exp://**` | The same app running in **Expo Go**, which is a different address — see below |
| `https://gyan.expo.app/**` | The deployed web app |
| `http://localhost:8081/**` | Your own computer while testing |

### Why `exp://**` is on that list, and what happened without it

On **15 December you hit this on both phones**: Google worked, you granted access, and then
Safari said *"could not connect to the server"* and Chrome said *"site can't be reached"*.

Nothing was broken in Gyan. What you were looking at was **Supabase giving up on the address
and falling back to the project's Site URL** — a `localhost` address, which on a phone means
*the phone itself*, where nothing is listening.

It gives up late, and that is what makes it confusing:

```
  press the button   →  Google  →  you grant access  →  Supabase checks the address HERE
                                                             │
                                                   not on the list?
                                                             │
                                                   send them to the Site URL instead
                                                   (a page that cannot load)
```

Supabase passes the address through to Google **without checking it**, so everything looks
right until the moment it isn't.

And the address is not what you would guess. It depends on how the app is running:

| How you are running it | The address Google comes back to |
| --- | --- |
| A development or store build | `gyan://` — stable, the one to rely on |
| **Expo Go** (`npx expo start --go`) | `exp://192.168.x.x:8081/--/` — **your laptop's address on your home network** |
| The web | `http://localhost:8081/` while developing |

So in Expo Go it is not `gyan://` at all, and it changes when your network does.

### Expo Go cannot be made to work with a wildcard, and that was tested

`exp://**` was added and **Supabase still refused the real address.** Probing the project one
shape at a time showed exactly where the line is:

| Address | |
| --- | --- |
| `exp://host` | allowed |
| `exp://host:8081/path` | allowed |
| `exp://a.b` | allowed |
| `exp://1.2.3.4` | **refused** |
| `exp://192.168.1.50:8081/--/` | **refused** |

**It is the IP address.** Supabase's wildcard matching will not match a numeric host, and an
Expo Go address is always a numeric host, because it is your laptop on the local network. No
pattern fixes that.

So there are two ways to sign in with Google on a phone, and only one of them is any good:

1. **Make a development build** — `eas build --profile development`, the same build recording
   already needs. The address becomes `gyan://`, which is **already on your list and already
   allowed**. This is the answer.
2. Add the literal address for today only. Open **/design** in Gyan on that phone, copy the
   exact `exp://...` line it prints, and paste it into Redirect URLs. It will stop working the
   next time your laptop gets a different address on the network.

### Check it rather than hope — one command

```sh
npm run check:redirects
```

It asks your Supabase project, directly, where it will actually send somebody back to, and
prints ALLOWED or REFUSED for every address Gyan uses. It needs nobody to sign in to anything
and it takes a second. **Run it after any change to the dashboard**, because nothing else in
the world will tell you the list is wrong until somebody has already handed Google their
password.

**You can also see the exact address a particular device will use.** With the builders' tools
switched on, open **/design** in Gyan and look for *Where Google sends you back*. Whatever it
prints has to be on the list above.

> **For the phones, a development build is the real answer.** Expo's own documentation says the
> Expo Go address "is neither stable nor predictable" and that "if a stable URL is needed, for
> example in authorization callbacks, a build (or development build) of your application should
> be used". You already need one of those for recording with the screen locked, and the same
> build fixes this for good: the address becomes `gyan://` and stops moving.

**The web address has been outstanding since 11 December** for a different reason — brand-new
sign-ups on the deployed site — so this clears two things at once.

---

## Then check it, in four places

Tick these off. The first two are the ones that matter.

- [ ] **On your computer.** `npx expo start --web`, go to Log in, press **Continue with Google**.
      **The page itself goes to Google** — no second window opens — you pick your account, and
      you come back to Gyan's Home screen. If a second Gyan window opens, something has gone
      backwards; that was the 15 December bug and it is fixed.
- [ ] **On your phone.** `npx expo start --go`, open Gyan, press **Continue with Google**. The
      phone's own browser opens over the app, and closes again when you are done. If you get
      *"could not connect to the server"* or *"site can't be reached"* after granting access,
      `exp://**` is missing from step 4 — that is the only thing that causes it.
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
