import { Link } from "@tanstack/react-router";
import { ArrowUpRight, BookOpen, Link2, Rss, Search } from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";
import { toast } from "sonner";
import { type EventEntry, series } from "@/features/research/timeline";
import { m } from "@/paraglide/messages";
import { SaveReading } from "./post/components/reading";

export function Options({
  label,
  items,
  value,
  change,
}: {
  label: string;
  items: string[];
  value: string;
  change: (x: string) => void;
}) {
  return (
    <select
      aria-label={label}
      value={value}
      onChange={(e) => change(e.target.value)}
    >
      <option value="">{label}</option>
      {[...new Set(items)].map((x) => (
        <option key={x} value={x}>
          {x}
        </option>
      ))}
    </select>
  );
}

export function RadarPage({
  slug,
  title,
  items,
  entry,
}: {
  slug: string;
  title: string;
  items: EventEntry[];
  entry?: string;
}) {
  const [month, setMonth] = useState("");
  const [topic, setTopic] = useState("");
  const [kind, setKind] = useState("");
  const [q, setQ] = useState("");
  const [freshOnly, only] = useState(false);
  const [fresh, setFresh] = useState(new Set<string>());
  const [count, more] = useState(24);
  const recorded = useRef(false);
  useEffect(() => {
    if (recorded.current || entry) return;
    recorded.current = true;
    try {
      const key = "libre:seen:" + slug;
      const raw = localStorage.getItem(key);
      const ids = items.map((x) => x.id);
      if (raw !== null) {
        const previous = new Set<string>(JSON.parse(raw));
        setFresh(new Set(ids.filter((x) => !previous.has(x))));
      }
      localStorage.setItem(key, JSON.stringify(ids));
    } catch {
      toast.error(m.research_storage_error());
    }
  }, [slug, items, entry]);
  const filtered = useMemo(
    () =>
      items.filter((x) =>
        entry
          ? x.id === entry
          : (!freshOnly || fresh.has(x.id)) &&
            x.date.startsWith(month) &&
            (!topic || x.topics.includes(topic)) &&
            (!kind || kind === x.kind) &&
            (x.title + " " + x.summary)
              .toLowerCase()
              .includes(q.trim().toLowerCase()),
      ),
    [q, topic, kind, month, entry, items, fresh, freshOnly],
  );
  async function share(id: string) {
    const url = new URL("/radar", location.origin);
    url.searchParams.set("topic", slug);
    url.searchParams.set("entry", id);
    try {
      await navigator.clipboard.writeText(url.href);
      toast.success(m.post_share_success());
    } catch {
      toast.error(m.post_share_error());
    }
  }
  return (
    <section className="study-page">
      <div className="study-kicker">Research Radar</div>
      <div className="study-row">
        <h1 title={title}>{m.research_journal()}</h1>
        <div className="study-actions">
          <Link to="/post/$slug" params={{ slug }}>
            <BookOpen size={15} />
            {m.study_full()}
          </Link>
          <a href={"/feeds/" + slug + ".xml"} target="_blank" rel="noreferrer">
            <Rss size={15} />
            {m.study_feed()}
          </a>
        </div>
      </div>
      <nav className="study-tabs">
        {series.map((x) => (
          <Link
            key={x.slug}
            to="/radar"
            search={{ topic: x.slug }}
            data-active={slug === x.slug}
          >
            {x.title}
          </Link>
        ))}
      </nav>
      {entry ? (
        <Link to="/radar" search={{ topic: slug }} className="study-link">
          ← {m.study_see_all()}
        </Link>
      ) : (
        <>
          <div className="study-filters" onChange={() => more(24)}>
            <label className="study-search">
              <Search size={16} />
              <input
                type="search"
                placeholder={m.study_filter()}
                aria-label={m.study_filter()}
                value={q}
                onChange={(e) => setQ(e.target.value)}
              />
            </label>
            <Options
              label={m.study_month()}
              items={items.map((x) => x.date.slice(0, 7))}
              value={month}
              change={setMonth}
            />
            <Options
              label={m.study_topic()}
              items={items.flatMap((x) => x.topics)}
              value={topic}
              change={setTopic}
            />
            <Options
              label={m.study_kind()}
              items={items.map((x) => x.kind)}
              value={kind}
              change={setKind}
            />
          </div>
          <div className="study-row study-muted">
            <span>
              {m.study_timeline()} · {filtered.length} / {items.length}
            </span>
            {fresh.size > 0 && (
              <button
                type="button"
                aria-pressed={freshOnly}
                onClick={() => only(!freshOnly)}
              >
                {m.study_unread()} · {fresh.size}
              </button>
            )}
          </div>
        </>
      )}
      {!filtered.length && (
        <p className="study-muted">
          {entry ? m.study_invalid() : m.search_no_results()}
        </p>
      )}
      {filtered.slice(0, count).map((x, i) => (
        <article className="study-event" key={x.id}>
          <time dateTime={x.date}>
            {x.date !== filtered[i - 1]?.date && x.date.replaceAll("-", ".")}
          </time>
          <div className="study-line">
            <div className="study-row">
              <small>
                {x.kind} {x.topics.map((topic) => "  ·  " + topic)}{" "}
                {fresh.has(x.id) && <b>{m.research_new()}</b>}
              </small>
              <div className="study-actions">
                <SaveReading
                  compact
                  item={{
                    title: x.title,
                    anchor: x.id,
                    section: x.date,
                    slug,
                    event: true,
                  }}
                />
                <button
                  type="button"
                  onClick={() => share(x.id)}
                  aria-label={m.reader_copy()}
                  title={m.reader_copy()}
                >
                  <Link2 size={16} />
                </button>
              </div>
            </div>
            <h2>
              <a href={x.href} target="_blank" rel="noreferrer">
                {x.title} <ArrowUpRight size={15} className="inline" />
              </a>
            </h2>
            <p>{x.summary}</p>
          </div>
        </article>
      ))}
      {filtered.length > count && (
        <button
          type="button"
          className="study-button"
          onClick={() => more(count + 24)}
        >
          {m.study_more()} · {filtered.length - count}
        </button>
      )}
    </section>
  );
}
