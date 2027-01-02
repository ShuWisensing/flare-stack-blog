// @vitest-environment jsdom
import { cleanup, fireEvent, render } from "@testing-library/react";
import { createElement, type ReactNode } from "react";
import { afterEach, expect, it, vi } from "vitest";
import { getPublicNavOptions } from "@/features/theme/public-navigation";
import { m } from "@/paraglide/messages";
import { Navbar } from "./navbar";

vi.mock("@tanstack/react-router", () => ({
  Link: ({ children, to }: { children: ReactNode; to: string }) =>
    createElement("a", { href: to }, children),
  useRouteContext: () => ({ siteConfig: { title: "libre" } }),
}));
vi.mock("@/features/tags/queries", () => ({ tagsQueryOptions: {} }));
vi.mock("@tanstack/react-query", () => ({
  useSuspenseQuery: () => ({
    data: Array.from({ length: 192 }, (_, id) => ({
      id,
      name: "topic-" + id,
      postCount: 192 - id,
    })),
  }),
}));
vi.mock("@/components/common/theme-toggle", () => ({
  ThemeToggle: () => null,
}));

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

it("学术主页提供研究笔记与开源项目的直达入口", () => {
  const { getByRole } = render(
    createElement(Navbar, {
      navOptions: getPublicNavOptions(),
      onMenuClick: vi.fn(),
    }),
  );
  expect(
    getByRole("link", { name: "Libre Sensing" }).getAttribute("href"),
  ).toBe("/");
  expect(
    getByRole("link", { name: /研究笔记|Research Notes/ }).getAttribute("href"),
  ).toBe("/posts");
  expect(
    getByRole("link", { name: m.projects_title() }).getAttribute("href"),
  ).toBe("/projects");
});

it("手机横屏、旋转和滚动后都能打开导航", () => {
  vi.stubGlobal("innerHeight", 390);
  const onMenuClick = vi.fn();
  const props = {
    navOptions: [],
    onMenuClick,
  };
  const { getByRole } = render(createElement(Navbar, props));
  for (const height of [390, 844]) {
    vi.stubGlobal("innerHeight", height);
    fireEvent.resize(window);
    vi.stubGlobal("scrollY", 250);
    fireEvent.scroll(window);
    fireEvent.click(getByRole("button", { name: /菜单|menu/i }));
  }
  expect(onMenuClick).toHaveBeenCalledTimes(2);
});

it("归档首屏只渲染 8 个常用标签，读者可以展开全部并收起", async () => {
  const { Tags } = await import("../components/tags");
  const { getAllByRole, getByRole, getByText } = render(createElement(Tags));
  expect(getAllByRole("link")).toHaveLength(8);
  fireEvent.click(getByRole("button", { name: m.tags_expand() }));
  expect(getAllByRole("link")).toHaveLength(192);
  expect(getByText("topic-191")).toBeTruthy();
  fireEvent.click(getByRole("button", { name: m.tags_collapse() }));
  expect(getAllByRole("link")).toHaveLength(8);
});
