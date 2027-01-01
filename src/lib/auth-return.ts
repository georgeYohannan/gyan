/**
 * What Google left in the address when it sent somebody back WITHOUT signing them in.
 *
 * WHY THIS FILE EXISTS. On the web there is no second window: the page itself goes to Google
 * and the page itself comes back, to `/`, carrying the outcome in the address. When it worked,
 * Supabase reads the tokens out and the person is in. When it did NOT work, the address holds
 * `#error=...&error_description=...` instead — and until this file, nothing in Gyan ever looked.
 *
 * The result was a sign in that said nothing at all. `(auth)/index.tsx` redirects `/` to
 * `/log-in`, a client-side navigation replaces the address, and the reason goes with it. What
 * the founder saw on 1 January was the whole of it: *"it takes a second, flashes it and goes
 * back to the sign-in screen. No logins happening."* The app had been told exactly why and had
 * thrown it away before anybody could read it.
 *
 * So the address is read BEFORE that redirect runs, and what it said is held here until a
 * screen asks for it. Held in a module, not in a route parameter, because the thing that loses
 * it is the navigation — and a module outlives a navigation. The page load that brings somebody
 * back from Google is a fresh one, so there is no stale value to carry between attempts.
 *
 * Web only in effect, and it needs no platform check to be: a phone has no address bar, so
 * `globalThis.location` is not there and nothing is read. On a phone the browser is opened over
 * the app and hands its address straight back, which `readReturn` in google-sign-in.ts reads.
 *
 * Asking whether the address EXISTS, rather than asking which platform this is, is also what
 * makes this testable at all -- a `Platform.OS === 'web'` guard answers "ios" under Jest, and a
 * test of a web-only path that can never run is not a test.
 */
let held: string | undefined;
let looked = false;

type Address = {
  hash?: string;
  search?: string;
  pathname?: string;
};

/** Both halves of the address. Supabase uses the hash; some errors arrive in the query. */
function errorIn(raw: string | undefined): string | undefined {
  if (raw === undefined || raw === '') return undefined;
  const params = new URLSearchParams(raw.replace(/^[#?]/, ''));
  const code = params.get('error') ?? params.get('error_code');
  if (code === null || code === '') return undefined;
  // The description carries the useful half -- the database's own word for what it refused --
  // so both are kept and the caller matches on the pair.
  const said = params.get('error_description') ?? '';
  return `${code} ${said}`.trim();
}

/**
 * Look at the address, once per page load, and remember anything Google said went wrong.
 *
 * Called during render rather than in an effect, because the redirect it is racing also
 * happens during render. An effect would run after the address had already been replaced.
 */
export function noteAuthReturn(): void {
  if (looked) return;
  looked = true;
  try {
    const where = (globalThis as { location?: Address }).location;
    if (where === undefined || where === null || typeof where.hash !== 'string') return;
    held = errorIn(where.hash) ?? errorIn(where.search);
    if (held === undefined) return;
    // PUT THE RAW WORDS SOMEWHERE A HUMAN CAN STILL FIND THEM.
    //
    // What the person is shown is a plain sentence, and it has to be: Supabase's own text names
    // internals and is written for somebody who already knows the system. But the plain sentence
    // is also, by design, the same sentence for several different causes -- and twice now the
    // raw text has been the only thing that would have said which one, and twice it had already
    // been thrown away by the time anybody went looking.
    //
    // The console is the right place for it. It is the person's own failed sign-in, in their own
    // browser, visible only to somebody who opens the developer tools on purpose, and it is
    // gone on the next page load. Nothing is sent anywhere.
    console.warn('[gyan] Google sent you back with:', held);
    // Take it out of the address so a refresh does not say it a second time, and so nobody
    // copies a link with somebody else's failed sign in attached to it.
    const history = (globalThis as { history?: { replaceState?: (a: null, b: string, c: string) => void } })
      .history;
    history?.replaceState?.(null, '', where.pathname ?? '/');
  } catch {
    // A browser that will not let us read or rewrite the address is not a reason to take the
    // sign in screen down. The person simply gets no extra explanation.
    held = undefined;
  }
}

/**
 * The held message. IT IS READ, NOT TAKEN, and that distinction cost an afternoon.
 *
 * Taking it -- handing it over once and clearing it -- looked tidier and was wrong. The screen
 * that shows it mounts, and on the way back from Google it mounts TWICE: once at `/`, and again
 * at `/log-in` after the redirect. Whichever mount asked first got the message and the other got
 * nothing, so the sentence appeared or did not appear depending on which one survived. The test
 * for it failed and then passed on a retry, which is the shape of every race.
 *
 * So it stays until somebody does something with the screen, and `clearAuthReturn` below is
 * what that something calls. It dies with the page load in any case.
 */
export function authReturn(): string | undefined {
  noteAuthReturn();
  return held;
}

/**
 * Forget it, because a new attempt has started.
 *
 * Called when somebody presses a sign-in button of any kind. Without it, a failure from earlier
 * in this page load could reappear on the sign-in screen after a later sign out -- stale, and
 * about something the person has already moved past.
 */
export function clearAuthReturn(): void {
  held = undefined;
}

/** For tests only: forget both what was read and that we read it. */
export function forgetAuthReturn(): void {
  held = undefined;
  looked = false;
}
