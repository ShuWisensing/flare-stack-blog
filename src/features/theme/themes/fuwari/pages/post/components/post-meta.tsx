import { Link } from "@tanstack/react-router";
import { ArrowUpRight, Clock3 } from "lucide-react";
import type { PostItem } from "@/features/posts/schema/posts.schema";
import { PAPER_TAG_NAME } from "@/features/posts/utils/category";
import { m } from "@/paraglide/messages";

interface PostMetaProps {
  post: PostItem;
  citation?: string;
  sources: { label: string; href: string }[];
}

export function PostMeta({ post, citation, sources }: PostMetaProps) {
  const published = post.publishedAt?.toISOString().slice(0, 10);
  const updated = post.updatedAt.toISOString().slice(0, 10);
  const tags = post.tags?.filter(
    ({ name }) =>
      name !== PAPER_TAG_NAME && name !== "置顶" && name !== "长期追踪",
  );
  return (
    <>
      {(citation || sources.length > 0) && (
        <div className="reader-sources">
          {citation && <span>{citation}</span>}
          {sources.length > 0 && (
            <div aria-label={m.reader_links()} role="group">
              {sources.map(({ href, label }) => (
                <a
                  href={href}
                  key={href}
                  target="_blank"
                  rel="noopener noreferrer"
                  title={href}
                >
                  {label} <ArrowUpRight size={14} aria-hidden="true" />
                </a>
              ))}
            </div>
          )}
        </div>
      )}
      <div className="libre-metadata reader-meta">
        {published && (
          <time dateTime={published}>
            {m.post_published_at()} {published.replaceAll("-", ".")}
          </time>
        )}
        {published && updated > published && (
          <time dateTime={updated}>
            {m.post_last_updated()} {updated.replaceAll("-", ".")}
          </time>
        )}
        <span>
          <Clock3 size={14} aria-hidden="true" />
          {m.read_time({ count: post.readTimeInMinutes })}
        </span>
        {tags?.map((tag) => (
          <Link key={tag.id} to="/posts" search={{ tagName: tag.name }}>
            #{tag.name}
          </Link>
        ))}
      </div>
    </>
  );
}
