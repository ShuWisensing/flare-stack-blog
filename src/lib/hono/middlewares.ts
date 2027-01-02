import { sql } from "drizzle-orm";
import type { Context } from "hono";
import { createMiddleware } from "hono/factory";
import { buildPostWhereClause } from "@/features/posts/data/helper";
import { series } from "@/features/research/timeline";
import { getAuth } from "@/lib/auth/auth.server";
import { CACHE_CONTROL } from "@/lib/constants";
import { getDb } from "@/lib/db";
import type { Duration } from "@/lib/duration";
import { serverEnv } from "@/lib/env/server.env";
import { verifyTurnstileToken } from "@/lib/turnstile";
import { getLocale } from "@/paraglide/runtime";
import { isPathValid } from "./path-manifest.generated";

declare module "hono" {
  interface ContextVariableMap {
    db: ReturnType<typeof getDb>;
    auth: ReturnType<typeof getAuth>;
  }
}

export const baseMiddleware = createMiddleware<{ Bindings: Env }>(
  async (c, next) => {
    const db = getDb(c.env);
    const auth = getAuth({ db, env: c.env });
    c.set("db", db);
    c.set("auth", auth);
    return next();
  },
);

const tryCacheResponse = (c: Context, cache: Cache) => {
  let strategy:
    | typeof CACHE_CONTROL.notFound
    | typeof CACHE_CONTROL.serverError
    | typeof CACHE_CONTROL.forbidden
    | null = null;
  if (c.res.status === 404) {
    strategy = CACHE_CONTROL.notFound;
  } else if (c.res.status >= 500) {
    strategy = CACHE_CONTROL.serverError;
  }
  if (strategy) {
    Object.entries(strategy).forEach(([k, v]) => {
      c.res.headers.set(k, v);
    });
  }

  const resCacheControl = c.res.headers.get("Cache-Control");
  const hasSetCookie = c.res.headers.has("Set-Cookie");

  const isStatusCacheable =
    c.res.status === 200 || c.res.status === 404 || c.res.status >= 500;

  const isCacheable =
    isStatusCacheable &&
    !hasSetCookie &&
    resCacheControl &&
    !resCacheControl.includes("no-store") &&
    !resCacheControl.includes("no-cache") &&
    !resCacheControl.includes("private");

  if (!isCacheable) return;

  const responseToCache = c.res.clone();
  c.executionCtx.waitUntil(
    cache.put(c.req.raw, responseToCache).catch(() => {}),
  );
};

// 公开版本号与正文同批写入。先在 D1 校验可见性，不能仅凭 URL 或浏览器的旧 ETag 返回页面。
const editionCache = createMiddleware<{ Bindings: Env }>(async (c, next) => {
  const url = new URL(c.req.url);
  const radar = url.pathname === "/radar";
  const match = /^\/(post|api\/post|feeds)\/([^/]+)$/.exec(url.pathname);
  if (
    (!radar && (!match || url.search)) ||
    c.req.header("authorization") ||
    c.req.header("range")
  )
    return next();
  const feed = match?.[1] === "feeds";
  const html = radar || match?.[1] === "post";
  if (
    html &&
    c.req
      .header("cookie")
      ?.split(";")
      .some((k) => k.trim() && !k.trim().startsWith("LOCALE="))
  )
    return next();
  let slug: string;
  if (radar) {
    if (
      url.search &&
      (url.searchParams.size !== 1 || !url.searchParams.has("topic"))
    )
      return next();
    slug = url.searchParams.get("topic") ?? series[0].slug;
  } else {
    if (!match || (feed && !match[2].endsWith(".xml"))) return next();
    slug = feed ? match[2].slice(0, -4) : match[2];
  }
  if ((feed || radar) && !series.some((t) => t.slug === slug)) return next();
  const visible =
    feed || radar
      ? sql`posts.status='published' AND posts.published_at<=unixepoch()`
      : buildPostWhereClause({ publicOnly: true });
  const version = await getDb(c.env).get<{
    revision: string;
  }>(sql`SELECT json_extract(payload, '$.revision') AS revision
    FROM posts JOIN public_editions e ON posts.id=e.post_id WHERE posts.slug=${slug} AND e.kind='article' AND ${visible}`);
  if (!version?.revision) return next();
  const etag = '"' + version.revision + '"';
  // 压缩后的订阅可能使用弱标识，GET 重验时依然对应同一个发布版本。
  if (
    feed &&
    c.req
      .header("if-none-match")
      ?.split(",")
      .some((value) => value.trim().replace(/^W\//, "") === etag)
  )
    return new Response(null, {
      status: 304,
      headers: {
        ETag: etag,
        "Cache-Control": "public, max-age=0, must-revalidate",
      },
    });
  url.searchParams.set("edition", version.revision);
  if (html) url.searchParams.set("locale", getLocale());
  const cache = (caches as unknown as { default: Cache }).default;
  const hit = await cache.match(url.href);
  if (hit) {
    const response = new Response(hit.body, hit);
    response.headers.set(
      "Cache-Control",
      CACHE_CONTROL.public["Cache-Control"],
    );
    response.headers.set("X-Edition-Cache", "hit");
    return response;
  }
  await next();
  const h = c.res.headers;
  if (
    c.res.status !== 200 ||
    h.has("Set-Cookie") ||
    !h.get("Cache-Control")?.startsWith("public") ||
    (html && !h.has("X-Public-Edition"))
  )
    return;
  if (feed) h.set("ETag", etag);
  h.set("X-Edition-Cache", "miss");
  h.delete("CDN-Cache-Control");
  const copy = c.res.clone();
  copy.headers.set("Cache-Control", "public, max-age=3600");
  c.executionCtx.waitUntil(cache.put(url.href, copy));
});

export const cacheMiddleware = createMiddleware<{ Bindings: Env }>(
  async (c, next) => {
    if (c.req.method !== "GET") {
      return next();
    }

    const path = c.req.path;

    if (/^\/(?:post\/|api\/post\/|radar\/?$|feeds\/)/.test(path))
      return editionCache(c, next);

    // 排除需要 session 的 API（如 /api/auth, /api/send）
    // 但包含 public API（/api/posts, /api/post, /api/tags, /api/search）
    const EXCLUDED_PREFIXES = ["/api/auth", "/api/send"];
    if (EXCLUDED_PREFIXES.some((prefix) => path.startsWith(prefix))) {
      return next();
    }

    // 缓存响应逻辑
    const cache = (caches as unknown as { default: Cache }).default;

    const cachedResponse = await cache.match(c.req.raw);
    if (cachedResponse) {
      // 边缘命中可能延长浏览器缓存，导致旧 HTML 引用已下线的脚本。304 可没有 Content-Type。
      const headers = cachedResponse.headers;
      if (
        headers.get("CDN-Cache-Control") ===
          CACHE_CONTROL.public["CDN-Cache-Control"] &&
        (cachedResponse.status === 304 ||
          headers.get("Content-Type")?.startsWith("text/html"))
      ) {
        const page = new Response(cachedResponse.body, cachedResponse);
        page.headers.set(
          "Cache-Control",
          CACHE_CONTROL.public["Cache-Control"],
        );
        return page;
      }
      return cachedResponse;
    }

    await next();

    tryCacheResponse(c, cache);
  },
);

const SHIELD_ALLOWED_PATHS = new Set([
  "/atom.xml",
  "/feed.json",
  "/robots.txt",
  "/rss.xml",
  "/site.webmanifest",
  "/sitemap.xml",
]);

interface RateLimitOptions {
  capacity: number;
  interval: Duration;
  identifier: string | ((c: Context) => string | undefined);
}

export const rateLimitMiddleware = (options: RateLimitOptions) =>
  createMiddleware<{ Bindings: Env }>(async (c, next) => {
    const identifier =
      typeof options.identifier === "function"
        ? options.identifier(c)
        : options.identifier;
    const id = c.env.RATE_LIMITER.idFromName(identifier ?? "unknown");
    const rateLimiter = c.env.RATE_LIMITER.get(id);

    const result = await rateLimiter.checkLimit({
      capacity: options.capacity,
      interval: options.interval,
    });

    if (!result.allowed) {
      c.res.headers.set("Retry-After", result.retryAfterMs.toString());
      return c.json(
        {
          code: "RATE_LIMITED",
          message: "Too Many Requests",
          retryAfterMs: result.retryAfterMs,
        },
        429,
      );
    }

    return next();
  });

export const shieldMiddleware = createMiddleware(async (c, next) => {
  if (serverEnv(c.env).ENVIRONMENT === "dev") return next();

  const path = c.req.path;

  if (
    // 静态资源
    path.startsWith("/assets/") ||
    path.startsWith("/favicon") ||
    SHIELD_ALLOWED_PATHS.has(path) ||
    path.startsWith("/apple-touch-icon") ||
    path.startsWith("/web-app-manifest") ||
    // Server Function
    path.startsWith("/_serverFn/")
  ) {
    return next();
  }

  if (isPathValid(path)) {
    return next();
  }
  const response = c.text("Not Found", 404);
  // 只缓存 Shield 拦截的 404，保护正常 404
  Object.entries(CACHE_CONTROL.notFound).forEach(([k, v]) => {
    response.headers.set(k, v);
  });
  return response;
});

/* ======================= Turnstile ====================== */
export const turnstileMiddleware = createMiddleware<{ Bindings: Env }>(
  async (c, next) => {
    const secretKey = serverEnv(c.env).TURNSTILE_SECRET_KEY;
    if (!secretKey) return next(); // 未配置则跳过验证

    const token = c.req.header("X-Turnstile-Token");
    if (!token) {
      return c.json(
        {
          code: "TURNSTILE_MISSING_TOKEN",
          message: "Missing Turnstile token",
        },
        400,
      );
    }

    const result = await verifyTurnstileToken({ secretKey, token });

    if (!result.success) {
      return c.json(
        {
          code: "TURNSTILE_VERIFICATION_FAILED",
          message: "Turnstile verification failed",
        },
        403,
      );
    }

    return next();
  },
);
