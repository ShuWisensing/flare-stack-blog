import type { JSONContent } from "@tiptap/react";
import type { TableOfContentsItem } from "@/features/posts/utils/toc";

// 引用入口只复用正文已有的外链，不从图片地址或论文编号拼接链接。
export function getPaperSources(content: JSONContent | null) {
  const sources = new Map<string, { label: string; href: string }>();
  function collect(node: JSONContent) {
    for (const mark of node.marks ?? []) {
      const href = mark.attrs?.href;
      if (
        mark.type !== "link" ||
        typeof href !== "string" ||
        !URL.canParse(href)
      )
        continue;
      const url = new URL(href);
      if (url.protocol !== "https:" || url.username || url.password || url.port)
        continue;
      const paper =
        /^\/(?:abs|pdf|html)\/(\d{4}\.\d{4,5}(?:v\d+)?)(?:\.pdf)?$/.exec(
          url.pathname,
        );
      if (url.hostname === "arxiv.org" && paper && !url.hash) {
        const id = paper[1].split("v")[0];
        if (!sources.has(id))
          sources.set(id, { label: `arXiv:${paper[1]}`, href });
      } else if (
        url.hostname === "doi.org" &&
        /^\/10\.\d{4,9}\/.+/.test(url.pathname)
      ) {
        sources.set(url.pathname, { label: "DOI", href });
      } else if (
        url.hostname === "github.com" &&
        /^\/[\w-]+\/[\w.-]+\/?$/.test(url.pathname)
      ) {
        sources.set(url.pathname, { label: "GitHub", href });
      }
    }
    node.content?.forEach(collect);
  }
  if (content) collect(content);
  return [...sources.values()];
}

function titleKey(value: string) {
  return value
    .trim()
    .replace(
      /([a-zA-Z0-9]) +(?=\p{Script=Han})|(\p{Script=Han}) +(?=[a-zA-Z0-9])/gu,
      "$1$2",
    );
}

export function getPostBody(
  title: string,
  content: JSONContent | null,
  toc: Array<TableOfContentsItem>,
) {
  const nodes = content?.content;
  const first = nodes?.findIndex(
    (node) =>
      node.type !== "paragraph" ||
      node.content?.some((part) => part.type !== "text" || part.text?.trim()),
  );
  const heading = first === undefined ? undefined : nodes?.[first];
  const entry = toc[0];
  if (
    !nodes ||
    first === undefined ||
    heading?.type !== "heading" ||
    heading.attrs?.level !== 1 ||
    !heading.content?.every((part) => part.type === "text") ||
    entry?.level !== 1 ||
    titleKey(entry.text) !== titleKey(title) ||
    heading.content
      .map((part) => part.text)
      .join("")
      .trim() !== entry.text.trim()
  ) {
    return { content, toc, titleId: undefined };
  }

  // 原文与缓存对象保持不变，旧的标题深链由页首 H1 接收。
  return {
    content: { ...content, content: nodes.slice(first + 1) },
    toc: toc.slice(1),
    titleId: entry.id,
  };
}
