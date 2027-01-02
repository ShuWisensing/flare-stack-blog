import { Link } from "@tanstack/react-router";
import { Loader2, Search } from "lucide-react";
import { useEffect, useRef } from "react";
import { getProjects } from "@/features/projects/projects.data";
import type { SearchPageProps } from "@/features/theme/contract/pages";
import { m } from "@/paraglide/messages";

export function SearchPage({
  scope: filter,
  onScopeChange: setFilter,
  query,
  results,
  onQueryChange,
  onSelectPost,
  isSearching,
  failure,
}: SearchPageProps) {
  const input = useRef<HTMLInputElement>(null);
  useEffect(() => input.current?.focus(), []);
  const q = query.trim().toLowerCase();
  const projects =
    q && (filter === "projects" || filter === "all")
      ? getProjects().filter((p) =>
          [p.name, p.description, ...p.tags]
            .join(" ")
            .toLowerCase()
            .includes(q),
        )
      : [];
  const posts = filter === "projects" ? [] : results;
  return (
    <section className="study-page">
      <h1>{m.nav_search()}</h1>
      <label className="study-search">
        <Search size={19} />
        <input
          type="search"
          ref={input}
          aria-label={m.nav_search()}
          placeholder={m.research_search()}
          value={query}
          onChange={(e) => onQueryChange(e.target.value)}
        />
        {isSearching && <Loader2 className="animate-spin" size={17} />}
      </label>
      <div className="study-tabs">
        {(
          [
            ["all", m.research_all()],
            ["paper", m.reader_paper()],
            ["tracking", m.research_journal()],
            ["projects", m.projects_title()],
          ] as const
        ).map(([key, label]) => (
          <button
            type="button"
            key={key}
            aria-pressed={filter === key}
            onClick={() => setFilter(key)}
          >
            {label}
          </button>
        ))}
      </div>
      {failure && filter !== "projects" && <p role="alert">{failure}</p>}
      {!q && <p className="study-muted">{m.search_fuwari_intro_desc()}</p>}
      {!!q && !isSearching && !failure && !posts.length && !projects.length && (
        <p>{m.search_no_results()}</p>
      )}
      {projects.map((p) => (
        <div className="study-line" key={p.id}>
          <Link to="/projects" hash={p.id}>
            {p.name} ↗
          </Link>
          <p>{p.description}</p>
        </div>
      ))}
      {!!q &&
        posts.map(({ post, matches }) => (
          <article className="study-line" key={post.id}>
            <h2>
              <button
                type="button"
                onClick={() => onSelectPost(post.slug, matches.sections[0]?.id)}
              >
                {post.title}
              </button>
            </h2>
            {matches.sections.map((section) => (
              <button
                key={section.id}
                className="study-hit"
                type="button"
                onClick={() => onSelectPost(post.slug, section.id)}
              >
                <strong>{section.text} →</strong>
                {section.snippet && (
                  <span dangerouslySetInnerHTML={{ __html: section.snippet }} />
                )}
              </button>
            ))}
            {!matches.sections.length && (
              <p
                dangerouslySetInnerHTML={{
                  __html: matches.contentSnippet?.includes("<mark>")
                    ? matches.contentSnippet
                    : (matches.summary ?? ""),
                }}
              />
            )}
          </article>
        ))}
    </section>
  );
}
