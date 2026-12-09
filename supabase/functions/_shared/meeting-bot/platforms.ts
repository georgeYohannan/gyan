// Which call is this a link to, and may a bot be sent to it?
//
// Vendor-neutral on purpose: which platforms Gyan supports is a PRODUCT decision, and since prompt
// 15.5 it is not a decision written in code at all. public.meeting_platforms holds a row per
// platform -- its name, whether it is on, which links belong to it, what to tell somebody about
// getting the bot admitted, and whether the founder has really tested it -- so a platform that
// breaks can be switched off in the Supabase dashboard without waiting for a release.
//
// THIS CODE EXISTS TWICE, here and in src/lib/meeting-links.ts, and that is deliberate. The screen
// has to recognise a link as somebody pastes it -- waiting for a round trip to say "that is a
// Google Meet link" would make the box feel broken -- and the server cannot trust what the screen
// says, because anybody can post to a server function. The app also must NOT import this file:
// it sits next to the one that knows the bot service's addresses and key handling, and none of
// that may ever reach the app bundle (__tests__/env-safety-test.ts enforces that rule).
//
// The two copies are kept honest two ways. __tests__/meeting-links-test.ts runs both over the same
// links and the same rows and fails if they ever disagree, AND it compares the shared block below
// character by character. The same guard __tests__/passages-test.ts puts on the three copies of
// the paragraph splitter.

// ---- SHARED START: byte-for-byte identical in both copies. __tests__/meeting-links-test.ts
// compares the two files and fails if one character differs. Edit one, copy it to the other. ----

/** One host a platform's links live on. `suffix` matches any subdomain of it. */
export type PlatformHost = { match: 'exact' | 'suffix'; value: string };

/**
 * One way a path can say "this is a meeting link".
 *
 *   prefix  the path starts with `value`
 *   query   the link carries a parameter called `value` (Webex's `?MTID=`)
 *   code    the Google Meet abc-defg-hij shape, and nothing else
 *   slug    one path segment of at least `min` ordinary characters
 *
 * `host` narrows a rule to one of the platform's hosts; without it the rule applies to all of
 * them. ANY one rule matching is enough. These four shapes are all the code knows how to run,
 * which is the point: the founder can edit a row in the dashboard without being able to write
 * something that hangs the app on every keystroke.
 */
export type PlatformRule = {
  kind: 'prefix' | 'query' | 'code' | 'slug';
  value?: string;
  min?: number;
  host?: string;
};

/**
 * One row of public.meeting_platforms.
 *
 * THIS IS THE LIST OF PLATFORMS. It used to be three words written into this file; since prompt
 * 15.5 it is whatever the table says, so the founder can turn one off in the Supabase dashboard
 * without waiting for a release.
 */
export type MeetingPlatform = {
  key: string;
  /** What people call it. The only one of these a person ever sees. */
  label: string;
  enabled: boolean;
  /** 'tested' only once the founder has held a real meeting on it and said so. */
  maturity: 'tested' | 'beta';
  sortOrder: number;
  hosts: PlatformHost[];
  pathRules: PlatformRule[];
  /** How somebody gets the bot let in, in plain words. */
  admitAdvice: string;
  /**
   * What happens at the moment the bot gets IN, where that platform asks the person something
   * then. Null when there is nothing to say, which is four platforms out of five: only Zoom
   * stops and asks the host whether recording is allowed. Added 2026-12-09 with the 'joined'
   * phase, which is the first time Gyan had a moment to say it at.
   */
  recordAdvice: string | null;
  /** What this platform cannot do, as short plain lines. */
  limits: string[];
  /** Can the bot say in the meeting that it is recording? False on GoTo Meeting. */
  chatNotice: boolean;
  waitingRoomSeconds: number | null;
};

/**
 * What a pasted link turned out to be.
 *
 * THREE ANSWERS, NOT TWO, and the third is the reason this is not simply null. "Gyan has never
 * supported Skype" and "the founder has Webex switched off this week" need different words: the
 * first is a fact about Gyan, the second is temporary and not the person's fault.
 */
export type LinkReading =
  | { kind: 'ok'; url: string; platform: MeetingPlatform }
  | { kind: 'off'; url: string; platform: MeetingPlatform }
  | { kind: 'unknown' };

/** Every row the table handed back, in the order they should be shown. */
export function readPlatforms(raw: unknown): MeetingPlatform[] {
  const rows = Array.isArray(raw) ? raw : [];
  return rows
    .map((row) => readPlatformRow(row))
    .filter((p): p is MeetingPlatform => p !== null)
    .sort((a, b) => a.sortOrder - b.sortOrder || a.key.localeCompare(b.key));
}

/**
 * One row, read defensively. Null when it is not usable.
 *
 * IT REFUSES A ROW THAT DOES NOT SAY `enabled` AND `chat_notice` OUT LOUD, rather than guessing
 * either. Both are booleans in the database with a default, so a real row always has them -- the
 * only way to get here without them is a query that forgot to ask for the columns. Guessing would
 * be the dangerous kind of quiet: guess `chat_notice` wrong and either the notice everybody in the
 * meeting is owed stops being sent, or the person is asked to confirm words that are not true.
 * Refusing the row means nothing works and somebody notices, which is the better failure.
 */
export function readPlatformRow(raw: unknown): MeetingPlatform | null {
  if (!raw || typeof raw !== 'object') return null;
  const r = raw as Record<string, unknown>;
  const key = typeof r.key === 'string' ? r.key.trim().toLowerCase() : '';
  const label = typeof r.label === 'string' ? r.label.trim() : '';
  if (key === '' || label === '') return null;
  if (typeof r.enabled !== 'boolean' || typeof r.chat_notice !== 'boolean') return null;

  const seconds = typeof r.waiting_room_seconds === 'number' ? r.waiting_room_seconds : NaN;
  return {
    key,
    label,
    enabled: r.enabled,
    // Anything that is not the word 'tested' is Beta. The safe way round: a row somebody half
    // filled in claims less, not more.
    maturity: r.maturity === 'tested' ? 'tested' : 'beta',
    sortOrder:
      typeof r.sort_order === 'number' && Number.isFinite(r.sort_order) ? r.sort_order : 100,
    hosts: readHosts(r.hosts),
    pathRules: readRules(r.path_rules),
    admitAdvice: typeof r.admit_advice === 'string' ? r.admit_advice.trim() : '',
    // Null rather than '' when there is nothing to say, because the panel has a sensible sentence
    // of its own for that and an empty line in its place would read as a mistake.
    recordAdvice:
      typeof r.record_advice === 'string' && r.record_advice.trim() !== ''
        ? r.record_advice.trim()
        : null,
    limits: readLines(r.limits),
    chatNotice: r.chat_notice,
    waitingRoomSeconds:
      Number.isFinite(seconds) && seconds >= 60 && seconds <= 3600 ? Math.round(seconds) : null,
  };
}

/**
 * The platform a link points at, whether or not it is switched on.
 *
 * Deliberately STRICT about the host and loose about everything after it. A meeting link is a
 * thing people copy out of a calendar invitation and it comes with query strings, `?pwd=`,
 * tracking and sometimes a wrapper; refusing those would refuse real links. But the host has to be
 * one we know, or a bot would be sent somewhere nobody meant.
 */
export function knownPlatformFor(link: string, platforms: MeetingPlatform[]): MeetingPlatform | null {
  const url = readUrl(link);
  if (!url) return null;
  const host = url.hostname.toLowerCase();
  for (const platform of platforms) {
    const onThisHost = platform.hosts.some((h) =>
      h.match === 'exact' ? host === h.value : host.endsWith(h.value),
    );
    if (!onThisHost) continue;
    if (pathMatches(url, host, platform.pathRules)) return platform;
  }
  return null;
}

/** The platform a link points at, or null when it is not one a bot may be sent to today. */
export function platformFor(link: string, platforms: MeetingPlatform[]): MeetingPlatform | null {
  const found = knownPlatformFor(link, platforms);
  return found && found.enabled ? found : null;
}

/**
 * The link as it should be sent on, and what it is.
 *
 * Two things it does beyond recognising the host:
 *
 * 1. It UNWRAPS Microsoft's Safe Links. Anybody whose company uses Microsoft 365 copies links out
 *    of Outlook that look like `https://eur01.safelinks.protection.outlook.com/?url=<the real
 *    one>&data=...`. Without this, pasting a perfectly good Teams invitation from Outlook would be
 *    refused, which would look like a bug in Gyan.
 * 2. It insists on https. A meeting link is given to an outside service, and http would be handing
 *    it over in the clear.
 */
export function readMeetingLink(link: string, platforms: MeetingPlatform[]): LinkReading {
  const unwrapped = unwrapSafeLink(link);
  const url = readUrl(unwrapped);
  if (!url) return { kind: 'unknown' };
  const platform = knownPlatformFor(unwrapped, platforms);
  if (!platform) return { kind: 'unknown' };
  return { kind: platform.enabled ? 'ok' : 'off', url: url.toString(), platform };
}

/** Is this one of the words a platform may be? Used where a value comes in from outside. */
export function isPlatform(value: unknown, platforms: MeetingPlatform[]): boolean {
  return typeof value === 'string' && platforms.some((p) => p.key === value);
}

/** One platform by its key, switched on or not. */
export function platformByKey(key: unknown, platforms: MeetingPlatform[]): MeetingPlatform | null {
  if (typeof key !== 'string') return null;
  return platforms.find((p) => p.key === key) ?? null;
}

/** Just the ones a bot may be sent to today. */
export function enabledPlatforms(platforms: MeetingPlatform[]): MeetingPlatform[] {
  return platforms.filter((p) => p.enabled);
}

/**
 * "Zoom, Google Meet or Microsoft Teams", built from the table.
 *
 * Every message that lists what Gyan can join is built from this, so adding or removing a platform
 * never leaves a sentence naming three platforms when there are five.
 */
export function platformList(platforms: MeetingPlatform[]): string {
  const names = enabledPlatforms(platforms).map((p) => p.label);
  if (names.length === 0) return 'a video call';
  if (names.length === 1) return names[0];
  return `${names.slice(0, -1).join(', ')} or ${names[names.length - 1]}`;
}

function readHosts(raw: unknown): PlatformHost[] {
  const out: PlatformHost[] = [];
  for (const one of Array.isArray(raw) ? raw : []) {
    if (!one || typeof one !== 'object') continue;
    const h = one as Record<string, unknown>;
    const value = typeof h.value === 'string' ? h.value.trim().toLowerCase() : '';
    // A host, not a pattern: letters, numbers, dots and hyphens only.
    if (value === '' || value.length > 253 || !/^[.a-z0-9-]+$/.test(value)) continue;
    const match = h.match === 'suffix' ? 'suffix' : 'exact';
    // A SUFFIX MUST START WITH A DOT. Without this rule, ".webex.com" written as "webex.com"
    // would also match "notwebex.com", and a bot would be sent to somebody else's server.
    if (match === 'suffix' && !value.startsWith('.')) continue;
    out.push({ match, value });
  }
  return out;
}

function readRules(raw: unknown): PlatformRule[] {
  const out: PlatformRule[] = [];
  for (const one of Array.isArray(raw) ? raw : []) {
    if (!one || typeof one !== 'object') continue;
    const r = one as Record<string, unknown>;
    const kind = r.kind;
    if (kind !== 'prefix' && kind !== 'query' && kind !== 'code' && kind !== 'slug') continue;
    const value = typeof r.value === 'string' ? r.value.trim() : '';
    if (value.length > 200) continue;
    if ((kind === 'prefix' || kind === 'query') && value === '') continue;
    const rule: PlatformRule = { kind };
    if (value !== '') rule.value = value;
    if (typeof r.min === 'number' && Number.isFinite(r.min)) {
      // Clamped, because this number is put straight into a pattern below.
      rule.min = Math.max(1, Math.min(64, Math.round(r.min)));
    }
    if (typeof r.host === 'string' && r.host.trim() !== '') rule.host = r.host.trim().toLowerCase();
    out.push(rule);
  }
  return out;
}

function readLines(raw: unknown): string[] {
  const out: string[] = [];
  for (const one of Array.isArray(raw) ? raw : []) {
    if (typeof one !== 'string') continue;
    const line = one.trim();
    if (line !== '' && line.length <= 300) out.push(line);
  }
  return out;
}

function pathMatches(url: URL, host: string, rules: PlatformRule[]): boolean {
  const path = url.pathname;
  for (const rule of rules) {
    if (rule.host && rule.host !== host) continue;
    if (rule.kind === 'prefix' && rule.value) {
      if (path.toLowerCase().startsWith(rule.value.toLowerCase())) return true;
    } else if (rule.kind === 'query' && rule.value) {
      if (hasParam(url, rule.value)) return true;
    } else if (rule.kind === 'code') {
      if (/^\/[a-z]{3}-[a-z]{4}-[a-z]{3}\/?$/i.test(path)) return true;
    } else if (rule.kind === 'slug') {
      // The length comes from the row and is clamped in readRules, so this cannot be slow.
      if (new RegExp(`^/[a-z0-9_-]{${rule.min ?? 6},}/?$`, 'i').test(path)) return true;
    }
  }
  return false;
}

/** Does the link carry a parameter with this name? Webex meeting links are told apart by `MTID`. */
function hasParam(url: URL, name: string): boolean {
  const want = name.toLowerCase();
  for (const key of url.searchParams.keys()) {
    if (key.toLowerCase() === want) return true;
  }
  return false;
}

function readUrl(link: string): URL | null {
  if (typeof link !== 'string') return null;
  const text = link.trim();
  // A length nobody could paste by accident. A meeting link is long; a Teams one can be 1,000
  // characters. Anything past this is not a link, and the database refuses over 2,000 anyway.
  if (text === '' || text.length > 2000) return null;
  // No spaces, no newlines, no control characters: all of those mean somebody pasted a sentence.
  if (/[\s\u0000-\u001f\u007f]/.test(text)) return null;
  try {
    const url = new URL(text);
    if (url.protocol !== 'https:') return null;
    return url;
  } catch {
    return null;
  }
}

/** Takes the real link out of a Microsoft Safe Links wrapper. Leaves anything else alone. */
function unwrapSafeLink(link: string): string {
  const url = readUrl(link);
  if (!url) return link;
  if (!url.hostname.toLowerCase().endsWith('safelinks.protection.outlook.com')) return link;
  const inner = url.searchParams.get('url');
  if (!inner) return link;
  // Once only. A wrapper inside a wrapper is not something to chase.
  return inner;
}

// ---- SHARED END ----

/**
 * The platform rows, straight out of the table.
 *
 * Read with the project's secret key, so Row Level Security is not in the way -- but there is
 * nothing private here either way: the list of platforms is what Gyan offers, not anybody's data.
 *
 * EVERY COLUMN, with `*`, and that is load-bearing. readPlatformRow refuses a row that does not
 * say `enabled` and `chat_notice` out loud, so a query that asked for only some columns would
 * return no platforms at all rather than quietly losing the consent notice.
 */
export async function loadPlatforms(db: {
  from(table: string): {
    select(columns: string): PromiseLike<{ data: unknown; error: unknown }>;
  };
}): Promise<MeetingPlatform[]> {
  const { data, error } = await db.from('meeting_platforms').select('*');
  if (error) return [];
  return readPlatforms(data);
}
