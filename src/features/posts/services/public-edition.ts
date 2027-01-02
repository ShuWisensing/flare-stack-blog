import type { JSONContent } from "@tiptap/react";
import { sql } from "drizzle-orm";
import type { DB } from "@/lib/db";
import { PostsTable, PublicEditionsTable } from "@/lib/db/schema";
import { buildPostWhereClause } from "../data/helper";
import { publicEdition } from "./generate-edition";

export async function readEdition(
  db: DB,
  slug: string,
  kind: "body" | "feed" | "cards",
  locale: "zh" | "en",
) {
  const key = kind === "feed" ? kind : kind + ":" + locale;
  const visible =
    kind === "body"
      ? buildPostWhereClause({ publicOnly: true })
      : sql`posts.status='published' AND posts.published_at <= unixepoch()`;
  const row = await db.get<{
    payload: string;
  }>(sql`SELECT payload FROM public_editions
    JOIN posts ON posts.id=public_editions.post_id WHERE posts.slug=${slug} AND kind=${key} AND ${visible}`);
  return row?.payload ?? null;
}

export async function publishEdition(
  db: DB,
  post: {
    id: number;
    title: string;
    slug: string;
    contentJson: JSONContent | null;
  },
  content: JSONContent | null,
  origin: string,
) {
  const parts = await publicEdition(post.slug, post.title, content, origin);
  const guard = sql`id = ${post.id} AND status='published' AND slug=${post.slug}
    AND title=${post.title} AND content_json IS ${post.contentJson === null ? null : JSON.stringify(post.contentJson)}`;
  const [result] = await db.batch([
    db
      .update(PostsTable)
      .set({
        publicContentJson: content,
        updatedAt: sql`updated_at`,
      })
      .where(guard)
      .returning({ id: PostsTable.id }),
    db
      .insert(PublicEditionsTable)
      .select(sql`SELECT posts.id, j.column1, j.column2 FROM posts CROSS JOIN
        (VALUES ${sql.join(
          Array.from(parts, ([kind, payload]) => sql`(${kind},${payload})`),
          sql`,`,
        )}) j WHERE ${guard}`)
      .onConflictDoUpdate({
        target: [PublicEditionsTable.postId, PublicEditionsTable.kind],
        set: { payload: sql`excluded.payload` },
      }),
  ]);
  if (!result.length) throw new Error("发布期间文章已改变，请重新同步");
}
