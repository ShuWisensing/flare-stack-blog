import { Link2, ListTree, X } from "lucide-react";
import { type RefObject, useEffect, useRef, useState } from "react";
import { toast } from "sonner";
import type { TableOfContentsItem } from "@/features/posts/utils/toc";
import { m } from "@/paraglide/messages";
import { InlineTableOfContents } from "./inline-table-of-contents";
import { useResume } from "./reading";

function useReadingPosition(
  article: RefObject<HTMLElement | null>,
  headers: TableOfContentsItem[],
) {
  const [progress, setProgress] = useState(0);
  const [active, setActive] = useState("");
  useEffect(() => {
    const root = article.current!;
    const headings = headers
      .map(({ id }) => document.getElementById(id))
      .filter((el) => el !== null);
    let frame = 0;
    function update() {
      frame = 0;
      const box = root.getBoundingClientRect();
      const distance = window.scrollY + box.bottom - window.innerHeight;
      const ratio = distance > 0 ? window.scrollY / distance : 1;
      setProgress(Math.round(100 * Math.min(1, Math.max(0, ratio))));
      if (!headings.length) return;
      // 长期追踪文章有上百个日期标题，按文档顺序二分定位当前章节。
      const line =
        parseFloat(getComputedStyle(headings[0]).scrollMarginTop) + 10;
      let start = 0;
      let end = headings.length;
      while (start < end) {
        const mid = (start + end) >>> 1;
        if (headings[mid].getBoundingClientRect().top <= line) start = mid + 1;
        else end = mid;
      }
      setActive(headings[Math.max(0, start - 1)].id);
    }
    const schedule = () => {
      if (!frame) frame = requestAnimationFrame(update);
    };
    const observer = new ResizeObserver(schedule);
    observer.observe(root);
    window.addEventListener("scroll", schedule, { passive: true });
    window.addEventListener("resize", schedule);
    update();
    return () => {
      observer.disconnect();
      window.removeEventListener("scroll", schedule);
      window.removeEventListener("resize", schedule);
      cancelAnimationFrame(frame);
    };
  }, [headers, article]);
  return { progress, active };
}

async function copyLink() {
  try {
    await navigator.clipboard.writeText(
      window.location.origin + window.location.pathname + window.location.hash,
    );
    toast.success(m.post_share_success());
  } catch {
    toast.error(m.post_share_error(), {
      description: m.post_share_error_desc(),
    });
  }
}

export default function TableOfContents({
  slug,
  title,
  headers,
  article,
}: {
  slug: string;
  title: string;
  headers: TableOfContentsItem[];
  article: RefObject<HTMLElement | null>;
}) {
  const { progress, active } = useReadingPosition(article, headers);
  const { resume, jump, dismiss } = useResume(
    slug,
    title,
    headers,
    active,
    progress,
  );
  const [size, setSize] = useState(0);
  const [open, setOpen] = useState(false);
  const dialog = useRef<HTMLDialogElement>(null);
  function resizeText(next: number) {
    const root = article.current!;
    const prose = root.querySelector<HTMLElement>(".reader-prose");
    // 在正文中调字号时，保持当前段落相对视口的位置。
    const visibleTop = parseFloat(getComputedStyle(root).scrollMarginTop);
    const anchor =
      prose &&
      Array.from(prose.children).find(
        (el) => el.getBoundingClientRect().bottom > visibleTop,
      );
    const previous = anchor?.getBoundingClientRect().top;
    root.style.setProperty("--reader-adjust", `${next / 16}rem`);
    setSize(next);
    if (anchor && previous !== undefined && window.scrollY > 0) {
      window.scrollBy({
        top: anchor.getBoundingClientRect().top - previous,
        behavior: "instant",
      });
    }
  }
  useEffect(() => {
    const root = article.current!;
    return () => {
      root.style.removeProperty("--reader-adjust");
    };
  }, [article]);
  useEffect(() => {
    if (!open) return;
    const panel = dialog.current!;
    panel.showModal();
    return () => panel.close();
  }, [open]);
  return (
    <aside className="reader-rail">
      {resume && (
        <div className="study-resume study-row">
          <button type="button" onClick={jump}>
            {m.research_resume()} · {resume.section}
          </button>
          <button type="button" onClick={dismiss}>
            {m.research_top()}
          </button>
        </div>
      )}
      <div className="reader-tools">
        {headers.length > 0 && (
          <button
            className="reader-open"
            type="button"
            onClick={() => setOpen(true)}
            aria-haspopup="dialog"
          >
            <ListTree size={17} aria-hidden="true" />
            {m.reader_contents()}
          </button>
        )}
        <div
          role="group"
          className="reader-font"
          aria-label={m.reader_text_size()}
        >
          <button
            type="button"
            title={m.reader_smaller()}
            aria-label={m.reader_smaller()}
            disabled={size === -2}
            onClick={() => resizeText(size - 1)}
          >
            A−
          </button>
          <button
            type="button"
            title={m.reader_larger()}
            aria-label={m.reader_larger()}
            disabled={size === 4}
            onClick={() => resizeText(size + 1)}
          >
            A+
          </button>
        </div>
        <button
          type="button"
          title={m.reader_copy()}
          aria-label={m.reader_copy()}
          onClick={copyLink}
        >
          <Link2 size={17} aria-hidden="true" />
          <span>{m.reader_copy()}</span>
        </button>
      </div>
      <div className="reader-progress">
        <progress value={progress} max={100} aria-label={m.reader_progress()} />
        <span aria-hidden="true">{progress}%</span>
      </div>
      {headers.length > 0 && (
        <>
          <div className="reader-sections">
            <h2>
              <ListTree size={17} aria-hidden="true" />
              {m.reader_contents()}
            </h2>
            <InlineTableOfContents headers={headers} active={active} />
          </div>
          {open && (
            <dialog
              className="reader-panel"
              ref={dialog}
              aria-label={m.reader_contents()}
              onCancel={() => setOpen(false)}
              onClick={(e) => {
                if (e.target === e.currentTarget) setOpen(false);
              }}
            >
              <div>
                <h2>
                  {m.reader_contents()}
                  <button
                    type="button"
                    aria-label={m.common_close()}
                    onClick={() => setOpen(false)}
                  >
                    <X size={19} />
                  </button>
                </h2>
                <InlineTableOfContents
                  headers={headers}
                  active={active}
                  onJump={() => {
                    dialog.current!.close();
                    setOpen(false);
                  }}
                />
              </div>
            </dialog>
          )}
        </>
      )}
    </aside>
  );
}
