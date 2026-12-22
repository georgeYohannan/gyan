// THE UNSUBSCRIBE LINK, which has to work with nobody signed in.
//
// An email lands in an inbox and is read on a phone, in a different browser, months later. A
// link that says "sign in first to stop these emails" is not an unsubscribe link; it is an
// obstacle course, and the people most likely to want out are the people least likely to still
// have a password to hand.
//
// So the link carries a signed token: the person's id, plus an HMAC over it with a server
// secret. Anybody can read it; nobody without the secret can make one.
//
// IT NEVER EXPIRES, AND THAT IS DELIBERATE. Every other signed thing in Gyan expires in ten
// minutes, because every other one grants something. This one GRANTS NOTHING -- the function
// behind it can only ever turn reminders OFF, never on, and takes no other argument. A token
// that leaked could cost somebody their reminders and could never be used to start emailing
// anybody or to read anything at all. Weighed against an unsubscribe link that stops working
// in an email somebody kept, which is the thing that makes people press the spam button, that
// is the right trade and it is written down here so nobody "fixes" it later.

import { base64Url, mac, sameString } from '../_shared/signing.ts';

export async function signUnsubscribe(userId: string, secret: string): Promise<string> {
  // A fixed prefix, so a token made for this purpose can never be read as a token for another.
  const body = base64Url(new TextEncoder().encode(`unsub:${userId}`));
  return `${body}.${base64Url(await mac(body, secret))}`;
}

/** The person's id, or null for any reason at all. */
export async function readUnsubscribe(token: string, secret: string): Promise<string | null> {
  if (typeof token !== 'string' || token.length > 2000) return null;
  const dot = token.lastIndexOf('.');
  if (dot < 1) return null;
  const body = token.slice(0, dot);
  if (!sameString(token.slice(dot + 1), base64Url(await mac(body, secret)))) return null;

  let decoded: string;
  try {
    decoded = new TextDecoder().decode(
      Uint8Array.from(atob(body.replace(/-/g, '+').replace(/_/g, '/') + '==='.slice((body.length + 3) % 4)), (c) =>
        c.charCodeAt(0),
      ),
    );
  } catch {
    return null;
  }
  if (!decoded.startsWith('unsub:')) return null;
  const id = decoded.slice('unsub:'.length);
  return /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(id) ? id : null;
}

export async function unsubscribeUrlFor(appUrl: string, userId: string, secret: string): Promise<string> {
  const token = await signUnsubscribe(userId, secret);
  return `${appUrl.replace(/\/+$/, '')}/unsubscribe/${token}`;
}
