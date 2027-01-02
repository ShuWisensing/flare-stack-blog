import { useQuery } from "@tanstack/react-query";
import { Link, useNavigate } from "@tanstack/react-router";
import { ArrowUpRight, Search } from "lucide-react";
import { useEffect, useState } from "react";
import { toast } from "sonner";
import type { publishedRadar } from "@/features/research/catalog";
import { getRadarFn } from "@/features/research/catalog.api";
import { watchShelf } from "@/features/research/reading";
import {
  bySubject,
  type Group,
  localEngines,
  localLLM,
  subjects,
} from "@/features/research/subjects";
import { series } from "@/features/research/timeline";
import type { RadarItem } from "@/features/research/tracking";
import { m } from "@/paraglide/messages";

const groups = {
  institutions: m.watch_institutions,
  labs: m.watch_labs,
  projects: m.watch_projects,
};
const stages = {
  model: m.watch_model,
  paper: m.watch_paper,
  release: m.watch_release,
  integration: m.watch_integration,
  evaluation: m.watch_evaluation,
  data: m.watch_data,
  engineering: m.watch_engineering,
};
const featured = [
  "openai",
  "anthropic",
  "deepseek",
  "deepmind",
  "qwen",
  "moonshot",
  "daqing-zhang",
  localLLM.id,
  "strata",
  "llama-cpp",
  "vllm",
  "sglang",
];
type RadarData = Awaited<ReturnType<typeof publishedRadar>>;

export function subjectName(id: string) {
  return id === localLLM.id ? m.watch_local() : bySubject.get(id)?.name;
}

export function RadarTabs({ current }: { current?: string }) {
  return (
    <nav className="study-tabs watch-tabs" aria-label={m.research_journal()}>
      <Link to="/radar" search={{}} data-active={!current}>
        {m.watch_picks()}
      </Link>
      {(["institutions", "labs", "projects"] as const).map((view) => (
        <Link
          key={view}
          to="/radar"
          data-active={current === view}
          search={{ view }}
        >
          {groups[view]()}
        </Link>
      ))}
      <Link
        to="/radar"
        search={{ topic: series[0].slug }}
        data-active={current === "archive"}
      >
        {m.watch_archive()}
      </Link>
      <Link
        to="/radar"
        search={{ view: "weekly" }}
        data-active={current === "weekly"}
      >
        {m.watch_weekly()}
      </Link>
      <Link
        to="/radar"
        search={{ view: "following" }}
        data-active={current === "following"}
      >
        {m.watch_following()}
      </Link>
    </nav>
  );
}

function Directory({
  view,
  counts,
}: {
  view?: Group | "topics";
  counts: RadarData["counts"];
}) {
  const [query, setQuery] = useState("");
  const matches =
    view === "topics"
      ? localEngines.map((id) => bySubject.get(id)!)
      : view
        ? subjects.filter(
            (s) =>
              s.group === view &&
              [
                ...s.aliases,
                s.focus,
                s.id,
                localEngines.includes(s.id) ? localLLM.name : "",
                s.id === "strata" ? "strara" : "",
              ]
                .join(" ")
                .toLowerCase()
                .includes(query.trim().toLowerCase()),
          )
        : featured.map((id) => bySubject.get(id)!);
  return (
    <>
      {view === "topics" ? null : view ? (
        <div className="study-filters">
          <label className="study-search">
            <Search size={16} />
            <input
              type="search"
              placeholder={m.watch_filter()}
              aria-label={m.watch_filter()}
              value={query}
              onChange={(e) => setQuery(e.target.value)}
            />
          </label>
        </div>
      ) : (
        <h2 className="watch-heading">{m.watch_featured()}</h2>
      )}
      <div
        className={view && view !== "topics" ? "watch-grid" : "watch-shortlist"}
      >
        {matches.map((s) => (
          <Link
            key={s.id}
            to="/radar"
            search={{ subject: s.id }}
            className="watch-subject"
          >
            <strong>{subjectName(s.id)}</strong>
            {view && view !== "topics" && <span>{s.focus}</span>}
            <small>{counts[s.id] ?? 0}</small>
          </Link>
        ))}
      </div>
      {!matches.length && (
        <p className="study-muted">{m.search_no_results()}</p>
      )}
    </>
  );
}

export function WatchList({
  items,
  subject,
  unread,
}: {
  items: RadarItem[];
  subject?: string;
  unread?: string[];
}) {
  const [count, show] = useState(12);
  if (!items.length)
    return <p className="study-muted watch-empty">{m.watch_empty()}</p>;
  return (
    <>
      {items.slice(0, count).map((item) => (
        <article className="watch-item" key={item.id}>
          <time dateTime={item.date}>{item.date.replaceAll("-", ".")}</time>
          <div className="study-line">
            <div className="watch-meta">
              {unread?.includes(item.id) && <b>{m.research_new()}</b>}
              {item.grade === "S" && <b>{m.watch_pinned()}</b>}
              <strong>{stages[item.stage]()}</strong>
              <span>
                {item.source === "community"
                  ? m.watch_community()
                  : item.owner &&
                      (!subject || item.publishers.includes(subject))
                    ? m.watch_owner()
                    : m.watch_external()}
              </span>
              {item.subjects.map((id) => (
                <Link to="/radar" key={id} search={{ subject: id }}>
                  {subjectName(id)}
                </Link>
              ))}
            </div>
            <h2>
              <a href={item.href} target="_blank" rel="noreferrer">
                {item.title} <ArrowUpRight className="inline" size={15} />
              </a>
            </h2>
            <p>{item.summary}</p>
            <div className="watch-foot">
              <Link to="/radar" search={{ topic: item.slug, entry: item.id }}>
                {series.find((t) => t.slug === item.slug)?.title} ·{" "}
                {m.watch_more()}
              </Link>
              <span>{new URL(item.href).hostname}</span>
            </div>
          </div>
        </article>
      ))}
      {count < items.length && (
        <button
          type="button"
          className="study-button"
          onClick={() => show(count + 12)}
        >
          {m.study_more()} · {items.length - count}
        </button>
      )}
    </>
  );
}

export function RadarHub({
  data,
  subject,
  view,
  period = 30,
}: {
  data: RadarData;
  subject?: string;
  view?: Group | "weekly" | "following";
  period?: 7 | 30;
}) {
  const active = subject ? bySubject.get(subject) : undefined;
  const local = active?.group === "topics";
  const [filter, change] = useState("");
  const { items, latest, counts, notes } = data;
  const [ids, setIds] = useState<string[]>([]);
  const [ready, setReady] = useState(false);
  useEffect(() => {
    try {
      setIds(watchShelf(localStorage).list());
      setReady(true);
    } catch {
      toast.error(m.research_storage_error());
    }
  }, []);
  function toggle() {
    if (!active) return;
    try {
      const shelf = watchShelf(localStorage);
      if (ids.includes(active.id)) shelf.remove(active.id);
      else shelf.follow(active.id, items);
      setIds(shelf.list());
    } catch {
      toast.error(m.research_storage_error());
    }
  }
  const shown = items.filter((row) => {
    if (filter === "primary" && local) return row.source === "primary";
    if (filter === "external" && local) return row.source !== "primary";
    if (filter === "primary" && subject)
      return row.publishers.includes(subject);
    if (filter === "external" && subject)
      return !row.publishers.includes(subject);
    if (filter === "all") return true;
    if (filter) return row.stage === filter;
    return active?.group !== "projects" || row.grade !== "B";
  });
  return (
    <section className="study-page watch" data-radar-version="1">
      <div className="study-kicker">Research Radar</div>
      <div className="study-row">
        <h1>{active ? subjectName(active.id) : m.research_journal()}</h1>
        {latest && (
          <span className="study-muted">
            {m.watch_coverage()} {latest}
          </span>
        )}
      </div>
      <p className="study-muted">
        {!active
          ? m.watch_lead()
          : active.group === "topics"
            ? m.watch_localLead()
            : groups[active.group]() + " · " + active.focus}
      </p>
      <RadarTabs current={local ? undefined : (active?.group ?? view)} />
      {active ? (
        <>
          <div className="study-actions">
            <button
              type="button"
              disabled={!ready}
              aria-pressed={ids.includes(active.id)}
              onClick={toggle}
            >
              {ids.includes(active.id) ? m.watch_unfollow() : m.watch_follow()}
            </button>
            <a
              target="_blank"
              rel="noreferrer"
              href={"/feeds/radar/" + active.id + ".xml"}
            >
              {m.study_feed()}
            </a>
            {localEngines.includes(active.id) && (
              <>
                <a
                  href={"https://" + active.sources[0] + "/releases"}
                  target="_blank"
                  rel="noreferrer"
                >
                  {m.watch_releases()} <ArrowUpRight size={15} />
                </a>
                <Link to="/radar" search={{ subject: localLLM.id }}>
                  {m.watch_local()}
                </Link>
              </>
            )}
          </div>
          {local && <Directory view="topics" counts={counts} />}
          {notes.length > 0 && (
            <aside className="watch-notes">
              <h2>{m.watch_reading()}</h2>
              {notes.map((note) => (
                <Link
                  key={note.slug}
                  to="/post/$slug"
                  params={{ slug: note.slug }}
                >
                  {note.title}
                </Link>
              ))}
            </aside>
          )}
          <Evolution items={items} />
          <div className="study-row">
            <h2 className="watch-heading">
              {m.study_timeline()} · {shown.length}
            </h2>
            <select
              aria-label={m.study_filter()}
              value={filter}
              onChange={(e) => change(e.target.value)}
            >
              <option value="">
                {active.group === "projects" ? m.watch_picks() : m.watch_all()}
              </option>
              {active.group === "projects" && (
                <option value="all">{m.watch_history()}</option>
              )}
              <option value="primary">{m.watch_owner()}</option>
              <option value="external">{m.watch_ecosystem()}</option>
              {Object.entries(stages).map(([key, label]) => (
                <option key={key} value={key}>
                  {label()}
                </option>
              ))}
            </select>
          </div>
          <WatchList
            key={filter}
            items={shown}
            subject={local ? undefined : active.id}
          />
        </>
      ) : view === "following" ? (
        ready && <Following ids={ids} />
      ) : view === "weekly" ? (
        <Weekly data={data} />
      ) : (
        <>
          <Directory view={view} counts={counts} />
          {!view && (
            <>
              <div className="study-row">
                <h2 className="watch-heading">{m.watch_recent()}</h2>
                <div className="watch-period">
                  {([7, 30] as const).map((n) => (
                    <Link
                      key={n}
                      to="/radar"
                      search={{ period: n }}
                      data-active={period === n}
                    >
                      {n === 7 ? m.watch_days7() : m.watch_days30()}
                    </Link>
                  ))}
                </div>
              </div>
              <p className="study-muted">{m.watch_reason()}</p>
              <WatchList items={items} />
            </>
          )}
        </>
      )}
    </section>
  );
}

function Following({ ids }: { ids: string[] }) {
  const { data, error, isPending } = useQuery({
    queryKey: ["research", "following", ...ids],
    queryFn: () => getRadarFn({ data: { following: ids } }),
    enabled: ids.length > 0,
    staleTime: 0,
  });
  const [only, setOnly] = useState(false);
  const [unread, setUnread] = useState<string[]>([]);
  useEffect(() => {
    if (!data) return;
    try {
      setUnread(watchShelf(localStorage).unread(data.items));
    } catch {
      toast.error(m.research_storage_error());
    }
  }, [data]);
  function mark() {
    if (!data) return;
    try {
      watchShelf(localStorage).read(data.items);
      setUnread([]);
      setOnly(false);
    } catch {
      toast.error(m.research_storage_error());
    }
  }
  return (
    <>
      <p className="study-muted">{m.watch_device()}</p>
      <div className="watch-shortlist">
        {ids.map((id) => (
          <Link
            className="watch-subject"
            key={id}
            to="/radar"
            search={{ subject: id }}
          >
            {subjectName(id)}
          </Link>
        ))}
      </div>
      {!ids.length ? (
        <p className="watch-empty">{m.watch_followEmpty()}</p>
      ) : error ? (
        <p role="alert">{error.message}</p>
      ) : isPending ? (
        <p>…</p>
      ) : (
        <>
          <div className="study-actions">
            <button
              type="button"
              aria-pressed={only}
              onClick={() => setOnly(!only)}
            >
              {m.study_unread()} · {unread.length}
            </button>
            <button disabled={!unread.length} type="button" onClick={mark}>
              {m.watch_read()}
            </button>
          </div>
          <WatchList
            items={data.items.filter((row) => !only || unread.includes(row.id))}
            unread={unread}
          />
        </>
      )}
    </>
  );
}
function Weekly({ data }: { data: RadarData }) {
  const navigate = useNavigate({ from: "/radar" });
  const { weeks, monday, reports } = data;
  if (!weeks.length || !monday)
    return <p className="study-muted">{m.watch_empty()}</p>;
  const end = new Date(Date.parse(monday) + 6 * 86400000)
    .toISOString()
    .slice(0, 10);
  const total = reports.reduce((sum, x) => sum + x.total, 0);
  const ranked = [...reports].sort((a, b) => b.total - a.total);
  const leading = ranked
    .filter((r) => r.total === ranked[0].total)
    .map((r) => series.find((t) => t.slug === r.slug)?.title)
    .join(" / ");
  const primary = reports.reduce((n, x) => n + x.sources.primary, 0);
  const community = reports.reduce((n, x) => n + x.sources.community, 0);
  return (
    <>
      <div className="study-row">
        <h2 className="watch-heading">
          {m.watch_weekly()} · {total} {m.watch_events()}
        </h2>
        <select
          aria-label={m.watch_week()}
          value={monday}
          onChange={(e) =>
            navigate({ search: { view: "weekly", week: e.target.value } })
          }
        >
          {weeks.map((w) => (
            <option key={w} value={w}>
              {w}
            </option>
          ))}
        </select>
      </div>
      <p className="study-muted">
        {monday} — {end} · {m.watch_weekNote()}
      </p>
      <div className="watch-digest">
        {ranked.length > 0 && (
          <p className="watch-summary">
            {m.watch_summary({
              leading,
              count: ranked[0].total,
              primary,
              community,
              other: total - primary - community,
            })}
          </p>
        )}
        {ranked.map(({ slug, stages: mix, total, picks }) => (
          <article key={slug}>
            <h3>
              <Link to="/radar" search={{ topic: slug }}>
                {series.find((t) => t.slug === slug)?.title} · {total}
              </Link>
            </h3>
            <small className="study-muted">
              {Object.entries(mix)
                .map(([k, n]) => stages[k as keyof typeof stages]() + " " + n)
                .join(" · ")}
            </small>
            {picks.map((item) => (
              <section key={item.id}>
                <Link to="/radar" search={{ topic: slug, entry: item.id }}>
                  {item.title}
                </Link>
                <p>{item.summary}</p>
              </section>
            ))}
          </article>
        ))}
      </div>
    </>
  );
}
function Evolution({ items }: { items: RadarItem[] }) {
  const [work, pick] = useState("");
  const ordered = items
    .filter((row) => row.grade !== "B" && (!work || row.work === work))
    .sort((a, b) => b.occurred.localeCompare(a.occurred));
  const works = [
    ...new Set(
      items.flatMap((row) => (row.work && row.grade !== "B" ? [row.work] : [])),
    ),
  ];
  const [limit, setLimit] = useState(5);
  if (!ordered.length && !work) return null;
  return (
    <details className="watch-evo" open={items.length <= 12}>
      <summary>
        {m.watch_evolution()} · {ordered.length}
      </summary>
      {!!works.length && (
        <select
          aria-label={m.watch_work()}
          value={work}
          onChange={(e) => pick(e.target.value)}
        >
          <option value="">{m.watch_allWorks()}</option>
          {works.map((w) => (
            <option key={w} value={w}>
              {w}
            </option>
          ))}
        </select>
      )}
      {ordered.slice(0, limit).map((row) => (
        <Link
          key={row.id}
          to="/radar"
          search={{ topic: row.slug, entry: row.id }}
        >
          <time dateTime={row.occurred}>{row.occurred}</time>
          <strong>{stages[row.stage]()}</strong>
          <span>
            {row.occurred !== row.date && "[" + m.watch_review() + "] "}
            {row.title}
          </span>
        </Link>
      ))}
      {ordered.length > limit && (
        <button
          type="button"
          className="study-link"
          onClick={() => setLimit(limit + 10)}
        >
          {m.study_more()}
        </button>
      )}
    </details>
  );
}
