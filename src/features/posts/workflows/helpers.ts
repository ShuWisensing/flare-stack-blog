import * as CacheService from "@/features/cache/cache.service";
import * as PostRepo from "@/features/posts/data/posts.data";
import { POSTS_CACHE_KEYS } from "@/features/posts/schema/posts.schema";
import * as SearchService from "@/features/search/service/search.service";
import { TAGS_CACHE_KEYS } from "@/features/tags/tags.schema";
import { getDb } from "@/lib/db";
import { purgePostCDNCache } from "@/lib/invalidate";

export async function scheduledPost(
  env: Env,
  postId: number,
  publishedAt: string,
) {
  const post = await PostRepo.findPostById(getDb(env), postId);
  if (
    post?.status !== "published" ||
    post.publishedAt?.toISOString() !== publishedAt
  )
    return null;
  return { ...post, contentJson: post.publicContentJson };
}

export async function invalidatePostCaches(env: Env, slug: string) {
  const version = await CacheService.getVersion({ env }, "posts:detail");
  await Promise.all([
    CacheService.deleteKey({ env }, POSTS_CACHE_KEYS.detail(version, slug)),
    purgePostCDNCache(env, slug),
    CacheService.bumpVersion({ env }, "posts:list"),
    CacheService.deleteKey({ env }, TAGS_CACHE_KEYS.publicList),
  ]);
}

export async function upsertPostSearchIndex(
  env: Env,
  post: {
    id: number;
    slug: string;
    title: string;
    summary: string | null;
    contentJson: Parameters<typeof SearchService.upsert>[1]["contentJson"];
    tags: Array<{ name: string }>;
  },
) {
  await SearchService.upsert(
    { env },
    {
      id: post.id,
      slug: post.slug,
      title: post.title,
      summary: post.summary,
      contentJson: post.contentJson,
      tags: post.tags.map((t) => t.name),
    },
  );
}
