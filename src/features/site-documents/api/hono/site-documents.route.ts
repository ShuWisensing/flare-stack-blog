import { Hono } from "hono";
import { publishedTimeline } from "@/features/research/catalog";
import { series } from "@/features/research/timeline";
import { topicFeed } from "@/features/research/topic-feed";
import { getDb } from "@/lib/db";
import { serverEnv } from "@/lib/env/server.env";
import { getExecutionContext } from "@/lib/hono/helper";
import {
  buildAtomXml,
  buildFeedJson,
  buildRobotsTxt,
  buildRssXml,
  buildSitemapXml,
  buildWebManifest,
  SITE_DOCUMENT_CACHE_CONTROL,
} from "../../service/site-documents.service";

const app = new Hono<{ Bindings: Env }>();

app.get("/feeds/:file", async (c) => {
  const topic = series.find((t) => t.slug + ".xml" === c.req.param("file"));
  if (!topic) return c.notFound();
  const post = await publishedTimeline(getDb(c.env), topic.slug);
  if (!post) return c.notFound();
  const rows = post.items;
  if (!rows.length) return c.text("No dated entries", 422);
  const env = serverEnv(c.env);
  const origin =
    env.ENVIRONMENT === "dev"
      ? new URL(c.req.url).origin
      : "https://" + env.DOMAIN;
  return createCachedResponse(
    topicFeed(origin, topic.slug, post.title, rows),
    "application/rss+xml; charset=utf-8",
    "public, max-age=300",
  );
});

type AsyncDocumentBuilder = (
  env: Env,
  executionCtx: ExecutionContext<unknown>,
) => Promise<string>;

type SyncDocumentBuilder = (env: Env) => string;

interface AsyncDocumentRouteDefinition {
  path: string;
  contentType: string;
  cacheControl: string;
  build: AsyncDocumentBuilder;
}

interface SyncDocumentRouteDefinition {
  path: string;
  contentType: string;
  cacheControl: string;
  build: SyncDocumentBuilder;
}

function createCachedResponse(
  body: BodyInit | null,
  contentType: string,
  cacheControl: string,
) {
  return new Response(body, {
    headers: {
      "Content-Type": contentType,
      "Cache-Control": cacheControl,
    },
  });
}

function createHeadResponse(contentType: string, cacheControl: string) {
  return createCachedResponse(null, contentType, cacheControl);
}

function registerAsyncDocumentRoute(definition: AsyncDocumentRouteDefinition) {
  app.get(definition.path, async (c) => {
    const body = await definition.build(c.env, getExecutionContext(c));
    return createCachedResponse(
      body,
      definition.contentType,
      definition.cacheControl,
    );
  });

  app.on("HEAD", definition.path, () =>
    createHeadResponse(definition.contentType, definition.cacheControl),
  );
}

function registerSyncDocumentRoute(definition: SyncDocumentRouteDefinition) {
  app.get(definition.path, (c) =>
    createCachedResponse(
      definition.build(c.env),
      definition.contentType,
      definition.cacheControl,
    ),
  );

  app.on("HEAD", definition.path, () =>
    createHeadResponse(definition.contentType, definition.cacheControl),
  );
}

const asyncDocumentRoutes = [
  {
    path: "/feed.json",
    contentType: "application/feed+json; charset=utf-8",
    cacheControl: SITE_DOCUMENT_CACHE_CONTROL.feed,
    build: buildFeedJson,
  },
  {
    path: "/rss.xml",
    contentType: "application/rss+xml; charset=utf-8",
    cacheControl: SITE_DOCUMENT_CACHE_CONTROL.feed,
    build: buildRssXml,
  },
  {
    path: "/atom.xml",
    contentType: "application/atom+xml; charset=utf-8",
    cacheControl: SITE_DOCUMENT_CACHE_CONTROL.feed,
    build: buildAtomXml,
  },
  {
    path: "/site.webmanifest",
    contentType: "application/manifest+json; charset=utf-8",
    cacheControl: SITE_DOCUMENT_CACHE_CONTROL.manifest,
    build: buildWebManifest,
  },
] satisfies AsyncDocumentRouteDefinition[];

const derivedAsyncDocumentRoutes = [
  {
    path: "/sitemap.xml",
    contentType: "application/xml; charset=utf-8",
    cacheControl: SITE_DOCUMENT_CACHE_CONTROL.sitemap,
    build: async (env: Env, _executionCtx: ExecutionContext<unknown>) =>
      buildSitemapXml(env),
  },
] satisfies AsyncDocumentRouteDefinition[];

const syncDocumentRoutes = [
  {
    path: "/robots.txt",
    contentType: "text/plain; charset=utf-8",
    cacheControl: SITE_DOCUMENT_CACHE_CONTROL.robots,
    build: buildRobotsTxt,
  },
] satisfies SyncDocumentRouteDefinition[];

asyncDocumentRoutes.forEach(registerAsyncDocumentRoute);
derivedAsyncDocumentRoutes.forEach(registerAsyncDocumentRoute);
syncDocumentRoutes.forEach(registerSyncDocumentRoute);

export default app;
