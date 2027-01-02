import type { WorkflowEvent, WorkflowStep } from "cloudflare:workers";
import { WorkflowEntrypoint } from "cloudflare:workers";
import { toUTCMidnight } from "@/features/posts/utils/date";
import {
  invalidatePostCaches,
  scheduledPost,
  upsertPostSearchIndex,
} from "@/features/posts/workflows/helpers";

interface Params {
  postId: number;
  publishedAt: string; // ISO 8601
}

export class ScheduledPublishWorkflow extends WorkflowEntrypoint<Env, Params> {
  async run(event: WorkflowEvent<Params>, step: WorkflowStep) {
    const { postId, publishedAt } = event.payload;

    await step.sleepUntil(
      "sleep until publish date",
      toUTCMidnight(new Date(event.payload.publishedAt)),
    );

    const slug = await step.do("verify post status", async () => {
      const post = await scheduledPost(this.env, postId, publishedAt);
      return post?.slug ?? null;
    });

    if (!slug) return;

    await step.do("invalidate caches", async () => {
      await invalidatePostCaches(this.env, slug);
    });

    await step.do("update search index", async () => {
      const post = await scheduledPost(this.env, postId, publishedAt);
      if (post?.slug === slug) await upsertPostSearchIndex(this.env, post);
    });
  }
}
