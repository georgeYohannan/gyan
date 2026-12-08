/**
 * The HTML document every web page is served inside.
 *
 * WHY THIS FILE EXISTS: TO GIVE THE BROWSER TAB A NAME. Until it was added, Gyan's web app had no
 * `<title>` at all, so every tab said `gyan.expo.app` -- the address, which is what a browser shows
 * when a page declines to name itself. Nobody notices while developing, because the tab is one of
 * forty; you notice it the moment somebody else opens the app, or bookmarks it, or is a reviewer at
 * Google following a link from a verification form.
 *
 * EVERYTHING ELSE HERE REPRODUCES WHAT EXPO ROUTER ALREADY RENDERED BY DEFAULT, deliberately and
 * exactly: the three meta tags, `lang="en"`, and the ScrollViewStyleReset that writes
 * `<style id="expo-reset">`. Creating this file REPLACES the default document rather than adding to
 * it, so anything left out here disappears from every page. The reset is the dangerous one: it sets
 * `body{overflow:hidden}` and `#root{display:flex}`, which is what stops the whole app scrolling as
 * one long page behind its own scroll views. The served HTML was read before this file was written
 * and again after, to be sure the only difference is the title.
 *
 * THE FOUR VALUES FROM `useServerDocumentContext` MUST ALL BE RENDERED. `headNodes` carries the
 * stylesheet, the favicon and the font preloads; `bodyNodes` carries the JavaScript bundles, and
 * dropping it serves a page that renders once and never becomes interactive. Expo's own
 * documentation for SDK 58 says to use all of them, and the hydration failure it causes is silent.
 *
 * THIS FILE RUNS IN NODE, ON THE SERVER, ONLY. No browser APIs, no `window`, and no global CSS
 * import -- styles belong in the root layout, which is where Expo Router starts walking the
 * dependency graph.
 */
import { ScrollViewStyleReset, useServerDocumentContext } from 'expo-router/html';
import type { PropsWithChildren } from 'react';

/**
 * What the tab says. Short, because a tab is about twenty characters wide before it truncates, and
 * the name has to survive the truncation -- "Gyan" is the part that matters and it comes first.
 */
export const PAGE_TITLE = 'Gyan — AI note-taker';

export default function Root({ children }: PropsWithChildren) {
  const { headNodes, bodyNodes, htmlAttributes, bodyAttributes } = useServerDocumentContext();

  return (
    <html lang="en" {...htmlAttributes}>
      <head>
        <meta charSet="utf-8" />
        <meta httpEquiv="X-UA-Compatible" content="IE=edge" />
        <meta name="viewport" content="width=device-width, initial-scale=1, shrink-to-fit=no" />

        {/* Keeps the app inside its own scroll views instead of scrolling the page. */}
        <ScrollViewStyleReset />

        {headNodes}

        {/*
          LAST ON PURPOSE. A browser uses the FIRST <title> in the document, so anything a route
          supplies through `generateMetadata` arrives inside `headNodes` above and wins. This is the
          fallback for the pages that say nothing, which today is all of them.
        */}
        <title>{PAGE_TITLE}</title>
      </head>
      <body {...bodyAttributes}>
        {children}
        {bodyNodes}
      </body>
    </html>
  );
}
