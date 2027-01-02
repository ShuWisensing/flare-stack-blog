import { ArrowUpRight, BookOpen, Github } from "lucide-react";
import type { ProjectsPageProps } from "@/features/theme/contract/pages";
import { m } from "@/paraglide/messages";

export function ProjectsPage({ projects }: ProjectsPageProps) {
  return (
    <section className="study-page">
      <header>
        <div className="study-kicker">{m.projects_kicker()}</div>
        <h1>
          {m.projects_title()} <small>{projects.length}</small>
        </h1>
        <p className="study-muted">{m.projects_description()}</p>
      </header>
      <div className="mt-7 grid gap-x-12 sm:grid-cols-2">
        {projects.map((project) => (
          <article
            key={project.id}
            id={project.id}
            className="study-line study-project fuwari-text-75 relative flex flex-col scroll-mt-24"
          >
            <div className="study-kicker">{project.monogram}</div>
            <h2 className="fuwari-text-90">
              <a
                href={project.url}
                target="_blank"
                rel="noreferrer"
                className="after:absolute after:inset-0"
                aria-label={project.name + " · " + m.projects_view_github()}
              >
                {project.name}{" "}
                <ArrowUpRight size={16} className="inline" aria-hidden="true" />
              </a>
            </h2>
            <p className="flex-1">{project.description}</p>
            <div className="study-row mt-2">
              <small className="flex items-center gap-2">
                <Github size={15} aria-hidden="true" />
                {project.tags.join(" · ")}
              </small>
              {project.note && (
                <a
                  className="study-link relative hover:underline"
                  title={project.note.title}
                  href={"/post/" + encodeURIComponent(project.note.slug)}
                >
                  <BookOpen size={15} aria-hidden="true" />
                  {m.research_notes_link()} →
                </a>
              )}
            </div>
          </article>
        ))}
      </div>
    </section>
  );
}
