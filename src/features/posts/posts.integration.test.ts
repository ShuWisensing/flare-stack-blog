import { env } from "cloudflare:test";
import type { WorkflowEvent, WorkflowStep } from "cloudflare:workers";
import { eq } from "drizzle-orm";
import {
  createAdminTestContext,
  createMockExecutionCtx,
  createTestContext,
  seedUser,
  waitForBackgroundTasks,
} from "tests/test-utils";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import * as CacheService from "@/features/cache/cache.service";
import { POSTS_CACHE_KEYS } from "@/features/posts/schema/posts.schema";
import * as PostRevisionService from "@/features/posts/services/post-revisions.service";
import * as PostService from "@/features/posts/services/posts.service";
import {
  publishEdition,
  readEdition,
} from "@/features/posts/services/public-edition";
import { calculatePostHash } from "@/features/posts/utils/sync";
import { PostAutoSnapshotWorkflow } from "@/features/posts/workflows/post-auto-snapshot";
import { PostProcessWorkflow } from "@/features/posts/workflows/post-process";
import { ScheduledPublishWorkflow } from "@/features/posts/workflows/scheduled-publish";
import * as TagService from "@/features/tags/tags.service";
import {
  PostRevisionsTable,
  PostsTable,
  PostTagsTable,
  TagsTable,
} from "@/lib/db/schema";
import { type Duration, ms } from "@/lib/duration";
import { unwrap } from "@/lib/errors";

async function preparePublished(db: DB, id: number) {
  const post = await db.query.PostsTable.findFirst({
    where: eq(PostsTable.id, id),
  });
  if (!post) throw new Error("没有测试文章");
  await publishEdition(db, post, post.contentJson, "https://example.org");
}

describe("Posts Integration", () => {
  let adminContext: ReturnType<typeof createAdminTestContext>;

  beforeEach(async () => {
    adminContext = createAdminTestContext();
    await seedUser(adminContext.db, adminContext.session.user);
  });

  const updatePost = async (
    input: Parameters<typeof PostService.updatePost>[1],
  ) => unwrap(await PostService.updatePost(adminContext, input));

  describe("Post CRUD", () => {
    it("should create an empty draft post", async () => {
      const { id } = await PostService.createEmptyPost(adminContext);
      expect(id).toBeDefined();

      const post = await PostService.findPostById(adminContext, { id });
      expect(post).not.toBeNull();
      expect(post?.status).toBe("draft");
      expect(post?.title).toBe("");
    });

    it("should update a post with content", async () => {
      const { id } = await PostService.createEmptyPost(adminContext);

      const updatedPost = await updatePost({
        id,
        data: {
          title: "Updated Title",
          slug: "updated-title",
          contentJson: {
            type: "doc",
            content: [
              {
                type: "paragraph",
                content: [{ type: "text", text: "Hello World" }],
              },
            ],
          },
          status: "published",
          publishedAt: new Date(),
        },
      });

      expect(updatedPost).not.toBeNull();
      expect(updatedPost.title).toBe("Updated Title");
      expect(updatedPost.slug).toBe("updated-title");
      expect(updatedPost.status).toBe("published");
    });

    it("should find a published post by slug", async () => {
      const { id } = await PostService.createEmptyPost(adminContext);
      await updatePost({
        id,
        data: {
          title: "Public Post",
          slug: "public-post",
          status: "published",
          publishedAt: new Date(),
        },
      });

      await preparePublished(adminContext.db, id);
      await waitForBackgroundTasks(adminContext.executionCtx);

      const post = await PostService.findPostBySlug(adminContext, {
        slug: "public-post",
      });

      expect(post).not.toBeNull();
      expect(post?.id).toBe(id);
      expect(post?.title).toBe("Public Post");
    });

    it("未生成公开版本时禁止首次读取把编辑原文写成公开正文", async () => {
      const publicContext = createTestContext();
      const { id } = await PostService.createEmptyPost(adminContext);
      await updatePost({
        id,
        data: {
          title: "Legacy Snapshot",
          slug: "legacy-snapshot",
          status: "published",
          publishedAt: new Date(),
          contentJson: {
            type: "doc",
            content: [
              {
                type: "codeBlock",
                attrs: { language: "ts" },
                content: [{ type: "text", text: "const answer = 42;" }],
              },
            ],
          },
        },
      });
      const beforeRead = await adminContext.db.query.PostsTable.findFirst({
        where: eq(PostsTable.id, id),
      });

      const post = await PostService.findPostBySlug(publicContext, {
        slug: "legacy-snapshot",
      });
      expect(post).toBeNull();

      await waitForBackgroundTasks(publicContext.executionCtx);

      const storedPost = await adminContext.db.query.PostsTable.findFirst({
        where: eq(PostsTable.id, id),
      });
      expect(storedPost?.publicContentJson).toBeNull();
      expect(storedPost?.updatedAt?.getTime()).toBe(
        beforeRead?.updatedAt?.getTime(),
      );
    });

    it("should delete a post", async () => {
      const { id } = await PostService.createEmptyPost(adminContext);
      await updatePost({
        id,
        data: { title: "To Delete", slug: "to-delete" },
      });

      await PostService.deletePost(adminContext, { id });

      const deletedPost = await PostService.findPostById(adminContext, { id });
      expect(deletedPost).toBeNull();
    });
  });

  describe("Slug Generation", () => {
    it("should generate a unique slug when there is a collision", async () => {
      const post1 = await PostService.createEmptyPost(adminContext);
      await updatePost({
        id: post1.id,
        data: { title: "Collision", slug: "collision" },
      });

      const { slug } = await PostService.generateSlug(adminContext, {
        title: "Collision",
      });

      expect(slug).toBe("collision-1");
    });

    it("should generate incrementing slugs for multiple collisions", async () => {
      const post1 = await PostService.createEmptyPost(adminContext);
      await updatePost({
        id: post1.id,
        data: { title: "Test", slug: "test" },
      });

      const post2 = await PostService.createEmptyPost(adminContext);
      await updatePost({
        id: post2.id,
        data: { title: "Test", slug: "test-1" },
      });

      const { slug } = await PostService.generateSlug(adminContext, {
        title: "Test",
      });

      expect(slug).toBe("test-2");
    });
  });

  describe("Cache Behavior", () => {
    it("公开详情使用发布结果，忽略旧 KV，撤稿后不再可读", async () => {
      const { id } = await PostService.createEmptyPost(adminContext);
      await updatePost({
        id,
        data: {
          title: "Cached Post",
          slug: "cached-post",
          status: "published",
          publishedAt: new Date(),
        },
      });

      await preparePublished(adminContext.db, id);
      await env.KV.put(
        "v1:post:cached-post",
        JSON.stringify({ title: "旧版" }),
      );
      const post1 = await PostService.findPostBySlug(adminContext, {
        slug: "cached-post",
      });
      expect(post1?.title).toBe("Cached Post");
      await updatePost({ id, data: { status: "draft" } });
      expect(
        await PostService.findPostBySlug(adminContext, { slug: "cached-post" }),
      ).toBeNull();
    });

    it("should invalidate cache when version is bumped", async () => {
      const { id } = await PostService.createEmptyPost(adminContext);
      await updatePost({
        id,
        data: {
          title: "Version Test",
          slug: "version-test",
          status: "published",
          publishedAt: new Date(),
        },
      });

      await preparePublished(adminContext.db, id);
      await PostService.findPostBySlug(adminContext, { slug: "version-test" });
      await waitForBackgroundTasks(adminContext.executionCtx);

      // Get current version (implicit v1 before any bump)
      const oldVersion = await CacheService.getVersion(
        adminContext,
        "posts:detail",
      );
      expect(oldVersion).toBe("v1");

      // Bump version twice to go from implicit v1 -> v1 (stored) -> v2
      await CacheService.bumpVersion(adminContext, "posts:detail");
      await CacheService.bumpVersion(adminContext, "posts:detail");

      // Verify version changed
      const newVersion = await CacheService.getVersion(
        adminContext,
        "posts:detail",
      );
      expect(newVersion).toBe("v2");

      // New cache key doesn't exist yet (old one is stale)
      const newCacheKey = `${newVersion}:post:version-test`;
      const newCachedData = await env.KV.get(newCacheKey, "json");
      expect(newCachedData).toBeNull();
    });

    it("should use isolated storage for each test", async () => {
      // Verify KV is clean at the start of this test
      const version = await CacheService.getVersion(
        adminContext,
        "posts:detail",
      );
      // Should be v1 since each test has isolated storage
      expect(version).toBe("v1");
    });
  });

  describe("Post Pagination (getPostsCursor)", () => {
    it("首页和归档的长期追踪包含四个专题，技术实践不重复显示", async () => {
      const context = createTestContext();
      const topics = [
        "无线感知前沿",
        "AI 技术新闻",
        "具身智能前沿",
        "自动驾驶前沿",
      ];
      for (const [index, title] of [...topics, "工具开发实践"].entries()) {
        const { id } = await PostService.createEmptyPost(adminContext);
        await updatePost({
          id,
          data: {
            title,
            slug: `topic-${index}`,
            status: "published",
            publishedAt: new Date("2025-01-01T12:00:00Z"),
          },
        });
      }

      const version = await CacheService.getVersion(context, "posts:list");
      // 模拟升级前按两个专题缓存的归档第一页。
      await context.env.KV.put(
        `posts:list:${version}:24:0:all:tracking`,
        JSON.stringify({ items: [], nextCursor: null }),
      );
      const tracking = await PostService.getPostsCursor(context, {
        category: "tracking",
        limit: 24,
      });
      const practice = await PostService.getPostsCursor(context, {
        category: "practice",
      });
      expect(tracking.items.map((post) => post.title).sort()).toEqual(
        topics.sort(),
      );
      expect(practice.items.map((post) => post.title)).toEqual([
        "工具开发实践",
      ]);
    });

    it("should get posts with cursor pagination", async () => {
      const publicContext = createTestContext();
      const basePublishedAt = new Date("2026-01-01T12:00:00.000Z");

      // Create 5 published posts
      for (let i = 1; i <= 5; i++) {
        const { id } = await PostService.createEmptyPost(adminContext);
        await updatePost({
          id,
          data: {
            title: `Post ${i}`,
            slug: `post-${i}`,
            status: "published",
            // PostsTable stores timestamps with second precision, so use
            // deterministic minute-level gaps to avoid flaky ordering.
            publishedAt: new Date(
              basePublishedAt.getTime() - (i - 1) * 60 * 1000,
            ),
          },
        });
      }

      // First page with limit 3
      const page1 = await PostService.getPostsCursor(publicContext, {
        limit: 3,
      });

      expect(page1.items).toHaveLength(3);
      expect(page1.nextCursor).not.toBeNull();
      expect(page1.items[0].title).toBe("Post 1"); // Most recent first

      // Second page using cursor
      const page2 = await PostService.getPostsCursor(publicContext, {
        limit: 3,
        cursor: page1.nextCursor!,
      });

      expect(page2.items).toHaveLength(2);
      expect(page2.nextCursor).toBeNull(); // No more pages
    });

    it("should filter posts by tag name", async () => {
      const publicContext = createTestContext();

      // Create a tag
      const tag = unwrap(
        await TagService.createTag(adminContext, {
          name: "TypeScript",
        }),
      );

      // Create 2 posts, only 1 with the tag
      const { id: post1Id } = await PostService.createEmptyPost(adminContext);
      await updatePost({
        id: post1Id,
        data: {
          title: "TypeScript Post",
          slug: "ts-post",
          status: "published",
          publishedAt: new Date(),
        },
      });
      await TagService.setPostTags(adminContext, {
        postId: post1Id,
        tagIds: [tag.id],
      });

      const { id: post2Id } = await PostService.createEmptyPost(adminContext);
      await updatePost({
        id: post2Id,
        data: {
          title: "JavaScript Post",
          slug: "js-post",
          status: "published",
          publishedAt: new Date(),
        },
      });

      // Filter by tag
      const result = await PostService.getPostsCursor(publicContext, {
        tagName: "TypeScript",
      });

      expect(result.items).toHaveLength(1);
      expect(result.items[0].title).toBe("TypeScript Post");
    });

    it("should show post whose publishedAt is today (UTC) even if stored time is later in the day", async () => {
      const publicContext = createTestContext();

      // Simulate the editor bug scenario: user selects "today" which stores as noon UTC
      // (new Date(`${dateStr}T12:00:00Z`)), but current UTC time may be before noon.
      // We use end-of-day to reliably ensure the stored time is "future" within today.
      const todayUTC = new Date().toISOString().slice(0, 10);
      const endOfTodayUTC = new Date(`${todayUTC}T23:59:59Z`);

      const { id } = await PostService.createEmptyPost(adminContext);
      await updatePost({
        id,
        data: {
          title: "Today Post",
          slug: "today-post",
          status: "published",
          publishedAt: endOfTodayUTC,
        },
      });

      const result = await PostService.getPostsCursor(publicContext, {});

      // Should be visible because the publishedAt DATE equals today,
      // even though the stored time (23:59:59Z) is technically in the future
      expect(result.items).toHaveLength(1);
      expect(result.items[0].title).toBe("Today Post");
    });

    it("should return empty when no posts match tag", async () => {
      const publicContext = createTestContext();

      // Create a post without tags
      const { id } = await PostService.createEmptyPost(adminContext);
      await updatePost({
        id,
        data: {
          title: "No Tag Post",
          slug: "no-tag-post",
          status: "published",
          publishedAt: new Date(),
        },
      });

      const result = await PostService.getPostsCursor(publicContext, {
        tagName: "NonExistentTag",
      });

      expect(result.items).toHaveLength(0);
      expect(result.nextCursor).toBeNull();
    });

    it("should include tags in paginated results", async () => {
      const publicContext = createTestContext();

      // Create tags
      const tag1 = unwrap(
        await TagService.createTag(adminContext, { name: "React" }),
      );
      const tag2 = unwrap(
        await TagService.createTag(adminContext, { name: "Vue" }),
      );

      // Create post with multiple tags
      const { id } = await PostService.createEmptyPost(adminContext);
      await updatePost({
        id,
        data: {
          title: "Frontend Post",
          slug: "frontend-post",
          status: "published",
          publishedAt: new Date(),
        },
      });
      await TagService.setPostTags(adminContext, {
        postId: id,
        tagIds: [tag1.id, tag2.id],
      });

      const result = await PostService.getPostsCursor(publicContext, {});

      expect(result.items).toHaveLength(1);
      expect(result.items[0].tags).toHaveLength(2);
      expect(result.items[0].tags?.map((t) => t.name)).toContain("React");
      expect(result.items[0].tags?.map((t) => t.name)).toContain("Vue");
    });
  });

  describe("Admin Operations", () => {
    it("should get posts for admin with status filter", async () => {
      // Create draft and published posts
      const { id: draftId } = await PostService.createEmptyPost(adminContext);
      await updatePost({
        id: draftId,
        data: { title: "Draft Post", slug: "draft-post", status: "draft" },
      });

      const { id: pubId } = await PostService.createEmptyPost(adminContext);
      await updatePost({
        id: pubId,
        data: {
          title: "Published Post",
          slug: "pub-post",
          status: "published",
          publishedAt: new Date(),
        },
      });

      // Filter by draft status
      const drafts = await PostService.getPosts(adminContext, {
        status: "draft",
      });
      expect(drafts).toHaveLength(1);
      expect(drafts[0].title).toBe("Draft Post");

      // Filter by published status
      const published = await PostService.getPosts(adminContext, {
        status: "published",
      });
      expect(published).toHaveLength(1);
      expect(published[0].title).toBe("Published Post");
    });

    it("should search posts by title keyword", async () => {
      // Create posts with different titles
      const { id: id1 } = await PostService.createEmptyPost(adminContext);
      await updatePost({
        id: id1,
        data: { title: "Learn TypeScript", slug: "learn-ts" },
      });

      const { id: id2 } = await PostService.createEmptyPost(adminContext);
      await updatePost({
        id: id2,
        data: { title: "Learn JavaScript", slug: "learn-js" },
      });

      const { id: id3 } = await PostService.createEmptyPost(adminContext);
      await updatePost({
        id: id3,
        data: { title: "Python Guide", slug: "python-guide" },
      });

      // Search for "Learn"
      const results = await PostService.getPosts(adminContext, {
        search: "Learn",
      });

      expect(results).toHaveLength(2);
      expect(results.map((p) => p.title)).toContain("Learn TypeScript");
      expect(results.map((p) => p.title)).toContain("Learn JavaScript");
    });

    it("should count posts with filters", async () => {
      // Create mixed posts
      for (let i = 0; i < 3; i++) {
        const { id } = await PostService.createEmptyPost(adminContext);
        await updatePost({
          id,
          data: {
            title: `Draft ${i}`,
            slug: `draft-${i}`,
            status: "draft",
          },
        });
      }

      for (let i = 0; i < 2; i++) {
        const { id } = await PostService.createEmptyPost(adminContext);
        await updatePost({
          id,
          data: {
            title: `Published ${i}`,
            slug: `published-${i}`,
            status: "published",
            publishedAt: new Date(),
          },
        });
      }

      const draftCount = await PostService.getPostsCount(adminContext, {
        status: "draft",
      });
      expect(draftCount).toBe(3);

      const publishedCount = await PostService.getPostsCount(adminContext, {
        status: "published",
      });
      expect(publishedCount).toBe(2);

      const totalCount = await PostService.getPostsCount(adminContext, {});
      expect(totalCount).toBe(5);
    });

    it("should find post by slug for admin including drafts", async () => {
      // Create a draft post
      const { id } = await PostService.createEmptyPost(adminContext);
      await updatePost({
        id,
        data: {
          title: "Secret Draft",
          slug: "secret-draft",
          status: "draft",
        },
      });

      // Admin should find it
      const adminResult = await PostService.findPostBySlugAdmin(adminContext, {
        slug: "secret-draft",
      });
      expect(adminResult).not.toBeNull();
      expect(adminResult?.title).toBe("Secret Draft");

      // Public API should NOT find it
      const publicContext = createTestContext();
      const publicResult = await PostService.findPostBySlug(publicContext, {
        slug: "secret-draft",
      });
      expect(publicResult).toBeNull();
    });
  });

  describe("Workflow Integration", () => {
    it("should trigger POST_PROCESS_WORKFLOW when startPostProcessWorkflow called", async () => {
      const { id } = await PostService.createEmptyPost(adminContext);
      await updatePost({
        id,
        data: {
          title: "Workflow Test",
          slug: "workflow-test",
          status: "published",
          publishedAt: new Date(),
        },
      });

      await PostService.startPostProcessWorkflow(adminContext, {
        id,
        status: "published",
        clientToday: new Date().toISOString().slice(0, 10),
      });

      expect(
        adminContext.env.POST_PROCESS_WORKFLOW.create,
      ).toHaveBeenCalledWith({
        params: {
          postId: id,
          isPublished: true,
          publishedAt: expect.any(String),
          isFuturePost: false,
          expectedHash: expect.stringMatching(/^[a-f0-9]{64}$/),
        },
      });
    });

    it("should auto-set publishedAt when publishing for the first time", async () => {
      const { id } = await PostService.createEmptyPost(adminContext);

      // Update to published WITHOUT setting publishedAt
      await updatePost({
        id,
        data: {
          title: "Auto Publish Date",
          slug: "auto-publish-date",
          status: "published",
          // No publishedAt set
        },
      });

      // Trigger workflow - this should auto-set publishedAt
      await PostService.startPostProcessWorkflow(adminContext, {
        id,
        status: "published",
        clientToday: new Date().toISOString().slice(0, 10),
      });

      // Verify publishedAt was set
      const post = await PostService.findPostById(adminContext, { id });
      expect(post?.publishedAt).not.toBeNull();
    });
  });

  describe("Related Posts", () => {
    it("should return related posts ranked by tag match count", async () => {
      const publicContext = createTestContext();

      // 1. Create Tags
      const tag1 = unwrap(
        await TagService.createTag(adminContext, { name: "Tag1" }),
      );
      const tag2 = unwrap(
        await TagService.createTag(adminContext, { name: "Tag2" }),
      );
      const tag3 = unwrap(
        await TagService.createTag(adminContext, { name: "Tag3" }),
      );

      // 2. Create Main Post (Tags: T1, T2)
      const { id: mainId } = await PostService.createEmptyPost(adminContext);
      await updatePost({
        id: mainId,
        data: {
          title: "Main Post",
          slug: "main-post",
          status: "published",
          publishedAt: new Date(),
        },
      });
      await TagService.setPostTags(adminContext, {
        postId: mainId,
        tagIds: [tag1.id, tag2.id],
      });

      // 3. Create High Relevance Post (Tags: T1, T2) -> 2 matches
      const { id: highId } = await PostService.createEmptyPost(adminContext);
      await updatePost({
        id: highId,
        data: {
          title: "High Relevance",
          slug: "high-rel",
          status: "published",
          publishedAt: new Date(),
        },
      });
      await TagService.setPostTags(adminContext, {
        postId: highId,
        tagIds: [tag1.id, tag2.id],
      });

      // 4. Create Low Relevance Post (Tags: T1) -> 1 match
      const { id: lowId } = await PostService.createEmptyPost(adminContext);
      await updatePost({
        id: lowId,
        data: {
          title: "Low Relevance",
          slug: "low-rel",
          status: "published",
          publishedAt: new Date(),
        },
      });
      await TagService.setPostTags(adminContext, {
        postId: lowId,
        tagIds: [tag1.id],
      });

      // 5. Create Unrelated Post (Tags: T3) -> 0 matches
      const { id: unrelatedId } =
        await PostService.createEmptyPost(adminContext);
      await updatePost({
        id: unrelatedId,
        data: {
          title: "Unrelated",
          slug: "unrelated",
          status: "published",
          publishedAt: new Date(),
        },
      });
      await TagService.setPostTags(adminContext, {
        postId: unrelatedId,
        tagIds: [tag3.id],
      });

      // 6. Create Draft Post (Tags: T1, T2) -> High match but draft
      const { id: draftId } = await PostService.createEmptyPost(adminContext);
      await updatePost({
        id: draftId,
        data: {
          title: "Draft High Rel",
          slug: "draft-rel",
          status: "draft", // Should be ignored
        },
      });
      await TagService.setPostTags(adminContext, {
        postId: draftId,
        tagIds: [tag1.id, tag2.id],
      });

      // Act: Get Related Posts
      const related = await PostService.getRelatedPosts(publicContext, {
        slug: "main-post",
        limit: 10,
      });

      // Assert
      expect(related).toHaveLength(2);

      // Rank 1: High Relevance (2 matches)
      expect(related[0].title).toBe("High Relevance");
      expect(related[0].id).toBe(highId);

      // Rank 2: Low Relevance (1 match)
      expect(related[1].title).toBe("Low Relevance");
      expect(related[1].id).toBe(lowId);

      // Verify Exclusions
      const ids = related.map((p) => p.id);
      expect(ids).not.toContain(unrelatedId);
      expect(ids).not.toContain(draftId);
      expect(ids).not.toContain(mainId); // Should not contain itself
    });
  });

  describe("PostRevisionService", () => {
    it("creates an auto revision from the current post snapshot", async () => {
      const tag = unwrap(
        await TagService.createTag(adminContext, { name: "revision-tag" }),
      );
      const { id } = await PostService.createEmptyPost(adminContext);

      await updatePost({
        id,
        data: {
          title: "Versioned Post",
          summary: "Snapshot summary",
          slug: "versioned-post",
          readTimeInMinutes: 3,
          contentJson: {
            type: "doc",
            content: [
              {
                type: "paragraph",
                content: [{ type: "text", text: "Hello revision history" }],
              },
            ],
          },
        },
      });
      await TagService.setPostTags(adminContext, {
        postId: id,
        tagIds: [tag.id],
      });

      const revision = unwrap(
        await PostRevisionService.createPostRevision(adminContext, {
          postId: id,
        }),
      );

      expect(revision.created).toBe(true);
      expect(revision.revision?.reason).toBe("auto");
      expect(revision.revision?.snapshotJson).toEqual({
        title: "Versioned Post",
        summary: "Snapshot summary",
        slug: "versioned-post",
        status: "draft",
        publishedAt: null,
        readTimeInMinutes: 3,
        contentJson: {
          type: "doc",
          content: [
            {
              type: "paragraph",
              content: [{ type: "text", text: "Hello revision history" }],
            },
          ],
        },
        tagIds: [tag.id],
      });
    });

    it("lists revisions in reverse chronological order", async () => {
      const { id } = await PostService.createEmptyPost(adminContext);

      await updatePost({
        id,
        data: {
          title: "First Version",
          slug: "first-version",
        },
      });
      const firstRevision = unwrap(
        await PostRevisionService.createPostRevision(adminContext, {
          postId: id,
          reason: "publish",
        }),
      );

      await updatePost({
        id,
        data: {
          title: "Second Version",
          slug: "second-version",
        },
      });
      const secondRevision = unwrap(
        await PostRevisionService.createPostRevision(adminContext, {
          postId: id,
          reason: "publish",
        }),
      );

      const revisions = await PostRevisionService.listPostRevisions(
        adminContext,
        {
          postId: id,
        },
      );

      expect(revisions).toHaveLength(2);
      expect(revisions[0]?.id).toBe(secondRevision.revision?.id);
      expect(revisions[0]?.title).toBe("Second Version");
      expect(revisions[1]?.id).toBe(firstRevision.revision?.id);
      expect(revisions[1]?.title).toBe("First Version");
    });

    it("restores a revision and creates a restore backup from the current state", async () => {
      const originalTag = unwrap(
        await TagService.createTag(adminContext, { name: "original-tag" }),
      );
      const updatedTag = unwrap(
        await TagService.createTag(adminContext, { name: "updated-tag" }),
      );
      const { id } = await PostService.createEmptyPost(adminContext);

      await updatePost({
        id,
        data: {
          title: "Original Title",
          summary: "Original Summary",
          slug: "original-title",
          contentJson: {
            type: "doc",
            content: [
              {
                type: "paragraph",
                content: [{ type: "text", text: "Original content" }],
              },
            ],
          },
        },
      });
      await TagService.setPostTags(adminContext, {
        postId: id,
        tagIds: [originalTag.id],
      });

      const originalRevision = unwrap(
        await PostRevisionService.createPostRevision(adminContext, {
          postId: id,
        }),
      );

      await updatePost({
        id,
        data: {
          title: "Updated Title",
          summary: "Updated Summary",
          slug: "updated-title",
          contentJson: {
            type: "doc",
            content: [
              {
                type: "paragraph",
                content: [{ type: "text", text: "Updated content" }],
              },
            ],
          },
        },
      });
      await TagService.setPostTags(adminContext, {
        postId: id,
        tagIds: [updatedTag.id],
      });

      const restoreResult = unwrap(
        await PostRevisionService.restorePostRevision(adminContext, {
          postId: id,
          revisionId: originalRevision.revision!.id,
        }),
      );
      await waitForBackgroundTasks(adminContext.executionCtx);

      expect(restoreResult.restored).toBe(true);
      expect(restoreResult.post.title).toBe("Original Title");
      expect(restoreResult.post.summary).toBe("Original Summary");
      expect(restoreResult.post.slug).toBe("original-title");
      expect(restoreResult.post.tags.map((tag) => tag.id)).toEqual([
        originalTag.id,
      ]);
      expect(restoreResult.post.contentJson).toEqual({
        type: "doc",
        content: [
          {
            type: "paragraph",
            content: [{ type: "text", text: "Original content" }],
          },
        ],
      });

      const revisions = await PostRevisionService.listPostRevisions(
        adminContext,
        {
          postId: id,
        },
      );
      expect(revisions).toHaveLength(2);
      expect(revisions[0]?.reason).toBe("restore_backup");
      expect(revisions[0]?.restoredFromRevisionId).toBe(
        originalRevision.revision!.id,
      );
      expect(revisions[0]?.title).toBe("Updated Title");
      expect(revisions[1]?.id).toBe(originalRevision.revision!.id);
    });

    it("does not create a restore backup when the target revision matches the current post", async () => {
      const { id } = await PostService.createEmptyPost(adminContext);

      await updatePost({
        id,
        data: {
          title: "Stable Title",
          slug: "stable-title",
        },
      });

      const revision = unwrap(
        await PostRevisionService.createPostRevision(adminContext, {
          postId: id,
        }),
      );

      const restoreResult = unwrap(
        await PostRevisionService.restorePostRevision(adminContext, {
          postId: id,
          revisionId: revision.revision!.id,
        }),
      );

      expect(restoreResult.restored).toBe(false);

      const revisions = await PostRevisionService.listPostRevisions(
        adminContext,
        {
          postId: id,
        },
      );
      expect(revisions).toHaveLength(1);
      expect(revisions[0]?.id).toBe(revision.revision?.id);
    });

    it("deletes multiple revisions for the current post only", async () => {
      const { id: firstPostId } =
        await PostService.createEmptyPost(adminContext);
      const { id: secondPostId } =
        await PostService.createEmptyPost(adminContext);

      await updatePost({
        id: firstPostId,
        data: {
          title: "First post v1",
          slug: "first-post-v1",
        },
      });
      const firstRevision = unwrap(
        await PostRevisionService.createPostRevision(adminContext, {
          postId: firstPostId,
          reason: "publish",
        }),
      );

      await updatePost({
        id: firstPostId,
        data: {
          title: "First post v2",
          slug: "first-post-v2",
        },
      });
      const secondRevision = unwrap(
        await PostRevisionService.createPostRevision(adminContext, {
          postId: firstPostId,
          reason: "publish",
        }),
      );

      await updatePost({
        id: secondPostId,
        data: {
          title: "Second post v1",
          slug: "second-post-v1",
        },
      });
      const untouchedRevision = unwrap(
        await PostRevisionService.createPostRevision(adminContext, {
          postId: secondPostId,
          reason: "publish",
        }),
      );

      const result = unwrap(
        await PostRevisionService.deletePostRevisions(adminContext, {
          postId: firstPostId,
          revisionIds: [
            firstRevision.revision!.id,
            secondRevision.revision!.id,
            untouchedRevision.revision!.id,
          ],
        }),
      );

      expect(result.deletedCount).toBe(2);
      expect(result.deletedIds.sort((a, b) => a - b)).toEqual(
        [firstRevision.revision!.id, secondRevision.revision!.id].sort(
          (a, b) => a - b,
        ),
      );

      const firstPostRevisions = await PostRevisionService.listPostRevisions(
        adminContext,
        {
          postId: firstPostId,
        },
      );
      const secondPostRevisions = await PostRevisionService.listPostRevisions(
        adminContext,
        {
          postId: secondPostId,
        },
      );

      expect(firstPostRevisions).toHaveLength(0);
      expect(secondPostRevisions).toHaveLength(1);
      expect(secondPostRevisions[0]?.id).toBe(untouchedRevision.revision!.id);
    });

    it("creates a publish revision when starting the publish workflow", async () => {
      const tag = unwrap(
        await TagService.createTag(adminContext, { name: "publish-tag" }),
      );
      const { id } = await PostService.createEmptyPost(adminContext);
      const publishedAt = new Date("2026-03-14T10:00:00.000Z");

      await updatePost({
        id,
        data: {
          title: "Published Revision",
          summary: "Before workflow",
          slug: "published-revision",
          status: "published",
          publishedAt,
          contentJson: {
            type: "doc",
            content: [
              {
                type: "paragraph",
                content: [{ type: "text", text: "Published body" }],
              },
            ],
          },
        },
      });
      await TagService.setPostTags(adminContext, {
        postId: id,
        tagIds: [tag.id],
      });

      await PostService.startPostProcessWorkflow(adminContext, {
        id,
        status: "published",
        clientToday: "2026-03-14",
      });

      const revisions = await PostRevisionService.listPostRevisions(
        adminContext,
        {
          postId: id,
        },
      );

      expect(revisions).toHaveLength(1);
      expect(revisions[0]?.reason).toBe("publish");

      const revision = await PostRevisionService.findPostRevisionById(
        adminContext,
        {
          postId: id,
          revisionId: revisions[0]!.id,
        },
      );
      expect(revision?.snapshotJson).toEqual({
        title: "Published Revision",
        summary: "Before workflow",
        slug: "published-revision",
        status: "published",
        publishedAt: publishedAt.toISOString(),
        readTimeInMinutes: 1,
        contentJson: {
          type: "doc",
          content: [
            {
              type: "paragraph",
              content: [{ type: "text", text: "Published body" }],
            },
          ],
        },
        tagIds: [tag.id],
      });
    });

    it("returns an error when restoring a revision with an invalid snapshot", async () => {
      const { id } = await PostService.createEmptyPost(adminContext);

      await updatePost({
        id,
        data: {
          title: "Current Title",
          slug: "current-title",
        },
      });

      const [invalidRevision] = await adminContext.db
        .insert(PostRevisionsTable)
        .values({
          postId: id,
          reason: "auto",
          snapshotHash: "invalid-hash",
          snapshotJson: {
            title: "Broken Snapshot",
          } as never,
        })
        .returning();

      const result = await PostRevisionService.restorePostRevision(
        adminContext,
        {
          postId: id,
          revisionId: invalidRevision.id,
        },
      );

      expect(result.error?.reason).toBe("POST_REVISION_INVALID_SNAPSHOT");
    });
  });

  describe("PostProcessWorkflow", () => {
    const step: WorkflowStep = {
      do: (async (
        _name: string,
        configOrCallback: unknown,
        maybeCallback?: unknown,
      ) => {
        const callback =
          typeof configOrCallback === "function"
            ? configOrCallback
            : maybeCallback;
        return await (callback as () => Promise<unknown>)();
      }) as WorkflowStep["do"],
      sleep: (async () => undefined) as unknown as WorkflowStep["sleep"],
      sleepUntil: (async () =>
        undefined) as unknown as WorkflowStep["sleepUntil"],
      waitForEvent: (async () =>
        undefined) as unknown as WorkflowStep["waitForEvent"],
    };

    beforeEach(async () => {
      vi.restoreAllMocks();
      adminContext = createAdminTestContext({
        executionCtx: createMockExecutionCtx(),
      });
      await seedUser(adminContext.db, adminContext.session.user);
    });

    it("日报保存不提前公开，发布后文章、雷达与订阅一起切换，撤稿立即不可见", async () => {
      const { id } = await PostService.createEmptyPost(adminContext);
      const slug = "ai-tech-news";
      const doc = (title: string) => ({
        type: "doc",
        content: [
          {
            type: "heading",
            attrs: { level: 2 },
            content: [{ type: "text", text: "2027.01.02" }],
          },
          {
            type: "bulletList",
            content: [
              {
                type: "listItem",
                content: [
                  {
                    type: "paragraph",
                    content: [
                      { type: "text", text: "[Paper] " },
                      {
                        type: "text",
                        text: title,
                        marks: [
                          {
                            type: "link",
                            attrs: { href: "https://example.org/paper" },
                          },
                        ],
                      },
                    ],
                  },
                ],
              },
            ],
          },
        ],
      });
      const workflow = Object.assign(
        Object.create(PostProcessWorkflow.prototype),
        {
          env: adminContext.env,
        },
      ) as PostProcessWorkflow;
      const publish = () =>
        workflow.run(
          {
            payload: { postId: id, isPublished: true },
          } as WorkflowEvent<{ postId: number; isPublished: boolean }>,
          step,
        );
      const read = () => PostService.findPostBySlug(adminContext, { slug });
      const radar = () => publishedTimeline(adminContext.db, slug);
      await updatePost({
        id,
        data: {
          slug,
          title: "AI 技术新闻",
          summary: "日报",
          status: "published",
          publishedAt: new Date(Date.now() - 60000),
          contentJson: doc("已发布"),
        },
      });
      await publish();
      expect((await radar())?.items[0].title).toBe("已发布");
      const html = await readEdition(adminContext.db, slug, "body", "zh");
      expect(html).toContain('data-toc-id="20270102"');
      expect(html).toContain("已发布</a>");
      expect(await readEdition(adminContext.db, slug, "cards", "zh")).toContain(
        'class="study-event"',
      );
      expect(await readEdition(adminContext.db, slug, "feed", "zh")).toContain(
        "<title><![CDATA[已发布]]></title>",
      );
      await updatePost({ id, data: { contentJson: doc("下一期") } });
      expect((await radar())?.items[0].title).toBe("已发布");
      expect((await read())?.contentJson).toEqual(doc("已发布"));
      await waitForBackgroundTasks(adminContext.executionCtx);
      await publish();
      expect((await read())?.contentJson).toEqual(doc("下一期"));
      expect(await readEdition(adminContext.db, slug, "body", "zh")).toContain(
        "下一期</a>",
      );
      expect((await radar())?.items[0].title).toBe("下一期");
      expect(
        await PostService.findPostById(adminContext, { id }),
      ).toMatchObject({ isSynced: true });
      await waitForBackgroundTasks(adminContext.executionCtx);
      await updatePost({ id, data: { status: "draft" } });
      expect(await radar()).toBeNull();
      expect(await readEdition(adminContext.db, slug, "body", "zh")).toBeNull();
      expect(await read()).toBeNull();
      await updatePost({ id, data: { status: "published" } });
      expect(
        await PostService.findPostById(adminContext, { id }),
      ).toMatchObject({ isSynced: false });
      await publish();
      expect((await radar())?.items[0].title).toBe("下一期");
    });

    it("过期的定时发布不能重建索引，步骤不存储正文", async () => {
      const { id } = await PostService.createEmptyPost(adminContext);
      const publishedAt = new Date(1700000000000);
      await updatePost({
        id,
        data: {
          status: "published",
          slug: "scheduled-news",
          title: "日报",
          publishedAt,
          summary: "摘要",
          contentJson: { type: "doc", content: [] },
        },
      });
      await preparePublished(adminContext.db, id);
      const flow = Object.assign(
        Object.create(ScheduledPublishWorkflow.prototype),
        { env: adminContext.env },
      ) as ScheduledPublishWorkflow;
      const run = async (date: Date) => {
        const results: Record<string, unknown> = {};
        await flow.run(
          {
            payload: { postId: id, publishedAt: date.toISOString() },
          } as WorkflowEvent<{ postId: number; publishedAt: string }>,
          {
            ...step,
            waitForEvent: step.waitForEvent,
            do: (async (name: string, cb: () => Promise<unknown>) => {
              results[name] = await cb();
              return results[name];
            }) as WorkflowStep["do"],
          },
        );
        return results;
      };
      expect(await run(new Date(1600000000000))).not.toHaveProperty(
        "update search index",
      );
      expect(await run(publishedAt)).toHaveProperty(
        "verify post status",
        "scheduled-news",
      );
    });

    it("发布工作流不传递整篇日报，生成后发生新编辑不标记为已同步", async () => {
      const { id } = await PostService.createEmptyPost(adminContext);
      const slug = "large-daily";
      const doc = {
        type: "doc",
        content: [
          {
            type: "paragraph",
            content: [{ type: "text", text: "新".repeat(176000) }],
          },
        ],
      };
      await updatePost({
        id,
        data: {
          slug,
          title: "日报",
          summary: "日报",
          publishedAt: new Date(),
          status: "published",
          contentJson: doc,
        },
      });
      await preparePublished(adminContext.db, id);
      const flow = Object.assign(Object.create(PostProcessWorkflow.prototype), {
        env: adminContext.env,
      }) as PostProcessWorkflow;
      const steps: WorkflowStep = {
        ...step,
        waitForEvent: step.waitForEvent,
        do: (async (name: string, cb: unknown, cb2?: unknown) => {
          const result = await ((cb2 ?? cb) as () => Promise<unknown>)();
          expect(
            new TextEncoder().encode(JSON.stringify(result)).length,
          ).toBeLessThan(1048576);
          if (name === "build public content")
            await updatePost({ id, data: { contentJson: null } });
          return result;
        }) as WorkflowStep["do"],
      };
      await flow.run(
        {
          payload: { postId: id, isPublished: true, isFuturePost: true },
        } as WorkflowEvent<{
          postId: number;
          isPublished: boolean;
          isFuturePost: boolean;
        }>,
        steps,
      );
      expect(
        (await PostService.findPostById(adminContext, { id }))?.isSynced,
      ).toBe(false);
    });

    it("rebuilds missing public content even when the sync hash matches", async () => {
      const { id } = await PostService.createEmptyPost(adminContext);
      unwrap(
        await PostService.updatePost(adminContext, {
          id,
          data: {
            title: "Workflow Snapshot",
            slug: "workflow-snapshot",
            status: "published",
            summary: "already summarized",
            publishedAt: new Date(),
            contentJson: {
              type: "doc",
              content: [
                {
                  type: "codeBlock",
                  attrs: { language: "ts" },
                  content: [{ type: "text", text: "const answer = 42;" }],
                },
              ],
            },
          },
        }),
      );

      const post = await adminContext.db.query.PostsTable.findFirst({
        where: eq(PostsTable.id, id),
        with: {
          postTags: {
            with: {
              tag: true,
            },
          },
        },
      });
      expect(post).not.toBeNull();
      const updatedAtBeforeRun = post!.updatedAt;

      await CacheService.set(
        { env: adminContext.env },
        POSTS_CACHE_KEYS.syncHash(id),
        await calculatePostHash({
          title: post!.title,
          contentJson: post!.contentJson,
          summary: post!.summary,
          tagIds: post!.postTags.map((pt) => pt.tag.id),
          slug: post!.slug,
          publishedAt: post!.publishedAt,
          readTimeInMinutes: post!.readTimeInMinutes,
        }),
      );

      const workflow = Object.assign(
        Object.create(PostProcessWorkflow.prototype),
        {
          env: adminContext.env,
        },
      ) as PostProcessWorkflow;

      await workflow.run(
        {
          payload: { postId: id, isPublished: true, isFuturePost: false },
        } as WorkflowEvent<{
          postId: number;
          isPublished: boolean;
          isFuturePost?: boolean;
        }>,
        step,
      );

      const updatedPost = await adminContext.db.query.PostsTable.findFirst({
        where: eq(PostsTable.id, id),
      });

      expect(updatedPost?.publicContentJson).toBeTruthy();
      expect(updatedPost?.updatedAt?.getTime()).toBe(
        updatedAtBeforeRun.getTime(),
      );
    });
  });

  describe("PostAutoSnapshotWorkflow", () => {
    const stepDo: WorkflowStep["do"] = (async (
      _name: string,
      configOrCallback: unknown,
      maybeCallback?: unknown,
    ) => {
      const callback =
        typeof configOrCallback === "function"
          ? configOrCallback
          : maybeCallback;
      return await (callback as () => Promise<unknown>)();
    }) as WorkflowStep["do"];

    const noopStep: WorkflowStep = {
      do: stepDo,
      sleep: (async () => undefined) as WorkflowStep["sleep"],
      sleepUntil: (async () =>
        undefined) as unknown as WorkflowStep["sleepUntil"],
      waitForEvent: (async () =>
        undefined) as unknown as WorkflowStep["waitForEvent"],
    };

    function toMsDurationLabel(duration: string): Duration {
      const normalized = duration
        .replace(" seconds", "s")
        .replace(" second", "s")
        .replace(" minutes", "m")
        .replace(" minute", "m");
      return normalized as Duration;
    }

    function createTimerStep(
      onSleep?: (sleepCalls: number) => Promise<void> | void,
    ): WorkflowStep {
      let sleepCalls = 0;

      return {
        do: stepDo,
        sleep: (async (_name: string, duration: number | string) => {
          const durationMs =
            typeof duration === "number"
              ? duration
              : ms(toMsDurationLabel(duration));

          vi.advanceTimersByTime(durationMs);
          sleepCalls += 1;
          await onSleep?.(sleepCalls);
        }) as WorkflowStep["sleep"],
        sleepUntil: noopStep.sleepUntil,
        waitForEvent: noopStep.waitForEvent,
      };
    }

    const createWorkflow = () =>
      Object.assign(Object.create(PostAutoSnapshotWorkflow.prototype), {
        env: adminContext.env,
      }) as PostAutoSnapshotWorkflow;

    beforeEach(async () => {
      vi.restoreAllMocks();
      adminContext = createAdminTestContext({
        executionCtx: createMockExecutionCtx(),
      });
      await seedUser(adminContext.db, adminContext.session.user);
    });

    afterEach(() => {
      vi.useRealTimers();
    });

    it("enqueues an auto snapshot when a post is updated", async () => {
      vi.mocked(adminContext.env.QUEUE.send).mockClear();
      const { id } = await PostService.createEmptyPost(adminContext);

      await updatePost({
        id,
        data: {
          title: "Queued Update",
          slug: "queued-update",
        },
      });
      await waitForBackgroundTasks(adminContext.executionCtx);

      expect(adminContext.env.QUEUE.send).toHaveBeenCalledWith({
        type: "POST_AUTO_SNAPSHOT",
        data: {
          postId: id,
          quietWindowSeconds: 30,
        },
      });
    });

    it("throttles duplicate auto snapshot queue messages for the same post", async () => {
      vi.mocked(adminContext.env.QUEUE.send).mockClear();
      const { id } = await PostService.createEmptyPost(adminContext);

      await updatePost({
        id,
        data: {
          title: "Throttle Once",
          slug: "throttle-once",
        },
      });
      await waitForBackgroundTasks(adminContext.executionCtx);

      await updatePost({
        id,
        data: {
          title: "Throttle Twice",
          slug: "throttle-twice",
        },
      });
      await waitForBackgroundTasks(adminContext.executionCtx);

      expect(adminContext.env.QUEUE.send).toHaveBeenCalledTimes(1);
    });

    it("enqueues an auto snapshot when post tags change", async () => {
      vi.mocked(adminContext.env.QUEUE.send).mockClear();
      const tag = unwrap(
        await TagService.createTag(adminContext, { name: "queue-tag" }),
      );
      const { id } = await PostService.createEmptyPost(adminContext);

      await TagService.setPostTags(adminContext, {
        postId: id,
        tagIds: [tag.id],
      });

      expect(adminContext.env.QUEUE.send).toHaveBeenCalledWith({
        type: "POST_AUTO_SNAPSHOT",
        data: {
          postId: id,
          quietWindowSeconds: 30,
        },
      });
    });

    it("creates an auto revision after the quiet window", async () => {
      vi.useFakeTimers();
      vi.setSystemTime(new Date("2026-03-14T10:00:00.000Z"));

      const tag = unwrap(
        await TagService.createTag(adminContext, { name: "auto-workflow-tag" }),
      );
      const { id } = await PostService.createEmptyPost(adminContext);

      await updatePost({
        id,
        data: {
          title: "Workflow Auto Revision",
          slug: "workflow-auto-revision",
          contentJson: {
            type: "doc",
            content: [
              {
                type: "paragraph",
                content: [
                  { type: "text", text: "Snapshot after quiet window" },
                ],
              },
            ],
          },
        },
      });
      await TagService.setPostTags(adminContext, {
        postId: id,
        tagIds: [tag.id],
      });

      await createWorkflow().run(
        {
          payload: { postId: id, quietWindowSeconds: 5 },
        } as WorkflowEvent<{ postId: number; quietWindowSeconds?: number }>,
        createTimerStep(),
      );

      const revisions = await PostRevisionService.listPostRevisions(
        adminContext,
        {
          postId: id,
        },
      );
      expect(revisions).toHaveLength(1);
      expect(revisions[0]?.reason).toBe("auto");
    });

    it("waits for the latest edit before creating an auto revision", async () => {
      vi.useFakeTimers();
      vi.setSystemTime(new Date("2026-03-14T10:00:00.000Z"));

      const { id } = await PostService.createEmptyPost(adminContext);

      await updatePost({
        id,
        data: {
          title: "Quiet Window Reset",
          slug: "quiet-window-reset",
        },
      });

      let sleepCalls = 0;
      const quietStep = createTimerStep(async (calls) => {
        sleepCalls = calls;
        if (sleepCalls === 1) {
          await updatePost({
            id,
            data: {
              title: "Quiet Window Reset Again",
            },
          });
        }
      });

      await createWorkflow().run(
        {
          payload: { postId: id, quietWindowSeconds: 5 },
        } as WorkflowEvent<{ postId: number; quietWindowSeconds?: number }>,
        quietStep,
      );

      const revisions = await PostRevisionService.listPostRevisions(
        adminContext,
        {
          postId: id,
        },
      );
      expect(revisions).toHaveLength(1);
      expect(revisions[0]?.title).toBe("Quiet Window Reset Again");
      expect(sleepCalls).toBeGreaterThan(1);
    });

    it("skips creating a duplicate auto revision when nothing changed", async () => {
      vi.useFakeTimers();
      vi.setSystemTime(new Date("2026-03-14T10:00:00.000Z"));

      const { id } = await PostService.createEmptyPost(adminContext);

      await updatePost({
        id,
        data: {
          title: "No Change Auto Revision",
          slug: "no-change-auto-revision",
        },
      });

      unwrap(
        await PostRevisionService.createPostRevision(adminContext, {
          postId: id,
          reason: "auto",
        }),
      );

      await createWorkflow().run(
        {
          payload: { postId: id, quietWindowSeconds: 5 },
        } as WorkflowEvent<{ postId: number; quietWindowSeconds?: number }>,
        createTimerStep(),
      );

      const revisions = await PostRevisionService.listPostRevisions(
        adminContext,
        {
          postId: id,
        },
      );
      expect(revisions).toHaveLength(1);
    }, 15000);
  });
});

import { publishedPapers, savePaper } from "@/features/research/catalog";

it("题录只随公开论文展示，编辑可更新，不会把草稿和私有笔记发到论文库", async () => {
  const ctx = createAdminTestContext();
  const [post] = await ctx.db
    .insert(PostsTable)
    .values({
      title: "Sample",
      slug: "sample-paper",
      status: "published",
      publishedAt: new Date(),
    })
    .returning();
  const [tag] = await ctx.db
    .insert(TagsTable)
    .values({ name: "论文阅读" })
    .returning();
  await ctx.db.insert(PostTagsTable).values({ postId: post.id, tagId: tag.id });
  expect((await publishedPapers(ctx.db))[0].record).toBeNull();
  const record = {
    title: "Original",
    short: "RF",
    year: 2026,
    authors: ["Author"],
    venue: "arXiv",
    arxiv: "2604.10183v1",
  };
  await savePaper(ctx.db, post.id, record);
  expect(await publishedPapers(ctx.db)).toMatchObject([{ record }]);
  await ctx.db.update(PostsTable).set({ status: "draft" });
  expect(await publishedPapers(ctx.db)).toEqual([]);
});

import { publishedTimeline } from "@/features/research/catalog";

it("时间线和订阅仅返回已到发布时间的专题条目，不下发原文", async () => {
  const { db } = createAdminTestContext();
  const slug = "ai-tech-news";
  const [{ id }] = await db
    .insert(PostsTable)
    .values({ title: "News", slug, status: "draft", publishedAt: new Date() })
    .returning();
  expect(await publishedTimeline(db, slug)).toBeNull();
  await db
    .update(PostsTable)
    .set({ status: "published", publishedAt: new Date(Date.now() + 100000) });
  await preparePublished(db, id);
  expect(await publishedTimeline(db, slug)).toBeNull();
  await db
    .update(PostsTable)
    .set({ publishedAt: new Date(Date.now() - 100000) });
  expect(await publishedTimeline(db, slug)).toEqual({
    slug,
    title: "News",
    items: [],
  });
  await db.update(PostsTable).set({ slug: "ordinary" });
  expect(await publishedTimeline(db, "ordinary")).toBeNull();
});

it("雷达深链只返回选定条目，订阅仍完整；撤稿后不可读", async () => {
  const { db } = createAdminTestContext();
  const slug = "ai-tech-news";
  const [{ id }] = await db
    .insert(PostsTable)
    .values({
      slug,
      title: "News",
      status: "published",
      publishedAt: new Date(Date.now() - 60000),
      contentJson: {
        type: "doc",
        content: [
          {
            type: "heading",
            attrs: { level: 2 },
            content: [{ type: "text", text: "2027.01.01" }],
          },
          {
            type: "bulletList",
            content: ["A", "B"].map((text) => ({
              type: "listItem",
              content: [
                {
                  type: "paragraph",
                  content: [
                    { type: "text", text: "[Paper] " },
                    {
                      type: "text",
                      text,
                      marks: [
                        {
                          type: "link",
                          attrs: { href: "https://example.org/" + text },
                        },
                      ],
                    },
                  ],
                },
              ],
            })),
          },
        ],
      },
    })
    .returning();
  await preparePublished(db, id);
  const feed = await publishedTimeline(db, slug);
  expect(feed?.items.map((x) => x.title)).toEqual(["A", "B"]);
  const second = feed!.items[1];
  expect((await publishedTimeline(db, slug, second.id))?.items).toEqual([
    second,
  ]);
  expect((await publishedTimeline(db, slug, "entry-missing"))?.items).toEqual(
    [],
  );
  expect((await publishedTimeline(db, slug))?.items).toHaveLength(2);
  await db.update(PostsTable).set({ contentJson: null });
  await preparePublished(db, id);
  expect((await publishedTimeline(db, slug, second.id))?.items).toEqual([]);
  await db.update(PostsTable).set({ status: "draft" });
  expect(await publishedTimeline(db, slug, second.id)).toBeNull();
});

import { publishedRadar } from "@/features/research/catalog";
import siteDocumentsRoute from "@/features/site-documents/api/hono/site-documents.route";

it("追踪总览只出现当前已发布成果，按对象可查历史，撤稿同步移除", async () => {
  const { db, env } = createAdminTestContext();
  const [{ id }] = await db
    .insert(PostsTable)
    .values({
      slug: "ai-tech-news",
      title: "AI",
      status: "published",
      publishedAt: new Date(Date.now() - 60000),
      contentJson: {
        type: "doc",
        content: [
          {
            type: "heading",
            attrs: { level: 4 },
            content: [{ type: "text", text: "2026.12.31" }],
          },
          {
            type: "bulletList",
            content: [
              {
                type: "listItem",
                content: [
                  {
                    type: "paragraph",
                    content: [
                      { type: "text", text: "[Project] " },
                      {
                        type: "text",
                        text: "DeepSeek 开源 DeepEP",
                        marks: [
                          {
                            type: "link",
                            attrs: {
                              href: "https://github.com/deepseek-ai/DeepEP",
                            },
                          },
                        ],
                      },
                      { type: "text", text: "：公开 MoE 通信代码。" },
                    ],
                  },
                ],
              },
            ],
          },
        ],
      },
    })
    .returning();
  await preparePublished(db, id);
  expect((await publishedRadar(db, {})).items).toMatchObject([
    { slug: "ai-tech-news", title: "DeepSeek 开源 DeepEP", owner: "deepep" },
  ]);
  expect(
    (await publishedRadar(db, { subject: "deepseek" })).items,
  ).toHaveLength(1);
  expect((await publishedRadar(db, { subject: "openai" })).items).toEqual([]);
  await db.insert(PostsTable).values([
    {
      slug: "deep-note",
      title: "DeepSeek 复现手记",
      status: "published",
      publishedAt: new Date(Date.now() - 60000),
    },
    { slug: "other", title: "DeepSeek 尚未公开", status: "draft" },
    {
      slug: "later",
      title: "DeepSeek 定时文章",
      status: "published",
      publishedAt: new Date(Date.now() + 3600000),
    },
  ]);
  expect((await publishedRadar(db, { subject: "deepseek" })).notes).toEqual([
    { title: "DeepSeek 复现手记", slug: "deep-note" },
  ]);
  expect(
    (await publishedRadar(db, { following: ["deepseek", "deepep"] })).items,
  ).toHaveLength(1);
  expect(
    (await publishedRadar(db, { week: "2026-12-28" })).reports,
  ).toMatchObject([
    {
      slug: "ai-tech-news",
      total: 1,
      picks: [{ title: "DeepSeek 开源 DeepEP" }],
    },
  ]);
  const feed = async (id: string) =>
    siteDocumentsRoute.fetch(
      new Request("https://example.org/feeds/radar/" + id + ".xml"),
      env,
    );
  const xml = await (await feed("deepseek")).text();
  expect(xml).toContain("/radar?topic=ai-tech-news");
  expect(xml).toContain("DeepSeek 开源 DeepEP");
  expect((await feed("unknown")).status).toBe(404);
  expect(await (await feed("openai")).text()).not.toContain("DeepEP");
  await db.update(PostsTable).set({ status: "draft" });
  expect(await (await feed("deepseek")).text()).not.toContain("DeepEP");
  expect((await publishedRadar(db, {})).items).toEqual([]);
  expect((await publishedRadar(db, { subject: "deepseek" })).items).toEqual([]);
});
