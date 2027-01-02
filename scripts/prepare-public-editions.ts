import { publicEdition } from "@/features/posts/services/generate-edition";
import { series } from "@/features/research/timeline";

type Row = {
  id: number;
  title: string;
  slug: string;
  body: string | null;
  missing: number;
};
type Query = (
  sql: string,
  params: string[],
) => Promise<Record<string, unknown>[]>;

// CI 和本地隔离演练共用同一套查询。只读已发布快照，绝不将未同步的编辑稿当作公开内容。
export async function preparePublicEditions(query: Query, origin: string) {
  let count = 0,
    topics = 0,
    cursor = 0;
  for (;;) {
    const rows = (await query(
      `SELECT p.id, p.slug, p.title, p.public_content_json AS body,
      (p.content_json IS NOT NULL AND p.public_content_json IS NULL) AS missing
      FROM posts p WHERE p.status='published' AND p.published_at IS NOT NULL
      AND p.id > ? ORDER BY p.id LIMIT 10`,
      [String(cursor)],
    )) as Row[];
    if (!rows.length) break;
    for (const row of rows) {
      if (row.missing || row.id <= cursor)
        throw new Error("公开快照异常，已中止部署，文章编号：" + row.id);
      const parts = await publicEdition(
        row.slug,
        row.title,
        row.body === null ? null : JSON.parse(row.body),
        origin,
      );
      // 防止并发发布或撤稿时用旧数据覆盖新一版。一篇文章所有产物在一条语句中写完。
      const written = await query(
        `INSERT INTO public_editions(post_id,kind,payload)
        SELECT p.id,j.column1,j.column2 FROM posts p CROSS JOIN (VALUES ${Array(parts.size).fill("(?,?)").join(",")}) j
        WHERE p.id=? AND p.slug=? AND p.title=? AND p.status='published'
          AND p.public_content_json IS nullif(?, '')
        ON CONFLICT(post_id,kind) DO UPDATE SET payload=excluded.payload RETURNING kind`,
        [
          ...Array.from(parts).flat(),
          String(row.id),
          row.slug,
          row.title,
          row.body === null ? "" : row.body,
        ],
      );
      if (
        written.length !== parts.size ||
        written.some(({ kind }) => !parts.has(String(kind)))
      )
        throw new Error("生成期间公开版本变化，停止切换：" + row.id);
      count++;
      if (parts.has("radar")) topics++;
      cursor = row.id;
    }
  }
  const pending = await query(
    `SELECT p.id FROM posts p WHERE p.status='published' AND p.published_at IS NOT NULL AND
    (SELECT count(*) FROM public_editions e WHERE e.post_id=p.id) <
    CASE WHEN p.slug IN (?,?,?,?) THEN 7 ELSE 3 END LIMIT 1`,
    series.map((t) => t.slug),
  );
  if (pending.length) throw new Error("存在未完成的公开页面：" + pending[0].id);
  console.log(
    `[editions] Prepared ${count} articles, ${topics} radar topics and feeds`,
  );
}

if (import.meta.main) {
  const {
    GITHUB_ACTIONS,
    CLOUDFLARE_ACCOUNT_ID,
    D1_DATABASE_ID,
    CLOUDFLARE_API_TOKEN,
    DOMAIN,
  } = process.env;
  if (
    GITHUB_ACTIONS !== "true" ||
    !CLOUDFLARE_ACCOUNT_ID ||
    !D1_DATABASE_ID ||
    !CLOUDFLARE_API_TOKEN ||
    !DOMAIN
  )
    throw new Error("仅允许在已配置的发布流水线中操作生产库");
  const url = `https://api.cloudflare.com/client/v4/accounts/${CLOUDFLARE_ACCOUNT_ID}/d1/database/${D1_DATABASE_ID}/query`;
  await preparePublicEditions(async (sql, params) => {
    const response = await fetch(url, {
      method: "POST",
      headers: {
        Authorization: "Bearer " + CLOUDFLARE_API_TOKEN,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({ sql, params }),
    });
    if (!response.ok) throw new Error("D1 预生成请求失败：" + response.status);
    const body = (await response.json()) as {
      success: boolean;
      result: { success: boolean; results: Record<string, unknown>[] }[];
    };
    if (!body.success || !body.result[0]?.success)
      throw new Error("D1 预生成查询未完成");
    return body.result[0].results;
  }, "https://" + DOMAIN);
}
