/**
 * @jest-environment node
 */
/**
 * Every web page says what it is in the browser tab.
 *
 * Gyan's web app shipped with no `<title>` at all, so a tab read `gyan.expo.app`. The fix is
 * `src/app/+html.tsx`, which is the document Expo Router serves every page inside.
 *
 * THE RISK THIS FILE GUARDS IS NOT THE TITLE. Creating a root HTML file REPLACES Expo's default
 * one, so a value left out of it vanishes from every page in the app, and two of them are not
 * visible when you look at the screen: `headNodes` carries the stylesheet and the fonts, and
 * `bodyNodes` carries the JavaScript. Drop `bodyNodes` and the app renders once and never responds
 * to a tap -- a failure no screenshot shows and no other test here would catch, because every other
 * test mounts a component rather than a page.
 *
 * It renders the real file to HTML with React's server renderer, rather than reading its source,
 * so what is asserted is the markup a browser is actually served.
 */
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';

/**
 * Stands in for the four values Expo Router injects on the server. Each is a marker that can be
 * found in the output, which is how "it was rendered at all" is checked.
 */
jest.mock('expo-router/html', () => ({
  ScrollViewStyleReset: () => <style id="expo-reset">{'body{overflow:hidden}'}</style>,
  useServerDocumentContext: () => ({
    headNodes: <link rel="icon" href="/favicon.ico" />,
    bodyNodes: <script src="/entry.js" />,
    htmlAttributes: { 'data-html-attr': 'yes' },
    bodyAttributes: { 'data-body-attr': 'yes' },
  }),
}));

import Root, { PAGE_TITLE } from '@/app/+html';

const html = (): string =>
  renderToStaticMarkup(
    <Root>
      <div id="root" />
    </Root>,
  );

describe('the document every web page is served inside', () => {
  test('the tab has a name, and the name starts with Gyan', () => {
    expect(html()).toContain(`<title>${PAGE_TITLE}</title>`);
    expect(PAGE_TITLE.startsWith('Gyan')).toBe(true);
  });

  test('the title comes after headNodes, so a route can override it', () => {
    // A browser uses the FIRST <title> in the document. A per-route title arrives inside
    // headNodes, so the fallback has to sit after it or it would win over every page.
    const out = html();
    expect(out.indexOf('favicon.ico')).toBeLessThan(out.indexOf('<title>'));
  });

  test('nothing Expo Router injects is dropped', () => {
    const out = html();
    // The invisible two. Without bodyNodes the page never becomes interactive.
    expect(out).toContain('/favicon.ico');
    expect(out).toContain('/entry.js');
    expect(out).toContain('data-html-attr="yes"');
    expect(out).toContain('data-body-attr="yes"');
  });

  test('the page still keeps the app inside its own scroll views', () => {
    // ScrollViewStyleReset is what stops the whole app scrolling as one long page.
    expect(html()).toContain('id="expo-reset"');
  });

  test('the three meta tags and the language survive', () => {
    const out = html();
    expect(out).toContain('<html lang="en"');
    expect(out).toContain('charSet="utf-8"');
    expect(out).toContain('name="viewport"');
    expect(out).toContain('http-equiv="X-UA-Compatible"');
  });

  test('the children are rendered, and before the scripts', () => {
    const out = html();
    expect(out).toContain('<div id="root"></div>');
    expect(out.indexOf('id="root"')).toBeLessThan(out.indexOf('/entry.js'));
  });
});
