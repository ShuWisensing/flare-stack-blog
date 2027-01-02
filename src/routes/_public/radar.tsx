import { createFileRoute, notFound } from "@tanstack/react-router";
import { z } from "zod";
import { getRadarFn, getTimelineFn } from "@/features/research/catalog.api";
import { bySubject } from "@/features/research/subjects";
import { series } from "@/features/research/timeline";
import { RadarPage } from "@/features/theme/themes/fuwari/pages/radar";
import {
  RadarHub,
  subjectName,
} from "@/features/theme/themes/fuwari/pages/radar-hub";
import { CACHE_CONTROL } from "@/lib/constants";
import { m } from "@/paraglide/messages";

export const Route = createFileRoute("/_public/radar")({
  headers: () => ({ "Cache-Control": CACHE_CONTROL.public["Cache-Control"] }),
  validateSearch: z.object({
    topic: z.coerce.string().optional(),
    entry: z.coerce.string().optional(),
    view: z
      .enum(["institutions", "labs", "projects", "following", "weekly"])
      .optional(),
    week: z
      .string()
      .regex(/^\d{4}-\d\d-\d\d$/)
      .optional(),
    subject: z.string().optional(),
    period: z.coerce
      .number()
      .pipe(z.union([z.literal(7), z.literal(30)]))
      .optional(),
  }),
  loaderDeps: ({ search }) => search,
  loader: async ({ deps }) => {
    const { topic, entry, subject, period } = deps;
    if (topic || entry) {
      const slug = topic ?? series[0].slug;
      if (!series.some((t) => t.slug === slug)) throw notFound();
      const archive = await getTimelineFn({ data: { slug, entry } });
      if (!archive) throw notFound();
      return { archive };
    }
    if (subject !== undefined && !bySubject.has(subject)) throw notFound();
    const week =
      deps.view === "weekly" && !subject ? (deps.week ?? "latest") : undefined;
    const hub = await getRadarFn({ data: { subject, period, week } });
    if (week && week !== "latest" && !hub.weeks.includes(week))
      throw notFound();
    return { hub };
  },
  head: ({ loaderData, match }) => {
    const name =
      loaderData?.archive?.title ?? subjectName(match.search.subject ?? "");
    const slug = loaderData?.archive?.slug;
    const feed =
      slug ?? (match.search.subject ? "radar/" + match.search.subject : null);
    return {
      meta: [
        {
          title: name
            ? name + " · " + m.research_journal()
            : m.research_journal(),
        },
      ],
      links: feed
        ? [
            {
              rel: "alternate",
              type: "application/rss+xml",
              href: "/feeds/" + feed + ".xml",
            },
          ]
        : [],
    };
  },
  component: RadarRoute,
});
function RadarRoute() {
  const { archive, hub } = Route.useLoaderData();
  const search = Route.useSearch();
  return archive ? (
    <RadarPage
      key={search.entry || archive.slug}
      {...archive}
      entry={search.entry}
    />
  ) : (
    <RadarHub key={search.subject ?? search.view} {...search} data={hub} />
  );
}
