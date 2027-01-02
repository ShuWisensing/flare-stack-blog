import { Link } from "@tanstack/react-router";
import { ArrowUpRight, BookMarked, Clock3, Pin } from "lucide-react";
import type { PostItem } from "@/features/posts/schema/posts.schema";
import {
  getPostCategory,
  PAPER_TAG_NAME,
  type PostCategoryId,
  TRACKING_POST_TITLES,
} from "@/features/posts/utils/category";
import { getProjects } from "@/features/projects/projects.data";
import type { HomePageProps } from "@/features/theme/contract/pages";
import { m } from "@/paraglide/messages";
import { Intro } from "./intro";
import { noteCovers } from "./note-figure";
import { Radar } from "./radar";
import { SectionHeading } from "./section-heading";

function sectionPosts(
  category: PostCategoryId,
  posts: PostItem[],
  pinned: PostItem[],
) {
  const top = pinned.filter((post) => getPostCategory(post) === category);
  const slugs = new Set(top.map((post) => post.slug));
  const target = category === "tracking" ? TRACKING_POST_TITLES.length : 3;
  const regular = posts.filter(
    (post) => !slugs.has(post.slug) && getPostCategory(post) === category,
  );
  return [...top, ...regular.slice(0, Math.max(0, target - top.length))];
}

function Note({ post, paper }: { post: PostItem; paper: boolean }) {
  const cover = paper && noteCovers.get(post.slug);
  const tags = post.tags?.filter(
    (tag) => tag.name !== PAPER_TAG_NAME && tag.name !== "置顶",
  );
  const date = post.publishedAt?.toISOString().slice(0, 10);
  return (
    <article className="libre-note">
      {cover && (
        <svg
          className={`libre-figure ${cover.tone}`}
          viewBox="0 0 160 108"
          fill="none"
          stroke="currentColor"
          aria-hidden="true"
        >
          <cover.Figure />
        </svg>
      )}
      <div className="min-w-0">
        <div className="libre-metadata">
          {post.pinnedAt && (
            <Pin size={14} aria-label={m.home_pinned_posts()} />
          )}
          {date && <time dateTime={date}>{date.replaceAll("-", ".")}</time>}
          {tags?.slice(0, 2).map((tag) => (
            <Link key={tag.id} to="/posts" search={{ tagName: tag.name }}>
              {tag.name}
            </Link>
          ))}
          <span>
            <Clock3 aria-hidden="true" size={13} />
            {m.read_time({ count: post.readTimeInMinutes })}
          </span>
        </div>
        <h3>
          <Link
            to="/post/$slug"
            params={{ slug: post.slug }}
            title={post.title}
          >
            {cover ? cover.title() : post.title}
          </Link>
        </h3>
        {post.summary && <p>{post.summary}</p>}
      </div>
    </article>
  );
}

function Notes({ posts, paper }: { posts: PostItem[]; paper: boolean }) {
  return (
    <section>
      <SectionHeading
        title={paper ? m.research_selected() : m.research_practice()}
        english={paper ? "Selected Notes" : "In Practice"}
        section={paper ? "paper" : "practice"}
      />
      {posts.map((post) => (
        <Note post={post} paper={paper} key={post.slug} />
      ))}
      {posts.length === 0 && <p className="py-6">{m.posts_no_posts()}</p>}
    </section>
  );
}

function Projects() {
  return (
    <section>
      <SectionHeading
        title={m.projects_title()}
        english="Open Source"
        section="projects"
      />
      {getProjects().map((project) => (
        <a
          key={project.id}
          className="libre-repo"
          href={project.url}
          target="_blank"
          rel="noreferrer"
          title={project.description}
        >
          <BookMarked size={16} aria-hidden="true" />
          <span>{project.name}</span>
          <ArrowUpRight size={16} aria-hidden="true" />
        </a>
      ))}
    </section>
  );
}

export function HomePage({
  pinnedPosts = [],
  trackingPosts,
  picks,
  paperPosts,
  practicePosts,
}: HomePageProps) {
  return (
    <>
      <Intro />
      <div className="libre-index">
        <Notes posts={sectionPosts("paper", paperPosts, pinnedPosts)} paper />
        <Radar
          picks={picks}
          posts={sectionPosts("tracking", trackingPosts, pinnedPosts)}
        />
        <Notes
          posts={sectionPosts("practice", practicePosts, pinnedPosts)}
          paper={false}
        />
        <Projects />
      </div>
    </>
  );
}
