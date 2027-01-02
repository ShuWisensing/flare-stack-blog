import { Link, useRouteContext } from "@tanstack/react-router";
import { Menu, Search, UserIcon } from "lucide-react";
import { ThemeToggle } from "@/components/common/theme-toggle";
import { Skeleton } from "@/components/ui/skeleton";
import type { NavOption, UserInfo } from "@/features/theme/contract/layouts";
import { m } from "@/paraglide/messages";
import { LanguageSwitcher } from "./language-switcher";

interface NavbarProps {
  navOptions: NavOption[];
  onMenuClick: () => void;
  isLoading?: boolean;
  user?: UserInfo;
}

export function ResearchLinks({
  navOptions,
  onNavigate,
}: {
  navOptions: NavOption[];
  onNavigate?: () => void;
}) {
  const labels = new Map([
    ["home", m.research_home()],
    ["posts", m.research_notes()],
    ["projects", m.projects_title()],
  ]);
  return [
    ...navOptions,
    { id: "papers", to: "/papers" as const, label: m.research_library() },
    { id: "radar", to: "/radar" as const, label: m.research_journal() },
  ]
    .filter((item) => item.id !== "friend-links")
    .map((item) => (
      <Link
        key={item.id}
        to={item.to}
        onClick={onNavigate}
        activeOptions={{ exact: true, includeSearch: false }}
        className="libre-nav-link"
      >
        {labels.has(item.id) ? labels.get(item.id) : item.label}
      </Link>
    ));
}

export function Navbar({
  onMenuClick,
  user,
  navOptions,
  isLoading,
}: NavbarProps) {
  const { siteConfig } = useRouteContext({ from: "__root__" });

  return (
    <header className="libre-header">
      <div className="libre-shell flex items-center gap-4 md:gap-8 lg:gap-12">
        <Link to="/" className="libre-brand">
          <svg
            aria-hidden="true"
            width="36"
            height="32"
            viewBox="0 0 36 32"
            fill="none"
            stroke="currentColor"
            strokeWidth="2.4"
            strokeLinecap="round"
          >
            <path d="M2 16v1m5-6v10m5-15v20m5-24v28m5-21v14m5-11v8m5-5v2" />
          </svg>
          <span>
            {siteConfig.title === "libre" ? "Libre Sensing" : siteConfig.title}
          </span>
        </Link>
        <nav className="hidden md:flex items-stretch gap-4 lg:gap-8 whitespace-nowrap">
          <ResearchLinks navOptions={navOptions} />
        </nav>
        <div className="libre-tools">
          <Link to="/search" aria-label={m.nav_search()} title={m.nav_search()}>
            <Search aria-hidden="true" />
          </Link>
          <ThemeToggle />
          <LanguageSwitcher />
          <div className="hidden md:flex items-center">
            {isLoading ? (
              <Skeleton className="size-9 rounded-full" />
            ) : user ? (
              <Link to="/profile" aria-label={user.name}>
                {user.image ? (
                  <img
                    src={user.image}
                    alt=""
                    className="size-7 rounded-full object-cover"
                  />
                ) : (
                  <UserIcon aria-hidden="true" />
                )}
              </Link>
            ) : (
              <Link
                to="/login"
                aria-label={m.nav_login()}
                title={m.nav_login()}
              >
                <UserIcon aria-hidden="true" />
              </Link>
            )}
          </div>
          <button
            className="md:hidden"
            onClick={onMenuClick}
            aria-label={m.common_open_menu()}
            type="button"
          >
            <Menu aria-hidden="true" />
          </button>
        </div>
      </div>
    </header>
  );
}
