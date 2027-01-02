import { useSuspenseQuery } from "@tanstack/react-query";
import { createFileRoute, notFound } from "@tanstack/react-router";
import { z } from "zod";
import { paperQuery } from "@/features/research/catalog.api";
import { Library } from "@/features/theme/themes/fuwari/pages/library";
import { CACHE_CONTROL } from "@/lib/constants";
import { m } from "@/paraglide/messages";

export const Route = createFileRoute("/_public/papers")({
  headers: () => CACHE_CONTROL.private,
  validateSearch: z.object({
    pick: z.union([z.string(), z.number()]).optional(),
    compare: z.union([z.boolean(), z.string(), z.number()]).optional(),
  }),
  loaderDeps: ({ search }) => ({ pick: search.pick, compare: search.compare }),
  loader: async ({ context, deps }) => {
    if (deps.compare !== undefined && typeof deps.compare !== "boolean")
      throw notFound();
    if (deps.pick !== undefined && !/^\d+(,\d+){0,3}$/.test(String(deps.pick)))
      throw notFound();
    await context.queryClient.ensureQueryData(paperQuery);
  },
  head: () => ({ meta: [{ title: m.research_library() }] }),
  component: LibraryRoute,
});
function LibraryRoute() {
  const { data } = useSuspenseQuery(paperQuery);
  const { pick, compare } = Route.useSearch();
  const navigate = Route.useNavigate();
  const ids = new Set(pick?.toString().split(",").map(Number));
  const selected = data.filter((row) => ids.has(row.id));
  function change(next: number[], view = false) {
    void navigate({
      search: {
        pick: next.length ? next.join(",") : undefined,
        compare: view || undefined,
      },
      replace: !view,
      resetScroll: view,
    });
  }
  return (
    <Library
      notes={data}
      selected={selected}
      compare={!!compare}
      change={change}
    />
  );
}
