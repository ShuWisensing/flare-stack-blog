import { spawnSync } from "node:child_process";
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { insert } from "@orama/orama";
import { createMyDb } from "@/features/search/model/schema";
import { writeSearchIndex } from "@/features/search/model/store";
import type { UpsertSearchDocInput } from "@/features/search/search.schema";
import { indexDocument } from "@/features/search/service/search.service";

// CI 在切换 Worker 前预热新版本的 KV；本地演练必须显式传入隔离配置和目录。
const [config, persist] = process.argv.slice(2);
if (
  !(config && persist) &&
  (config || persist || process.env.GITHUB_ACTIONS !== "true")
) {
  throw new Error(
    "需要本地 Wrangler 配置及持久化目录，或由 GitHub Actions 执行。",
  );
}
const scope = config
  ? ["--config", config, "--local", "--persist-to", persist]
  : ["--config", "wrangler.jsonc", "--env=", "--remote"];

function run(...args: string[]) {
  const { status, stdout, stderr, error } = spawnSync(
    "node",
    ["node_modules/wrangler/bin/wrangler.js", ...args, ...scope],
    {
      encoding: "utf8",
      maxBuffer: 64 * 1024 * 1024,
    },
  );
  if (error) throw error;
  if (status !== 0)
    throw new Error("Wrangler " + args[0] + " failed: " + stderr.slice(-800));
  return stdout;
}

type Row = Omit<UpsertSearchDocInput, "contentJson" | "tags"> & {
  body: string | null;
  tags: string;
};
const index = await createMyDb();
let cursor = 0;
let count = 0;
const pageSize = 20;
while (true) {
  const sql = `SELECT p.id, p.title, p.slug, p.summary, p.public_content_json AS body,
    (SELECT json_group_array(t.name) FROM post_tags pt JOIN tags t ON t.id=pt.tag_id WHERE pt.post_id=p.id) AS tags
    FROM posts p WHERE p.status='published' AND p.published_at <= unixepoch()
    AND p.id > ${cursor} ORDER BY p.id LIMIT ${pageSize}`;
  const [page] = JSON.parse(
    run(
      "d1",
      "execute",
      "DB",
      "--command",
      sql.replaceAll(/\s+/g, " "),
      "--json",
    ),
  ) as { success: boolean; results: Row[] }[];
  if (!page?.success) throw new Error("无法读取已发布文章。");
  for (const { body, tags, ...post } of page.results) {
    if (!Number.isSafeInteger(post.id) || post.id <= cursor)
      throw new Error("文章分页异常。");
    await insert(
      index,
      indexDocument({
        ...post,
        contentJson: body === null ? null : JSON.parse(body),
        tags: JSON.parse(tags),
      }),
    );
    cursor = post.id;
    count++;
  }
  if (page.results.length < pageSize) break;
}

const dir = mkdtempSync(join(tmpdir(), "blog-search-"));
await writeSearchIndex(index, async (key, value) => {
  const path = join(dir, key.replaceAll(":", "-"));
  writeFileSync(path, value);
  run("kv", "key", "put", key, "--binding", "KV", "--path", path);
});
console.log(`[search] Indexed ${count} published posts`);
