import {
  createExecutionContext,
  env,
  waitOnExecutionContext,
} from "cloudflare:test";
import { Hono } from "hono";
import { expect, it } from "vitest";
import { publishEdition } from "@/features/posts/services/public-edition";
import siteDocumentsRoute from "@/features/site-documents/api/hono/site-documents.route";
import { CACHE_CONTROL } from "@/lib/constants";
import { getDb } from "@/lib/db";
import { PostsTable } from "@/lib/db/schema";
import { cacheMiddleware } from "./middlewares";

const app = new Hono<{ Bindings: Env }>();
app.get("*", cacheMiddleware, (c) => c.text("miss", 418));

const cache = (caches as unknown as { default: Cache }).default;

it("订阅按公开版本复用，更新与撤稿后旧标识不能命中", async () => {
  const db = getDb(env);
  const [post] = await db
    .insert(PostsTable)
    .values({
      slug: "ai-tech-news",
      title: "日报",
      publishedAt: new Date(Date.now() - 60000),
      status: "published",
    })
    .returning();
  const publish = async (title: string) => {
    const doc = {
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
                          attrs: { href: "https://example.org" },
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
    };
    await db.update(PostsTable).set({ contentJson: doc });
    await publishEdition(
      db,
      { ...post, contentJson: doc },
      doc,
      "https://example.com",
    );
  };
  const router = new Hono<{ Bindings: Env }>()
    .get("*", cacheMiddleware)
    .route("/", siteDocumentsRoute);
  const read = async (etag?: string) => {
    const ctx = createExecutionContext();
    const r = await router.fetch(
      new Request("https://example.com/feeds/ai-tech-news.xml", {
        headers: etag ? { "If-None-Match": etag } : {},
      }),
      env,
      ctx,
    );
    const text = await r.text();
    await waitOnExecutionContext(ctx);
    return {
      text,
      status: r.status,
      etag: r.headers.get("ETag"),
      cache: r.headers.get("X-Edition-Cache"),
    };
  };
  await publish("上一期");
  const first = await read();
  expect(first.text).toContain("上一期");
  expect(first.etag).toBeTruthy();
  expect((await read()).cache).toBe("hit");
  expect((await read(first.etag!)).status).toBe(304);
  expect((await read("W/" + first.etag)).status).toBe(304);
  const page = new Hono<{ Bindings: Env }>().get("*", cacheMiddleware, (c) => {
    c.header("X-Public-Edition", "prerendered");
    c.header("Cache-Control", "public, max-age=0, must-revalidate");
    return c.html("<main>专题</main>");
  });
  const hit = async (cookie: string) => {
    const ctx = createExecutionContext();
    const r = await page.fetch(
      new Request("https://example.com/radar?topic=ai-tech-news", {
        headers: { cookie },
      }),
      env,
      ctx,
    );
    await r.text();
    await waitOnExecutionContext(ctx);
    return r.headers.get("X-Edition-Cache");
  };
  expect(await hit("")).toBe("miss");
  expect(await hit("")).toBe("hit");
  expect(await hit("better-auth.session_token=local")).toBeNull();
  await publish("今天");
  expect(await hit("")).toBe("miss");
  const next = await read(first.etag!);
  expect(next.text).toContain("今天");
  expect(next.etag).not.toBe(first.etag);
  await db.update(PostsTable).set({ status: "draft" });
  expect(await hit("")).toBeNull();
  expect((await read(next.etag!)).status).toBe(404);
});

it.each([
  200, 304,
])("公开 HTML 命中缓存返回 %i 时仍要求浏览器重验", async (status) => {
  const url = "https://example.com/projects";
  const etag = '"release-1"';
  await cache.put(
    url,
    new Response("<main>项目</main>", {
      headers: {
        ...CACHE_CONTROL.public,
        "Content-Type": "text/html; charset=utf-8",
        "Cache-Control": "public, must-revalidate, max-age=14400",
        ETag: etag,
      },
    }),
  );
  const request = new Request(url);
  if (status === 304) request.headers.set("If-None-Match", etag);
  const res = await app.fetch(request, env, createExecutionContext());
  expect(res.status).toBe(status);
  expect(res.headers.get("ETag")).toBe(etag);
  expect(await res.text()).toBe(status === 200 ? "<main>项目</main>" : "");
  expect(res.headers.get("Cache-Control")).toBe(
    CACHE_CONTROL.public["Cache-Control"],
  );
});

it("静态资源命中缓存仍保持长期缓存", async () => {
  const url = "https://example.com/images/avatar.png";
  await cache.put(
    url,
    new Response("image", {
      headers: { ...CACHE_CONTROL.immutable, "Content-Type": "image/png" },
    }),
  );
  const res = await app.fetch(new Request(url), env, createExecutionContext());
  expect(await res.text()).toBe("image");
  expect(res.headers.get("Cache-Control")).toBe(
    CACHE_CONTROL.immutable["Cache-Control"],
  );
});
