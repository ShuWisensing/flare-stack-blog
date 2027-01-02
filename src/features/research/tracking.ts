import { bySubject, localEngines, localLLM, subjects } from "./subjects";
import type { EventEntry } from "./timeline";

export type Tracking = {
  grade: "S" | "A" | "B";
  subjects: string[];
  publishers: string[];
  owner?: string;
  work?: string;
  source: "primary" | "community" | "external";
  occurred: string;
  stage:
    | "paper"
    | "model"
    | "release"
    | "integration"
    | "evaluation"
    | "data"
    | "engineering";
};
const direct = new Map<string, string[]>();
// 历史条目往往没有作者。仅按已核对原文的精确链接补关联，不凭学校名推断团队。
const authors = new Map([
  ["https://duo-zhang-sensing.github.io/mmHarness/", "daqing-zhang"],
  ["https://arxiv.org/abs/2608.04127", "daqing-zhang"],
  ["https://arxiv.org/abs/2604.10183v1", "chenshu-wu"],
  ["https://arxiv.org/html/2506.04322", "chenshu-wu"],
]);
const patterns = subjects.map((s) => {
  for (const source of s.sources.map((s) => s.toLowerCase()))
    direct.set(source, [s.id, ...(direct.get(source) ?? [])]);
  // 防止相似拼写、无关缩写或「兼容 OpenAI 接口」触发机构归属。
  const aliases = s.aliases
    .filter((a) => a !== "Pi")
    .map((a) => a.replace(/[.*+?^$()|[\]\\]/g, "\\$&"));
  return {
    id: s.id,
    pattern: new RegExp(
      "(?:^|[^a-z0-9])(?:" +
        aliases.join("|") +
        ")(?![a-z]|[ -]?(?:兼容|compatible))",
      "i",
    ),
  };
});
export function mentions(text: string) {
  return patterns
    .filter(({ id, pattern }) => {
      if (!pattern.test(text)) return false;
      // Strata 也是其他论文的简称，仓库外须有对应的引擎或硬件语境。
      return (
        id !== "strata" ||
        /推理|部署|显存|量化|卸载|运行大模型|GGUF|VRAM|offload|inference|Strata (Desktop|Terminal)/i.test(
          text,
        )
      );
    })
    .map((p) => p.id);
}
// 仅有云端接入、硬件名或本地工具不说明在本机运行模型。
function localDeployment(text: string, ids: string[]) {
  if (
    /本地(?:运行|部署|推理)?\s*(?:大模型|语言模型|LLM)|\blocal[- ](?:llms?|moe serving)\b/i.test(
      text,
    )
  )
    return true;
  if (
    /本地部署|本机推理|本地推理|本地运行|端侧推理|单卡部署/i.test(text) &&
    /语言模型|大模型|LLM|Kimi|DeepSeek|Qwen|GGUF|MoE|Llama/i.test(text)
  )
    return true;
  return (
    ids.some((id) => localEngines.includes(id)) &&
    !/Ollama Cloud|仅限云端|仅支持云端/i.test(text)
  );
}
export function track(
  href: string,
  title: string,
  summary: string,
  kind: string,
  date: string,
  links: unknown[],
): Tracking {
  const url = new URL(href);
  const path = url.pathname.toLowerCase();
  const keys = [url.hostname, ...path.split("/").filter(Boolean)];
  const matches: string[] = [];
  // 仅接受完整域名及路径分段；仓库 issue/PR 只能说明讨论所在项目，不能代表官方发布。
  for (let i = Math.min(keys.length, 6); i >= 1; i--) {
    const ids = direct.get(keys.slice(0, i).join("/"));
    if (ids) matches.push(...ids);
  }
  const community =
    url.hostname === "github.com" &&
    /^\/[^/]+\/[^/]+\/(issues|pull|discussions)(\/|$)/.test(path);
  const text = (title + " " + summary)
    .replace(/[‑–—]/g, "-")
    .replace(/兼容\s*open\s?ai(?:\s*api)?/gi, "");
  const related = mentions(text);
  const original = /^技术回看（原文 (\d{4}-\d\d-\d\d)）/.exec(summary)?.[1];
  const occurred =
    original &&
    original <= date &&
    Number.isFinite(Date.parse(original)) &&
    new Date(original).toISOString().startsWith(original)
      ? original
      : date;
  const owner = community ? undefined : matches[0];
  const publishers = community ? [] : [...new Set(matches)];
  const author = authors.get(href);
  if (author) matches.push(author);
  const kimi = /\bkimi[\s-]*(?:(?:发布|更新|上线)\s*)?k(\d+(?:\.\d+)*)/i.exec(
    text,
  );
  const stage =
    kind === "Paper"
      ? "paper"
      : /复现|实测|独立评测|失败分析|性能对比|benchmark/i.test(title)
        ? "evaluation"
        : /数据集|dataset/i.test(title)
          ? "data"
          : (owner === "deepseek" || (owner === "moonshot" && kimi)) &&
              /更新|上线|发布|版本/.test(text)
            ? "model"
            : /适配|解码|内核|部署|推理支持|算子|量化|兼容/.test(title) ||
                (["vllm", "sglang", "tokenspeed", ...localEngines].includes(
                  matches[0],
                ) &&
                  /解码|推理支持|模型支持|增加支持|量化|算子|适配/.test(
                    summary,
                  ))
              ? "integration"
              : /模型发布|发布.{0,10}(?:GPT|Claude|Gemini|DeepSeek|Qwen|模型)|模型权重|开放权重|模型卡|系统卡/i.test(
                    text,
                  )
                ? "model"
                : kind === "Repo" ||
                    (kind === "Project" &&
                      !/演示|尚未开放|暂未开放/.test(text)) ||
                    path.includes("/releases/") ||
                    /开源/.test(title)
                  ? "release"
                  : "engineering";
  // 旧档案没有编辑分级，采用保守的成果证据规则；单纯名称、版本号不加分。
  const major =
    owner &&
    stage === "model" &&
    /发布|开放|开源|introducing/i.test(title) &&
    /权重|技术报告|系统卡|模型卡|评测|训练|开放 API|推理强度/.test(summary);
  const substantive =
    kind === "Paper" ||
    kind === "Project" ||
    stage === "evaluation" ||
    stage === "data" ||
    stage === "model" ||
    /开源|开放|发布|公开|自动化|迁移|仿真|闭环|实机|训练|推理|内核|显存|加速|复现|评测|优化|量化|吞吐|延迟|梯度|注意力|新架构|上下文|新增支持/.test(
      text,
    );
  let grade: Tracking["grade"] = major ? "S" : substantive ? "A" : "B";
  const selected: string[] = [];
  // 只连接出现了明确代际名的旧记录，不把不同版本的进展合在一起。
  const family =
    /(?:deepseek[ -]?v|gpt[ -]|qwen[ -]?)(\d+(?:\.\d+)*)(?!\d)/i.exec(
      text.replace(/deepseek\s*更新\s*v/gi, "DeepSeek-V"),
    );
  let work =
    kimi && (!family || kimi.index < family.index)
      ? "kimi-k" + kimi[1].replaceAll(".", "-")
      : family?.[0]
          .toLowerCase()
          .replace(/^deepseek[ -]?v/, "deepseek-v")
          .replace(/^qwen[ -]?/, "qwen-")
          .replaceAll(/[. ]/g, "-");
  // 可见站内链接只指定关联与编辑级别；不能把第三方原文升级为官方来源。
  for (const link of links) {
    if (typeof link !== "string" || !link.startsWith("/radar?")) continue;
    const params = new URLSearchParams(link.slice(7));
    const subject = params.get("subject");
    if (subject && !bySubject.has(subject))
      throw new Error("未知追踪对象：" + subject);
    if (subject) selected.push(subject);
    const rank = params.get("grade");
    if (rank !== null) {
      if (rank !== "S" && rank !== "A" && rank !== "B")
        throw new Error("无效的追踪分级");
      grade = rank;
    }
    const key = params.get("work");
    if (key !== null) {
      if (!/^[a-z0-9][a-z0-9-]{1,63}$/.test(key))
        throw new Error("无效的成果编号");
      work = key;
    }
  }
  const ids = [
    ...new Set([...matches, ...(selected.length ? selected : related)]),
  ];
  if (!ids.includes(localLLM.id) && localDeployment(text, ids))
    ids.push(localLLM.id);
  return {
    grade,
    publishers,
    ...(work ? { work } : {}),
    subjects: ids,
    ...(owner ? { owner } : {}),
    source: community ? "community" : owner ? "primary" : "external",
    occurred,
    stage,
  };
}

// 先按等级和日期选取，不用同一项目的次要动态补足数量。
export function highlights<T extends EventEntry>(items: T[], limit = 8): T[] {
  const picked: T[] = [];
  const seen = new Set<string>();
  for (const row of items
    .filter((x) => x.grade !== "B" && !x.summary.startsWith("技术回看"))
    .sort(
      (a, b) => b.grade.localeCompare(a.grade) || b.date.localeCompare(a.date),
    )) {
    const url = new URL(row.href);
    const key =
      row.subjects[0] ??
      (url.hostname === "github.com"
        ? url.pathname.split("/").slice(1, 3).join("/").toLowerCase()
        : row.href);
    if (seen.has(key) || seen.has(row.href) || (row.work && seen.has(row.work)))
      continue;
    if (row.work) seen.add(row.work);
    seen.add(key);
    seen.add(row.href);
    picked.push(row);
    if (picked.length >= limit) break;
  }
  return picked;
}

export type RadarItem = EventEntry & { slug: string };
export type Week = {
  sources: Record<Tracking["source"], number>;
  total: number;
  stages: Partial<Record<EventEntry["stage"], number>>;
  picks: EventEntry[];
};
export type RadarIndex = {
  weeks: Record<string, Week>;
  latest: string;
  counts: Record<string, number>;
  picks: EventEntry[];
};
export function radarIndex(items: EventEntry[]): RadarIndex {
  const counts: Record<string, number> = {};
  for (const item of items)
    for (const id of item.subjects) counts[id] = (counts[id] ?? 0) + 1;
  // 同一专题先分周取样，避免本月的热门内容挤掉最近七天。
  const latest = items.length ? items[0].date : "";
  const picks: EventEntry[] = [];
  if (latest)
    for (let i = 0; i < 30; i += 7) {
      const candidates = items.filter((item) => {
        const days = (Date.parse(latest) - Date.parse(item.date)) / 86400000;
        return days >= i && days < Math.min(30, i + 7);
      });
      picks.push(...highlights(candidates, 6));
    }
  const groups = new Map<string, EventEntry[]>();
  for (const item of items) {
    if (item.summary.startsWith("技术回看")) continue;
    const start = new Date(item.date);
    start.setUTCDate(start.getUTCDate() - ((start.getUTCDay() + 6) % 7));
    const monday = start.toISOString().slice(0, 10);
    if (!groups.has(monday)) groups.set(monday, []);
    groups.get(monday)!.push(item);
  }
  const weeks: Record<string, Week> = {};
  for (const [key, entries] of groups) {
    const stages: Week["stages"] = {};
    const sources = { primary: 0, community: 0, external: 0 };
    for (const { stage, source } of entries) {
      stages[stage] = (stages[stage] ?? 0) + 1;
      sources[source]++;
    }
    weeks[key] = {
      sources,
      total: entries.length,
      stages,
      picks: highlights(entries, 3),
    };
  }
  return { latest, counts, picks, weeks };
}
