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
import { highlights, mentions, type RadarItem, type Week } from "./tracking";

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

type RadarRequest = {
  subject?: string;
  following?: string[];
  period?: number;
  week?: string;
  feed?: boolean;
};
export async function publishedRadar(
  db: DB,
  { subject, following, period = 30, week, feed }: RadarRequest,
) {
  const payload = PublicEditionsTable.payload;
  const selected = subject ? [subject] : following;
  // 对象历史在 D1 过滤，默认页只读取发布时生成的精选索引。
  const rows = await db
    .select({
      slug: PostsTable.slug,
      latest: sql<string>`json_extract(${payload},'$.index.latest')`,
      counts: sql<string>`json_extract(${payload},'$.index.counts')`,
      weekKeys: week
        ? sql<string>`(select json_group_array(key) from json_each(${payload},'$.index.weeks'))`
        : sql<null>`null`,
      events: selected
        ? sql<string>`(select json_group_array(json(event.value)) from json_each(${payload},'$.items') event where exists (select 1 from json_each(event.value,'$.subjects') s where s.value in (select value from json_each(${JSON.stringify(selected)}))))`
        : week
          ? sql<null>`null`
          : sql<string>`json_extract(${payload},'$.index.picks')`,
    })
    .from(PostsTable)
    .innerJoin(
      PublicEditionsTable,
      eq(PublicEditionsTable.postId, PostsTable.id),
    )
    .where(
      and(
        eq(PublicEditionsTable.kind, "radar"),
        eq(PostsTable.status, "published"),
        lte(PostsTable.publishedAt, new Date()),
      ),
    );
  const counts: Record<string, number> = {};
  const items: RadarItem[] = [];
  const dates = new Set<string>();
  let latest = "";
  for (const row of rows) {
    if (!row.counts) throw new Error("请重新生成研究追踪公开索引");
    if (row.latest > latest) latest = row.latest;
    for (const [id, n] of Object.entries<number>(JSON.parse(row.counts)))
      counts[id] = (counts[id] ?? 0) + n;
    if (row.weekKeys)
      for (const key of JSON.parse(row.weekKeys)) dates.add(key);
    if (row.events)
      for (const x of JSON.parse(row.events))
        items.push({ ...x, slug: row.slug });
  }
  const weeks = [...dates].sort().reverse();
  const monday = week === "latest" ? weeks[0] : week;
  const reports: (Week & { slug: string })[] = [];
  if (monday && dates.has(monday)) {
    const data = await db
      .select({
        slug: PostsTable.slug,
        report: sql<
          string | null
        >`json_extract(${payload},${"$.index.weeks." + monday})`,
      })
      .from(PostsTable)
      .innerJoin(
        PublicEditionsTable,
        eq(PublicEditionsTable.postId, PostsTable.id),
      )
      .where(
        and(
          eq(PublicEditionsTable.kind, "radar"),
          eq(PostsTable.status, "published"),
          lte(PostsTable.publishedAt, new Date()),
        ),
      );
    for (const x of data)
      if (x.report) reports.push({ slug: x.slug, ...JSON.parse(x.report) });
  }
  const notes =
    subject && !feed
      ? (
          await db
            .select({ title: PostsTable.title, slug: PostsTable.slug })
            .from(PostsTable)
            .where(
              and(
                eq(PostsTable.status, "published"),
                lte(PostsTable.publishedAt, new Date()),
              ),
            )
            .orderBy(desc(PostsTable.publishedAt))
        )
          .filter(
            (p) =>
              !series.some((s) => s.slug === p.slug) &&
              mentions(p.title + " " + p.slug.replaceAll("-", " ")).includes(
                subject,
              ),
          )
          .slice(0, 6)
      : [];
  const recent = items.filter(
    (x) => Date.parse(latest) - Date.parse(x.date) < period * 86400000,
  );
  return {
    counts,
    latest,
    notes,
    weeks,
    monday,
    reports,
    items: selected
      ? items.sort((a, b) => b.date.localeCompare(a.date))
      : highlights(recent, 12),
  };
}
