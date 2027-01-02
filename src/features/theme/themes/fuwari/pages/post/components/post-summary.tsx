import { m } from "@/paraglide/messages";

// 三篇精选笔记的导读与原文分开维护，数值和适用条件均来自文中的实验与证据。
export const paperBriefs = new Map([
  [
    "rf-cmg-wifi-mmwave-rfid-reading",
    {
      attribution: () => m.reader_by_others({ name: "Zhixiong Yang" }),
      year: 2026,
      points: [m.reader_rf_question, m.reader_rf_result, m.reader_rf_limit],
    },
  ],
  [
    "welm-image-unified-generation-reading",
    {
      attribution: () => "WeChat Vision, Tencent",
      year: 2026,
      points: [
        m.reader_welm_question,
        m.reader_welm_result,
        m.reader_welm_limit,
      ],
    },
  ],
  [
    "monostatic-isac-coupling-leakage-beamforming-reading",
    {
      attribution: () => m.reader_by_others({ name: "Stylianos D. Asimonis" }),
      year: 2026,
      points: [
        m.reader_isac_question,
        m.reader_isac_result,
        m.reader_isac_limit,
      ],
    },
  ],
]);

export function PostSummary({
  summary,
  points,
}: {
  summary: string | null;
  points?: Array<() => string>;
}) {
  if (points) {
    const labels = [m.reader_question(), m.reader_result(), m.reader_limit()];
    return (
      <dl className="reader-brief">
        {points.map((point, i) => (
          <div key={labels[i]}>
            <dt>{labels[i]}</dt>
            <dd>{point()}</dd>
          </div>
        ))}
      </dl>
    );
  }
  if (!summary?.trim()) return null;
  return (
    <div className="reader-brief">
      <strong>{m.post_summary_title()}</strong>
      <p>{summary}</p>
    </div>
  );
}
