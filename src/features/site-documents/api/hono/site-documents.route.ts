import { Hono } from "hono";
import { readEdition } from "@/features/posts/services/public-edition";
import { publishedRadar } from "@/features/research/catalog";
import { bySubject } from "@/features/research/subjects";
import { series } from "@/features/research/timeline";
import { subjectFeed } from "@/features/research/topic-feed";
import { getDb } from "@/lib/db";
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

app.get("/feeds/radar/:file", async (c) => {
  const file = c.req.param("file");
  const subject = file.endsWith(".xml") && bySubject.get(file.slice(0, -4));
  if (!subject) return c.notFound();
  const { items } = await publishedRadar(getDb(c.env), {
    subject: subject.id,
    feed: true,
  });
  return createCachedResponse(
    subjectFeed(
      new URL(c.req.url).origin,
      subject.id,
      subject.name,
      items.slice(0, 30),
    ),
    "application/rss+xml; charset=utf-8",
    "public, max-age=0, must-revalidate",
  );
});

app.get("/feeds/:file", async (c) => {
  const topic = series.find((t) => t.slug + ".xml" === c.req.param("file"));
  if (!topic) return c.notFound();
  const feed = await readEdition(getDb(c.env), topic.slug, "feed", "zh");
  if (feed === null) return c.notFound();
  if (!feed) return c.text("No dated entries", 422);
  return createCachedResponse(
    feed,
    "application/rss+xml; charset=utf-8",
    "public, max-age=0, must-revalidate",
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
