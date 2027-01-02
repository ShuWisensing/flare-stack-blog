import { Link, useRouteContext } from "@tanstack/react-router";
import { Layers, Orbit, Radio } from "lucide-react";
import { m } from "@/paraglide/messages";
import { SocialLinks } from "../../components/profile";

function Sky({ src }: { src: string }) {
  return (
    <div className="libre-sky" aria-hidden="true">
      <img src={src} alt="" fetchPriority="high" />
      <svg viewBox="0 0 540 240" fill="none" preserveAspectRatio="none">
        <g stroke="currentColor" strokeWidth="0.85">
          {Array.from({ length: 14 }, (_, i) => (
            <path
              key={i}
              d={`M0 ${170 + i * 3} C125 ${96 + i * 5} 180 ${275 - i * 8} 285 ${164 - i * 3} S425 ${218 + i * 6} 540 ${93 + i * 5}`}
            />
          ))}
        </g>
      </svg>
    </div>
  );
}

export function Intro() {
  const { siteConfig } = useRouteContext({ from: "__root__" });
  const { avatar, homeBg } = siteConfig.theme.fuwari;
  const topics = [
    {
      tagName: "无线感知",
      label: m.research_wireless(),
      detail: "WiFi · mmWave · RFID",
      Icon: Radio,
    },
    {
      tagName: "多模态",
      label: m.research_multimodal(),
      detail: "Cross-modal Learning",
      Icon: Layers,
    },
    {
      tagName: "AI Agent",
      label: m.research_agents(),
      detail: "LLM · RAG · Agent",
      Icon: Orbit,
    },
  ];

  return (
    <>
      <section className="libre-intro">
        {homeBg && <Sky src={homeBg} />}
        {avatar && (
          <img
            className="libre-avatar"
            src={avatar}
            alt=""
            width={132}
            height={132}
          />
        )}
        <div className="libre-bio">
          <h1>{siteConfig.author}</h1>
          <p className="libre-discipline" lang="en">
            Wireless Sensing &amp; Artificial Intelligence
          </p>
          <p className="libre-intro-copy">{m.research_intro()}</p>
          <SocialLinks showLabels />
        </div>
      </section>
      <nav className="libre-topics" aria-label={m.research_interests()}>
        {topics.map(({ tagName, label, detail, Icon }) => (
          <Link key={tagName} to="/posts" search={{ tagName }}>
            <Icon size={26} strokeWidth={1.5} aria-hidden="true" />
            <span>
              {label}
              <small lang="en">{detail}</small>
            </span>
          </Link>
        ))}
      </nav>
    </>
  );
}
