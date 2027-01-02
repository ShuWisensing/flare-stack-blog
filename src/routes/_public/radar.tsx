import { createFileRoute, notFound } from "@tanstack/react-router";
import { z } from "zod";
import { getTimelineFn } from "@/features/research/catalog.api";
import { series } from "@/features/research/timeline";
import { RadarPage } from "@/features/theme/themes/fuwari/pages/radar";
import { CACHE_CONTROL } from "@/lib/constants";
import { m } from "@/paraglide/messages";

export const Route = createFileRoute("/_public/radar")({
  headers: () => ({ "Cache-Control": CACHE_CONTROL.public["Cache-Control"] }),
  validateSearch: z.object({
    topic: z.coerce.string().optional(),
    entry: z.coerce.string().optional(),
  }),
  loaderDeps: ({ search }) => ({
    slug: search.topic ?? series[0].slug,
    entry: search.entry,
  }),
  loader: async ({ deps }) => {
    if (!series.some((t) => t.slug === deps.slug)) throw notFound();
    const data = await getTimelineFn({ data: deps });
    if (!data) throw notFound();
    return data;
  },
  head: ({ loaderData }) => ({
    meta: [{ title: loaderData?.title + " · " + m.research_journal() }],
    links: [
      {
        rel: "alternate",
        type: "application/rss+xml",
        href: "/feeds/" + loaderData?.slug + ".xml",
      },
    ],
  }),
  component: RadarRoute,
});
function RadarRoute() {
  const props = Route.useLoaderData();
  const { entry } = Route.useSearch();
  return <RadarPage key={entry || props.slug} {...props} entry={entry} />;
}
