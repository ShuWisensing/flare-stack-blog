import { Feed } from "feed";
import type { EventEntry } from "./timeline";

export function topicFeed(
  origin: string,
  slug: string,
  title: string,
  items: EventEntry[],
) {
  const link = origin + "/radar?topic=" + encodeURIComponent(slug);
  return feedXml(link, title, items, () => link);
}
export function subjectFeed(
  origin: string,
  id: string,
  name: string,
  items: (EventEntry & { slug: string })[],
) {
  return feedXml(
    origin + "/radar?subject=" + id,
    name,
    items,
    (item) => origin + "/radar?topic=" + item.slug,
  );
}
function feedXml<T extends EventEntry>(
  link: string,
  title: string,
  items: T[],
  topic: (item: T) => string,
) {
  const feed = new Feed({
    id: link,
    title,
    link,
    description: title,
    copyright: title,
    updated: items.length ? new Date(items[0].date) : undefined,
  });
  for (const item of items) {
    const target = topic(item) + "&entry=" + item.id;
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
