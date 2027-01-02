import { ClientOnly, Link, useRouteContext } from "@tanstack/react-router";
import type { NavOption } from "@/features/theme/contract/layouts";
import { m } from "@/paraglide/messages";

export function Footer({ navOptions }: { navOptions: NavOption[] }) {
  const { siteConfig } = useRouteContext({ from: "__root__" });

  return (
    <footer className="libre-shell libre-footer">
      <div>
        <ClientOnly>
          {m.footer_copyright({
            year: String(new Date().getFullYear()),
            author: siteConfig.author,
          })}
        </ClientOnly>{" "}
        {m.footer_powered_by()}{" "}
        <a href="https://tanstack.com/start" target="_blank" rel="noreferrer">
          TanStack Start
        </a>{" "}
        &amp;{" "}
        <a
          href="https://github.com/du2333/flare-stack-blog"
          target="_blank"
          rel="noreferrer"
        >
          Flare Stack Blog
        </a>
      </div>
      <nav className="flex items-center gap-6">
        <Link to="/reading">{m.research_reading()}</Link>
        {navOptions
          .filter((item) => item.id === "friend-links")
          .map((item) => (
            <Link key={item.id} to={item.to}>
              {item.label}
            </Link>
          ))}
        <a href="/rss.xml" target="_blank" rel="noreferrer">
          RSS
        </a>
        <a href="/sitemap.xml" target="_blank" rel="noreferrer">
          Sitemap
        </a>
      </nav>
    </footer>
  );
}
