import { z } from "zod";
import { bySubject } from "./subjects";
import type { EventEntry } from "./timeline";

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
export function watchShelf(storage: Pick<Storage, "getItem" | "setItem">) {
  const key = "libre:watch:v1";
  const raw = storage.getItem(key);
  const state =
    raw === null
      ? {}
      : z.record(z.string(), z.array(z.string())).parse(JSON.parse(raw));
  const list = () => Object.keys(state).filter((id) => bySubject.has(id));
  const save = () => storage.setItem(key, JSON.stringify(state));
  return {
    list,
    follow(id: string, rows: EventEntry[]) {
      if (!bySubject.has(id)) throw new Error("未知追踪对象");
      state[id] = rows
        .filter((row) => row.subjects.includes(id))
        .map((row) => row.id);
      save();
    },
    remove(id: string) {
      delete state[id];
      save();
    },
    unread(rows: EventEntry[]) {
      const ids = list();
      return rows
        .filter((row) =>
          ids.some(
            (id) => row.subjects.includes(id) && !state[id].includes(row.id),
          ),
        )
        .map((row) => row.id);
    },
    read(rows: EventEntry[]) {
      for (const id of list()) {
        state[id] = [
          ...new Set([
            ...state[id],
            ...rows
              .filter((row) => row.subjects.includes(id))
              .map((row) => row.id),
          ]),
        ];
      }
      save();
    },
  };
}
