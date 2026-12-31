/**
 * Makes the one throwaway account before the live checks run.
 *
 * It is here, rather than inside a test, so that a retry does not make a second account. The
 * suite runs with one retry (a live site can have a bad moment that is nothing to do with the
 * code), and an account created per test would leave a trail behind in production.
 */
import { createThrowaway } from './throwaway-account';

export default async function globalSetup() {
  const { email } = await createThrowaway();
  console.log('');
  console.log(`  Throwaway account for this run: ${email}`);
  console.log('  It will be deleted when the run finishes, and the deletion checked.');
  console.log('');
}
