import { Link } from "@tanstack/react-router";
import {
  ArrowUpRight,
  Bot,
  CarFront,
  Cpu,
  RadioTower,
  Telescope,
} from "lucide-react";
import type { PostItem } from "@/features/posts/schema/posts.schema";
import { TRACKING_POST_TITLES } from "@/features/posts/utils/category";
import type { HomePageProps } from "@/features/theme/contract/pages";
import { m } from "@/paraglide/messages";
import { SectionHeading } from "./section-heading";

const topics = new Map([
  ["无线感知前沿", { Icon: RadioTower, text: m.radar_wireless }],
  ["AI 技术新闻", { Icon: Cpu, text: m.radar_ai }],
  ["具身智能前沿", { Icon: Bot, text: m.radar_robotics }],
  ["自动驾驶前沿", { Icon: CarFront, text: m.radar_driving }],
]);

export function Radar({
  posts,
  picks,
}: {
  posts: PostItem[];
  picks: HomePageProps["picks"];
}) {
  const ordered = [
    ...TRACKING_POST_TITLES.flatMap((title) =>
      posts.filter((post) => post.title === title),
    ),
    ...posts.filter((post) => !TRACKING_POST_TITLES.includes(post.title)),
  ];
  return (
    <section className="libre-radar">
      <SectionHeading
        title={m.research_journal()}
        english="Research Radar"
        section="tracking"
      />
      {picks.length > 0 && (
        <div className="watch-home">
          {picks.map((x) => (
            <Link
              key={x.id}
              to="/radar"
              search={{ topic: x.slug, entry: x.id }}
            >
              <time dateTime={x.date}>{x.date.replaceAll("-", ".")}</time>
              <strong>{x.title}</strong>
              <ArrowUpRight size={15} />
            </Link>
          ))}
        </div>
      )}
      {ordered.map((post) => {
        const topic = topics.get(post.title);
        const Icon = topic ? topic.Icon : Telescope;
        return (
          <Link
            key={post.slug}
            {...(topic
              ? { to: "/radar" as const, search: { topic: post.slug } }
              : { to: "/post/$slug" as const, params: { slug: post.slug } })}
            className="libre-topic"
          >
            <span className="libre-topic-icon">
              <Icon size={21} strokeWidth={1.6} aria-hidden="true" />
            </span>
            <span>
              <strong>{post.title}</strong>
              <small>{topic ? topic.text() : post.summary}</small>
              <small>
                <time dateTime={post.updatedAt.toISOString()}>
                  {m.study_latest()} ·{" "}
                  {post.updatedAt
                    .toISOString()
                    .slice(0, 10)
                    .replaceAll("-", ".")}
                </time>
              </small>
            </span>
            <ArrowUpRight size={17} strokeWidth={1.6} aria-hidden="true" />
          </Link>
        );
      })}
      {posts.length === 0 && <p className="py-6">{m.posts_no_posts()}</p>}
    </section>
  );
}
