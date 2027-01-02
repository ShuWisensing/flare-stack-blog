import { ArrowUpRight, Link2 } from "lucide-react";
import type { EventEntry } from "@/features/research/timeline";
import { m } from "@/paraglide/messages";
import { SaveReading } from "./post/components/reading";

export const pageSize = 24;
export function RadarCards({
  slug,
  items,
  fresh,
  share,
}: {
  slug: string;
  items: EventEntry[];
  fresh?: Set<string>;
  share?: (id: string) => Promise<void>;
}) {
  return (
    <>
      {items.map((x, i) => (
        <article className="study-event" key={x.id}>
          <time dateTime={x.date}>
            {x.date !== items[i - 1]?.date && x.date.replaceAll("-", ".")}
          </time>
          <div className="study-line">
            <div className="study-row">
              <small>
                {x.kind} {x.topics.map((topic) => "  ·  " + topic)}{" "}
                {fresh?.has(x.id) && <b>{m.research_new()}</b>}
              </small>
              <div className="study-actions">
                <SaveReading
                  compact
                  item={{
                    title: x.title,
                    anchor: x.id,
                    section: x.date,
                    slug,
                    event: true,
                  }}
                />
                <button
                  type="button"
                  onClick={share && (() => share(x.id))}
                  aria-label={m.reader_copy()}
                  title={m.reader_copy()}
                >
                  <Link2 size={16} />
                </button>
              </div>
            </div>
            <h2>
              <a href={x.href} target="_blank" rel="noreferrer">
                {x.title} <ArrowUpRight size={15} className="inline" />
              </a>
            </h2>
            <p>{x.summary}</p>
          </div>
        </article>
      ))}
    </>
  );
}
