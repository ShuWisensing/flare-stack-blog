import { Link } from "@tanstack/react-router";
import { Bookmark, Clock3, History } from "lucide-react";
import { useEffect, useState } from "react";
import { toast } from "sonner";
import type { TableOfContentsItem } from "@/features/posts/utils/toc";
import {
  type ReadingItem,
  readingShelf,
  type Shelf,
} from "@/features/research/reading";
import { m } from "@/paraglide/messages";

function access(action: (store: ReturnType<typeof readingShelf>) => void) {
  try {
    action(readingShelf(localStorage));
  } catch {
    toast.error(m.research_storage_error());
  }
}

export function useResume(
  slug: string,
  title: string,
  headers: TableOfContentsItem[],
  active: string,
  progress: number,
) {
  const [resume, set] = useState<ReadingItem>();
  useEffect(() => {
    access((store) => {
      const last = store.resume(
        slug,
        headers.map((h) => h.id),
      );
      if (last && !window.location.hash) set(last);
      else if (!last) store.visit({ slug, title, anchor: "", section: "" });
    });
  }, [slug, title, headers]);
  const started = progress > 0;
  useEffect(() => {
    if (!active || !started || window.scrollY < 100) return;
    const heading = headers.find((h) => h.id === active);
    if (!heading) return;
    const record = () => {
      set(undefined);
      access((store) =>
        store.visit({ slug, title, anchor: active, section: heading.text }),
      );
    };
    const timer = setTimeout(record, 350);
    window.addEventListener("pagehide", record);
    return () => {
      clearTimeout(timer);
      window.removeEventListener("pagehide", record);
    };
  }, [active, slug, title, headers, started]);
  return {
    resume,
    dismiss: () => {
      set(undefined);
      access((store) => store.visit({ slug, title, anchor: "", section: "" }));
    },
    jump: () => {
      document.getElementById(resume!.anchor)?.scrollIntoView();
      set(undefined);
    },
  };
}

export function SaveReading({
  item,
  compact = false,
}: {
  item: ReadingItem;
  compact?: boolean;
}) {
  const [saved, setSaved] = useState(false);
  const [later, setLater] = useState(false);
  const { slug, anchor } = item;
  useEffect(() => {
    const match = (x: ReadingItem) => x.slug === slug && x.anchor === anchor;
    access((store) => {
      setSaved(store.items("saved").some(match));
      if (!compact) setLater(store.items("later").some(match));
    });
  }, [slug, anchor, compact]);
  function toggle(name: "saved" | "later") {
    access((store) => {
      const rows = store.toggle(name, item);
      (name === "saved" ? setSaved : setLater)(rows.includes(item));
    });
  }
  const label = saved ? m.research_saved_post() : m.research_bookmark();
  return (
    <>
      <button
        type="button"
        title={label}
        aria-label={label}
        aria-pressed={saved}
        onClick={() => toggle("saved")}
      >
        <Bookmark size={15} fill={saved ? "currentColor" : "none"} />
        {!compact && label}
      </button>
      {!compact && (
        <>
          <button
            type="button"
            aria-pressed={later}
            onClick={() => toggle("later")}
          >
            <Clock3 size={15} />
            {m.research_later()}
          </button>
          <Link to="/reading">
            <History size={15} />
            {m.research_reading()}
          </Link>
        </>
      )}
    </>
  );
}

export function ReadingPage() {
  const [name, select] = useState<Shelf>("recent");
  const [rows, set] = useState<ReadingItem[]>([]);
  useEffect(() => access((store) => set(store.items(name))), [name]);
  return (
    <section className="study-page">
      <h1>{m.research_reading()}</h1>
      <p className="study-muted">{m.research_local()}</p>
      <div className="study-tabs">
        {(["recent", "saved", "later"] as const).map((k) => (
          <button
            key={k}
            type="button"
            aria-pressed={k === name}
            onClick={() => select(k)}
          >
            {
              {
                recent: m.research_recent(),
                saved: m.research_saved(),
                later: m.research_later(),
              }[k]
            }
          </button>
        ))}
      </div>
      {!rows.length && <p>{m.research_empty()}</p>}
      {rows.map((x) => (
        <div className="study-line study-row" key={x.slug + ":" + x.anchor}>
          {x.event ? (
            <Link to="/radar" search={{ topic: x.slug, entry: x.anchor }}>
              {x.title} · {x.section}
            </Link>
          ) : (
            <Link to="/post/$slug" params={{ slug: x.slug }} hash={x.anchor}>
              {x.title}
              {x.section && <small> · {x.section}</small>}
            </Link>
          )}
          {name !== "recent" && (
            <button
              type="button"
              onClick={() => access((store) => set(store.toggle(name, x)))}
            >
              {m.research_remove()}
            </button>
          )}
        </div>
      ))}
      {name === "recent" && rows.length > 0 && (
        <button
          type="button"
          className="study-muted"
          onClick={() =>
            access((store) => {
              store.clearHistory();
              set([]);
            })
          }
        >
          {m.research_clear()}
        </button>
      )}
    </section>
  );
}
