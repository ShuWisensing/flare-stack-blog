import { getByID, insert, search as oramaSearch, remove } from "@orama/orama";
import { and, eq, lte } from "drizzle-orm";
import { getPostCategory } from "@/features/posts/utils/category";
import { convertToPlainText, slugify } from "@/features/posts/utils/content";
import { createMyDb } from "@/features/search/model/schema";
import {
  getOramaDb,
  getOramaMeta,
  persistOramaDb,
} from "@/features/search/model/store";
import type {
  DeleteSearchDocInput,
  SearchQueryInput,
  UpsertSearchDocInput,
} from "@/features/search/search.schema";
import {
  buildSnippet,
  getMatchedTerms,
} from "@/features/search/utils/search.utils";
import { PostsTable } from "@/lib/db/schema";

export const SNIPPET_SLICE = 200;
export const SNIPPET_CONTEXT = 60;
export const SCAN_LIMIT = 10000;
export const FUZZY_MAX_DISTANCE = 1;

type Section = { id: string; text: string; offset: number };

export function indexDocument(data: UpsertSearchDocInput) {
  const sections: Section[] = [];
  const blocks: string[] = [];
  let offset = 0;
  for (const node of data.contentJson?.content ?? []) {
    const text = convertToPlainText(node);
    if (!text) continue;
    if (node.type === "heading")
      sections.push({ id: slugify(text), text, offset });
    blocks.push(text);
    offset += text.length + 1;
  }
  const content = blocks.join("\n");
  return {
    id: String(data.id),
    slug: data.slug,
    title: data.title,
    category: getPostCategory({
      title: data.title,
      tags: (data.tags ?? []).map((name) => ({ name })),
    }),
    tags: data.tags ?? [],
    summary: data.summary?.trim()
      ? data.summary
      : content.slice(0, SNIPPET_SLICE),
    content,
    sections,
  };
}

function sectionHits(
  { content, sections }: ReturnType<typeof indexDocument>,
  query: string,
) {
  const results = [];
  const needle = query.toLowerCase();
  for (const [i, { id, text, offset }] of sections.entries()) {
    const body = content.slice(offset, sections[i + 1]?.offset);
    if (!body.toLowerCase().includes(needle)) continue;
    results.push({
      id,
      text,
      snippet: buildSnippet({
        text: body,
        terms: [query],
        fallbackTerm: query,
      }),
    });
    if (results.length === 3) break;
  }
  return results;
}

export async function search(context: DbContext, data: SearchQueryInput) {
  const db = await getOramaDb(context.env);
  const result = await oramaSearch(db, {
    term: data.q,
    where: data.category ? { category: { eq: data.category } } : undefined,
    limit: Math.min(data.limit, 25),
  });

  return result.hits.map((hit) => {
    const { document, score } = hit;
    const titleHighlight = buildSnippet({
      text: document.title,
      terms: getMatchedTerms(hit, "title"),
      fallbackTerm: data.q,
    });
    const summaryHighlight = buildSnippet({
      text: document.summary,
      terms: getMatchedTerms(hit, "summary"),
      fallbackTerm: data.q,
    });
    const contentHighlight = buildSnippet({
      text: document.content,
      terms: getMatchedTerms(hit, "content"),
      fallbackTerm: data.q,
    });

    return {
      post: {
        id: document.id,
        slug: document.slug,
        title: document.title,
        summary: document.summary,
        tags: document.tags,
      },
      score,
      matches: {
        title: titleHighlight,
        summary: summaryHighlight,
        contentSnippet: contentHighlight,
        sections: sectionHits(
          document as ReturnType<typeof indexDocument>,
          data.q,
        ),
      },
    };
  });
}

export async function upsert(
  context: { env: Env },
  data: UpsertSearchDocInput,
) {
  const db = await getOramaDb(context.env, "write");

  if (getByID(db, String(data.id))) await remove(db, String(data.id));
  await insert(db, indexDocument(data));
  await persistOramaDb(context.env, db);
  return { id: data.id };
}

export async function deleteIndex(
  context: { env: Env },
  data: DeleteSearchDocInput,
) {
  const db = await getOramaDb(context.env);
  await remove(db, data.id.toString());
  await persistOramaDb(context.env, db);
  return { id: data.id };
}

export async function rebuildIndex(context: DbContext) {
  const { env, db } = context;
  const start = Date.now();
  console.log("[search] Start backfilling index...");

  const searchDb = await createMyDb();

  const posts = await db.query.PostsTable.findMany({
    where: and(
      eq(PostsTable.status, "published"),
      lte(PostsTable.publishedAt, new Date()),
    ),
    with: {
      postTags: {
        with: {
          tag: true,
        },
      },
    },
  });

  for (const post of posts) {
    if (!post.title || !post.slug) continue;
    await insert(
      searchDb,
      indexDocument({ ...post, tags: post.postTags.map((pt) => pt.tag.name) }),
    );
  }

  await persistOramaDb(env, searchDb);

  const duration = Date.now() - start;
  console.log(`[search] Indexed ${posts.length} posts in ${duration}ms`);

  return { indexed: posts.length, duration };
}

export async function getIndexVersion(context: DbContext) {
  return await getOramaMeta(context.env);
}
