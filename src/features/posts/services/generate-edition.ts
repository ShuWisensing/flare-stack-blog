import type { JSONContent } from "@tiptap/react";
import { createElement } from "react";
import { renderToReadableStream } from "react-dom/server";
import { series, timeline } from "@/features/research/timeline";
import { topicFeed } from "@/features/research/topic-feed";
import { radarIndex } from "@/features/research/tracking";
import { renderReact } from "@/features/theme/themes/fuwari/components/content/render";
import { getPostBody } from "@/features/theme/themes/fuwari/pages/post/post-body";
import {
  pageSize,
  RadarCards,
} from "@/features/theme/themes/fuwari/pages/radar-cards";
import { locales } from "@/paraglide/runtime";
import { paraglideMiddleware } from "@/paraglide/server";
import { generateTableOfContents } from "../utils/toc";

export async function publicEdition(
  slug: string,
  title: string,
  content: JSONContent | null,
  origin: string,
) {
  const parts = new Map<string, string>();
  const toc = generateTableOfContents(content);
  parts.set(
    "article",
    JSON.stringify({ title, toc, revision: crypto.randomUUID() }),
  );
  const body = getPostBody(title, content, toc);
  const items = series.some((t) => t.slug === slug)
    ? timeline(slug, content)
    : null;
  for (const locale of locales) {
    const req = new Request(origin, {
      headers: { cookie: "LOCALE=" + locale },
    });
    const response = await paraglideMiddleware(req, async () => {
      if (items) {
        const cards = await renderToReadableStream(
          createElement(RadarCards, { slug, items: items.slice(0, pageSize) }),
        );
        await cards.allReady;
        parts.set("cards:" + locale, await new Response(cards).text());
      }
      const stream = await renderToReadableStream(
        body.content ? renderReact(body.content) : null,
      );
      await stream.allReady;
      return new Response(stream);
    });
    parts.set("body:" + locale, await response.text());
  }
  if (items) {
    parts.set(
      "radar",
      JSON.stringify({
        title,
        index: radarIndex(items),
        items: Object.fromEntries(items.map((x) => [x.id, x])),
      }),
    );
    parts.set(
      "feed",
      items.length ? topicFeed(origin, slug, title, items) : "",
    );
  }
  return parts;
}
