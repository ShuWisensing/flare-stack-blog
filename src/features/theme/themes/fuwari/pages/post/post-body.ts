import type { JSONContent } from "@tiptap/react";
import type { TableOfContentsItem } from "@/features/posts/utils/toc";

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
    entry.text.trim() !== title.trim() ||
    heading.content
      .map((part) => part.text)
      .join("")
      .trim() !== title.trim()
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
