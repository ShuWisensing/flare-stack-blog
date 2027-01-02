import { useNavigate } from "@tanstack/react-router";
import { memo, useEffect, useRef } from "react";
import type { TableOfContentsItem } from "@/features/posts/utils/toc";
import { m } from "@/paraglide/messages";

type OutlineProps = {
  headers: TableOfContentsItem[];
  active: string;
  onJump?: () => void;
};

export const InlineTableOfContents = memo(function InlineTableOfContents({
  headers,
  active,
  onJump,
}: OutlineProps) {
  const navigate = useNavigate();
  const nav = useRef<HTMLElement>(null);
  const level = Math.min(...headers.map(({ level }) => level));
  useEffect(() => {
    const panel = nav.current;
    const link = panel?.querySelector<HTMLElement>('[aria-current="location"]');
    if (!panel || !link || !active) return;
    const top = link.offsetTop;
    const bottom = top + link.offsetHeight;
    if (
      top < panel.scrollTop ||
      bottom > panel.scrollTop + panel.clientHeight
    ) {
      panel.scrollTop = top - panel.clientHeight / 3;
    }
  }, [active]);
  return (
    <nav
      ref={nav}
      aria-label={m.reader_contents()}
      className="reader-outline fuwari-toc-scrollbar"
    >
      {headers.map((item) => (
        <a
          key={item.id}
          href={`#${item.id}`}
          aria-current={item.id === active ? "location" : undefined}
          style={{
            paddingInlineStart: `${1 + Math.max(item.level - level, 0) * 1.1}rem`,
          }}
          data-sub={item.level > level || undefined}
          onClick={(e) => {
            if (e.ctrlKey || e.metaKey || e.altKey || e.shiftKey) return;
            e.preventDefault();
            const target = document.getElementById(item.id);
            if (!target) return;
            onJump?.();
            target.scrollIntoView({ block: "start" });
            void navigate({
              hash: item.id,
              search: true,
              replace: true,
              resetScroll: false,
              hashScrollIntoView: false,
            });
          }}
        >
          {item.text}
        </a>
      ))}
    </nav>
  );
});
