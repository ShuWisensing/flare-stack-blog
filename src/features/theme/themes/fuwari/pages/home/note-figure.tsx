import { m } from "@/paraglide/messages";

function Waveform() {
  return (
    <>
      <path d="M0 54H160" strokeDasharray="2 4" />
      {Array.from({ length: 13 }, (_, i) => (
        <path
          key={i}
          strokeWidth="1.1"
          d={`M-5 ${36 + i * 3} Q15 ${36 + i * 3} 27 ${45 + i * 2} T52 ${55 - i}
              C70 ${10 + i * 5} 70 ${-4 + i * 8} 87 ${54 + i * 2}
              S110 ${90 - i * 6} 125 ${56 - i * 2} T170 ${50 + i * 2}`}
        />
      ))}
    </>
  );
}

function Layers() {
  return (
    <>
      <path d="M26 34V76M80 10V98M134 34V76" strokeDasharray="3 3" />
      {[0, 1, 2].map((i) => (
        <g
          key={i}
          transform={`translate(80 ${74 - i * 20}) scale(1 .45) rotate(45)`}
        >
          <rect
            x="-38"
            y="-38"
            width="76"
            height="76"
            fill="var(--figure-paper)"
            strokeWidth="2"
          />
          {[-19, 0, 19].map((t) => (
            <path key={t} d={`M-38 ${t}h76M${t} -38v76`} />
          ))}
          <path
            d="M-38 -19h19V0h-19zM0 0h19v19H0zM19 -38h19v19H19z"
            fill="currentColor"
            fillOpacity=".45"
          />
        </g>
      ))}
    </>
  );
}

function ArrayPattern() {
  return (
    <g transform="translate(80 88)">
      {[24, 48, 72].map((r) => (
        <path
          key={r}
          d={`M-${r} 0A${r} ${r} 0 0 1 ${r} 0`}
          strokeDasharray="3 3"
        />
      ))}
      <path d="M-80 0H80M0 0V-82M-55 -55L0 0L55 -55" opacity=".55" />
      {[-66, -33, 0, 33, 66].map((angle) => (
        <ellipse
          key={angle}
          transform={`rotate(${angle})`}
          cy={angle === 0 ? -38 : -21}
          rx="10"
          ry={angle === 0 ? 38 : 21}
          fill="currentColor"
          fillOpacity=".18"
          strokeWidth="1.5"
        />
      ))}
      {[-24, -12, 0, 12, 24].map((x) => (
        <circle key={x} cx={x} r="2.5" fill="currentColor" />
      ))}
    </g>
  );
}

// 只对已编辑的笔记使用短标题和概念插图，文章原题和永久链接不变。
export const noteCovers = new Map([
  [
    "rf-cmg-wifi-mmwave-rfid-reading",
    { title: m.research_rf_cmg, Figure: Waveform, tone: "jade" },
  ],
  [
    "welm-image-unified-generation-reading",
    { title: m.research_welm, Figure: Layers, tone: "blue" },
  ],
  [
    "monostatic-isac-coupling-leakage-beamforming-reading",
    { title: m.research_isac, Figure: ArrayPattern, tone: "ochre" },
  ],
]);
