import { Link } from "@tanstack/react-router";
import { getGlobalStartContext } from "@tanstack/react-start";
import { BookOpen, Rss, Search } from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";
import { toast } from "sonner";
import { bySubject } from "@/features/research/subjects";
import { type EventEntry, series } from "@/features/research/timeline";
import { m } from "@/paraglide/messages";
import { pageSize, RadarCards } from "./radar-cards";
import { RadarTabs } from "./radar-hub";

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
  const edition = getGlobalStartContext()?.edition;
  const [month, setMonth] = useState("");
  const [topic, setTopic] = useState("");
  const [kind, setKind] = useState("");
  const [q, setQ] = useState("");
  const [freshOnly, only] = useState(false);
  const [fresh, setFresh] = useState(new Set<string>());
  const [count, more] = useState(pageSize);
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
      <RadarTabs current="archive" />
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
          <div className="study-filters" onChange={() => more(pageSize)}>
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
      {entry && filtered[0]?.subjects.length > 0 && (
        <div className="watch-shortlist">
          {filtered[0].subjects.map((id) => (
            <Link
              key={id}
              className="watch-subject"
              to="/radar"
              search={{ subject: id }}
            >
              {bySubject.get(id)?.name}
            </Link>
          ))}
        </div>
      )}
      {edition && !entry ? (
        <div
          className="study-events"
          dangerouslySetInnerHTML={{ __html: edition.html }}
        />
      ) : (
        <div className="study-events">
          <RadarCards
            slug={slug}
            items={filtered.slice(0, count)}
            fresh={fresh}
            share={share}
          />
        </div>
      )}
      {filtered.length > count && (
        <button
          type="button"
          className="study-button"
          onClick={() => more(count + pageSize)}
        >
          {m.study_more()} · {filtered.length - count}
        </button>
      )}
    </section>
  );
}
