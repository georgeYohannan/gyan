/**
 * The list of languages exists in 6 places: the app, and the chat, translate, recap, summarize
 * and mind-map server functions. If they ever drifted, a person could pick a language one of
 * them cannot name, and the words would quietly come back in English. These tests keep all 6
 * in step.
 *
 * THEY DID DRIFT, and this file is why it is now caught. summarize and the recap's own copy
 * were written when Gyan offered sixteen languages. Gyan grew to twenty-five on 2026-11-30 --
 * nine of them Indian languages, added because a Malayalam meeting came back as English
 * nonsense -- and summarize was not part of that change, so `languageName('ml')` handed back
 * `'ml'` and the summary prompt said "Write all text in ml." Both are checked here now.
 */
import { languageName as nameInChat } from '../supabase/functions/chat/chat';
import { LANGUAGE_NAMES as MIND_MAP_LANGUAGE_NAMES, languageName as nameInMindMap } from '../supabase/functions/mind-map/claude';
import {
  LANGUAGE_NAMES as SUMMARIZE_LANGUAGE_NAMES,
  languageName as nameInSummarize,
} from '../supabase/functions/summarize/claude';
import {
  LANGUAGE_NAMES as RECAP_LANGUAGE_NAMES,
  languageName as nameInRecap,
  RTL_LANGUAGES,
} from '../supabase/functions/recap/email';
import { LANGUAGE_NAMES, languageName as nameInTranslate } from '../supabase/functions/translate/translate';
import { baseCode, DEFAULT_LANGUAGE, LANGUAGES, languageFor, languageName, sameLanguage } from '@/constants/languages';

describe('the list of languages', () => {
  test('the app and all five server functions know exactly the same languages', () => {
    const inApp = LANGUAGES.map((l) => l.code).sort();
    expect(Object.keys(LANGUAGE_NAMES).sort()).toEqual(inApp);
    expect(Object.keys(RECAP_LANGUAGE_NAMES).sort()).toEqual(inApp);
    expect(Object.keys(SUMMARIZE_LANGUAGE_NAMES).sort()).toEqual(inApp);
    expect(Object.keys(MIND_MAP_LANGUAGE_NAMES).sort()).toEqual(inApp);
  });

  test('every language the app offers can be named by every server function', () => {
    for (const language of LANGUAGES) {
      // A code the server does not know is passed straight through, so the name would equal the
      // code. Getting a real name back proves the server knows it.
      expect(nameInChat(language.code)).toBe(language.name);
      expect(nameInTranslate(language.code)).toBe(language.name);
      expect(nameInRecap(language.code)).toBe(language.name);
      expect(nameInSummarize(language.code)).toBe(language.name);
      expect(nameInMindMap(language.code)).toBe(language.name);
      expect(nameInChat(language.code)).not.toBe(language.code);
    }
  });

  test('the recap function agrees with the app about which languages read right to left', () => {
    const rtlInApp = LANGUAGES.filter((l) => l.rtl).map((l) => l.code).sort();
    expect([...RTL_LANGUAGES].sort()).toEqual(rtlInApp);
  });

  test('every language has a name in its own letters, and no two share a code', () => {
    const codes = new Set<string>();
    for (const language of LANGUAGES) {
      expect(language.code).toMatch(/^[a-z]{2}$/);
      expect(language.name.length).toBeGreaterThan(2);
      expect(language.nativeName.length).toBeGreaterThan(0);
      expect(codes.has(language.code)).toBe(false);
      codes.add(language.code);
    }
    expect(codes.size).toBe(LANGUAGES.length);
  });

  test('the 5 test languages are all there, with the right script and direction', () => {
    expect(languageFor('es')).toMatchObject({ nativeName: 'Español', script: 'plex', rtl: false });
    expect(languageFor('fr')).toMatchObject({ nativeName: 'Français', script: 'plex', rtl: false });
    expect(languageFor('hi')).toMatchObject({ nativeName: 'हिन्दी', script: 'devanagari', rtl: false });
    expect(languageFor('ar')).toMatchObject({ nativeName: 'العربية', script: 'arabic', rtl: true });
    expect(languageFor('ja')).toMatchObject({ nativeName: '日本語', script: 'system', rtl: false });
  });

  test('Arabic and Urdu are the languages that read right to left', () => {
    expect(LANGUAGES.filter((l) => l.rtl).map((l) => l.code).sort()).toEqual(['ar', 'ur']);
  });

  test('the scripts Gyan ships no font for use the device’s own', () => {
    // Their font files are about 17 MB each, far too big to ship inside the app. Seven Indian
    // scripts joined the three CJK ones on 2026-11-30, under the same rule.
    expect(LANGUAGES.filter((l) => l.script === 'system').map((l) => l.code).sort()).toEqual(
      ['bn', 'gu', 'ja', 'kn', 'ko', 'ml', 'pa', 'ta', 'te', 'zh'],
    );
  });

  test('the languages that DO have a bundled font are on it, not on the device’s', () => {
    // Marathi is Devanagari, which Hindi already loads; Urdu is Arabic script, which Arabic
    // already loads. Neither should have been left to the device by mistake.
    expect(LANGUAGES.find((l) => l.code === 'mr')?.script).toBe('devanagari');
    expect(LANGUAGES.find((l) => l.code === 'ur')?.script).toBe('arabic');
  });

  test('EVERY language Gyan offers is one the transcriber can hear', () => {
    // Checked against Deepgram's Nova-3 monolingual table on 2026-11-30. Offering a language in
    // Transcribe again that Nova-3 cannot hear would be a promise Gyan cannot keep.
    const novaThreeMonolingual = [
      'en', 'es', 'hi', 'fr', 'ar', 'ja', 'de', 'pt', 'it', 'nl', 'ko', 'zh', 'ru', 'tr', 'pl',
      'sv', 'ml', 'ta', 'te', 'kn', 'mr', 'bn', 'gu', 'pa', 'ur',
    ];
    for (const language of LANGUAGES) {
      expect(novaThreeMonolingual).toContain(language.code);
    }
  });

  test('everybody starts on English', () => {
    expect(DEFAULT_LANGUAGE).toBe('en');
    expect(LANGUAGES[0].code).toBe('en');
    expect(languageName(undefined)).toBe('English');
    expect(languageName('made-up')).toBe('English');
  });

  test('a code with a country on the end still finds the language', () => {
    expect(baseCode('pt-BR')).toBe('pt');
    expect(languageName('pt-BR')).toBe('Portuguese');
    expect(sameLanguage('pt-BR', 'pt')).toBe(true);
    expect(sameLanguage('pt', 'es')).toBe(false);
    expect(sameLanguage(null, null)).toBe(false);
    expect(sameLanguage('', 'en')).toBe(false);
  });
});
