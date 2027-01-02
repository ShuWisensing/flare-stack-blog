import { describe, expect, it } from "vitest";
import { AgentRuntime, Runtime, TurnInput } from "./schema/hub-chat.schema";
import { HubLocationSchema } from "./schema/hub-location.schema";
import {
  closeCodexWindow,
  getCodexFrame,
  pairCodexWindow,
  sendCodexInput,
} from "./service/codex-window.service";
import {
  checkHubRuntime,
  decideComputerAction,
  getComputerAction,
  getHarnessStatus,
  getHubTurn,
  getWikiGraph,
  listHubMessages,
  submitHubTurn,
  updateHarness,
} from "./service/hub-chat.service";

const context = {
  env: {
    PERSONAL_AI_HUB_API_URL: "https://hub.test",
    PERSONAL_AI_HUB_API_TOKEN: "server-secret",
  },
};

describe("管理员单窗代理", () => {
  const pair = { code: "ABCDEF123456" };
  const session = "a".repeat(64);
  const frame = "b".repeat(32);
  const event = { kind: "click", x: 10, y: 20 } as const;
  it("固定 POST 地址，配对、单帧、操作和撤销不拼接凭证、不缓存", async () => {
    const requests: unknown[] = [];
    const snapshot = { frame, jpeg: "/9j/2Q==", width: 100, height: 50 };
    const replies = [
      { session, expires_in: 300 },
      snapshot,
      { ok: true },
      { ok: true },
    ];
    const ctx = {
      ...context,
      fetch: async (url: unknown, init?: RequestInit) => {
        requests.push([String(url), init?.method, init?.cache, init?.body]);
        return Response.json(replies.shift());
      },
    };
    expect((await pairCodexWindow(ctx, pair)).data?.session).toBe(session);
    expect((await getCodexFrame(ctx, { session })).data).toEqual(snapshot);
    const input = { session, frame, event };
    expect((await sendCodexInput(ctx, input)).data?.ok).toBe(true);
    expect((await closeCodexWindow(ctx, { session })).data?.ok).toBe(true);
    expect(requests).toEqual(
      [
        ["pair", pair],
        ["frame", { session }],
        ["input", input],
        ["close", { session }],
      ].map(([op, body]) => [
        "https://hub.test/hub/codex-window/" + op,
        "POST",
        "no-store",
        JSON.stringify(body),
      ]),
    );
  });
  it("拒绝任意命令、控制字符、非法帧和额外字段，链路异常不重发、不回传内容", async () => {
    let count = 0;
    const ctx = {
      ...context,
      fetch: async () => {
        count++;
        throw new Error(session);
      },
    };
    for (const wrong of [
      { event: { kind: "command" } },
      { event: { ...event, x: -1 } },
      { event: { ...event, y: 1.1 } },
      { event: { kind: "key", key: "F4" } },
      { event: { kind: "text", text: "one\ntwo" } },
      { event: { kind: "text", text: "a".repeat(513) } },
      { event: { ...event, key: "Enter" } },
      { frame: "bad" },
      { command: "unexpected" },
    ]) {
      const input = { session, frame, event, ...wrong };
      expect((await sendCodexInput(ctx, input)).error).toBeTruthy();
    }
    expect(
      (await pairCodexWindow(ctx, { code: "a".repeat(12) })).error,
    ).toBeTruthy();
    expect(count).toBe(0);
    const result = await sendCodexInput(ctx, { session, frame, event });
    expect(result.error).toBeTruthy();
    expect(count).toBe(1);
    expect(JSON.stringify(result)).not.toContain(session);
  });
});

describe("Hub V2 proxy contract", () => {
  it("逐轮操作授权只转发 nonce 和布尔决策，不接受客户端命令", async () => {
    const id = "turn_" + "a".repeat(32);
    const nonce = "1".repeat(64);
    const calls: unknown[] = [];
    const ctx = {
      ...context,
      fetch: async (url: unknown, init?: RequestInit) => {
        calls.push([String(url), init?.method, init?.body]);
        return Response.json(
          init?.method === "POST"
            ? { state: "denied", proposal: null }
            : {
                state: "pending",
                proposal: { nonce, workspace: "E:/test", kind: "open_project" },
              },
        );
      },
    };
    const input = TurnInput.parse({
      client_request_id: crypto.randomUUID(),
      question: "打开项目",
      computer_use: true,
      model_id: "deepseek-flash",
      answer_mode: "chat",
      knowledge: { enabled: false, retrieval_mode: "bm25", rerank_mode: "off" },
    });
    expect(input.computer_use).toBe(true);
    expect((await getComputerAction(ctx, id)).data?.proposal?.nonce).toBe(
      nonce,
    );
    const decision = { nonce, approve: false };
    expect((await decideComputerAction(ctx, id, decision)).data?.state).toBe(
      "denied",
    );
    const wrong = { ...decision, command: "unexpected" };
    expect(() => decideComputerAction(ctx, id, wrong)).toThrow();
    expect(() => getComputerAction(ctx, "..")).toThrow();
    const path = "https://hub.test/hub/turns/" + id + "/action";
    expect(calls).toEqual([
      [path, "GET", undefined],
      [path, "POST", JSON.stringify(decision)],
    ]);
  });

  it("本机 Harness 版本不可识别时保留明确的配置错误", async () => {
    const response = await getHarnessStatus({
      ...context,
      fetch: async () =>
        Response.json(
          {
            error: { reason: "HARNESS_CONFIG_INVALID", layer: "agent_runtime" },
          },
          { status: 503 },
        ),
    });
    expect(response.error?.reason).toBe("HARNESS_CONFIG_INVALID");
    expect(response.error?.message).toContain("版本");
  });

  it("只向固定的 Harness 更新路径提交空对象，状态读取不触发更新", async () => {
    const requests: unknown[] = [];
    const ctx = {
      ...context,
      fetch: async (url: unknown, init?: RequestInit) => {
        requests.push([String(url), init?.method, init?.body]);
        return Response.json({
          version: "0.4.0-rc.2",
          state: init?.method === "POST" ? "checking" : "ready",
          error_reason: null,
          private_path: "not for browser",
        });
      },
    };
    expect((await getHarnessStatus(ctx)).data).toEqual({
      version: "0.4.0-rc.2",
      state: "ready",
      error_reason: null,
    });
    expect((await updateHarness(ctx)).data?.state).toBe("checking");
    expect(requests).toEqual([
      ["https://hub.test/hub/harness", "GET", undefined],
      ["https://hub.test/hub/harness/update", "POST", "{}"],
    ]);
  });

  it("DeepSeek 可检查，旧 opencode 仅保留历史筛选和原链接", async () => {
    const runtime = AgentRuntime.parse("deepseek");
    expect(AgentRuntime.safeParse("opencode").success).toBe(false);
    expect(Runtime.parse("opencode")).toBe("opencode");
    for (const value of ["deepseek", "opencode"]) {
      expect(HubLocationSchema.parse({ runtime: value }).runtime).toBe(value);
    }
    const result = await checkHubRuntime(
      {
        ...context,
        fetch: async (url, init) => {
          expect(String(url)).toBe(
            "https://hub.test/hub/runtimes/deepseek/checks?workspace_id=project",
          );
          expect(init?.method).toBe("POST");
          return Response.json({
            runtime: "deepseek",
            check_id: "check",
            runtime_status: {
              status: "checking",
              check_id: "check",
              checked_at: null,
              expires_at: null,
            },
          });
        },
      },
      runtime,
      "project",
    );
    expect(result.data?.runtime).toBe("deepseek");
  });

  it("从消息首页透传原生版本，冲突时提示核对草稿", async () => {
    const revision = "a".repeat(64);
    const ctx = {
      ...context,
      fetch: async (_url: unknown, init?: RequestInit) => {
        if (init?.method === "GET")
          return Response.json({
            items: [],
            next_before_seq: null,
            native_revision: revision,
          });
        expect(JSON.parse(String(init?.body)).expected_native_revision).toBe(
          revision,
        );
        return Response.json(
          {
            error: {
              reason: "NATIVE_BASELINE_CHANGED",
              layer: "agent_runtime",
            },
          },
          { status: 409 },
        );
      },
    };
    const page = await listHubMessages(ctx, "chat");
    expect(page.data?.native_revision).toBe(revision);
    const input = TurnInput.parse({
      client_request_id: crypto.randomUUID(),
      question: "草稿",
      expected_native_revision: page.data?.native_revision,
      model_id: null,
      answer_mode: "chat",
      knowledge: {
        enabled: false,
        retrieval_mode: "hybrid",
        rerank_mode: "local",
      },
    });
    const result = await submitHubTurn(ctx, "chat", input);
    expect(result.error?.reason).toBe("NATIVE_BASELINE_CHANGED");
    expect(result.error?.message).toContain("草稿");
  });

  it.each([
    ["ACTION_NOT_PENDING", 409, "失效"],
    ["ACTION_TARGET_EXISTS", 409, "已存在"],
    ["ACTION_TARGET_INVALID", 422, "项目"],
    ["ACTION_EXECUTION_FAILED", 503, "本机"],
    ["MEMORY_VERSION_CONFLICT", 409, "版本"],
    ["MEMORY_PREVIEW_EXPIRED", 410, "过期"],
    ["MEMORY_PREVIEW_INVALID", 409, "预览"],
    ["MEMORY_RESTORE_CONFLICT", 409, "恢复"],
    ["MEMORY_RETRACTED", 410, "撤回"],
  ] as const)("保留 %s 并只显示本地提示", async (reason, status, hint) => {
    const result = await getHubTurn(
      {
        ...context,
        fetch: async () =>
          Response.json(
            {
              error: { reason, layer: "knowledge", message: "private detail" },
            },
            { status },
          ),
      },
      "turn_1",
      true,
    );
    expect(result.error?.reason).toBe(reason);
    expect(result.error?.message).toContain(hint);
    expect(result.error?.message).not.toContain("private detail");
  });

  it("retains bounded native method and code diagnostics", async () => {
    const result = await getWikiGraph(
      {
        ...context,
        fetch: async () =>
          Response.json(
            {
              error: {
                reason: "AGENT_RUNTIME_NOT_READY",
                layer: "agent_runtime",
                diagnostics: {
                  method: "account/read",
                  native_code: -32602,
                  upstream_message: "invalid account parameters",
                },
              },
            },
            { status: 503 },
          ),
      },
      { scope: "knowledge" },
    );
    expect(result.error?.diagnostics?.method).toBe("account/read");
    expect(result.error?.diagnostics?.native_code).toBe(-32602);
  });
  it("keeps the original question and request ID, then only reads the accepted turn", async () => {
    const calls: { path: string; method: string; body: unknown }[] = [];
    const input = {
      client_request_id: "71f9a516-9c08-4caf-93c4-b9d8f0c4ec40",
      question: "  code\n",
      model_id: null,
      answer_mode: "chat" as const,
      knowledge: {
        enabled: false,
        retrieval_mode: "hybrid" as const,
        rerank_mode: "local" as const,
      },
    };
    const fetcher: typeof fetch = async (url, init) => {
      expect((init?.headers as Record<string, string>)["X-Hub-Token"]).toBe(
        "server-secret",
      );
      calls.push({
        path: String(url),
        method: String(init?.method),
        body: init?.body ? JSON.parse(String(init.body)) : null,
      });
      return Response.json({
        turn_id: "turn_1",
        conversation_id: "conversation_1",
        state: "queued",
        client_request_id: input.client_request_id,
        error_reason: null,
        updated_at: "2026-10-24T00:00:00Z",
      });
    };
    const ctx = { ...context, fetch: fetcher };
    expect(
      (await submitHubTurn(ctx, "conversation_1", input)).error,
    ).toBeNull();
    await getHubTurn(ctx, "turn_1");
    expect(calls[0].body).toEqual(input);
    expect(calls.map((c) => c.method)).toEqual(["POST", "GET"]);
  });

  it("preserves graph version errors rather than reporting an empty graph", async () => {
    const result = await getWikiGraph(
      {
        ...context,
        fetch: async () =>
          Response.json(
            {
              error: {
                reason: "GRAPH_SNAPSHOT_CHANGED",
                layer: "knowledge_graph",
              },
            },
            { status: 409 },
          ),
      },
      { scope: "knowledge" },
    );
    expect(result.error?.reason).toBe("GRAPH_SNAPSHOT_CHANGED");
  });
});

import { researchTurn, wikiMaterial } from "@/features/research/assistant";

it("论文分析只发送选定材料，禁止默认启用记忆、电脑动作和隐式截断", () => {
  const inputs = [
    { title: "RF-CMG", text: "六类动作", url: "https://example.org/rf" },
  ];
  const request = TurnInput.parse(researchTurn("extract", inputs));
  expect(request.question).toContain("六类动作");
  expect(request.knowledge.enabled).toBe(false);
  expect(request.computer_use).toBeUndefined();
  expect(request.model_id).toBe("deepseek-flash");
  expect(() => researchTurn("compare", inputs)).toThrow();
  expect(() =>
    researchTurn("extract", [{ ...inputs[0], text: "a".repeat(16500) }]),
  ).toThrow();
  const upload = wikiMaterial(inputs[0]);
  expect(upload.kind).toBe("text");
  expect(upload.text).toContain("https://example.org/rf");
  expect(upload.text).toContain("六类动作");
});

it("实测复核：抽取提示明确要求保留材料已有数值及其条件", () => {
  const turn = researchTurn("extract", [
    {
      title: "RF-CMG",
      text: "毫米波 ResNet 96.02%",
      url: "https://example.org/rf",
    },
  ]);
  expect(turn.question).toContain("逐字保留");
  expect(turn.question).toContain("96.02%");
});
