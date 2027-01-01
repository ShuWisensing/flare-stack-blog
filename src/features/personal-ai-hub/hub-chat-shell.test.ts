// @vitest-environment jsdom

import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import { createElement, useState } from "react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

const api = vi.hoisted(() => ({
  listHubWorkspacesFn: vi.fn(),
  listHubConversationsFn: vi.fn(),
  getHubConversationFn: vi.fn(),
  listHubMessagesFn: vi.fn(),
  submitHubTurnFn: vi.fn(),
  getHubTurnFn: vi.fn(),
  getHubRuntimesFn: vi.fn(),
  getHarnessStatusFn: vi.fn(),
  updateHarnessFn: vi.fn(),
  getHubModelsFn: vi.fn(),
  listHubRootsFn: vi.fn(),
  createHubWorkspaceFn: vi.fn(),
  registerHubDirectoryFn: vi.fn(),
  createHubConversationFn: vi.fn(),
  updateHubConversationFn: vi.fn(),
  renameHubWorkspaceFn: vi.fn(),
  checkHubRuntimeFn: vi.fn(),
  getHubTurnDetailsFn: vi.fn(),
  getComputerActionFn: vi.fn(),
  decideComputerActionFn: vi.fn(),
  getHubCitationFn: vi.fn(),
  getHubRequestFn: vi.fn(),
}));
vi.mock("./api/hub-chat.admin.api", () => api);
const windowApi = vi.hoisted(() => ({
  pairCodexWindowFn: vi.fn(),
  getCodexFrameFn: vi.fn(),
  sendCodexInputFn: vi.fn(),
  closeCodexWindowFn: vi.fn(),
}));
vi.mock("./api/codex-window.admin.api", () => windowApi);
const nativeApi = vi.hoisted(() => ({
  discoverNativeProjectsFn: vi.fn(),
  registerNativeProjectFn: vi.fn(),
  listNativeCodexFn: vi.fn(),
  bindNativeCodexFn: vi.fn(),
  synchronizeNativeCodexFn: vi.fn(),
}));
vi.mock("./api/hub-native.admin.api", () => nativeApi);
vi.mock("./components/wiki-graph-view", () => ({
  WikiGraphView: () => createElement("p", null, "graph"),
}));

import { HubApp, type HubLocation } from "./components/hub-app";
import { HubConversationView } from "./components/hub-conversation";

const ok = (data: unknown) => ({ data, error: null });

beforeEach(() => {
  api.getHarnessStatusFn.mockResolvedValue(
    ok({ version: "0.4.0-rc.2", state: "ready", error_reason: null }),
  );
});

it("closes the project picker after registering a discovered native project", async () => {
  nativeApi.listNativeCodexFn.mockResolvedValue(
    ok({ items: [], next_cursor: null }),
  );
  let registered = false;
  const workspace = {
    id: "native-project",
    name: "原生项目",
    kind: "agent",
    root_key: "native",
    root_path: "E:/native",
    available: true,
  };
  api.listHubWorkspacesFn.mockImplementation(async () =>
    ok({ items: registered ? [workspace] : [], next_cursor: null }),
  );
  api.listHubRootsFn.mockResolvedValue(ok({ items: [] }));
  api.listHubConversationsFn.mockResolvedValue(
    ok({ items: [], next_cursor: null }),
  );
  nativeApi.discoverNativeProjectsFn.mockResolvedValue(
    ok({
      items: [
        {
          id: "p",
          name: "原生项目",
          cwd: "E:/native",
          native_id: "n",
          available: true,
          error: null,
          workspace_id: null,
        },
      ],
      next_cursor: null,
    }),
  );
  nativeApi.registerNativeProjectFn.mockImplementation(async () => {
    registered = true;
    return ok({ workspace });
  });
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false, gcTime: 0 } },
  });
  function App() {
    const [location, navigate] = useState<HubLocation>({
      view: "chat",
      scope: "knowledge",
    });
    return createElement(HubApp, { mode: "agent", location, navigate });
  }
  render(createElement(QueryClientProvider, { client }, createElement(App)));
  fireEvent.click(await screen.findByRole("button", { name: "添加工作区" }));
  fireEvent.click(
    await screen.findByRole("button", { name: "从本机 Codex 发现项目" }),
  );
  fireEvent.click(await screen.findByRole("button", { name: "接入 原生项目" }));
  await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
  expect(await screen.findByRole("button", { name: /原生项目/ })).toBeTruthy();
  client.clear();
});

it("独立 Codex 窗口仅配对后取图，输入消费单帧，隐藏停刷，退出撤销", async () => {
  api.listHubWorkspacesFn.mockResolvedValue(
    ok({ items: [], next_cursor: null }),
  );
  const session = "a".repeat(64);
  const frame = "b".repeat(32);
  windowApi.pairCodexWindowFn.mockResolvedValue(
    ok({ session, expires_in: 300 }),
  );
  windowApi.getCodexFrameFn.mockResolvedValue(
    ok({ frame, width: 1000, height: 500, jpeg: "/9j/2Q==" }),
  );
  windowApi.sendCodexInputFn.mockResolvedValue({
    data: null,
    error: { reason: "CODEX_WINDOW_STALE" },
  });
  windowApi.closeCodexWindowFn.mockResolvedValue(ok({ ok: true }));
  const drawImage = vi.fn();
  const paint = vi
    .spyOn(HTMLCanvasElement.prototype, "getContext")
    .mockReturnValue({ drawImage } as unknown as CanvasRenderingContext2D);
  const visibility = vi
    .spyOn(document, "visibilityState", "get")
    .mockReturnValue("visible");
  const originalShow = HTMLDialogElement.prototype.showModal;
  HTMLDialogElement.prototype.showModal = function () {
    this.open = true;
  };
  vi.stubGlobal(
    "IntersectionObserver",
    class {
      constructor(notify: (entries: { isIntersecting: boolean }[]) => void) {
        reportVisible = (isIntersecting) => notify([{ isIntersecting }]);
      }
      observe() {}
      disconnect() {}
    },
  );
  let reportVisible!: (visible: boolean) => void;
  vi.stubGlobal(
    "createImageBitmap",
    vi.fn(async () => ({ width: 1000, height: 500, close: vi.fn() })),
  );
  const client = new QueryClient();
  try {
    render(
      createElement(
        QueryClientProvider,
        { client },
        createElement(HubApp, {
          mode: "agent",
          location: { view: "chat", scope: "knowledge" },
          navigate: vi.fn(),
        }),
      ),
    );
    fireEvent.click(await screen.findByRole("button", { name: "Codex 窗口" }));
    const code = await screen.findByLabelText("一次性配对码");
    expect(windowApi.getCodexFrameFn).not.toHaveBeenCalled();
    fireEvent.change(code, { target: { value: "ABCDEF123456" } });
    fireEvent.click(screen.getByRole("button", { name: "配对" }));
    await waitFor(() => expect(drawImage).toHaveBeenCalledTimes(1));
    expect(windowApi.pairCodexWindowFn).toHaveBeenCalledWith({
      data: { code: "ABCDEF123456" },
    });
    expect(windowApi.getCodexFrameFn).toHaveBeenCalledWith(
      expect.objectContaining({ data: { session } }),
    );
    const image = screen.getByLabelText("Codex 窗口画面");
    image.getBoundingClientRect = () => new DOMRect(10, 20, 500, 250);
    fireEvent.click(image, { clientX: 30, clientY: 60 });
    fireEvent.click(image, { clientX: 30, clientY: 60 });
    await screen.findByText(/画面已失效/);
    expect(windowApi.sendCodexInputFn).toHaveBeenCalledTimes(1);
    expect(windowApi.sendCodexInputFn).toHaveBeenCalledWith({
      data: { session, frame, event: { kind: "click", x: 40, y: 80 } },
    });
    expect(windowApi.getCodexFrameFn).toHaveBeenCalledTimes(1);
    fireEvent.click(screen.getByRole("button", { name: "刷新画面" }));
    await waitFor(() => expect(drawImage).toHaveBeenCalledTimes(2));
    const auto = screen.getByRole("checkbox", {
      name: /自动刷新/,
    }) as HTMLInputElement;
    fireEvent.click(auto);
    expect(auto.checked).toBe(true);
    visibility.mockReturnValue("hidden");
    fireEvent(document, new Event("visibilitychange"));
    await waitFor(() => expect(auto.checked).toBe(false));
    expect(windowApi.getCodexFrameFn).toHaveBeenCalledTimes(2);
    visibility.mockReturnValue("visible");
    fireEvent(document, new Event("visibilitychange"));
    fireEvent.click(screen.getByRole("button", { name: "刷新画面" }));
    await waitFor(() => expect(drawImage).toHaveBeenCalledTimes(3));
    windowApi.sendCodexInputFn.mockImplementationOnce(async () => {
      reportVisible(false);
      return ok({ ok: true });
    });
    fireEvent.click(screen.getByRole("button", { name: "Enter" }));
    await waitFor(() => expect((image as HTMLCanvasElement).width).toBe(0));
    expect(windowApi.getCodexFrameFn).toHaveBeenCalledTimes(3);
    expect(sessionStorage.length).toBe(0);
    expect(
      JSON.stringify(
        client
          .getQueryCache()
          .getAll()
          .map((query) => query.state),
      ),
    ).not.toContain(session);
    fireEvent.click(screen.getByRole("button", { name: "关闭窗口连接" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect(windowApi.closeCodexWindowFn).toHaveBeenCalledWith({
      data: { session },
    });
    expect(windowApi.closeCodexWindowFn).toHaveBeenCalledTimes(1);
  } finally {
    visibility.mockRestore();
    HTMLDialogElement.prototype.showModal = originalShow;
    paint.mockRestore();
    vi.unstubAllGlobals();
    client.clear();
  }
});

it("一键更新只提交一次，更新期间禁止重复点击，完成后显示新版本", async () => {
  api.listHubWorkspacesFn.mockResolvedValue(
    ok({ items: [], next_cursor: null }),
  );
  api.updateHarnessFn.mockResolvedValue(
    ok({ version: "0.4.0-rc.2", state: "updating", error_reason: null }),
  );
  const client = new QueryClient();
  render(
    createElement(
      QueryClientProvider,
      { client },
      createElement(HubApp, {
        mode: "agent",
        location: { view: "chat", scope: "knowledge" },
        navigate: vi.fn(),
      }),
    ),
  );
  await screen.findByText(/0.4.0-rc.2/);
  api.getHarnessStatusFn.mockResolvedValue(
    ok({ version: "0.4.0", state: "updated", error_reason: null }),
  );
  const update = screen.getByRole("button", { name: "一键更新 Harness" });
  fireEvent.click(update);
  await screen.findByText(/正在更新/);
  expect(update.hasAttribute("disabled")).toBe(true);
  fireEvent.click(update);
  await screen.findByText(/0\.4\.0 · 已更新/, {}, { timeout: 5000 });
  expect(api.updateHarnessFn).toHaveBeenCalledExactlyOnceWith({ data: {} });
  expect(update.hasAttribute("disabled")).toBe(false);
  client.clear();
});

it("switching tools selects a separate conversation directory", async () => {
  nativeApi.listNativeCodexFn.mockResolvedValue(
    ok({
      items: [
        {
          id: "native",
          title: "codex 对话",
          updated_at: "2026-10-27",
          parent_id: null,
        },
      ],
      next_cursor: null,
    }),
  );
  api.listHubWorkspacesFn.mockResolvedValue(
    ok({
      items: [
        {
          id: "w",
          kind: "agent",
          root_key: "blog",
          root_path: "E:/blog",
          name: "blog",
          available: true,
        },
      ],
      next_cursor: null,
    }),
  );
  api.listHubConversationsFn.mockImplementation(async ({ data }) =>
    ok({
      items: [
        {
          id: data.runtime,
          title: data.runtime + " 对话",
          runtime: data.runtime,
          workspace_id: "w",
          native_session_id: data.runtime === "codex" ? "native" : null,
        },
      ],
      next_cursor: null,
    }),
  );
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false, gcTime: 0 } },
  });
  function App() {
    const [location, navigate] = useState<HubLocation>({
      view: "chat",
      scope: "knowledge",
      workspace: "w",
    });
    return createElement(HubApp, { mode: "agent", location, navigate });
  }
  render(createElement(QueryClientProvider, { client }, createElement(App)));
  await screen.findByText("deepseek 对话");
  expect(nativeApi.listNativeCodexFn).not.toHaveBeenCalled();
  fireEvent.change(screen.getByLabelText("新对话执行器"), {
    target: { value: "codex" },
  });
  await screen.findByText("codex 对话");
  fireEvent.change(screen.getByLabelText("新对话执行器"), {
    target: { value: "opencode" },
  });
  await screen.findByText("opencode 对话");
  expect(
    screen.getByRole("button", { name: "新对话" }).hasAttribute("disabled"),
  ).toBe(true);
  expect(screen.queryByRole("button", { name: "开始新对话" })).toBeNull();
  expect(screen.queryByText("codex 对话")).toBeNull();
  expect(nativeApi.listNativeCodexFn).toHaveBeenCalledWith({
    data: {
      workspace_id: "w",
      cursor: undefined,
      archived: false,
      include_children: false,
    },
  });
});

it("registers an existing local directory explicitly and selects the resulting workspace", async () => {
  const workspace = {
    id: "manual",
    name: "本机项目",
    kind: "agent",
    root_key: "project",
    root_path: "E:/projects/app",
    available: true,
  };
  api.listHubWorkspacesFn.mockResolvedValue(
    ok({ items: [], next_cursor: null }),
  );
  api.listHubRootsFn.mockResolvedValue(ok({ items: [] }));
  api.listHubConversationsFn.mockResolvedValue(
    ok({ items: [], next_cursor: null }),
  );
  api.registerHubDirectoryFn.mockResolvedValue(ok({ workspace }));
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false, gcTime: 0 } },
  });
  function App() {
    const [location, navigate] = useState<HubLocation>({
      view: "chat",
      scope: "knowledge",
    });
    return createElement(HubApp, { mode: "agent", location, navigate });
  }
  render(createElement(QueryClientProvider, { client }, createElement(App)));
  fireEvent.click(await screen.findByRole("button", { name: "添加工作区" }));
  fireEvent.change(await screen.findByLabelText("本机项目路径"), {
    target: { value: "E:/projects/app" },
  });
  fireEvent.change(screen.getByLabelText("新工作区名称"), {
    target: { value: "本机项目" },
  });
  fireEvent.click(screen.getByRole("button", { name: "添加本地文件夹" }));
  await waitFor(() =>
    expect(api.registerHubDirectoryFn).toHaveBeenCalledWith({
      data: { path: "E:/projects/app", name: "本机项目" },
    }),
  );
  await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
  expect(api.createHubConversationFn).not.toHaveBeenCalled();
  client.clear();
});
function show() {
  const client = new QueryClient({
    defaultOptions: {
      queries: { retry: false, gcTime: 0 },
      mutations: { retry: false },
    },
  });
  function App() {
    const [location, navigate] = useState<HubLocation>({
      view: "chat",
      workspace: "w",
      chat: "a",
      scope: "knowledge",
    });
    return createElement(HubApp, { mode: "wiki", location, navigate });
  }
  return render(
    createElement(QueryClientProvider, { client }, createElement(App)),
  );
}
function ready() {
  api.listHubWorkspacesFn.mockResolvedValue(
    ok({
      items: [
        {
          id: "w",
          kind: "wiki",
          name: "我的知识库",
          root_key: "knowledge",
          root_path: "data",
          available: true,
        },
      ],
      next_cursor: null,
    }),
  );
  const chats = ["a", "b"].map((id) => ({
    id,
    workspace_id: "w",
    runtime: "wiki",
    title: `聊天 ${id}`,
    preferred_model_id: "deepseek-flash",
    archived_at: null,
    updated_at: "now",
    active_turn: null,
  }));
  api.listHubConversationsFn.mockResolvedValue(
    ok({ items: chats, next_cursor: null }),
  );
  api.getHubConversationFn.mockImplementation(async ({ data }) =>
    ok({ conversation: chats.find((c) => c.id === data.id) }),
  );
  api.listHubMessagesFn.mockImplementation(async ({ data }) =>
    ok({
      items: [
        {
          id: "m-" + data.id,
          conversation_id: data.id,
          turn_id: "old-" + data.id,
          seq: 1,
          role: "assistant",
          content_md: `**回答 ${data.id}**`,
          created_at: "now",
          citations: [],
        },
      ],
      next_before_seq: null,
    }),
  );
}
it("同一会话切换活动轮次时只核验新任务，不采用旧轮次的迟到回答", async () => {
  ready();
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  const renderChat = (id: string) =>
    createElement(
      QueryClientProvider,
      { client },
      createElement(HubConversationView, {
        chat: {
          id: "a",
          workspace_id: "w",
          runtime: "wiki",
          title: "资料",
          preferred_model_id: "deepseek-flash",
          archived_at: null,
          updated_at: "now",
          active_turn: { id, state: "unknown", client_request_id: id },
        },
      }),
    );
  let finish!: (data: unknown) => void;
  api.getHubTurnFn.mockImplementation(({ data }) =>
    data.id === "first"
      ? new Promise((resolve) => {
          finish = resolve;
        })
      : Promise.resolve(ok({ turn_id: "second", state: "unknown" })),
  );
  const { rerender } = render(renderChat("first"));
  await waitFor(() =>
    expect(api.getHubTurnFn).toHaveBeenCalledWith({ data: { id: "first" } }),
  );
  rerender(renderChat("second"));
  finish(ok({ turn_id: "first", state: "completed" }));
  await waitFor(() =>
    expect(api.getHubTurnFn).toHaveBeenCalledWith({ data: { id: "second" } }),
  );
  fireEvent.click(await screen.findByRole("button", { name: "核验原任务" }));
  await waitFor(() =>
    expect(api.getHubTurnFn).toHaveBeenCalledWith({
      data: { id: "second", verify_native: true },
    }),
  );
  expect(api.submitHubTurnFn).not.toHaveBeenCalled();
  client.clear();
});

it("旧 opencode 只显示本机历史，不能连接、核验或发消息", async () => {
  ready();
  api.getHubTurnFn.mockResolvedValue(ok({ turn_id: "old", state: "unknown" }));
  const client = new QueryClient();
  render(
    createElement(
      QueryClientProvider,
      { client },
      createElement(HubConversationView, {
        chat: {
          id: "old",
          workspace_id: "w",
          runtime: "opencode",
          title: "原记录",
          preferred_model_id: "deepseek-flash",
          archived_at: null,
          updated_at: "now",
          active_turn: {
            id: "old",
            state: "unknown",
            client_request_id: "rid",
          },
        },
      }),
    ),
  );
  await screen.findByText("回答 old");
  expect(screen.queryByRole("button", { name: "核验原任务" })).toBeNull();
  expect(screen.queryByRole("textbox", { name: "发送消息" })).toBeNull();
  expect(api.getHubRuntimesFn).not.toHaveBeenCalled();
  expect(api.getHubModelsFn).not.toHaveBeenCalled();
  client.clear();
});

it.each([
  true,
  false,
])("仅在明确选择后回应本轮完整的电脑操作提议，approve=%s", async (approve) => {
  const id = "turn_" + "a".repeat(32);
  const nonce = "b".repeat(64);
  const content = "<b>第一行</b>\n第二行";
  api.listHubMessagesFn.mockResolvedValue(
    ok({ items: [], next_before_seq: null }),
  );
  api.getHubRuntimesFn.mockResolvedValue(ok({ items: [] }));
  api.submitHubTurnFn.mockResolvedValue(ok({ turn_id: id, state: "queued" }));
  api.getHubTurnFn.mockResolvedValue(ok({ turn_id: id, state: "completed" }));
  api.getComputerActionFn.mockResolvedValue(
    ok({
      state: "pending",
      proposal: {
        nonce,
        kind: "create_note",
        workspace: "E:/project",
        path: "note.md",
        content,
      },
    }),
  );
  api.decideComputerActionFn.mockResolvedValue(
    ok({ state: approve ? "executed" : "denied", proposal: null }),
  );
  const client = new QueryClient();
  render(
    createElement(
      QueryClientProvider,
      { client },
      createElement(HubConversationView, {
        chat: {
          id: "current",
          workspace_id: "w",
          runtime: "deepseek",
          title: "新对话",
          preferred_model_id: "deepseek-flash",
          archived_at: null,
          updated_at: "now",
        },
      }),
    ),
  );
  const toggle = screen.getByRole("checkbox", {
    name: "本轮允许提出电脑操作",
  }) as HTMLInputElement;
  expect(toggle.checked).toBe(false);
  fireEvent.click(toggle);
  const send = () => {
    fireEvent.change(screen.getByRole("textbox", { name: "发送消息" }), {
      target: { value: "创建笔记" },
    });
    fireEvent.click(screen.getByRole("button", { name: "发送" }));
  };
  send();
  const action = await screen.findByRole("button", {
    name: approve ? "仅执行这一次" : "拒绝",
  });
  expect(api.submitHubTurnFn.mock.calls[0][0].data.input.computer_use).toBe(
    true,
  );
  expect(api.getComputerActionFn).toHaveBeenCalledWith({ data: { id } });
  expect(toggle.checked).toBe(false);
  expect(screen.getByText("E:/project")).toBeTruthy();
  expect(screen.getByText("note.md")).toBeTruthy();
  expect(screen.getByText(/<b>第一行/).textContent).toBe(content);
  expect(api.decideComputerActionFn).not.toHaveBeenCalled();
  fireEvent.click(action);
  fireEvent.click(action);
  await screen.findByText(approve ? "操作已执行" : "操作已拒绝");
  expect(api.decideComputerActionFn).toHaveBeenCalledExactlyOnceWith({
    data: { id, decision: { nonce, approve } },
  });
  send();
  await waitFor(() => expect(api.submitHubTurnFn).toHaveBeenCalledTimes(2));
  expect(api.submitHubTurnFn.mock.calls[1][0].data.input).not.toHaveProperty(
    "computer_use",
  );
  client.clear();
});

it("展开 DeepSeek 详情后才读取用量和历史操作状态，不为过期提议授权", async () => {
  ready();
  api.getHubRuntimesFn.mockResolvedValue(ok({ items: [] }));
  api.getComputerActionFn.mockResolvedValue(
    ok({ state: "expired", proposal: null }),
  );
  api.getHubTurnDetailsFn.mockResolvedValue(
    ok({
      timings: { total_ms: 800 },
      settings: {},
      recall_items: [],
      tool_summary: [
        {
          type: "runtime",
          runtime: "deepseek",
          input_tokens: 75,
          output_tokens: 4,
          total_tokens: 79,
        },
        { type: "computer_action" },
      ],
    }),
  );
  const client = new QueryClient();
  render(
    createElement(
      QueryClientProvider,
      { client },
      createElement(HubConversationView, {
        chat: {
          id: "current",
          workspace_id: "w",
          runtime: "deepseek",
          title: "新对话",
          preferred_model_id: "deepseek-flash",
          archived_at: null,
          updated_at: "now",
        },
      }),
    ),
  );
  const summary = await screen.findByText("活动与详情");
  expect(api.getHubTurnDetailsFn).not.toHaveBeenCalled();
  expect(api.getComputerActionFn).not.toHaveBeenCalled();
  fireEvent.click(summary);
  await screen.findByText(/输入 75 · 输出 4 · 合计 79 tokens/);
  await screen.findByText("提议已过期");
  expect(api.getComputerActionFn).toHaveBeenCalledExactlyOnceWith({
    data: { id: "old-current" },
  });
  expect(screen.queryByRole("button", { name: "仅执行这一次" })).toBeNull();
  expect(api.decideComputerActionFn).not.toHaveBeenCalled();
  client.clear();
});

it("区分召回条数和正文实际引用条数", async () => {
  ready();
  api.listHubMessagesFn.mockResolvedValue(
    ok({
      items: [
        {
          id: "m",
          conversation_id: "a",
          turn_id: "turn",
          role: "assistant",
          content_md: "回答 [2]",
          seq: 1,
          created_at: "now",
          citations: [1, 2, 3].map((ordinal) => ({
            ordinal,
            used_in_answer: ordinal === 2,
          })),
        },
      ],
      next_before_seq: null,
    }),
  );
  show();
  expect(await screen.findByText(/召回 3 条 · 引用 1 条/)).toBeTruthy();
});

function showBoundCodex(revision?: string) {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false, gcTime: 0 } },
  });
  api.listHubMessagesFn.mockResolvedValue(
    ok({
      items: [],
      next_before_seq: null,
      native_revision: revision,
    }),
  );
  api.getHubRuntimesFn.mockResolvedValue(ok({ items: [] }));
  nativeApi.synchronizeNativeCodexFn.mockResolvedValue(
    ok({ added_turns: 0, read_only: false, native_busy: false }),
  );
  render(
    createElement(
      QueryClientProvider,
      { client },
      createElement(HubConversationView, {
        chat: {
          id: "bound",
          workspace_id: "w",
          runtime: "codex",
          title: "本机聊天",
          preferred_model_id: null,
          archived_at: null,
          updated_at: "now",
          native_session_id: "native",
        },
      }),
    ),
  );
}

it("Codex 续聊带上已读版本，排队后发生冲突则恢复草稿且不重发", async () => {
  const revision = "b".repeat(64);
  showBoundCodex(revision);
  api.submitHubTurnFn.mockResolvedValue(
    ok({ turn_id: "sent", state: "queued" }),
  );
  api.getHubTurnFn.mockResolvedValue(
    ok({
      turn_id: "sent",
      state: "failed",
      error_reason: "NATIVE_BASELINE_CHANGED",
    }),
  );
  await screen.findByText("刷新原生记录");
  const box = screen.getByRole("textbox", {
    name: "发送消息",
  }) as HTMLTextAreaElement;
  fireEvent.change(box, { target: { value: "  保留问题\n" } });
  fireEvent.click(screen.getByRole("button", { name: "发送" }));
  await waitFor(() => expect(api.submitHubTurnFn).toHaveBeenCalledTimes(1));
  expect(
    api.submitHubTurnFn.mock.calls[0][0].data.input.expected_native_revision,
  ).toBe(revision);
  await screen.findByText(/本机聊天记录有变化/);
  await waitFor(() => expect(box.value).toBe("  保留问题\n"));
  expect(api.submitHubTurnFn).toHaveBeenCalledTimes(1);
});

it("已绑定 Codex 未读到版本时可以编辑但不能回车发送", async () => {
  showBoundCodex();
  await screen.findByText("刷新原生记录");
  const box = screen.getByRole("textbox", { name: "发送消息" });
  fireEvent.change(box, { target: { value: "草稿" } });
  fireEvent.keyDown(box, { key: "Enter" });
  expect(api.submitHubTurnFn).not.toHaveBeenCalled();
  expect(
    (screen.getByRole("button", { name: "发送" }) as HTMLButtonElement)
      .disabled,
  ).toBe(true);
});

it("shows a newly materialized Codex thread in the native sidebar after the first turn", async () => {
  ready();
  let completed = false;
  let finish!: (value: unknown) => void;
  const workspace = {
    id: "w",
    kind: "agent",
    name: "blog",
    root_key: "blog",
    root_path: "E:/blog",
    available: true,
  };
  const chat = () => ({
    id: "a",
    workspace_id: "w",
    runtime: "codex",
    title: "网页新对话",
    preferred_model_id: null,
    archived_at: null,
    updated_at: "now",
    native_session_id: completed ? "native-new" : null,
    native_read_only: false,
    active_turn: completed ? null : { id: "first-turn", state: "running" },
  });
  api.listHubWorkspacesFn.mockResolvedValue(
    ok({ items: [workspace], next_cursor: null }),
  );
  api.getHubConversationFn.mockImplementation(async () =>
    ok({ conversation: chat() }),
  );
  api.listHubConversationsFn.mockImplementation(async () =>
    ok({ items: [chat()], next_cursor: null }),
  );
  api.getHubRuntimesFn.mockResolvedValue(ok({ items: [] }));
  api.getHubTurnFn.mockReturnValue(
    new Promise((resolve) => {
      finish = resolve;
    }),
  );
  nativeApi.listNativeCodexFn.mockImplementation(async () =>
    ok({
      items: completed
        ? [
            {
              id: "native-new",
              title: "首轮后的原生聊天",
              parent_id: null,
              updated_at: "now",
            },
          ]
        : [],
      next_cursor: null,
    }),
  );
  nativeApi.synchronizeNativeCodexFn.mockResolvedValue(
    ok({ added_turns: 0, read_only: false, native_busy: false }),
  );
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false, gcTime: 0 } },
  });
  function App() {
    const [location, navigate] = useState<HubLocation>({
      view: "chat",
      workspace: "w",
      chat: "a",
      scope: "knowledge",
      runtime: "codex",
    });
    return createElement(HubApp, { mode: "agent", location, navigate });
  }
  render(createElement(QueryClientProvider, { client }, createElement(App)));
  await screen.findByText(/这个目录尚无原生聊天/);
  await waitFor(() => expect(api.getHubTurnFn).toHaveBeenCalled());
  completed = true;
  finish(
    ok({
      turn_id: "first-turn",
      conversation_id: "a",
      state: "completed",
      client_request_id: "rid",
      error_reason: null,
      updated_at: "now",
    }),
  );
  expect(
    await screen.findByRole("button", { name: "首轮后的原生聊天" }),
  ).toBeTruthy();
  expect(api.submitHubTurnFn).not.toHaveBeenCalled();
  client.clear();
});
afterEach(() => {
  cleanup();
  vi.resetAllMocks();
  sessionStorage.clear();
});

it("explicitly resubmits the identical request only after its original ID was not found", async () => {
  ready();
  api.submitHubTurnFn.mockRejectedValueOnce(new Error("connection lost"));
  api.getHubRequestFn.mockResolvedValue({
    data: null,
    error: {
      reason: "CONVERSATION_NOT_FOUND",
      upstreamStatus: 404,
      message: "原请求不存在",
      layer: "hub",
      requestId: "lookup",
    },
  });
  api.getHubRequestFn.mockResolvedValueOnce({
    data: null,
    error: {
      reason: "HUB_TIMEOUT",
      upstreamStatus: 504,
      message: "核对超时",
      layer: "hub",
      requestId: "lookup-timeout",
    },
  });
  const accepted = {
    turn_id: "same-turn",
    conversation_id: "a",
    state: "completed",
    client_request_id: "original",
    error_reason: null,
    updated_at: "now",
  };
  api.submitHubTurnFn.mockResolvedValueOnce(ok(accepted));
  api.getHubTurnFn.mockResolvedValue(ok(accepted));
  show();
  await screen.findByText("回答 a");
  fireEvent.change(screen.getByRole("textbox", { name: "发送消息" }), {
    target: { value: "  original\n    code\n" },
  });
  fireEvent.click(screen.getByRole("button", { name: "发送" }));
  await screen.findByRole("button", { name: "核对原请求" });
  expect(screen.queryByRole("button", { name: "重新提交原请求" })).toBeNull();
  fireEvent.click(screen.getByRole("button", { name: "核对原请求" }));
  await screen.findByText(/核对超时/);
  expect(screen.queryByRole("button", { name: "重新提交原请求" })).toBeNull();
  fireEvent.click(screen.getByRole("button", { name: "核对原请求" }));
  fireEvent.click(
    await screen.findByRole("button", { name: "重新提交原请求" }),
  );
  await waitFor(() => expect(api.submitHubTurnFn).toHaveBeenCalledTimes(2));
  expect(api.submitHubTurnFn.mock.calls[1][0].data).toEqual(
    api.submitHubTurnFn.mock.calls[0][0].data,
  );
  expect(api.getHubRequestFn.mock.calls[0][0].data.client_request_id).toBe(
    api.submitHubTurnFn.mock.calls[0][0].data.input.client_request_id,
  );
});

it("never reconstructs an original request body from an ID restored after reload", async () => {
  ready();
  sessionStorage.setItem(
    "hub-request:a",
    "7a1d0c69-e707-46aa-b026-1fd5f6a9034c",
  );
  api.getHubRequestFn.mockResolvedValue({
    data: null,
    error: {
      reason: "CONVERSATION_NOT_FOUND",
      upstreamStatus: 404,
      message: "原请求不存在",
      layer: "hub",
      requestId: "lookup",
    },
  });
  show();
  fireEvent.click(await screen.findByRole("button", { name: "核对原请求" }));
  await screen.findByText("当前页面未保留原请求内容，请继续核对，或新建聊天。");
  expect(screen.queryByRole("button", { name: "重新提交原请求" })).toBeNull();
  expect(api.submitHubTurnFn).not.toHaveBeenCalled();
});

it("reads saved Markdown messages without the old diagnostic JSON panels", async () => {
  ready();
  show();
  expect((await screen.findByText("回答 a")).tagName).toBe("STRONG");
  expect(screen.queryByText("SESSION MESSAGES")).toBeNull();
  expect(api.submitHubTurnFn).not.toHaveBeenCalled();
});

it("preserves indentation, prevents IME enter and double submission, and polls only the accepted turn", async () => {
  ready();
  api.submitHubTurnFn.mockResolvedValue(
    ok({
      turn_id: "turn-a",
      conversation_id: "a",
      state: "queued",
      client_request_id: "rid",
      error_reason: null,
      updated_at: "now",
    }),
  );
  api.getHubTurnFn.mockResolvedValue(
    ok({
      turn_id: "turn-a",
      conversation_id: "a",
      state: "completed",
      client_request_id: "rid",
      error_reason: null,
      updated_at: "now",
    }),
  );
  show();
  await screen.findByText("回答 a");
  const input = screen.getByRole("textbox", { name: "发送消息" });
  fireEvent.change(input, { target: { value: "  code\n    body\n" } });
  fireEvent.keyDown(input, { key: "Enter", isComposing: true, keyCode: 229 });
  expect(api.submitHubTurnFn).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole("button", { name: "发送" }));
  fireEvent.click(screen.getByRole("button", { name: "发送" }));
  await waitFor(() => expect(api.submitHubTurnFn).toHaveBeenCalledTimes(1));
  expect(api.submitHubTurnFn.mock.calls[0][0].data.input.question).toBe(
    "  code\n    body\n",
  );
  await waitFor(() => expect(api.getHubTurnFn).toHaveBeenCalled());
});

it("does not append an old session result after switching conversations", async () => {
  ready();
  let finish: (data: unknown) => void = () => {};
  api.submitHubTurnFn.mockReturnValue(
    new Promise((resolve) => {
      finish = resolve;
    }),
  );
  show();
  await screen.findByText("回答 a");
  fireEvent.change(screen.getByRole("textbox", { name: "发送消息" }), {
    target: { value: "read" },
  });
  fireEvent.click(screen.getByRole("button", { name: "发送" }));
  fireEvent.click(screen.getByRole("button", { name: "聊天 b" }));
  await screen.findByText("回答 b");
  finish(
    ok({
      turn_id: "turn-a",
      conversation_id: "a",
      state: "queued",
      client_request_id: "rid",
      error_reason: null,
      updated_at: "now",
    }),
  );
  await waitFor(() => expect(screen.queryByText("回答 a")).toBeNull());
  expect(screen.getByText("回答 b")).toBeTruthy();
});

it("does not lock a definitely rejected request as an unknown execution", async () => {
  ready();
  api.submitHubTurnFn.mockResolvedValue({
    data: null,
    error: {
      reason: "HUB_INVALID_REQUEST",
      message: "参数不合法",
      layer: "hub",
      requestId: "rejected",
      upstreamStatus: 422,
    },
  });
  show();
  await screen.findByText("回答 a");
  fireEvent.change(screen.getByRole("textbox", { name: "发送消息" }), {
    target: { value: "read" },
  });
  fireEvent.click(screen.getByRole("button", { name: "发送" }));
  await screen.findByText(/参数不合法/);
  expect(screen.queryByRole("button", { name: "核对原请求" })).toBeNull();
  expect(
    (screen.getByRole("button", { name: "发送" }) as HTMLButtonElement)
      .disabled,
  ).toBe(false);
});

it("resolves a lost submission response by its original request ID without posting again", async () => {
  ready();
  api.submitHubTurnFn.mockRejectedValue(new Error("connection lost"));
  api.getHubRequestFn.mockResolvedValue(
    ok({
      turn_id: "lost-turn",
      conversation_id: "a",
      state: "completed",
      client_request_id: "original",
      error_reason: null,
      updated_at: "now",
    }),
  );
  api.getHubTurnFn.mockResolvedValue(
    ok({
      turn_id: "lost-turn",
      conversation_id: "a",
      state: "completed",
      client_request_id: "original",
      error_reason: null,
      updated_at: "now",
    }),
  );
  show();
  await screen.findByText("回答 a");
  fireEvent.change(screen.getByRole("textbox", { name: "发送消息" }), {
    target: { value: "read" },
  });
  fireEvent.click(screen.getByRole("button", { name: "发送" }));
  fireEvent.click(await screen.findByRole("button", { name: "核对原请求" }));
  await waitFor(() => expect(api.getHubRequestFn).toHaveBeenCalledTimes(1));
  expect(api.getHubRequestFn.mock.calls[0][0].data.client_request_id).toBe(
    api.submitHubTurnFn.mock.calls[0][0].data.input.client_request_id,
  );
  expect(api.submitHubTurnFn).toHaveBeenCalledTimes(1);
});

it("restores an archived chat through metadata without creating or executing a replacement", async () => {
  ready();
  const original = api.listHubConversationsFn.getMockImplementation();
  api.listHubConversationsFn.mockImplementation(async ({ data }) =>
    data.include_archived
      ? ok({
          items: [
            {
              id: "archived",
              workspace_id: "w",
              runtime: "wiki",
              title: "归档讨论",
              archived_at: "then",
            },
          ],
          next_cursor: null,
        })
      : original?.({ data }),
  );
  api.updateHubConversationFn.mockResolvedValue(
    ok({
      conversation: {
        id: "archived",
        workspace_id: "w",
        runtime: "wiki",
        title: "归档讨论",
        archived_at: null,
      },
    }),
  );
  show();
  await screen.findByText("回答 a");
  fireEvent.click(screen.getByRole("button", { name: "已归档聊天" }));
  fireEvent.click(await screen.findByRole("button", { name: "恢复 归档讨论" }));
  await waitFor(() =>
    expect(api.updateHubConversationFn).toHaveBeenCalledWith({
      data: { id: "archived", archived: false },
    }),
  );
  expect(api.createHubConversationFn).not.toHaveBeenCalled();
  expect(api.submitHubTurnFn).not.toHaveBeenCalled();
});
