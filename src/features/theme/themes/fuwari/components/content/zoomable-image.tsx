import { ExternalLink, Maximize2, Minimize2, X } from "lucide-react";
import { useRef, useState } from "react";
import { m } from "@/paraglide/messages";

interface ZoomableImageProps {
  src: string;
  alt: string;
  width?: number;
  height?: number;
}

export default function ZoomableImage({
  src,
  alt,
  width,
  height,
}: ZoomableImageProps) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [expanded, setExpanded] = useState(false);
  const [open, setOpen] = useState(false);
  return (
    <>
      <button
        type="button"
        className="reader-thumbnail"
        onClick={() => {
          setOpen(true);
          dialog.current!.showModal();
        }}
        aria-label={`${m.reader_zoom()} · ${alt}`}
        aria-haspopup="dialog"
      >
        <img src={src} alt={alt} width={width} height={height} loading="lazy" />
        <Maximize2 size={30} aria-hidden="true" />
      </button>
      <dialog
        className="reader-lightbox"
        ref={dialog}
        aria-label={alt}
        onClose={() => {
          setOpen(false);
          setExpanded(false);
        }}
      >
        {open && (
          <>
            <div className="reader-zoom-controls">
              <button type="button" onClick={() => setExpanded(!expanded)}>
                {expanded ? <Minimize2 size={16} /> : <Maximize2 size={16} />}
                {expanded ? m.reader_fit() : m.reader_zoom()}
              </button>
              {/^https?:\/\//i.test(src) && (
                <a href={src} target="_blank" rel="noopener noreferrer">
                  <ExternalLink size={16} />
                  {m.reader_original()}
                </a>
              )}
              <button
                type="button"
                onClick={() => dialog.current!.close()}
                aria-label={m.common_close()}
              >
                <X size={20} />
              </button>
            </div>
            <div
              className="reader-canvas"
              data-expanded={expanded}
              onClick={(e) => {
                if (e.target === e.currentTarget) dialog.current!.close();
              }}
            >
              <button
                type="button"
                onClick={() => setExpanded(!expanded)}
                aria-label={expanded ? m.reader_fit() : m.reader_zoom()}
              >
                <img src={src} alt={alt} />
              </button>
            </div>
          </>
        )}
      </dialog>
    </>
  );
}
