import type { JSONContent } from "@tiptap/react";
import { type Tracking, track } from "./tracking";

export const series = [
  { slug: "wireless-sensing-frontier", title: "无线感知前沿" },
  { slug: "ai-tech-news", title: "AI 技术新闻" },
  { slug: "embodied-ai-frontier", title: "具身智能前沿" },
  { slug: "autonomous-driving-frontier", title: "自动驾驶前沿" },
];
export type EventEntry = Tracking & {
  id: string;
  date: string;
  kind: string;
  title: string;
  summary: string;
  href: string;
  topics: string[];
};
const fields: [string, RegExp][] = [
  ["WiFi", /wi-?fi|\bCSI\b/i],
  ["mmWave", /毫米波|mmwave/i],
  ["RFID", /rfid/i],
  ["ISAC", /isac|通感/i],
  ["Agent", /agent|智能体/i],
  ["LLM", /大模型|\bllm|llama|qwen|deepseek|gpt|\bkimi\b/i],
  ["Dataset", /数据集|dataset/i],
  ["Robotics", /robot|机器人|灵巧手|机械臂/i],
  ["Driving", /驾驶|行车|驾驶场景|driving/i],
];
function entryKey(seed: string) {
  let a = 5381,
    b = 2166136261;
  for (let i = 0; i < seed.length; i++) {
    a = (Math.imul(a, 33) ^ seed.charCodeAt(i)) >>> 0;
    b = Math.imul(b ^ seed.charCodeAt(i), 16777619) >>> 0;
  }
  return "entry-" + a.toString(36) + "-" + b.toString(36);
}

export function timeline(slug: string, doc: JSONContent | null) {
  const rows: EventEntry[] = [];
  const seen = new Set<string>();
  let date = "";
  for (const block of doc?.content ?? []) {
    if (block.type === "heading") {
      const day = block.content
        ?.map((x) => x.text)
        .join("")
        .trim();
      // 仅 AI 技术新闻的 2026 年旧档案使用无年份的 MM.DD。
      const value =
        slug === "ai-tech-news" && day && /^0[6-9]\.\d{2}$/.test(day)
          ? "2026." + day
          : day;
      date = "";
      if (value && /^\d{4}\.\d{2}\.\d{2}$/.test(value)) {
        const iso = value.replaceAll(".", "-");
        if (
          Number.isFinite(Date.parse(iso)) &&
          new Date(iso).toISOString().startsWith(iso)
        )
          date = iso;
      }
    }
    if (!date || block.type !== "bulletList") continue;
    for (const li of block.content ?? []) {
      const parts = li.content?.[0].content;
      if (!parts) continue;
      const index = parts.findIndex((n) =>
        n.marks?.some((m) => m.type === "link"),
      );
      const href = parts[index]?.marks?.find((m) => m.type === "link")?.attrs
        ?.href;
      const title = parts[index]?.text?.trim();
      const kind = parts[0]?.text?.match(/^\[([A-Za-z]+)\]/)?.[1];
      if (
        !kind ||
        !title ||
        typeof href !== "string" ||
        !URL.canParse(href) ||
        !/^https?:\/\//i.test(href)
      )
        continue;
      const summary = parts
        .slice(index + 1)
        .map((n) => n.text)
        .join("")
        .replace(/^\s*[：:]\s*/, "")
        .trim();
      const topics = fields
        .filter(([, pattern]) => pattern.test(title + " " + summary))
        .map(([k]) => k);
      // 同日同源可能报道不同事件，标识只取本条内容，不依赖相邻条目或顺序。
      const identity = summary.length ? ["summary", summary] : ["title", title];
      const id = entryKey(
        JSON.stringify([slug, date, href, kind, ...identity]),
      );
      if (seen.has(id)) continue;
      seen.add(id);
      const links = parts
        .slice(index + 1)
        .flatMap(
          (node) =>
            node.marks
              ?.filter((mark) => mark.type === "link")
              .map((mark) => mark.attrs?.href) ?? [],
        );
      rows.push({
        id,
        date,
        kind,
        title,
        summary,
        href,
        topics,
        ...track(href, title, summary, kind, date, links),
      });
    }
  }
  return rows.sort((a, b) => b.date.localeCompare(a.date));
}
