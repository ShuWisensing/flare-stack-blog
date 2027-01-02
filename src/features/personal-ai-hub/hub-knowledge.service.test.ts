import { expect, it } from "vitest";
import {
  beginKnowledgeUpload,
  getKnowledgeCandidates,
  getKnowledgeCatalog,
  sendKnowledgeChunk,
  submitKnowledgeExtraction,
} from "./service/hub-knowledge.service";

it("forwards the candidate cursor and preserves the next page contract", async () => {
  const ctx = {
    env: {
      PERSONAL_AI_HUB_API_URL: "https://hub.test",
      PERSONAL_AI_HUB_API_TOKEN: "server-only",
    },
    fetch: async (url: string | URL | Request) => {
      expect(new URL(String(url)).searchParams.get("cursor")).toBe("page-2");
      return Response.json({ items: [], next_cursor: "page-3" });
    },
  };
  expect((await getKnowledgeCandidates(ctx, "page-2")).data).toEqual({
    items: [],
    next_cursor: "page-3",
  });
});

it("accepts the chunk acknowledgement contract", async () => {
  const ctx = {
    env: {
      PERSONAL_AI_HUB_API_URL: "https://hub.test",
      PERSONAL_AI_HUB_API_TOKEN: "server-only",
    },
    fetch: async () => Response.json({ accepted: true, index: 0 }),
  };
  expect(
    (
      await sendKnowledgeChunk(ctx, "upload_1", {
        index: 0,
        data_base64: "YWJj",
        sha256: "a".repeat(64),
      })
    ).data,
  ).toEqual({ accepted: true, index: 0 });
});

it("uploads and extraction use the protected proxy and return jobs immediately", async () => {
  const calls: { url: string; method: string; body: unknown }[] = [];
  const ctx = {
    env: {
      PERSONAL_AI_HUB_API_URL: "https://hub.test",
      PERSONAL_AI_HUB_API_TOKEN: "server-only",
    },
    fetch: async (url: string | URL | Request, init?: RequestInit) => {
      expect((init?.headers as Record<string, string>)["X-Hub-Token"]).toBe(
        "server-only",
      );
      calls.push({
        url: String(url),
        method: String(init?.method),
        body: init?.body ? JSON.parse(String(init.body)) : null,
      });
      return Response.json(
        String(url).endsWith("catalog")
          ? {
              sources: [],
              jobs: [],
              publication: { state: "ready" },
              source_count: 0,
              wiki_page_count: 0,
            }
          : String(url).endsWith("uploads")
            ? { id: "upload_1", chunk_bytes: 1048576, state: "uploading" }
            : {
                id: "job_1",
                kind: "extract",
                state: "queued",
                stage: "queued",
                created_at: "today",
                result: null,
                error: null,
              },
      );
    },
  };
  expect((await getKnowledgeCatalog(ctx)).data?.sources).toEqual([]);
  expect(
    (
      await beginKnowledgeUpload(ctx, {
        request_id: "request-1",
        filename: "paper.pdf",
        size_bytes: 12,
        sha256: "a".repeat(64),
      })
    ).data?.id,
  ).toBe("upload_1");
  expect(
    (
      await submitKnowledgeExtraction(ctx, {
        request_id: "request-2",
        source_id: "s1",
        model: "deepseek-flash",
      })
    ).data?.state,
  ).toBe("queued");
  expect(calls.map((c) => c.method)).toEqual(["GET", "POST", "POST"]);
});

import { wikiMaterial } from "@/features/research/assistant";
import {
  getKnowledgeJob,
  submitKnowledgeImport,
} from "./service/hub-knowledge.service";

it("研究助手以完整正文与原文链接入库，跟踪同一任务并保留审核标志", async () => {
  const input = wikiMaterial({
    title: "研究笔记",
    text: "公开段落".repeat(900) + "末尾",
    url: "https://site.test/post/example",
  });
  const job = {
    id: "job_text",
    kind: "text",
    state: "queued",
    stage: "queued",
    created_at: "today",
    result: null,
    error: null,
  };
  const ctx = {
    env: {
      PERSONAL_AI_HUB_API_URL: "https://hub.test",
      PERSONAL_AI_HUB_API_TOKEN: "server-only",
    },
    fetch: async (url: string | URL | Request, init?: RequestInit) => {
      expect(new Headers(init?.headers).get("X-Hub-Token")).toBe("server-only");
      if (init?.method === "POST") {
        expect(String(url)).toBe("https://hub.test/hub/ingest");
        expect(JSON.parse(String(init.body))).toMatchObject({
          request_id: input.request_id,
          kind: "text",
          text: expect.stringContaining("https://site.test/post/example"),
        });
        expect(String(init.body)).toContain("末尾");
        return Response.json(job);
      }
      expect(String(url)).toBe("https://hub.test/hub/jobs/job_text");
      return Response.json({
        ...job,
        state: "completed",
        stage: "done",
        result: { source_id: "s1", review_required: true },
      });
    },
  };
  const submitted = await submitKnowledgeImport(ctx, input);
  expect(submitted.data?.state).toBe("queued");
  expect((await getKnowledgeJob(ctx, submitted.data!.id)).data?.result).toEqual(
    { source_id: "s1", review_required: true },
  );
});
