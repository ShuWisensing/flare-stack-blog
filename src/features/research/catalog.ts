import { and, desc, eq, lte, sql } from "drizzle-orm";
import { PAPER_TAG_NAME } from "@/features/posts/utils/category";
import type { DB } from "@/lib/db";
import {
  PaperRecordsTable,
  PostsTable,
  PostTagsTable,
  TagsTable,
} from "@/lib/db/schema";
import { type Paper, paperSchema } from "./papers";
import { type EventEntry, series, timeline } from "./timeline";

// 仅保留四个固定专题各一份解析结果。按原文精确比较，避免秒级时间戳冲突。
const timelines = new Map<
  string,
  {
    source: string | null;
    items: EventEntry[];
    byId: Map<string, EventEntry>;
  }
>();

export async function publishedTimeline(db: DB, slug: string, entry?: string) {
  if (!series.some((topic) => topic.slug === slug)) return null;
  // 每次都检查当前可见性，只读取原始 JSON 字符串，命中时无需重建编辑器文档。
  const [post] = await db
    .select({
      title: PostsTable.title,
      source: sql<string | null>`${PostsTable.contentJson}`,
    })
    .from(PostsTable)
    .where(
      and(
        eq(PostsTable.slug, slug),
        eq(PostsTable.status, "published"),
        lte(PostsTable.publishedAt, new Date()),
      ),
    )
    .limit(1);
  if (!post) return null;
  const { title, source } = post;
  let parsed = timelines.get(slug);
  if (!parsed || parsed.source !== source) {
    const items = timeline(slug, source === null ? null : JSON.parse(source));
    parsed = {
      source,
      items,
      byId: new Map(items.map((item) => [item.id, item])),
    };
    timelines.set(slug, parsed);
  }
  if (!entry) return { slug, title, items: parsed.items };
  const item = parsed.byId.get(entry);
  return { slug, title, items: item ? [item] : [] };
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
