import { useQuery } from "@tanstack/react-query";
import { createFileRoute, useNavigate } from "@tanstack/react-router";
import theme from "@theme";
import { useEffect, useMemo, useState } from "react";
import { z } from "zod";
import {
  searchDocsQueryOptions,
  searchMetaQuery,
} from "@/features/search/queries";
import type { SearchScope } from "@/features/theme/contract/pages/search";
import { useDebounce } from "@/hooks/use-debounce";
import { m } from "@/paraglide/messages";

const searchSchema = z.object({
  q: z.coerce.string().optional(),
});

export const Route = createFileRoute("/_public/search")({
  validateSearch: (search) => searchSchema.parse(search),
  component: SearchRoute,
  loader: () => {
    return {
      title: m.search_title(),
    };
  },
  head: ({ loaderData }) => {
    return {
      meta: [
        {
          title: loaderData?.title,
        },
      ],
    };
  },
});

function SearchRoute() {
  const search = Route.useSearch();
  const navigate = useNavigate({ from: Route.fullPath });

  const [query, setQuery] = useState(search.q || "");
  const [scope, setScope] = useState<SearchScope>("all");

  useEffect(() => {
    if (search.q !== undefined && search.q !== query) {
      setQuery(search.q);
    }
  }, [search.q]);

  const debouncedQuery = useDebounce(query, 300);

  useEffect(() => {
    if (debouncedQuery !== (search.q || "")) {
      navigate({
        search: (prev) => ({
          ...prev,
          q: debouncedQuery || undefined,
        }),
        replace: true,
      });
    }
  }, [debouncedQuery, navigate, search.q]);

  const { data: meta, error: metaError } = useQuery({
    ...searchMetaQuery,
    staleTime: 5 * 60 * 1000,
  });

  const {
    data: results,
    isLoading: isSearching,
    error,
  } = useQuery({
    ...searchDocsQueryOptions(
      debouncedQuery.trim(),
      meta?.version || "init",
      scope === "tracking" || scope === "paper" ? scope : undefined,
    ),
    enabled:
      scope !== "projects" &&
      debouncedQuery.trim().length > 0 &&
      !!meta?.version,
    staleTime: Infinity,
  });

  const searchResults = useMemo(() => results ?? [], [results]);

  const handleQueryChange = (newQuery: string) => {
    setQuery(newQuery);
  };

  const handleSelectPost = (slug: string, hash?: string) => {
    navigate({ to: "/post/$slug", params: { slug }, hash });
  };

  const handleBack = () => {
    navigate({ to: "/" });
  };

  return (
    <theme.SearchPage
      scope={scope}
      onScopeChange={setScope}
      failure={
        metaError || error
          ? m.search_failed_request()
          : meta === null
            ? m.search_not_indexed()
            : undefined
      }
      query={query}
      results={searchResults}
      isSearching={isSearching}
      onQueryChange={handleQueryChange}
      onSelectPost={handleSelectPost}
      onBack={handleBack}
    />
  );
}
