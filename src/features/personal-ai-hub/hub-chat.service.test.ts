import { describe, expect, it } from "vitest";
import { TurnInput } from "./schema/hub-chat.schema";
import {
  getHubTurn,
  getWikiGraph,
  listHubMessages,
  submitHubTurn,
} from "./service/hub-chat.service";

const context = {
  env: {
    PERSONAL_AI_HUB_API_URL: "https://hub.test",
    PERSONAL_AI_HUB_API_TOKEN: "server-secret",
  },
};

describe("Hub V2 proxy contract", () => {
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
    ["MEMORY_VERSION_CONFLICT", 409, "版本"],
    ["MEMORY_PREVIEW_EXPIRED", 410, "过期"],
    ["MEMORY_PREVIEW_INVALID", 409, "预览"],
    ["MEMORY_RESTORE_CONFLICT", 409, "恢复"],
    ["MEMORY_RETRACTED", 410, "撤回"],
  ] as const)("保留知识操作的 %s 并只显示本地提示", async (reason, status, hint) => {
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
