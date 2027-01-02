import type { JSONContent } from "@tiptap/react";
import { createElement, type ReactNode } from "react";
import { MathFormula } from "@/components/content/math-formula";
import { slugify } from "@/features/posts/utils/content";
import { CodeBlock } from "./code-block";
import { ImageDisplay } from "./image-display";

// 阅读页只处理公开的 Tiptap JSON，不在每次请求中创建编辑器 schema 与文档树。
function textOf(node: JSONContent): string {
  if (node.type === "text") return node.text ?? "";
  return node.content?.map(textOf).join("") ?? "";
}

function renderText(node: JSONContent, key: number): ReactNode {
  let text: ReactNode = node.text;
  for (const mark of node.marks ?? []) {
    switch (mark.type) {
      case "bold":
        text = <strong key={key}>{text}</strong>;
        break;
      case "italic":
        text = <em key={key}>{text}</em>;
        break;
      case "strike":
        text = (
          <s
            key={key}
            className="line-through opacity-50 decoration-foreground/40"
          >
            {text}
          </s>
        );
        break;
      case "underline":
        text = (
          <u
            key={key}
            className="underline underline-offset-4 decoration-border/60"
          >
            {text}
          </u>
        );
        break;
      case "code":
        text = (
          <code
            key={key}
            className="font-mono text-sm px-1 text-foreground/80 bg-muted/40 rounded-sm"
            spellCheck={false}
          >
            {text}
          </code>
        );
        break;
      case "link": {
        const href = mark.attrs?.href;
        if (
          typeof href !== "string" ||
          !URL.canParse(href, "https://example.org/")
        )
          break;
        const protocol = new URL(href, "https://example.org/").protocol;
        if (
          !["https:", "http:", "mailto:", "tel:", "ftp:", "sms:"].includes(
            protocol,
          )
        )
          break;
        text = (
          <a
            key={key}
            href={href}
            title={mark.attrs?.title}
            target={mark.attrs?.target}
            rel="noopener noreferrer nofollow"
            className="font-normal underline underline-offset-4 decoration-border hover:decoration-foreground transition-all duration-300 cursor-pointer text-foreground"
          >
            {text}
          </a>
        );
        break;
      }
      default:
        throw new Error("不支持的正文标记：" + mark.type);
    }
  }
  return text;
}

function dimension(value: unknown) {
  const n = typeof value === "string" ? Number.parseInt(value, 10) : value;
  return typeof n === "number" && Number.isFinite(n) && n > 0 ? n : undefined;
}

function renderNode(node: JSONContent, key: number): ReactNode {
  const a = node.attrs;
  switch (node.type) {
    case "text":
      return renderText(node, key);
    case "image":
      return (
        <ImageDisplay
          key={key}
          src={a?.src}
          alt={a?.alt === "null" ? "" : a?.alt}
          width={dimension(a?.width)}
          height={dimension(a?.height)}
        />
      );
    case "codeBlock":
      return (
        <CodeBlock
          key={key}
          code={textOf(node)}
          language={a?.language}
          highlightedHtml={a?.highlightedHtml}
        />
      );
    case "hardBreak":
      return <br key={key} />;
    case "horizontalRule":
      return <hr key={key} />;
    case "inlineMath":
    case "blockMath":
      return (
        <MathFormula
          key={key}
          latex={a?.latex}
          mode={node.type === "inlineMath" ? "inline" : "block"}
        />
      );
  }
  const children = node.content?.map(renderNode);
  switch (node.type) {
    case "doc":
      return children;
    case "paragraph":
      return <p key={key}>{children}</p>;
    case "heading": {
      const level = a?.level;
      if (!Number.isInteger(level) || level < 1 || level > 6)
        throw new Error("无效正文标题级别");
      const id = slugify(textOf(node));
      return createElement(
        "h" + level,
        { key, id, "data-toc-id": id },
        children,
      );
    }
    case "blockquote":
      return (
        <blockquote
          key={key}
          className="my-6 pl-4 border-l-2 border-muted-foreground/30 italic text-muted-foreground font-serif text-lg leading-relaxed tracking-tight"
        >
          {children}
        </blockquote>
      );
    case "bulletList":
      return <ul key={key}>{children}</ul>;
    case "orderedList":
      return (
        <ol key={key} start={a?.start} type={a?.type}>
          {children}
        </ol>
      );
    case "listItem":
      return <li key={key}>{children}</li>;
    case "table":
      return (
        <div className="reader-table" key={key}>
          <table>
            <tbody>{children}</tbody>
          </table>
        </div>
      );
    case "tableRow":
      return <tr key={key}>{children}</tr>;
    case "tableCell":
    case "tableHeader": {
      const Cell = node.type === "tableCell" ? "td" : "th";
      return (
        <Cell
          key={key}
          colSpan={a?.colspan}
          rowSpan={a?.rowspan}
          style={a?.style ? { width: a.style } : undefined}
        >
          {children}
        </Cell>
      );
    }
    default:
      throw new Error("不支持的正文节点：" + node.type);
  }
}
export function renderReact(content: JSONContent) {
  return renderNode(content, 0);
}
