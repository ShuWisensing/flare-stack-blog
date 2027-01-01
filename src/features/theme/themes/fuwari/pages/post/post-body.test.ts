import type { JSONContent } from "@tiptap/react";
import { expect, it } from "vitest";
import { getPostBody } from "./post-body";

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
