# Notes for app store reviewers

Copy the right block into App Store Connect, Play Console or the Google OAuth verification reply
when you submit. Keep this file up to date: a reviewer who cannot sign in rejects the app, and the
rejection comes back days later saying something vague about the login.

> **THE CODE BELOW IS A PLACEHOLDER AND MUST STAY ONE.**
> `GYAN-REVIEW-XXXXXX` is not a working code. The real one is in `.env.local` as
> `GYAN_REVIEWER_CODE_TEST` or `GYAN_REVIEWER_CODE_PROD`, and in the `access_codes` table of whichever project you are submitting
> against. Paste the real value in at the moment you submit, and never commit it: hard rule 1 of
> CLAUDE.md says a key never goes in a file that gets committed, and a code that never expires is
> a key. If you paste it in here by accident, revoke that code on the admin screen and make a new
> one — editing this file afterwards does **not** remove it from the GitHub history.

---

## Before every submission: four things to check

1. Open the admin screen and look at the reviewer code. It must show **0 of 50 used** or similar,
   **never expires**, and **not** be struck through.
2. If `invite_required` is **off** in that project, the reviewer needs no code at all and the
   sign-up screen will not even show the box. Say so in the notes instead of giving a code.
3. Make sure the code is an **access and grant** code on a paid plan. A reviewer who gets in on
   the Free plan cannot see the features being reviewed, and will mark them as not working.
4. For the **Android closed test track, turn `invite_required` off.** Google already decides who
   can install from a closed track, so a code adds nothing except one more reason a tester gives
   up — and testers giving up is what resets the 14 days.

---

## App Store Connect — App Review Information → Notes

```
Gyan is invite-only while it is in testing, so the sign-up screen asks for an access code.

Access code: GYAN-REVIEW-XXXXXX

Put it in the "Access code" box at the top of the sign-up screen, then either sign up with any
email address and password, or simply press "Continue with Google" -- the code works with both,
and with Google you do not need to fill in the email or password boxes at all. The code does not
expire and can be used more than once, so it will still work if you need to start again.

If you sign in with Google WITHOUT a code, the app will let you in and then show one screen
asking for the code. Nothing else is reachable until it is entered. Enter the code above on that
screen and you will have the full app.

This code also puts the account on our Pro plan free of charge, so that every feature is
available to review. No payment is taken at any point and nothing is purchased.

NOTE ON IN-APP PURCHASE: Gyan does not sell anything inside the app today. The Upgrade button is
disabled and reads "coming soon". The code box is not a purchase, a discount or a way to unlock
paid content outside of in-app purchase — it is how we let chosen testers in during a closed
test, and no money changes hands.

Recording consent: Gyan shows a consent notice before it records anything, and a bot that joins
a meeting announces itself. You can see this on the New note and Record meeting screens.
```

## Google Play Console — App access → All functionality is restricted

```
Instructions:
1. Open the app and tap "Sign up".
2. In the "Access code" box at the top, enter: GYAN-REVIEW-XXXXXX
3. Either enter any email address and a password of at least 12 characters and tap Sign up, or
   just tap "Continue with Google" -- the code works with either, and with Google the email and
   password boxes can be left empty.

If you sign in with Google without entering the code first, the app lets you in and then shows a
single screen asking for the code, with nothing else reachable. Entering the code there gives
you the full app.

The code does not expire and can be used more than once. It also places the account on our Pro
plan free of charge so that all features can be reviewed. No payment is taken.
```

## Google OAuth verification — reply to the reviewer

```
Our app is invite-only during testing. To reach the Google sign-in screen you will need an
access code:

Access code: GYAN-REVIEW-XXXXXX

Enter the code in the "Access code" box on the sign-up screen and then choose "Continue with
Google". You do not need to fill in the email or password boxes, and you may sign in with any
Google account you like -- the code is not tied to a particular address.

If you choose "Continue with Google" without entering the code first, you will be signed in and
shown a single screen asking for the code. Entering it there has exactly the same effect.
```

---

## Making the reviewer code

On the admin screen:

| Field | Value |
|---|---|
| How many | 1 |
| What the code does | Sign up, and a plan free for some months |
| Plan | Pro |
| Free months | 24 |
| Uses per code | 50 |
| Expires | leave empty — **it must never expire** |
| What is this batch for | App Store and Play review |

Copy the code into `.env.local` as `GYAN_REVIEWER_CODE_TEST` or `GYAN_REVIEWER_CODE_PROD` the
moment it is made. It is shown as a
block to copy only once; after that it is read off the code list.

Make **one for the test project and a different one for the live project.** They are separate
databases and a code made in one does not exist in the other, which is the single most likely way
to hand a reviewer a code that does not work.
