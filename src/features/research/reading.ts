import { z } from "zod";

const entry = z.object({
  slug: z.string(),
  title: z.string(),
  anchor: z.string(),
  section: z.string(),
  event: z.boolean().optional(),
});
export type ReadingItem = z.infer<typeof entry>;
export type Shelf = "saved" | "later" | "recent";
export function readingShelf(storage: Pick<Storage, "getItem" | "setItem">) {
  const key = (name: Shelf) => "libre:reading:v1:" + name;
  function items(name: Shelf) {
    const raw = storage.getItem(key(name));
    return raw === null ? [] : entry.array().parse(JSON.parse(raw));
  }
  const write = (name: Shelf, rows: ReadingItem[]) =>
    storage.setItem(key(name), JSON.stringify(rows));
  const same = (a: ReadingItem, b: ReadingItem) =>
    a.slug === b.slug && a.anchor === b.anchor;
  return {
    items,
    visit(row: ReadingItem) {
      write(
        "recent",
        [row, ...items("recent").filter((x) => x.slug !== row.slug)].slice(
          0,
          60,
        ),
      );
    },
    resume(slug: string, anchors: string[]) {
      return items("recent").find(
        (x) => x.slug === slug && anchors.includes(x.anchor),
      );
    },
    toggle(name: Exclude<Shelf, "recent">, row: ReadingItem) {
      const rows = items(name);
      const next = rows.filter((x) => !same(x, row));
      if (rows.length === next.length) next.unshift(row);
      write(name, next);
      return next;
    },
    clearHistory: () => write("recent", []),
  };
}
