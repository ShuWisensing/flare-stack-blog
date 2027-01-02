import type { JSONContent } from "@tiptap/react";
import { expect, it } from "vitest";
import { getPaperSources, getPostBody } from "./post-body";

const title = "RF-CMG：论文阅读";
const heading = {
  type: "heading",
  attrs: { level: 1 },
  content: [
    { type: "text", text: "RF-CMG" },
    { type: "text", text: "：论文阅读" },
  ],
};
const toc = [
  { id: "rf-cmg论文阅读", level: 1, text: title },
  { id: "方法", level: 2, text: "方法" },
];
const paragraph = {
  type: "paragraph",
  content: [{ type: "text", text: "正文" }],
};

it("仅合并首个非空节点的同名 H1，并把原锚点交给文章标题", () => {
  const doc = {
    type: "doc",
    content: [{ type: "paragraph" }, heading, paragraph],
  };
  const result = getPostBody(title, doc, toc);
  expect(result.titleId).toBe("rf-cmg论文阅读");
  expect(result.content?.content).toEqual([paragraph]);
  expect(result.toc).toEqual([toc[1]]);
  expect(doc.content).toHaveLength(3);
  expect(toc).toHaveLength(2);
});

it.each<[string, JSONContent[]]>([
  [
    "不同的一级标题",
    [{ ...heading, content: [{ type: "text", text: "其他" }] }],
  ],
  ["同名二级标题", [{ ...heading, attrs: { level: 2 } }]],
  ["正文中段的标题", [paragraph, heading]],
  ["图片之后的标题", [{ type: "image" }, heading]],
])("保留%s", (_, content) => {
  const doc = { type: "doc", content };
  const result = getPostBody(title, doc, toc);
  expect(result.content).toBe(doc);
  expect(result.toc).toBe(toc);
  expect(result.titleId).toBeUndefined();
});

function linkedText(href: string) {
  return {
    type: "text",
    text: "原文",
    marks: [{ type: "link", attrs: { href } }],
  };
}

it("中英文交界只有空格差异时，保留原锚点并只显示一次主标题", () => {
  const node = {
    ...heading,
    content: [{ type: "text", text: "AI Coding 经验总结" }],
  };
  const original = {
    id: "ai-coding-经验总结",
    level: 1,
    text: "AI Coding 经验总结",
  };
  const result = getPostBody(
    "AI Coding经验总结",
    { type: "doc", content: [node, paragraph] },
    [original],
  );
  expect(result).toEqual({
    content: { type: "doc", content: [paragraph] },
    toc: [],
    titleId: original.id,
  });
});

it("论文出处只列出正文标注的文献和仓库，保留版本，排除插图和重复链接", () => {
  const arxiv = "https://arxiv.org/abs/2604.16558v1";
  const doi = "https://doi.org/10.1145/3767308.3836022";
  const github = "https://github.com/aiot-lab/RF-LEGO";
  const content = {
    type: "doc",
    content: [
      {
        type: "paragraph",
        content: [
          linkedText("https://arxiv.org/html/2604.16558v1/fig1.png"),
          linkedText(arxiv),
          linkedText("https://arxiv.org/html/2604.16558"),
          linkedText("https://doi.org.invalid/10.1234/fake"),
        ],
      },
      {
        type: "bulletList",
        content: [
          {
            type: "listItem",
            content: [
              {
                type: "paragraph",
                content: [linkedText(doi), linkedText(github), linkedText(doi)],
              },
            ],
          },
        ],
      },
    ],
  };
  expect(getPaperSources(content)).toEqual([
    { label: "arXiv:2604.16558v1", href: arxiv },
    { label: "DOI", href: doi },
    { label: "GitHub", href: github },
  ]);
});

import {
  getProjects,
  projectsForPost,
} from "@/features/projects/projects.data";

it("项目与实践文章双向链接只使用已确认配对", () => {
  const slug = "enterprise-knowledge-base-rag-practice";
  expect(projectsForPost(slug).map((p) => p.id)).toEqual([
    "enterprise-knowledge-base",
  ]);
  expect(getProjects().find((p) => p.id === "chatbi-nanobot")?.note?.slug).toBe(
    "从qwen-agent到nanobot搭建股票chatbi助手",
  );
  expect(projectsForPost("unrelated")).toEqual([]);
});

import { readingShelf } from "@/features/research/reading";

it("在同一浏览器复访时保留真实章节，不把收藏与历史混在一起", () => {
  const data = new Map<string, string>();
  const storage = {
    getItem: (k: string) => data.get(k) ?? null,
    setItem: (k: string, v: string) => {
      data.set(k, v);
    },
  };
  const shelf = readingShelf(storage);
  const item = {
    slug: "radar",
    title: "无线感知",
    anchor: "20260720",
    section: "2026.07.20",
  };
  shelf.visit(item);
  shelf.toggle("saved", item);
  shelf.toggle("later", item);
  const reopened = readingShelf(storage);
  expect(reopened.resume("radar", ["20270101", "20260720"])).toEqual(item);
  expect(reopened.resume("radar", ["20270101"])).toBeUndefined();
  reopened.clearHistory();
  expect(reopened.items("recent")).toEqual([]);
  expect(reopened.items("saved")).toEqual([item]);
  reopened.toggle("later", item);
  expect(reopened.items("later")).toEqual([]);
});

import { timeline } from "@/features/research/timeline";

it("专题按事件日提取多条动态，补录和标题修订不改变既有分享标识", () => {
  const link = (text: string, path: string) => ({
    type: "listItem",
    content: [
      {
        type: "paragraph",
        content: [
          { type: "text", text: "[Paper] " },
          {
            type: "text",
            text,
            marks: [
              { type: "link", attrs: { href: "https://example.org/" + path } },
            ],
          },
          { type: "text", text: "：毫米波研究。" },
        ],
      },
    ],
  });
  const rows = (...items: JSONContent[]) =>
    timeline("wireless-sensing-frontier", {
      type: "doc",
      content: [
        { type: "heading", content: [{ type: "text", text: "2026.07.20" }] },
        { type: "bulletList", content: items },
      ],
    });
  const [first] = rows(link("TinyRadar", "tiny"));
  const updated = rows(link("新增", "release"), link("TinyRadar-OL", "tiny"));
  expect(updated[1]).toMatchObject({
    id: first.id,
    date: "2026-07-20",
    title: "TinyRadar-OL",
    kind: "Paper",
    summary: "毫米波研究。",
    topics: ["mmWave"],
  });
  expect(updated[0].id).not.toEqual(first.id);
});

import { topicFeed } from "@/features/research/topic-feed";

it("同日同来源的不同条目在 RSS 内各有稳定 GUID，顺序调整后保持不变", () => {
  const parse = (titles: string[]) =>
    timeline("ai-tech-news", {
      type: "doc",
      content: [
        { type: "heading", content: [{ type: "text", text: "2026.09.20" }] },
        {
          type: "bulletList",
          content: titles.map((text) => ({
            type: "listItem",
            content: [
              {
                type: "paragraph",
                content: [
                  { type: "text", text: "[Repo] " },
                  {
                    type: "text",
                    text,
                    marks: [
                      {
                        type: "link",
                        attrs: { href: "https://example.org/issue" },
                      },
                    ],
                  },
                ],
              },
            ],
          })),
        },
      ],
    });
  const a = parse(["A & B", "C"]);
  expect(parse(["A & B"])[0].id).toBe(a[0].id);
  const b = parse(["C", "A & B"]);
  expect(a[0].id).toEqual(b[1].id);
  const rss = topicFeed("https://example.org", "ai-tech-news", "AI", a);
  expect(rss.match(/<item>/g)).toHaveLength(2);
  expect(rss).toContain(a[0].id);
  expect(rss).toContain(a[1].id);
  expect(a[0].id).not.toBe(a[1].id);
});

import { citation, paperSchema } from "@/features/research/papers";

it("原论文导出保留作者顺序与预印本版本，笔记引用单列，拒绝缺失身份", () => {
  const ref = paperSchema.parse({
    title: "RF & Signal",
    authors: ["Luca Jiang-Tao Yu", "Chenshu Wu"],
    year: 2026,
    venue: "arXiv",
    arxiv: "2604.10183v1",
    short: "RF-LEGO",
  });
  expect(citation(ref, "bib")).toContain("Luca Jiang-Tao Yu and Chenshu Wu");
  expect(citation(ref, "bib")).toContain("RF \\& Signal");
  expect(citation(ref, "ris")).toContain("AU  - Wu, Chenshu");
  expect(citation(ref, "ris")).toContain("https://arxiv.org/abs/2604.10183v1");
  expect(paperSchema.safeParse({ ...ref, arxiv: undefined }).success).toBe(
    false,
  );
  expect(
    paperSchema.safeParse({ ...ref, authors: ["A\nTI  - Injection"] }).success,
  ).toBe(false);
});

import { comparison, exportComparison } from "@/features/research/comparison";

it("对比表区分仿真与实测，导出保留出处和未复现状态", () => {
  const rows = comparison([
    {
      short: "RF",
      ref: "https://example.org/rf",
      evidence: {
        task: "识别",
        setting: "实测",
        result: "作者报告 96%",
        location: "表 1",
        replication: "未复现",
      },
    },
    {
      short: "ISAC",
      ref: "https://example.org/isac",
      evidence: {
        task: "波束",
        setting: "仿真",
        result: "理论下界",
        location: "表 2",
        replication: "未复现",
      },
    },
  ]);
  const md = exportComparison(rows, "md");
  expect(md).toContain("仿真");
  expect(md).toContain("https://example.org/rf");
  expect(md).toContain("未复现");
  expect(exportComparison(rows, "csv")).toContain("表 1");
});

import { renderToStaticMarkup } from "react-dom/server";
import { renderReact } from "../../components/content/render";

it("公开正文保留图、表、链接与标题锚点，未高亮示例标签按代码原文显示", () => {
  const markup = renderToStaticMarkup(
    renderReact({
      type: "doc",
      content: [
        {
          type: "heading",
          attrs: { level: 2 },
          content: [{ type: "text", text: "2026.07.20" }],
        },
        {
          type: "paragraph",
          content: [
            {
              type: "text",
              text: "论文",
              marks: [
                { type: "link", attrs: { href: "https://example.org/a" } },
              ],
            },
          ],
        },
        {
          type: "image",
          attrs: { src: "/images/p.png", width: "400", alt: "图1" },
        },
        {
          type: "table",
          content: [
            {
              type: "tableRow",
              content: [
                {
                  type: "tableCell",
                  attrs: { colspan: 2 },
                  content: [paragraph],
                },
              ],
            },
          ],
        },
        {
          type: "codeBlock",
          attrs: { language: "html" },
          content: [{ type: "text", text: "<section>例子</section>" }],
        },
      ],
    }),
  );
  expect(markup).toContain('id="20260720"');
  expect(markup).toContain('href="https://example.org/a"');
  expect(markup).toContain('src="/images/p.png"');
  expect(markup).toContain('colSpan="2"');
  expect(markup).toContain("&lt;section&gt;例子&lt;/section&gt;");
});

function dispatch(
  href: string,
  title: string,
  summary: string,
  kind = "Engineering",
) {
  return timeline("ai-tech-news", {
    type: "doc",
    content: [
      { type: "heading", content: [{ type: "text", text: "2027.01.02" }] },
      {
        type: "bulletList",
        content: [
          {
            type: "listItem",
            content: [
              {
                type: "paragraph",
                content: [
                  { type: "text", text: "[" + kind + "] " },
                  {
                    type: "text",
                    text: title,
                    marks: [{ type: "link", attrs: { href } }],
                  },
                  { type: "text", text: "：" + summary },
                ],
              },
            ],
          },
        ],
      },
    ],
  })[0];
}
it("追踪对象区分官方原文、社区适配及回看日期，普通关键词不冒充团队", () => {
  const adapter = dispatch(
    "https://github.com/lightseekorg/tokenspeed/pull/5413",
    "TokenSpeed 为 MI355X 增加 DeepSeek V4.1 单内核解码选项",
    "注意力、路由与专家计算在一次内核启动中完成。",
  );
  expect(adapter).toMatchObject({
    subjects: ["tokenspeed", "deepseek"],
    source: "community",
    occurred: "2027-01-02",
    stage: "integration",
  });
  expect(
    dispatch(
      "https://api-docs.deepseek.com/updates/",
      "DeepSeek 更新 V4.1 Flash",
      "技术回看（原文 2026-12-14）：V4.1 Flash 已上线 API。",
      "News",
    ),
  ).toMatchObject({
    subjects: ["deepseek"],
    source: "primary",
    owner: "deepseek",
    occurred: "2026-12-14",
    date: "2027-01-02",
  });
  expect(
    dispatch(
      "https://openai.com.example.org/news",
      "Raspberry Pi 与 OpenAI 兼容接口",
      "对比 MetaGPT 和 GitHub Copilot。",
    ),
  ).toMatchObject({ subjects: [], source: "external" });
});

it("Strata 本地引擎的原始发布、第三方适配和同名智能体论文分别归类", () => {
  const engine = dispatch(
    "https://github.com/Niko1221/Strata/releases/tag/v0.2.4",
    "Strata 0.2.4",
    "增加 DeepSeek V4.1 Flash 推理支持。",
    "Repo",
  );
  expect(engine).toMatchObject({
    owner: "strata",
    publishers: ["strata"],
    stage: "integration",
    subjects: ["strata", "deepseek", "local-llm"],
  });
  expect(
    dispatch(
      "https://example.org/guide",
      "用 Strata 运行大模型",
      "显存分层实测。",
    ),
  ).toMatchObject({ subjects: ["strata", "local-llm"], publishers: [] });
  expect(
    dispatch(
      "https://arxiv.org/abs/2610.19386",
      "STRATA: Self-Maintaining Structured Experience Graphs for Self-Evolving Language Agents",
      "大模型智能体的经验记忆。",
      "Paper",
    ).subjects,
  ).toEqual([]);
});

it("Kimi 同代模型发布和引擎适配使用同一成果编号，保留 Moonshot 来源和旧订阅", () => {
  const model = dispatch(
    "https://platform.kimi.com/docs/models",
    "Kimi 发布 K2.5",
    "开放多模态能力。",
    "News",
  );
  expect(model).toMatchObject({
    owner: "moonshot",
    publishers: ["moonshot"],
    work: "kimi-k2-5",
    stage: "model",
    topics: ["LLM"],
  });
  const integration = dispatch(
    "https://github.com/sgl-project/sglang/releases/tag/v1",
    "SGLang 支持 Kimi-K2.5 量化推理",
    "新增低精度算子。",
    "Repo",
  );
  expect(integration).toMatchObject({
    subjects: ["sglang", "moonshot"],
    publishers: ["sglang"],
    work: "kimi-k2-5",
    stage: "integration",
  });
  expect(
    dispatch(
      "https://github.com/MoonshotAI/kimi-code/releases/tag/v2",
      "Kimi Code 2.3.2",
      "更新工作区设置。",
      "Repo",
    ),
  ).toMatchObject({ stage: "release", owner: "moonshot" });
});

it("本地部署只收引擎与明确的部署证据，普通云接入、工具和同名前缀不入选", () => {
  for (const [repo, id] of [
    ["ollama/ollama", "ollama"],
    ["ml-explore/mlx-lm", "mlx-lm"],
    ["kvcache-ai/ktransformers", "ktransformers"],
    ["ggml-org/llama.cpp", "llama-cpp"],
  ]) {
    const x = dispatch(
      "https://github.com/" + repo + "/releases/tag/v1",
      "新版本",
      "增加模型支持。",
      "Repo",
    );
    expect(x).toMatchObject({
      subjects: [id, "local-llm"],
      publishers: [id],
      stage: "integration",
    });
  }
  expect(
    dispatch(
      "https://example.org/test",
      "单卡本地部署 Kimi K2",
      "测试量化模型的显存占用。",
    ).subjects,
  ).toEqual(["moonshot", "local-llm"]);
  for (const title of [
    "Kimi K3.1 接入云端 API",
    "本地部署博客",
    "Ollama Cloud 新增云模型",
    "STRATA: Self-Maintaining Structured Experience Graphs",
  ]) {
    expect(
      dispatch("https://github.com/Niko1221/Strata-docs", title, "更新说明。")
        .subjects,
    ).not.toContain("local-llm");
  }
});

import { highlights } from "@/features/research/tracking";

it("精选按成果和增量挑选，同一仓库的高频提交不挤走其他方向，回看不算本期新发布", () => {
  const pr = dispatch(
    "https://github.com/ggml-org/llama.cpp/pull/8",
    "llama.cpp 代码格式整理",
    "更新注释",
  );
  const release = dispatch(
    "https://openai.com/index/model",
    "OpenAI 发布 GPT-5 模型",
    "同时开放模型权重和技术报告。",
    "News",
  );
  const project = dispatch(
    "https://github.com/OpenDriveLab/LaGym",
    "OpenDriveLab 开源 LaGym",
    "公开闭环训练与轨迹搜索代码。",
    "Project",
  );
  const older = dispatch(
    "https://api-docs.deepseek.com/updates/",
    "DeepSeek 更新",
    "技术回看（原文 2026-12-14）：重读报告。",
    "Paper",
  );
  expect(
    highlights([
      pr,
      project,
      release,
      older,
      { ...project, id: "sibling" },
    ]).map((x) => [x.title, x.grade]),
  ).toEqual([
    [release.title, "S"],
    [project.title, "A"],
  ]);
  expect(pr.grade).toBe("B");
});

import { radarIndex } from "@/features/research/tracking";

it("每周从周一开始，跨年汇总，技术回看不冒充本周新发布，同主题只取一项代表成果", () => {
  const original = dispatch(
    "https://github.com/openai/codex/releases/tag/x",
    "Codex 发布新版本",
    "支持新接口。",
    "Repo",
  );
  const last = {
    ...original,
    id: "last",
    date: "2026-12-27",
    occurred: "2026-12-27",
  };
  const review = dispatch(
    "https://api-docs.deepseek.com/updates/",
    "DeepSeek 更新",
    "技术回看（原文 2026-12-14）：重读报告。",
    "Paper",
  );
  const index = radarIndex([
    original,
    review,
    { ...original, id: "second", date: "2026-12-28", occurred: "2026-12-28" },
    last,
  ]);
  expect(index.weeks["2026-12-28"].sources).toEqual({
    primary: 2,
    external: 0,
    community: 0,
  });
  expect(Object.keys(index.weeks)).toEqual(["2026-12-28", "2026-12-21"]);
  expect(index.weeks["2026-12-28"]).toMatchObject({
    total: 2,
    stages: { release: 2 },
    picks: [{ id: original.id }],
  });
});

import { watchShelf } from "@/features/research/reading";

it("关注只保存到本浏览器，按实际看到的条目计未读，同日补录也能识别，取消后清除", () => {
  const data = new Map<string, string>();
  const open = () =>
    watchShelf({
      getItem: (key) => data.get(key) ?? null,
      setItem: (k, v) => {
        data.set(k, v);
      },
    });
  const first = dispatch(
    "https://api-docs.deepseek.com/updates/",
    "DeepSeek 更新",
    "说明。",
  );
  const second = dispatch(
    "https://api-docs.deepseek.com/updates/",
    "DeepSeek 更新",
    "同日补录。",
  );
  open().follow("deepseek", [first]);
  expect(open().list()).toEqual(["deepseek"]);
  expect(open().unread([first, second])).toEqual([second.id]);
  open().read([first, second]);
  expect(open().unread([first, second])).toEqual([]);
  open().remove("deepseek");
  expect(open().list()).toEqual([]);
});

it("已核对原文的无线感知成果关联作者组与项目，同校其他文章不跟着归组", () => {
  const demo = dispatch(
    "https://duo-zhang-sensing.github.io/mmHarness/",
    "北大与苏黎世联邦理工等团队公开 mmHarness 毫米波感知演示",
    "代码和数据集尚未开放。",
    "Project",
  );
  expect(demo.subjects).toEqual(["mmharness", "daqing-zhang"]);
  expect(demo.stage).not.toBe("release");
  expect(
    dispatch(
      "https://arxiv.org/abs/2608.04127",
      "Teaching Foundation Models to Read mmWave",
      "人体行为理解。",
      "Paper",
    ).subjects,
  ).toContain("daqing-zhang");
  expect(
    dispatch(
      "https://arxiv.org/abs/9999",
      "北大团队发布论文",
      "校园实验。",
      "Paper",
    ).subjects,
  ).not.toContain("daqing-zhang");
});

it("项目发版和模型适配可以串起同一历史代际，而来源身份仍按原始仓库判断", () => {
  const model = dispatch(
    "https://api-docs.deepseek.com/updates/",
    "DeepSeek 更新 V4.1 Flash",
    "技术回看（原文 2026-12-14）：V4.1 Flash 已上线 API。",
    "News",
  );
  const engine = dispatch(
    "https://github.com/sgl-project/sglang/releases/tag/1",
    "SGLang v1",
    "支持 DeepSeek-V4.1-Flash 解码。",
    "Repo",
  );
  expect(model).toMatchObject({
    stage: "model",
    grade: "A",
    work: "deepseek-v4-1",
  });
  expect(engine).toMatchObject({
    owner: "sglang",
    work: "deepseek-v4-1",
    stage: "integration",
  });
  expect(
    dispatch(
      "https://github.com/openai/codex/releases/tag/x",
      "Codex",
      "新增评测。",
      "Repo",
    ).publishers,
  ).toEqual(["codex", "openai"]);
});
