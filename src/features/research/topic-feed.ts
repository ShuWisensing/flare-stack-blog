import { Feed } from "feed";
import type { EventEntry } from "./timeline";

export function topicFeed(
  origin: string,
  slug: string,
  title: string,
  items: EventEntry[],
) {
  const link = origin + "/radar?topic=" + encodeURIComponent(slug);
  const feed = new Feed({
    id: link,
    title,
    link,
    description: title,
    copyright: title,
    updated: new Date(items[0].date),
  });
  for (const item of items) {
    const target = link + "&entry=" + item.id;
    feed.addItem({
      id: target,
      title: item.title,
      link: target,
      description: item.summary,
      date: new Date(item.date),
    });
  }
  return feed.rss2();
}
