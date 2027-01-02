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
