/**
 * Does a control that is ON say so, on the web as well as on a phone?
 *
 * WHY THIS FILE EXISTS. On 2026-12-14 the browser suite found that Home and Search's four new
 * filter pills announced nothing at all: a screen reader could not tell which one was lit, and
 * the blue border was the only cue there was. The cause was not a typo. The pills passed
 * `accessibilityState={{ selected }}`, which is exactly right on a phone and which
 * **react-native-web 0.21 does not read at all** -- it handles `accessibilityState` only inside
 * TouchableWithoutFeedback and its disabled check, so a Pressable's checked, selected and busy
 * are dropped without a warning anywhere.
 *
 * Six files in this app already knew, passed both, and said so in a comment. Eight did not,
 * including all three CONSENT tick boxes -- the worst place in Gyan for a control whose state
 * cannot be heard, because rule 8 of CLAUDE.md exists for exactly those boxes.
 *
 * So the rule is enforced rather than remembered, because the pattern is invisible: the code
 * reads correctly, type-checks, works on both phones, and is silently wrong on the web.
 */
import { readdirSync, readFileSync, statSync } from 'fs';
import { join } from 'path';

const SRC = join(__dirname, '..', 'src');

function walk(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const full = join(dir, name);
    if (statSync(full).isDirectory()) return walk(full);
    return /\.tsx?$/.test(name) ? [full] : [];
  });
}

/** Where an accessibilityState mentioning checked or selected starts, line by line. */
function statefulLines(source: string): number[] {
  const lines = source.split('\n');
  const found: number[] = [];
  lines.forEach((line, i) => {
    // A comment explaining the rule is not a use of it, and several of these fixes carry one.
    const code = line.trim();
    if (code.startsWith('//') || code.startsWith('*')) return;
    if (!line.includes('accessibilityState')) return;
    // The value can run over a line or two, so read a little way past it.
    const value = lines.slice(i, i + 3).join(' ');
    if (/\b(checked|selected)\b/.test(value)) found.push(i);
  });
  return found;
}

describe('a control that is on says so on the web too', () => {
  /**
   * THE TEST THE BUG EXISTED FOR. Taking `aria-pressed` off the pills in
   * `src/components/notes/filter-bar.tsx` names that file here.
   */
  test('every checked or selected accessibilityState has an aria twin beside it', () => {
    const offenders: string[] = [];

    for (const file of walk(SRC)) {
      const source = readFileSync(file, 'utf8');
      const lines = source.split('\n');
      for (const at of statefulLines(source)) {
        // The twin is on the same element, so it is within a few lines either way -- comments
        // explaining why sit between them in several files.
        const near = lines.slice(Math.max(0, at - 12), at + 14).join('\n');
        if (!/aria-(checked|pressed|selected)=/.test(near)) {
          offenders.push(`${file.replace(SRC, 'src')}:${at + 1}`);
        }
      }
    }

    expect(offenders).toEqual([]);
  });

  /**
   * The web attribute has to match the role. ARIA allows `aria-selected` only on gridcell,
   * option, row and tab, so a button that is on is `aria-pressed` and a checkbox or radio that
   * is on is `aria-checked`. Getting this wrong is quieter than leaving it out, because the
   * attribute is there in the page and simply ignored.
   */
  test('aria-selected is only ever used on a tab', () => {
    const wrong: string[] = [];

    for (const file of walk(SRC)) {
      const lines = readFileSync(file, 'utf8').split('\n');
      lines.forEach((line, i) => {
        if (!/aria-selected=/.test(line)) return;
        const near = lines.slice(Math.max(0, i - 14), i + 4).join('\n');
        if (!/accessibilityRole=("tab"|{\s*'tab'\s*})/.test(near)) {
          wrong.push(`${file.replace(SRC, 'src')}:${i + 1}`);
        }
      });
    }

    expect(wrong).toEqual([]);
  });
});
