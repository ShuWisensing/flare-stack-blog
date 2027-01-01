// @vitest-environment jsdom
import { cleanup, fireEvent, render } from "@testing-library/react";
import { createElement, type ReactNode } from "react";
import { afterEach, expect, it, vi } from "vitest";
import { Navbar } from "./navbar";

vi.mock("@tanstack/react-router", () => ({
  Link: ({ children }: { children: ReactNode }) => children,
  useRouteContext: () => ({ siteConfig: { title: "libre" } }),
}));
vi.mock("@/components/common/theme-toggle", () => ({
  ThemeToggle: () => null,
}));

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

it("项目页在手机横屏页顶和旋转后都能打开导航", () => {
  vi.stubGlobal("innerHeight", 390);
  const onMenuClick = vi.fn();
  const content = document.createElement("div");
  const props = {
    navOptions: [],
    onMenuClick,
    contentRef: { current: content },
  };
  const { container, getByRole } = render(createElement(Navbar, props));
  for (const height of [390, 844]) {
    vi.stubGlobal("innerHeight", height);
    fireEvent.resize(window);
    const nav = container.querySelector("#fuwari-navbar-wrapper")!;
    expect(nav.classList.contains("pointer-events-none")).toBe(false);
    expect(nav.classList.contains("opacity-0")).toBe(false);
    fireEvent.click(getByRole("button", { name: /菜单|menu/i }));
  }
  expect(onMenuClick).toHaveBeenCalledTimes(2);
  vi.stubGlobal("scrollY", 250);
  fireEvent.scroll(window);
  const nav = container.querySelector("#fuwari-navbar-wrapper")!;
  expect(nav.classList.contains("pointer-events-none")).toBe(true);
  vi.spyOn(content, "getBoundingClientRect").mockReturnValue(
    new DOMRect(0, 200),
  );
  fireEvent.resize(window);
  expect(nav.classList.contains("pointer-events-none")).toBe(false);
});
