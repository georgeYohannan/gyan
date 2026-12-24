// Asks the deployed web app whether it has every screen this code has.
// Run it with: npm run check:deployed
//
// WHY THIS EXISTS. Nothing connects GitHub to gyan.expo.app. Merging a pull request changes the
// live site not at all -- it is rebuilt and shipped by hand, with `npx expo export -p web` and
// `eas deploy --prod`. So the code and the website drift apart silently, and the drift is
// invisible from a developer's machine, where everything always works.
//
// It has cost real time four times. On 11 December the mind map was live locally and absent from
// the site, which was the 7 December build. On 15 December Google sign-in did not work there
// because the build predated it. On 17 December a calendar fix did not reach it. And on
// 23 December the founder followed "Turn these off" out of a reminder email and landed on
// Unmatched Route, because the three screens prompt 22 added had never been deployed -- the
// server function behind that page was live, the page was not.
//
// Each time the answer took longer to find than to fix, and each time it looked like a bug in
// whatever had just been built. This is a one-second question instead.
//
// WHAT IT PROVES, AND WHAT IT DOES NOT. It proves a screen EXISTS at its address: the site
// answers rather than 404s. It says nothing about whether the screen is the current version of
// itself -- a stale build still serves every route it had. For that, compare what the site
// serves against what you just built, by hash, the way docs/decisions.md asks. This catches the
// coarser and more common fault: a screen that is not there at all.
const fs = require('fs');
const path = require('path');

const APP_DIR = path.join(__dirname, '..', 'src', 'app');
const DEFAULT_SITE = 'https://gyan.expo.app';

/**
 * Turn Expo Router's files into the addresses a browser actually asks for.
 *
 * Three of its conventions matter here and each one is a chance to be wrong:
 *   - A folder in (round brackets) is a GROUP. It organises files and never appears in the
 *     address, which is why `(public)/unsubscribe/[token].tsx` is reached at `/unsubscribe/...`
 *     and not at `/public/unsubscribe/...`.
 *   - `index.tsx` IS its folder, so `(app)/(home)/index.tsx` is `/`.
 *   - `[token].tsx` takes anything. A real token is not needed and must not be used -- the
 *     unsubscribe page acts on arrival, so asking for it with a real token would turn somebody's
 *     reminders off. `x` is deliberate.
 *
 * Files beginning with `_` or `+` are not routes: `_layout.tsx` is a frame, `+html.tsx` is the
 * document, `+not-found.tsx` is the thing being tested for.
 */
function routesFrom(dir, prefix = '') {
  const found = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const name = entry.name;
    if (entry.isDirectory()) {
      const segment = name.startsWith('(') && name.endsWith(')') ? '' : `/${name}`;
      found.push(...routesFrom(path.join(dir, name), prefix + segment));
      continue;
    }
    if (!name.endsWith('.tsx') || name.startsWith('_') || name.startsWith('+')) continue;
    const base = name.replace(/\.tsx$/, '');
    if (base === 'index') {
      found.push({ route: prefix === '' ? '/' : prefix, from: name });
      continue;
    }
    // A dynamic segment is asked for with a stand-in, never with anything real.
    const segment = base.startsWith('[') ? 'x' : base;
    found.push({ route: `${prefix}/${segment}`, from: name, dynamic: base.startsWith('[') });
  }
  return found;
}

async function isThere(site, route) {
  try {
    const response = await fetch(`${site.replace(/\/+$/, '')}${route}`, { redirect: 'manual' });
    // A redirect is a route that exists and is sending you on, which is not what is being
    // looked for here but is certainly not missing.
    return { ok: response.status < 400, status: response.status };
  } catch (error) {
    return { ok: false, status: `could not be reached (${error.message})` };
  }
}

async function main() {
  const site = process.argv[2] || process.env.GYAN_SITE_URL || DEFAULT_SITE;
  const routes = routesFrom(APP_DIR).sort((a, b) => a.route.localeCompare(b.route));

  console.log('');
  console.log(`Asking ${site} for all ${routes.length} screens this code has.`);
  console.log('');

  const missing = [];
  for (const { route, dynamic } of routes) {
    const { ok, status } = await isThere(site, route);
    if (!ok) missing.push({ route, status });
    console.log(`  ${ok ? 'PRESENT' : 'MISSING'}  ${route}${dynamic ? '   (any value works here)' : ''}`);
  }

  console.log('');
  if (missing.length === 0) {
    console.log('Every screen is there. The site is not missing anything this code has.');
    console.log('');
    console.log('That is not the same as being up to date: a stale build still serves every');
    console.log('route it had. To check it is the CURRENT build, compare what the site serves');
    console.log('against what you just built, by hash.');
  } else {
    console.log(`${missing.length} screen${missing.length === 1 ? ' is' : 's are'} missing from the deployed site:`);
    for (const { route, status } of missing) console.log(`  ${route}  (answered ${status})`);
    console.log('');
    console.log('The code is almost certainly fine and the website is behind. Rebuild and ship:');
    console.log('');
    console.log('  EXPO_PUBLIC_GYAN_TEST_TOOLS=0 npx expo export -p web');
    console.log('  npx eas-cli@latest deploy --prod');
    console.log('');
    console.log('Then check the two things that have gone wrong before, in the BUILT files:');
    console.log('  - the builders-only switch is compiled out  (testToolsOn=function(){return!1})');
    console.log('  - the Supabase address is still in the build (forcing the flag off has');
    console.log('    stripped it before, and the site then loads and cannot reach the database)');
    console.log('');
    console.log('See docs/launch-checklist.md.');
  }
  console.log('');
  process.exit(missing.length === 0 ? 0 : 1);
}

// Only run when somebody ran this file. Required from a test, it hands over its two pieces and
// does nothing else -- a script that talked to the network on `require` could not be tested.
if (require.main === module) main();

module.exports = { routesFrom, isThere, APP_DIR, DEFAULT_SITE };
