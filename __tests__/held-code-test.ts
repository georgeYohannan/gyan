/**
 * The access code, kept on the device long enough to survive a round trip to Google.
 *
 * SMALL, AND LOAD-BEARING. This is the only thing connecting "I typed a code on the sign up
 * form" to "I was let in after Google handed me back". If it quietly stops working, nothing
 * breaks and nothing goes red -- the person simply arrives at a screen asking for a code they
 * already typed, which looks like the app forgetting rather than like a fault.
 */
import AsyncStorage from '@react-native-async-storage/async-storage';

import { forgetAccessCode, rememberAccessCode, takeAccessCode } from '@/lib/held-code';

const KEY = 'gyan.accesscode.v1';

beforeEach(() => AsyncStorage.clear());

describe('the held access code', () => {
  test('what goes in comes back out', async () => {
    await rememberAccessCode('GYAN-EXAMPLE123');
    expect(await takeAccessCode()).toBe('GYAN-EXAMPLE123');
  });

  test('it is tidied on the way in, so the box and the email agree', async () => {
    await rememberAccessCode('  gyan-example123  ');
    expect(await takeAccessCode()).toBe('GYAN-EXAMPLE123');
  });

  test('nothing at all is not worth remembering', async () => {
    await rememberAccessCode('   ');
    expect(await takeAccessCode()).toBeUndefined();
    expect(await AsyncStorage.getItem(KEY)).toBeNull();
  });

  test('TAKING IT USES IT UP, and that is the point', async () => {
    // The gate screen spends whatever it finds here the moment it loads. If a dead code stayed
    // put, every reload would try it again -- and the rate limit is ten tries an hour, so ten
    // reloads and the app would have locked the person out on their own behalf, with a message
    // about trying too often that they had not earned. One automatic attempt, ever.
    await rememberAccessCode('GYAN-EXAMPLE123');
    expect(await takeAccessCode()).toBe('GYAN-EXAMPLE123');
    expect(await takeAccessCode()).toBeUndefined();
  });

  test('forgetting without reading really forgets: the sign-out case', async () => {
    await rememberAccessCode('GYAN-EXAMPLE123');
    await forgetAccessCode();
    expect(await takeAccessCode()).toBeUndefined();
  });

  test('asking when nothing was ever put away says so', async () => {
    expect(await takeAccessCode()).toBeUndefined();
  });

  test('a device that will not remember takes nothing down', async () => {
    // A private window, or storage that has been blocked. The sign-in must still finish: the
    // person lands on the screen that asks for the code, which is where they would have landed
    // with no code at all.
    const broke = new Error('storage is blocked');
    const setItem = jest.spyOn(AsyncStorage, 'setItem').mockRejectedValue(broke);
    const getItem = jest.spyOn(AsyncStorage, 'getItem').mockRejectedValue(broke);
    const removeItem = jest.spyOn(AsyncStorage, 'removeItem').mockRejectedValue(broke);

    await expect(rememberAccessCode('GYAN-EXAMPLE123')).resolves.toBeUndefined();
    await expect(takeAccessCode()).resolves.toBeUndefined();
    await expect(forgetAccessCode()).resolves.toBeUndefined();

    setItem.mockRestore();
    getItem.mockRestore();
    removeItem.mockRestore();
  });
});
