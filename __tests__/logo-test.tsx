import { render, screen } from '@testing-library/react-native';

import { Logo } from '@/components/ui/logo';

/**
 * The logo is a picture, and a picture is the one thing in the app that a reader with their
 * eyes shut cannot see. So the tests here are mostly about the label: exactly one "Gyan" per
 * logo, whether or not the name is drawn beside the mark.
 *
 * The app icons themselves are checked in icon-assets-test.ts, not here.
 */
describe('Logo', () => {
  test('the mark alone is announced as Gyan', async () => {
    await render(<Logo />);
    expect(screen.getByLabelText('Gyan')).toBeTruthy();
  });

  test('with the name beside it, a reader still hears Gyan only once', async () => {
    await render(<Logo withName />);
    // The wrapper carries the label; the image must not repeat it, or a screen reader says
    // "Gyan gyan".
    expect(screen.getAllByLabelText('Gyan')).toHaveLength(1);
  });

  test('the name is real text, so it can be found and translated', async () => {
    await render(<Logo withName />);
    expect(screen.getByText('gyan')).toBeTruthy();
  });

  test('the name is left out unless asked for', async () => {
    await render(<Logo />);
    expect(screen.queryByText('gyan')).toBeNull();
  });

  test('the mark is drawn square at the size asked for', async () => {
    const { toJSON } = await render(<Logo size={100} />);
    const tree = JSON.stringify(toJSON());
    expect(tree).toContain('"width":100');
    expect(tree).toContain('"height":100');
  });

  test('on screen it uses the glyph, not the app-icon tile', async () => {
    // The tile's dark square and lit border are right on a home screen and wrong at 28px in
    // the sidebar, where they would leave almost no room for the glyph itself.
    const { toJSON } = await render(<Logo />);
    const tree = JSON.stringify(toJSON());
    expect(tree).toContain('gyan-glyph');
    expect(tree).not.toContain('gyan-mark');
  });
});
