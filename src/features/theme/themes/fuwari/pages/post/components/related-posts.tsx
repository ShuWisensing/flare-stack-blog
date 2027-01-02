import { useSuspenseQuery } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import { Skeleton } from "@/components/ui/skeleton";
import { relatedPostsQuery } from "@/features/posts/queries";
import { m } from "@/paraglide/messages";
import { config } from "../../../config";
import { noteCovers } from "../../home/note-figure";

export function RelatedPosts({ slug }: { slug: string }) {
  const { data: posts } = useSuspenseQuery(
    relatedPostsQuery(slug, config.post.relatedPostsLimit),
  );
  if (!posts.length) return null;
  return (
    <section className="reader-related">
      <h2>{m.post_related_posts()}</h2>
      {posts.map((post) => {
        const date = post.publishedAt?.toISOString().slice(0, 10);
        const cover = noteCovers.get(post.slug);
        return (
          <Link
            key={post.id}
            to="/post/$slug"
            params={{ slug: post.slug }}
            title={post.title}
          >
            {date && <time dateTime={date}>{date.replaceAll("-", ".")}</time>}
            <span>{cover ? cover.title() : post.title}</span>
          </Link>
        );
      })}
    </section>
  );
}
export function RelatedPostsSkeleton() {
  return (
    <div className="space-y-5">
      <Skeleton className="h-7 w-32" />
      <Skeleton className="h-20 w-full" />
    </div>
  );
}
