import { and, desc, eq, lte, sql } from "drizzle-orm";
import { PAPER_TAG_NAME } from "@/features/posts/utils/category";
import type { DB } from "@/lib/db";
import {
  PaperRecordsTable,
  PostsTable,
  PostTagsTable,
  PublicEditionsTable,
  TagsTable,
} from "@/lib/db/schema";
import { getLocale } from "@/paraglide/runtime";
import { type Paper, paperSchema } from "./papers";
import { type EventEntry, series } from "./timeline";

export async function publishedTimeline(
  db: DB,
  slug: string,
  entry?: string,
  edition?: { html: string },
) {
  if (!series.some((topic) => topic.slug === slug)) return null;
  const data = PublicEditionsTable.payload;
  // 用固定的 JSON 路径读取单条，深链不传整份专题给 Worker。
  const selected =
    entry && /^entry-[0-9a-z]+-[0-9a-z]+$/.test(entry)
      ? sql<string | null>`json_extract(${data}, ${"$.items." + entry})`
      : sql<null>`null`;
  const [post] = await db
    .select({
      title: sql<string>`json_extract(${data}, '$.title')`,
      cards:
        edition && !entry
          ? sql<string>`(select payload from public_editions c where c.post_id=posts.id and c.kind=${"cards:" + getLocale()})`
          : sql<null>`null`,
      rows: entry ? selected : sql<string>`json_extract(${data}, '$.items')`,
    })
    .from(PostsTable)
    .innerJoin(
      PublicEditionsTable,
      eq(PublicEditionsTable.postId, PostsTable.id),
    )
    .where(
      and(
        eq(PublicEditionsTable.kind, "radar"),
        eq(PostsTable.slug, slug),
        eq(PostsTable.status, "published"),
        lte(PostsTable.publishedAt, new Date()),
      ),
    )
    .limit(1);
  if (!post) return null;
  if (edition && !entry) {
    if (post.cards === null) throw new Error("缺少公开雷达首屏");
    edition.html = post.cards;
  }
  const items: EventEntry[] =
    post.rows === null
      ? []
      : entry
        ? [JSON.parse(post.rows)]
        : Object.values(JSON.parse(post.rows));
  return { slug, title: post.title, items };
}

export async function publishedPapers(db: DB) {
  const rows = await db
    .select({
      id: PostsTable.id,
      title: PostsTable.title,
      slug: PostsTable.slug,
      summary: PostsTable.summary,
      publishedAt: PostsTable.publishedAt,
      record: PaperRecordsTable.record,
      tags: sql<string>`(select json_group_array(t.name) from post_tags pt join tags t on pt.tag_id=t.id where pt.post_id=${PostsTable.id})`,
    })
    .from(PostsTable)
    .innerJoin(PostTagsTable, eq(PostsTable.id, PostTagsTable.postId))
    .innerJoin(TagsTable, eq(PostTagsTable.tagId, TagsTable.id))
    .leftJoin(PaperRecordsTable, eq(PostsTable.id, PaperRecordsTable.postId))
    .where(
      and(
        eq(TagsTable.name, PAPER_TAG_NAME),
        eq(PostsTable.status, "published"),
        lte(PostsTable.publishedAt, new Date()),
      ),
    )
    .orderBy(desc(PostsTable.publishedAt), desc(PostsTable.id));
  return rows.map((row) => ({
    ...row,
    tags: (JSON.parse(row.tags) as string[]).filter(
      (t) => t !== PAPER_TAG_NAME && t !== "置顶",
    ),
  }));
}
export type LibraryNote = Awaited<ReturnType<typeof publishedPapers>>[number];
export async function savePaper(db: DB, postId: number, input: Paper) {
  const record = paperSchema.parse(input);
  const [tag] = await db
    .select({ id: TagsTable.id })
    .from(TagsTable)
    .innerJoin(PostTagsTable, eq(TagsTable.id, PostTagsTable.tagId))
    .where(
      and(eq(PostTagsTable.postId, postId), eq(TagsTable.name, PAPER_TAG_NAME)),
    );
  if (!tag) throw new Error("不是论文笔记");
  await db
    .insert(PaperRecordsTable)
    .values({ postId, record })
    .onConflictDoUpdate({
      target: PaperRecordsTable.postId,
      set: { record, updatedAt: new Date() },
    });
  return record;
}
