import { useLocation } from "@tanstack/react-router";
import { useState } from "react";
import type { PublicLayoutProps } from "@/features/theme/contract/layouts";
import { BackToTop } from "../components/control/back-to-top";
import { Sidebar } from "../components/sidebar";
import { Footer } from "./footer";
import { MobileMenu } from "./mobile-menu";
import { Navbar } from "./navbar";

export function PublicLayout({
  children,
  navOptions,
  user,
  isSessionLoading,
  logout,
}: PublicLayoutProps) {
  const [isMenuOpen, setIsMenuOpen] = useState(false);
  const showSidebar = useLocation({
    select: ({ pathname }) =>
      !["/", "/projects", "/papers", "/reading", "/radar", "/search"].includes(
        pathname,
      ) && !pathname.startsWith("/post/"),
  });

  return (
    <div className="libre-public min-h-screen flex flex-col">
      <Navbar
        navOptions={navOptions}
        onMenuClick={() => setIsMenuOpen(true)}
        user={user}
        isLoading={isSessionLoading}
      />
      {isMenuOpen && (
        <MobileMenu
          navOptions={navOptions}
          onClose={() => setIsMenuOpen(false)}
          user={user}
          logout={logout}
        />
      )}
      <div
        className={
          showSidebar ? "libre-shell libre-inner flex-1" : "libre-shell flex-1"
        }
      >
        {showSidebar && <Sidebar className="order-2 lg:order-1" />}
        <main className="min-w-0 order-1 lg:order-2">{children}</main>
      </div>
      <Footer navOptions={navOptions} />
      <BackToTop />
    </div>
  );
}
