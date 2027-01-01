import { createExecutionContext, env } from "cloudflare:test";
import { Hono } from "hono";
import { expect, it } from "vitest";
import { CACHE_CONTROL } from "@/lib/constants";
import { cacheMiddleware } from "./middlewares";

const app = new Hono<{ Bindings: Env }>();
app.get("*", cacheMiddleware, (c) => c.text("miss", 418));

const cache = (caches as unknown as { default: Cache }).default;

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
