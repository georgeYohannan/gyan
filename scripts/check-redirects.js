// Asks the Supabase project which addresses it will actually send somebody back to.
// Run it with: npm run check:redirects
//
// WHY THIS EXISTS. Signing in with Google depends on one setting nothing in Gyan can see:
// Authentication -> URL Configuration -> Redirect URLs in the Supabase dashboard. Get it wrong
// and NOTHING fails at the time. Supabase hands your address to Google without checking it,
// lets somebody sign in, and only checks the list on the way back -- at which point it quietly
// ignores the address and sends them to the project's Site URL instead. The founder met it
// twice on 2026-12-15: first as "could not connect to the server" on both phones, then, once
// the Site URL was fixed, as landing on the deployed web app's log in screen on every device.
// Both times the real answer was two minutes in a dashboard, and both times it took a lot
// longer than that to find out.
//
// HOW IT WORKS, without anybody having to sign in to anything. `/auth/v1/verify` honours a
// `redirect_to` exactly the way the Google callback does: it sends you there if the address is
// on the list, and to the Site URL if it is not. A token that is certainly invalid is enough --
// the check happens before the token is looked at, and the only thing read here is the Location
// header.
const fs = require('fs');
const path = require('path');

function readEnvFile(file) {
  if (!fs.existsSync(file)) return {};
  const values = {};
  for (const line of fs.readFileSync(file, 'utf8').split('\n')) {
    const match = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*?)\s*$/);
    if (match) values[match[1]] = match[2].replace(/^["']|["']$/g, '');
  }
  return values;
}

/**
 * Every address Gyan can ask to be sent back to, and where each one comes from.
 *
 * The port is read from the environment so somebody running on a different one is told the
 * truth about THEIR address rather than about 8081.
 */
function addressesToCheck(port) {
  return [
    { address: `http://localhost:${port}/`, what: 'the web app on your own computer' },
    { address: 'gyan://', what: 'the iPhone and Android app, built properly' },
    { address: 'exp://192.168.1.50:8081/--/', what: 'the app in Expo Go (any address on your network)' },
    { address: 'https://gyan.expo.app/', what: 'the deployed web app' },
  ];
}

async function whereDoesItGo(url, key, siteUrl, address) {
  const asked = encodeURIComponent(address);
  const response = await fetch(
    `${url.replace(/\/$/, '')}/auth/v1/verify?token=definitely-not-a-real-token&type=signup&redirect_to=${asked}`,
    { headers: { apikey: key }, redirect: 'manual' },
  );
  const location = (response.headers.get('location') ?? '').split('#')[0];
  if (location === '') return { ok: false, landedOn: '(no answer)' };
  // Supabase falls back to the Site URL, with or without its trailing slash.
  const fellBack = location.replace(/\/$/, '') === siteUrl.replace(/\/$/, '') && address.replace(/\/$/, '') !== siteUrl.replace(/\/$/, '');
  return { ok: !fellBack, landedOn: location };
}

async function main() {
  const env = { ...readEnvFile(path.join(__dirname, '..', '.env.local')), ...process.env };
  const url = env.EXPO_PUBLIC_SUPABASE_URL;
  const key = env.EXPO_PUBLIC_SUPABASE_KEY;
  const port = env.GYAN_E2E_PORT || '8081';

  if (!url || !key) {
    console.error('Add EXPO_PUBLIC_SUPABASE_URL and EXPO_PUBLIC_SUPABASE_KEY to .env.local first.');
    process.exit(1);
  }

  // Asking for nowhere in particular shows what the fallback is, which IS the Site URL.
  const siteUrl = (
    await fetch(`${url.replace(/\/$/, '')}/auth/v1/verify?token=definitely-not-a-real-token&type=signup`, {
      headers: { apikey: key },
      redirect: 'manual',
    })
  ).headers.get('location')?.split('#')[0] ?? '';

  console.log('');
  console.log(`Site URL:  ${siteUrl || '(could not be read)'}`);
  if (/localhost|127\.0\.0\.1/.test(siteUrl)) {
    console.log('           ^ a localhost address. On a phone that means the phone itself, where');
    console.log('             nothing is listening. It should be the deployed web app.');
  }
  console.log('');
  console.log('Where Supabase will send somebody back to:');
  console.log('');

  let allGood = true;
  for (const { address, what } of addressesToCheck(port)) {
    const { ok, landedOn } = await whereDoesItGo(url, key, siteUrl, address);
    if (!ok) allGood = false;
    console.log(`  ${ok ? 'ALLOWED ' : 'REFUSED '} ${address}`);
    console.log(`           ${what}`);
    if (!ok) console.log(`           sent to ${landedOn} instead`);
    console.log('');
  }

  if (allGood) {
    console.log('All of them are on the list. Signing in with Google can get back to Gyan.');
  } else {
    console.log('Add the REFUSED ones in the Supabase dashboard, under');
    console.log('Authentication -> URL Configuration -> Redirect URLs.');
    console.log('See docs/testing/prompt-19.md. Expo Go needs the pattern exp://** rather than');
    console.log('one address, because that address changes with your network.');
  }
  console.log('');
}

main();
