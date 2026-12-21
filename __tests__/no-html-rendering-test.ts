/**
 * NOTHING A PERSON OR AN AI WROTE IS EVER SHOWN AS HTML.
 *
 * This is why a <script> tag in a summary, or a markdown link an AI invented, is just
 * characters on a screen in Gyan rather than something that runs. React Native draws text
 * through Text, which cannot interpret tags -- but only as long as nobody adds a way round
 * it. One `dangerouslySetInnerHTML`, one markdown renderer, or one WebView would quietly
 * undo it, and the change would look harmless in review.
 *
 * So this test watches the whole app for those ways round, rather than testing a screen.
 */
import fs from 'fs';
import path from 'path';

import { renderRecap } from '../supabase/functions/recap/email';
import { renderInvite } from '../supabase/functions/team/invite-email';

const root = path.join(__dirname, '..');

function walk(dir: string): string[] {
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap((e) => {
    const full = path.join(dir, e.name);
    return e.isDirectory() ? walk(full) : [full];
  });
}

const appFiles = walk(path.join(root, 'src')).filter((f) => /\.(ts|tsx)$/.test(f));

/**
 * The file with its comments taken out.
 *
 * A COMMENT EXPLAINING WHY SOMETHING IS BANNED IS NOT A USE OF IT. `src/lib/download.web.ts`
 * says in words that it uses neither `document.write` nor `innerHTML` and why that matters,
 * which is exactly the sort of note the next person needs -- and which, scanned as raw text,
 * named the file as an offender in the very test the note is about. The same stripper as
 * `__tests__/one-file-names-recall-test.ts`, for the same reason, and
 * `__tests__/accessibility-state-test.ts` makes the same allowance in a different way.
 */
function code(text: string): string {
  return text
    .replace(/\/\*[\s\S]*?\*\//g, ' ')
    .replace(/^\s*\/\/.*$/gm, ' ');
}

describe('the app has no way to show text as HTML', () => {
  test('there are app files to check (so this test cannot pass by finding nothing)', () => {
    expect(appFiles.length).toBeGreaterThan(50);
  });

  test.each([
    ['dangerouslySetInnerHTML', /dangerouslySetInnerHTML/],
    ['innerHTML', /\binnerHTML\b/],
    ['outerHTML', /\bouterHTML\b/],
    ['document.write', /document\s*\.\s*write/],
    ['a web page inside the app', /\bWebView\b|react-native-webview/],
    // Matched as IMPORTS, not as words: "marked" is an ordinary English word and appears
    // in several comments.
    ['an HTML or markdown renderer', /(?:from|require\s*\()\s*['"](?:react-native-render-html|react-markdown|marked|markdown-it|html-react-parser)['"]/],
    ['running text as code', /\beval\s*\(|new Function\s*\(/],
    ['an iframe', /<iframe|srcdoc/],
  ])('no %s anywhere in the app', (_what, pattern) => {
    const offenders = appFiles.filter((f) => pattern.test(code(fs.readFileSync(f, 'utf8'))));
    expect(offenders.map((f) => path.relative(root, f))).toEqual([]);
  });

  test('no HTML renderer is even installed', () => {
    const pkg = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8'));
    const installed = Object.keys({ ...pkg.dependencies, ...pkg.devDependencies });
    for (const risky of ['react-native-webview', 'react-native-render-html', 'react-markdown', 'marked', 'markdown-it', 'dompurify']) {
      expect(installed).not.toContain(risky);
    }
  });

  test('THE ONLY WAY GYAN OPENS A LINK TAKES A FIXED ADDRESS, never text from a note', () => {
    // openBrowserAsync is the one place the app hands an address to the outside world. Its
    // type refuses anything but a known route, and every caller passes a literal, so an
    // address an AI made up cannot reach it.
    const linkFile = path.join(root, 'src/components/external-link.tsx');
    const source = fs.readFileSync(linkFile, 'utf8');
    expect(source).toContain('openBrowserAsync');
    expect(source).toMatch(/href:\s*Href/);

    // Anywhere ELSE that opens an address has to check it first, and there are two:
    //
    //   * Data and privacy, which opens the finished copy of somebody's data. That has to be our
    //     own Supabase project and nothing else, so it checks the origin (`isOurDownload`).
    //   * the calendar sign-in, which by its nature opens somebody ELSE'S website, so an origin
    //     check is the wrong one. It checks the HOST against a list of two (`isCalendarSignIn`).
    //
    // Both addresses come back from Gyan's own server. They are checked anyway, because handing
    // anything to the operating system is the one thing in this app that reaches outside it.
    //
    // AND SINCE PROMPT 20 THERE IS A THIRD, which is a different kind of thing and is therefore
    // checked differently rather than waved through. `src/lib/download.web.ts` opens a new tab
    // to print a note as a PDF -- and what it opens is NOT an address at all. It is a `blob:`
    // address the page made a moment earlier out of bytes it built itself, so there is no origin
    // to check and no outside to reach: nothing in that tab came from anywhere but this page.
    // What IS worth pinning, and is pinned below, is that it can only ever open such a blob --
    // the file takes no address from anybody, so nothing a note or an AI wrote can get in.
    const checks: Record<string, (source: string) => void> = {
      isOurDownload: (source) => {
        expect(source).toContain('EXPO_PUBLIC_SUPABASE_URL');
        expect(source).toContain('asked.origin === new URL(ours).origin');
      },
      isCalendarSignIn: (source) => {
        // Host by host, never a suffix: "ends with google.com" matches
        // accounts.google.com.example.net, which is how this check is usually got wrong.
        expect(source).toContain('accounts.google.com');
        expect(source).toContain('login.microsoftonline.com');
        expect(source).toContain('.includes(asked.hostname.toLowerCase())');
        expect(source).not.toMatch(/hostname[^\n]*endsWith/);
      },
      // THE FOURTH, added in prompt 22 for connecting a Slack channel. It is the calendar's case
      // exactly -- an address on somebody ELSE'S website, handed to us by our own server -- so it
      // is checked the same way and held to the same two promises: one named host, and no suffix
      // match anywhere near a hostname.
      isSlackSignIn: (source) => {
        expect(source).toContain("asked.hostname.toLowerCase() === 'slack.com'");
        expect(source).not.toMatch(/hostname[^\n]*endsWith/);
      },
    };

    const openers = appFiles
      .filter((f) => f !== linkFile)
      // `window.location.assign` joined this list on 2026-12-17, when connecting a calendar
      // stopped opening a second window and started moving the page instead. It is a way of
      // sending somebody somewhere, so it is held to the same promise as the other three.
      .filter((f) =>
        /openBrowserAsync|Linking\s*\.\s*openURL|window\.open|window\.location\.assign/.test(
          code(fs.readFileSync(f, 'utf8')),
        ),
      );

    for (const file of openers) {
      const source = fs.readFileSync(file, 'utf8');
      // Matched on a CALL or a definition -- `name(` -- not on the name appearing anywhere. A
      // file is allowed to mention the other check in a comment explaining why it needs its own.
      // The printing one is the blob case described above. It is held to a different promise,
      // because "check the origin" is meaningless for an address the page itself invented.
      if (path.relative(root, file) === 'src/lib/download.web.ts') {
        // The one thing opened is a blob of the document this page just built, and nothing else.
        expect(source).toMatch(/const url = URL\.createObjectURL\(new Blob\(\[html\]/);
        expect(source).toMatch(/window\.open\(url, '_blank'\)/);
        // One such call in the whole file, so there is no second, looser one hiding below it.
        // Counted with the comments stripped: the comment above that call names the thing it is
        // explaining, which is exactly what a comment is for.
        expect(code(source).match(/window\.open\(/g)).toHaveLength(1);
        // And it never takes an address from anybody: `html` is a string the app built.
        expect(source).not.toMatch(/\b(url|href|address|link):\s*string/);
        continue;
      }
      const named = Object.keys(checks).find((name) => new RegExp(`\\b${name}\\s*\\(`).test(source));
      if (!named) {
        throw new Error(`${path.relative(root, file)} opens an address without checking it first`);
      }
      // And the check has to be a real one: https, plus whatever that kind of address needs.
      expect(source).toContain("asked.protocol !== 'https:'");
      checks[named](source);
    }
    // Four, and each one is named above. A fifth appearing is a decision somebody has to make
    // on purpose rather than a line that slipped in.
    expect(openers.length).toBeLessThanOrEqual(4);
  });
});

describe('the two emails are the only place HTML is built, and both escape everything', () => {
  const emailFiles = [
    'supabase/functions/recap/email.ts',
    'supabase/functions/team/invite-email.ts',
  ];

  test.each(emailFiles)('%s escapes every piece of text it is given', (file) => {
    const source = fs.readFileSync(path.join(root, file), 'utf8');
    // One shared escaper, so the two copies cannot drift apart again. They already had:
    // the invite one was missing the single quote.
    expect(source).toContain("from '../_shared/html.ts'");
    expect(source).not.toMatch(/function escapeHtml/);
  });

  test('EVERY PIECE OF TEXT A PERSON OR AN AI WROTE COMES OUT ESCAPED', () => {
    // Tested by RENDERING rather than by reading the source. A real email is built with a
    // hostile string in every single field a person or an AI can fill, and then checked.
    // This cannot go stale the way a list of allowed names would.
    const nasty = `<script>alert('x')</script><img src=x onerror=alert(1)>" & '`;

    const email = renderRecap({
      body: {
        title: nasty,
        overview: nasty,
        sections: [
          { heading: 'Key points', items: [nasty] },
          { heading: 'Decisions', items: [nasty] },
        ],
        actionItems: [{ text: nasty, owner: nasty, due: nasty }],
      },
      date: '2026-11-19T09:30:00Z',
      language: 'en',
      translated: true,
      ownerName: nasty,
      noteUrl: 'https://app.example.test/note/abc',
      settingsUrl: 'https://app.example.test/settings/recaps',
      sender: { name: 'gyan', email: 'gyan@example.test', replyTo: 'gyan@example.test' },
    });

    // No tag of theirs survives as a tag. Note that the TEXT "onerror=" does appear, inside
    // "&lt;img src=x onerror=alert(1)&gt;" -- that is the escaped version, which is just
    // characters on the page. What must not appear is a real "<img" or "<script".
    expect(email.html).not.toContain('<script');
    expect(email.html).not.toContain('<img');
    expect(email.html).not.toContain("alert('x')");
    // The words are still there, written out safely, so nothing has been silently dropped.
    expect(email.html).toContain('&lt;script&gt;');
    expect(email.html).toContain('&#39;');
    expect(email.html).toContain('&quot;');
    expect(email.html).toContain('&amp;');

    // The plain words version is text, not a page, so it needs no escaping -- and must
    // still carry the same facts.
    expect(email.text).toContain('<script>');
    expect(email.subject).not.toContain('\n');

    // And the same for the invite email.
    const invite = renderInvite({ ownerName: nasty, joinUrl: 'https://app.example.test/join?token=abc' });
    expect(invite.html).not.toContain('<script');
    expect(invite.html).not.toContain('<img');
    expect(invite.html).toContain('&lt;script&gt;');
    // The single quote, which one of the two old copies of the escaper missed.
    expect(invite.html).toContain('&#39;');
    // A Subject is one line, whatever the name holds.
    expect(renderInvite({ ownerName: 'Sam\r\nBcc: someone@else.test', joinUrl: 'https://x.test/join' }).subject).toBe(
      'Sam Bcc: someone@else.test invited you to gyan',
    );
  });
});
