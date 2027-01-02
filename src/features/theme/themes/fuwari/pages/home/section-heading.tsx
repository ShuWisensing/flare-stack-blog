import { Link } from "@tanstack/react-router";
import { ArrowRight } from "lucide-react";
import type { PostCategoryId } from "@/features/posts/utils/category";
import { m } from "@/paraglide/messages";
import { getLocale } from "@/paraglide/runtime";

export function SectionHeading({
  title,
  english,
  section,
}: {
  title: string;
  english: string;
  section: PostCategoryId | "projects";
}) {
  return (
    <div className="libre-heading">
      <h2>
        {title}
        {getLocale() === "zh" && (
          <small lang="en" aria-hidden="true">
            {english}
          </small>
        )}
      </h2>
      <Link
        {...(section === "projects"
          ? { to: "/projects" as const }
          : section === "paper"
            ? { to: "/papers" as const }
            : section === "tracking"
              ? { to: "/radar" as const }
              : { to: "/posts" as const, search: { category: section } })}
        aria-label={`${m.research_view_all()} · ${title}`}
      >
        {m.research_view_all()} <ArrowRight size={16} aria-hidden="true" />
      </Link>
    </div>
  );
}
