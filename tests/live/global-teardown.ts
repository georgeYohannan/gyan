/**
 * Deletes the throwaway account, and says plainly whether it is really gone.
 *
 * This runs even when tests fail, which is the whole reason it is a teardown rather than a last
 * test: a failing run is exactly when an account would otherwise be left behind in production.
 */
import { removeAndProve } from './throwaway-account';

export default async function globalTeardown() {
  const { gone, said } = await removeAndProve();
  console.log('');
  console.log(`  ${gone ? 'DELETED' : 'STILL THERE'}: ${said}`);
  console.log('');
  if (!gone) {
    // Loud, and a non-zero exit, because an account left in production is not a footnote.
    throw new Error('The throwaway account was not removed. Delete it by hand before you forget.');
  }
}
