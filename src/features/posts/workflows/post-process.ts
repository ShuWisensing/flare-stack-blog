import type { WorkflowEvent, WorkflowStep } from "cloudflare:workers";
import { WorkflowEntrypoint } from "cloudflare:workers";
import { sql } from "drizzle-orm";
import * as CacheService from "@/features/cache/cache.service";
import * as PostRepo from "@/features/posts/data/posts.data";
import { POSTS_CACHE_KEYS } from "@/features/posts/schema/posts.schema";
import * as PostService from "@/features/posts/services/posts.service";
import { publishEdition } from "@/features/posts/services/public-edition";
import { highlightCodeBlocks } from "@/features/posts/utils/content";
import { calculatePostHash } from "@/features/posts/utils/sync";
import {
  invalidatePostCaches,
  upsertPostSearchIndex,
} from "@/features/posts/workflows/helpers";
import * as SearchService from "@/features/search/service/search.service";
import { getDb } from "@/lib/db";

type Params = PostProcessWorkflowParams;

type Source = NonNullable<Awaited<ReturnType<typeof PostRepo.findPostById>>>;
const fingerprint = (post: Omit<Source, "publicContentJson">) =>
  calculatePostHash({ ...post, tagIds: post.tags.map((t) => t.id) });

export class PostProcessWorkflow extends WorkflowEntrypoint<Env, Params> {
  async run(event: WorkflowEvent<Params>, step: WorkflowStep) {
    const { postId, isPublished } = event.payload;

    if (isPublished) {
      await this.handlePublish(event, step, postId);
    } else {
      await this.handleUnpublish(step, postId);
    }
  }

  private async handlePublish(
    event: WorkflowEvent<Params>,
    step: WorkflowStep,
    postId: number,
  ) {
    // 工作流步骤只传版本标识，不能将编辑稿和公开副本一起序列化到 1 MiB 的步骤结果里。
    const pending = await step.do("check sync status", async () => {
      const db = getDb(this.env);
      const p = await PostRepo.findPostById(db, postId);
      if (!p || p.status !== "published") return null;
      const hash = await fingerprint(p);
      if (event.payload.expectedHash && event.payload.expectedHash !== hash)
        return null;
      const oldHash = await CacheService.getRaw(
        { env: this.env },
        POSTS_CACHE_KEYS.syncHash(postId),
      );
      if (
        hash === oldHash &&
        (!p.contentJson || p.publicContentJson) &&
        (await db.get(
          sql`SELECT 1 FROM public_editions WHERE post_id=${postId} AND kind='article'`,
        ))
      )
        return null;
      return { hash, summary: p.summary };
    });
    if (!pending) return;

    // 2. Generate summary
    const hash = !pending.summary?.trim()
      ? await step.do(
          `generate summary for post ${postId}`,
          {
            retries: {
              limit: 3,
              delay: "5 seconds",
              backoff: "exponential",
            },
          },
          async () => {
            const db = getDb(this.env);
            const result = await PostService.generateSummaryByPostId({
              context: { db, env: this.env },
              postId,
            });
            if (result.error) {
              return null;
            }
            const p = result.data;
            if (
              p.status !== "published" ||
              (await fingerprint({ ...p, summary: pending.summary })) !==
                pending.hash
            )
              return null;
            return await fingerprint(p);
          },
        )
      : pending.hash;
    if (!hash) return;

    const slug = await step.do("build public content", async () => {
      const db = getDb(this.env);
      const post = await PostRepo.findPostById(db, postId);
      if (
        !post ||
        post.status !== "published" ||
        (await fingerprint(post)) !== hash
      )
        return null;
      const content = post.contentJson
        ? await highlightCodeBlocks(post.contentJson)
        : null;
      await publishEdition(db, post, content, "https://" + this.env.DOMAIN);
      return post.slug;
    });
    if (!slug) return;
    if (!event.payload.isFuturePost) {
      await step.do("update search index", async () => {
        const p = await PostRepo.findPostById(getDb(this.env), postId);
        if (p?.status === "published" && (await fingerprint(p)) === hash)
          await upsertPostSearchIndex(this.env, p);
      });
    }
    await step.do("invalidate caches", async () => {
      await invalidatePostCaches(this.env, slug);
    });
    await step.do("update sync hash", async () => {
      const p = await PostRepo.findPostById(getDb(this.env), postId);
      if (p?.status !== "published" || (await fingerprint(p)) !== hash) return;
      await this.env.KV.put(POSTS_CACHE_KEYS.syncHash(postId), hash);
    });
  }

  private async handleUnpublish(step: WorkflowStep, postId: number) {
    const post = await step.do("fetch post", async () => {
      const p = await PostRepo.findPostById(getDb(this.env), postId);
      return p?.status === "draft" ? { slug: p.slug } : null;
    });

    if (!post) return;

    await step.do("remove from search index", async () => {
      return await SearchService.deleteIndex({ env: this.env }, { id: postId });
    });

    await step.do("invalidate caches", async () => {
      await invalidatePostCaches(this.env, post.slug);
      await CacheService.deleteKey(
        { env: this.env },
        POSTS_CACHE_KEYS.syncHash(postId),
      );
    });
  }
}
