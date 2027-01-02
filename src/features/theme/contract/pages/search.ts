export interface SearchResultItem {
  post: {
    id: string;
    slug: string;
    title: string;
    summary: string | null;
    tags: Array<string>;
  };
  score: number;
  matches: {
    title: string | null;
    summary: string | null;
    contentSnippet: string | null;
    sections: Array<{ id: string; text: string; snippet: string | null }>;
  };
}

export type SearchScope = "all" | "tracking" | "paper" | "projects";
export interface SearchPageProps {
  scope: SearchScope;
  onScopeChange: (scope: SearchScope) => void;
  query: string;
  results: Array<SearchResultItem>;
  isSearching: boolean;
  onQueryChange: (query: string) => void;
  onSelectPost: (slug: string, hash?: string) => void;
  failure?: string;
  onBack: () => void;
}
