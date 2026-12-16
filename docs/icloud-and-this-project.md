# Why files keep duplicating, and what to do about it

**Written 15 December 2026, after 61 duplicate files broke a test run and had been quietly
causing random failures for two days.**

## What is happening

Gyan lives in `~/Desktop/claude_code/gyan`, and your Mac has **iCloud Drive syncing the
Desktop folder**. That is the whole problem.

iCloud watches every file in there and uploads it. When a file changes *while iCloud is in the
middle of uploading it* — which is constantly, during a build or a test run — iCloud cannot
tell which version is right. So it keeps both, and names the second one `whatever 2.tsx`.

Building this project writes thousands of files in a few seconds. iCloud is not designed for
that, and it was never a fair fight.

## Why it is not harmless

The copies are byte-identical, so nothing is *lost*. The damage is that **everything in the
project reads the folder, not Git**:

| What reads the folder | What a stray copy does |
| --- | --- |
| **The tests** | `pressable 2.tsx` fails the rule that every control comes from one file. It is a real failure about a file nobody wrote. |
| **The live database tests** | A copy of a test file *is a second test*. Two copies ran against the same account at the same time, interfering with each other — that is what the random failures were. |
| **`npx supabase db push`** | Two copies of a migration are two migrations. It could try to apply the same change twice. |
| **The app itself** | A copy under `src/app/` would be an extra screen at an extra address. None appeared there, and that was checked — but it is the one that would reach customers. |

None of them has ever reached GitHub, because they are untracked. That is luck rather than
design: nothing was stopping `git add -A` from sweeping them in.

## The three ways out

### 1. Move the project off the Desktop — the real fix

```sh
mkdir -p ~/Projects
mv ~/Desktop/claude_code ~/Projects/claude_code
```

Then open the new location in your editor. `~/Projects` is not synced by iCloud, so the
duplicates stop happening — not get cleaned up, *stop happening*.

**What it costs you:** the folder is no longer on your Desktop, and no longer backed up by
iCloud. That second part sounds worse than it is: **your code is backed up by GitHub**, which
is a better backup than iCloud for exactly this kind of thing — it keeps history, and nobody
can overwrite it by accident. The things iCloud is protecting that GitHub is not are
`.env.local` and your keys, and those should be in a password manager rather than a synced
folder anyway.

This is the option I would take.

### 2. Tell iCloud to leave this one folder alone

Add `.nosync` to the folder name, or keep the project where it is and turn **Desktop & Documents
Folder Syncing** off in System Settings → Apple Account → iCloud → iCloud Drive. The second one
switches it off for *everything* on your Desktop, which may not be what you want.

### 3. Leave it, and clear up after it

I can remove the copies whenever they break something, which is what I did today. It works, but
it is a thing that will keep costing minutes and occasionally an afternoon — the random test
failures looked exactly like real bugs until I went looking.

## What was done today

61 duplicates were moved out of the project. They were byte-identical copies of files already in
GitHub, so nothing was lost, and they were backed up before being moved rather than deleted
outright. None was committed, none was under `src/app/`, and the deployed web app was built
before they could reach it — all three were checked rather than assumed.
