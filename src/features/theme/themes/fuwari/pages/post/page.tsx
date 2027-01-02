import { useQuery } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import { getGlobalStartContext } from "@tanstack/react-start";
import { BookOpen, ChevronRight, Pencil } from "lucide-react";
import { lazy, Suspense, useMemo, useRef } from "react";
import { siteConfigQuery, siteDomainQuery } from "@/features/config/queries";
import { getPostCategory } from "@/features/posts/utils/category";
import { convertToPlainText } from "@/features/posts/utils/content";
import { projectsForPost } from "@/features/projects/projects.data";
import { paperQuery } from "@/features/research/catalog.api";
import { series } from "@/features/research/timeline";
import type { PostPageProps } from "@/features/theme/contract/pages";
import { FuwariCommentSection } from "@/features/theme/themes/fuwari/components/comments/view/comment-section";
import { ContentRenderer } from "@/features/theme/themes/fuwari/components/content/content-renderer";
import { authClient } from "@/lib/auth/auth.client";
import { m } from "@/paraglide/messages";
import { noteCovers } from "../home/note-figure";
import { PaperCard } from "../paper-tools";
import { PostMeta } from "./components/post-meta";
import { PostSummary, paperBriefs } from "./components/post-summary";
import { SaveReading } from "./components/reading";
import { RelatedPosts, RelatedPostsSkeleton } from "./components/related-posts";
import TableOfContents from "./components/table-of-contents";
import { getPaperSources, getPostBody } from "./post-body";

const Assistant = lazy(() => import("../assistant"));

export function PostPage({ post }: PostPageProps) {
  const { data: session } = authClient.useSession();
  const edition = getGlobalStartContext()?.edition;
  const article = useRef<HTMLElement>(null);
  const body = useMemo(
    () => getPostBody(post.title, post.contentJson, post.toc),
    [post.title, post.contentJson, post.toc],
  );
  const category = getPostCategory(post);
  const categories = {
    paper: m.reader_paper(),
    practice: m.research_practice(),
    tracking: m.research_radar(),
  };
  const paper = category === "paper";
  const { data: library, error } = useQuery({ ...paperQuery, enabled: paper });
  const { data: config } = useQuery(siteConfigQuery);
  const { data: domain } = useQuery(siteDomainQuery);
  const note = paper ? library?.find((p) => p.id === post.id) : undefined;
  const projects = projectsForPost(post.slug);
  const material = useMemo(
    () =>
      session?.user.role === "admin" && domain
        ? {
            title: post.title,
            url: "https://" + domain + "/post/" + encodeURIComponent(post.slug),
            text: convertToPlainText(body.content),
          }
        : null,
    [session?.user.role, domain, post.slug, post.title, body.content],
  );
  const cover = paper ? noteCovers.get(post.slug) : undefined;
  const brief = paper ? paperBriefs.get(post.slug) : undefined;
  const sources = useMemo(
    () => (paper ? getPaperSources(body.content) : []),
    [paper, body.content],
  );
  return (
    <div className="libre-reader">
      <TableOfContents
        key={post.slug}
        slug={post.slug}
        title={post.title}
        article={article}
        headers={body.toc}
      />
      <article ref={article} className="reader-article">
        <header>
          <div className="reader-trail">
            <Link to="/posts">
              <BookOpen size={16} aria-hidden="true" />
              {m.research_notes()}
            </Link>
            <ChevronRight aria-hidden="true" size={14} />
            <Link to="/posts" search={{ category }}>
              {categories[category]}
            </Link>
            {session?.user.role === "admin" && (
              <Link
                className="ml-auto"
                to="/admin/posts/edit/$id"
                params={{ id: String(post.id) }}
              >
                <Pencil size={14} aria-hidden="true" />
                {m.post_edit()}
              </Link>
            )}
          </div>
          <h1
            id={body.titleId}
            style={{ viewTransitionName: `post-title-${post.slug}` }}
          >
            {cover ? cover.title() : post.title}
          </h1>
          {cover && (
            <p className="reader-original" lang="en">
              {post.title.replace(/：论文阅读$/, "")}
            </p>
          )}
          <PostMeta
            post={post}
            citation={brief && `${brief.attribution()} · ${brief.year}`}
            sources={sources}
          />
          <div className="study-actions">
            {series.some((t) => t.slug === post.slug) && (
              <Link to="/radar" search={{ topic: post.slug }}>
                {m.study_timeline()} →
              </Link>
            )}
            <SaveReading
              item={{
                slug: post.slug,
                title: post.title,
                anchor: "",
                section: "",
              }}
            />
          </div>
          {error && paper && <p role="alert">{error.message}</p>}
          {note && config && domain && (
            <PaperCard
              key={note.id}
              note={note}
              author={config.author}
              domain={domain}
              admin={session?.user.role === "admin"}
            />
          )}
          {material && (
            <Suspense>
              <Assistant
                key={post.slug}
                full={material}
                materials={[
                  { ...material, text: material.text.slice(0, 2600) },
                ]}
              />
            </Suspense>
          )}
          <PostSummary
            summary={post.summary}
            points={
              note?.record?.brief
                ? note.record.brief.map((text) => () => text)
                : brief?.points
            }
          />
        </header>
        {edition ? (
          <div
            className="reader-prose fuwari-custom-md prose dark:prose-invert"
            dangerouslySetInnerHTML={{ __html: edition.html }}
          />
        ) : (
          <ContentRenderer
            content={body.content}
            className="reader-prose fuwari-custom-md prose dark:prose-invert"
          />
        )}
      </article>
      <div className="reader-after">
        {projects.map((project) => (
          <section key={project.id} className="study-box">
            <div className="study-row">
              <Link to="/projects" hash={project.id}>
                {m.research_projects_link()} · {project.name}
              </Link>
              <a href={project.url} target="_blank" rel="noreferrer">
                GitHub ↗
              </a>
            </div>
            <p>{project.description}</p>
          </section>
        ))}
        <Suspense fallback={<RelatedPostsSkeleton />}>
          <RelatedPosts slug={post.slug} />
        </Suspense>
        <div className="reader-comments">
          <FuwariCommentSection postId={post.id} />
        </div>
      </div>
    </div>
  );
}
