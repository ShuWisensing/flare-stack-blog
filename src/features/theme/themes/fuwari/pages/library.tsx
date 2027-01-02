import { Link } from "@tanstack/react-router";
import { ArrowLeft, Check, Plus, Search } from "lucide-react";
import { lazy, Suspense, useState } from "react";
import type { LibraryNote } from "@/features/research/catalog";
import { comparison, exportComparison } from "@/features/research/comparison";
import { source } from "@/features/research/papers";
import { authClient } from "@/lib/auth/auth.client";
import { m } from "@/paraglide/messages";
import { download, PaperActions } from "./paper-tools";
import { Options } from "./radar";

const Assistant = lazy(() => import("./assistant"));

type Props = {
  notes: LibraryNote[];
  selected: LibraryNote[];
  compare: boolean;
  change: (list: number[], view?: boolean) => void;
};

export function Library({ notes, selected, compare, change }: Props) {
  const [q, query] = useState("");
  const [topic, select] = useState("");
  const [year, choose] = useState("");
  const [venue, setVenue] = useState("");
  const [evidence, setEvidence] = useState(false);
  const ids = selected.map((n) => n.id);
  const pick = (id: number) =>
    change(ids.includes(id) ? ids.filter((i) => i !== id) : [...ids, id]);
  const visible = notes.filter((n) => {
    const p = n.record;
    return (
      (!topic || n.tags.includes(topic)) &&
      (!year || year === String(p?.year)) &&
      (!venue || p?.venue === venue) &&
      (!evidence || p?.evidence) &&
      [
        n.title,
        n.summary,
        ...n.tags,
        p?.title,
        p?.short,
        p?.arxiv,
        p?.doi,
        p?.authors.join(" "),
      ]
        .join(" ")
        .toLowerCase()
        .includes(q.trim().toLowerCase())
    );
  });
  if (compare && selected.length >= 2)
    return <Compare notes={selected} back={() => change(ids)} />;
  return (
    <section className="study-page">
      <div className="study-kicker">Research Library</div>
      <div className="study-row">
        <h1>
          {m.research_library()} <small>{notes.length}</small>
        </h1>
        <Link className="study-link" to="/reading">
          {m.research_reading()} →
        </Link>
      </div>
      <div className="study-filters">
        <label className="study-search">
          <Search size={17} />
          <input
            type="search"
            value={q}
            onChange={(e) => query(e.target.value)}
            placeholder={m.study_find()}
            aria-label={m.study_find()}
          />
        </label>
        <Options
          label={m.study_topic()}
          items={notes.flatMap((n) => n.tags)}
          value={topic}
          change={select}
        />
        <Options
          label={m.study_year()}
          items={notes
            .flatMap((n) => (n.record ? [String(n.record.year)] : []))
            .sort()
            .reverse()}
          value={year}
          change={choose}
        />
        <Options
          label={m.study_venue()}
          items={notes.flatMap((n) => (n.record ? [n.record.venue] : []))}
          value={venue}
          change={setVenue}
        />
      </div>
      <div className="study-row study-muted">
        <span>
          {visible.length} / {notes.length} · {m.study_compare_count()}
        </span>
        <label>
          <input
            type="checkbox"
            checked={evidence}
            onChange={(e) => setEvidence(e.target.checked)}
          />{" "}
          {m.study_evidence()}
        </label>
      </div>
      {selected.length > 0 && (
        <div className="study-tray">
          <div className="study-row">
            <div className="study-actions">
              {selected.map((n) => (
                <button
                  type="button"
                  key={n.id}
                  title={n.title}
                  onClick={() => pick(n.id)}
                >
                  {n.record?.short ?? n.title} ×
                </button>
              ))}
            </div>
            <div className="study-actions">
              <button type="button" onClick={() => change([])}>
                {m.study_clear()}
              </button>
              <button
                type="button"
                className="study-button"
                disabled={ids.length < 2}
                onClick={() => change(ids, true)}
              >
                {m.study_compare_action()} ({ids.length})
              </button>
            </div>
          </div>
        </div>
      )}
      {!visible.length && <p>{m.search_no_results()}</p>}
      {visible.map((n) => {
        const p = n.record;
        const added = ids.includes(n.id);
        return (
          <article key={n.slug} className="study-line study-paper">
            <div className="study-date">
              {p ? p.year : "—"}
              <small>{p ? p.venue : m.study_unknown()}</small>
            </div>
            <div>
              <h2>
                <Link to="/post/$slug" params={{ slug: n.slug }}>
                  {p ? p.title : n.title}
                </Link>
              </h2>
              {p && (
                <p>
                  {p.authors.slice(0, 3).join(", ")}
                  {p.authors.length > 3 || p.partialAuthors ? " et al." : ""}
                </p>
              )}
              <div className="study-muted">
                {n.tags.join("  ·  ")}{" "}
                {p?.evidence && <b> · {p.evidence.setting}</b>}
              </div>
              {p && <PaperActions paper={p} />}
            </div>
            <button
              type="button"
              className="study-pick"
              aria-pressed={added}
              disabled={!added && ids.length >= 4}
              onClick={() => pick(n.id)}
            >
              {added ? <Check size={15} /> : <Plus size={15} />}
              {added ? m.study_compared() : m.study_compare()}
            </button>
          </article>
        );
      })}
    </section>
  );
}
function Compare({ notes, back }: { notes: LibraryNote[]; back: () => void }) {
  const { data: session } = authClient.useSession();
  const rows = comparison(
    notes.map((n) => ({
      short: n.record?.short ?? n.title,
      ref: n.record ? source(n.record) : "未核对",
      evidence: n.record?.evidence,
    })),
  );
  rows.splice(
    1,
    0,
    [
      "年份与来源",
      ...notes.map((n) =>
        n.record ? n.record.year + " · " + n.record.venue : "未记录",
      ),
    ],
    ["研究方向", ...notes.map((n) => n.tags.join(" / "))],
    ["论文题目", ...notes.map((n) => n.record?.title ?? n.title)],
  );
  rows.push(
    ["代码", ...notes.map((n) => n.record?.code ?? "未记录")],
    ["数据集", ...notes.map((n) => n.record?.dataset ?? "未记录")],
  );
  function save(format: "md" | "csv") {
    const exported = [
      ...rows,
      [
        "笔记",
        ...notes.map(
          (n) =>
            new URL(
              "/post/" + encodeURIComponent(n.slug),
              window.location.origin,
            ).href,
        ),
      ],
    ];
    download(
      "papers." + format,
      (format === "csv" ? "\uFEFF" : "") + exportComparison(exported, format),
      format === "csv" ? "text/csv" : "text/markdown",
    );
  }
  return (
    <section className="study-page">
      <button type="button" className="study-link" onClick={back}>
        <ArrowLeft size={15} /> {m.research_library()}
      </button>
      <div className="study-row">
        <h1>{m.study_compare_heading()}</h1>
        <div className="study-actions">
          <button type="button" onClick={() => save("md")}>
            ↓ Markdown
          </button>
          <button type="button" onClick={() => save("csv")}>
            ↓ CSV
          </button>
        </div>
      </div>
      <div className="study-row">
        <p className="study-muted">{m.study_compare_hint()}</p>
        <small className="study-swipe">{m.study_swipe()}</small>
      </div>
      {session?.user.role === "admin" && (
        <Suspense>
          <Assistant
            key={notes.map((n) => n.id).join(",")}
            materials={notes.map((n) => ({
              title: n.title,
              url: new URL(
                "/post/" + encodeURIComponent(n.slug),
                location.origin,
              ).href,
              text: [
                n.summary,
                n.record?.title,
                n.record?.evidence && JSON.stringify(n.record.evidence),
              ]
                .filter(Boolean)
                .join("\n"),
            }))}
          />
        </Suspense>
      )}
      <div
        className="study-table"
        role="region"
        aria-label={m.study_compare_heading()}
        tabIndex={0}
      >
        <table>
          <thead>
            <tr>
              <th>{rows[0][0]}</th>
              {notes.map((n) => (
                <th key={n.id}>
                  <Link to="/post/$slug" params={{ slug: n.slug }}>
                    {n.record?.short ?? n.title} ↗
                  </Link>
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {rows.slice(1).map(([label, ...values]) => (
              <tr key={label}>
                <th scope="row">{label}</th>
                {values.map((v, i) => (
                  <td key={notes[i].id} data-missing={v === "未记录"}>
                    {v.startsWith("https://") ? (
                      <a href={v} target="_blank" rel="noreferrer">
                        {v} ↗
                      </a>
                    ) : (
                      v
                    )}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  );
}
