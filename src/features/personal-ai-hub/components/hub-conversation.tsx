import {
  useInfiniteQuery,
  useMutation,
  useQuery,
  useQueryClient,
} from "@tanstack/react-query";
import {
  ArrowUp,
  BookOpen,
  ChevronDown,
  Loader2,
  RefreshCw,
  Settings2,
} from "lucide-react";
import { lazy, Suspense, useEffect, useRef, useState } from "react";
import * as Api from "../api/hub-chat.admin.api";
import type {
  HubConversation,
  HubMessage,
  HubTurnInput,
} from "../schema/hub-chat.schema";
import { unwrapHubResult } from "../schema/personal-ai-hub.schema";
import { HubErrorNotice } from "./hub-feedback";
import { HubMarkdown } from "./hub-markdown";

const ChatKnowledgeCapture = lazy(() =>
  import("./chat-knowledge-capture").then((module) => ({
    default: module.ChatKnowledgeCapture,
  })),
);
const NativeSyncStatus = lazy(() =>
  import("./native-sync-status").then((module) => ({
    default: module.NativeSyncStatus,
  })),
);

const busyStates = new Set([
  "queued",
  "preparing",
  "submitting",
  "running",
  "unknown",
]);
const labels: Record<string, string> = {
  queued: "等待执行",
  preparing: "正在准备上下文",
  submitting: "正在提交原生任务",
  running: "正在处理",
  completed: "已完成",
  failed: "本轮未完成",
  interrupted: "服务重启，本轮已中断",
  unknown: "任务结果未知，请核验原任务后再发送",
};
const effortLabels: Record<string, string> = {
  none: "关闭",
  minimal: "极低",
  low: "低",
  medium: "中",
  high: "高",
  xhigh: "更高",
  max: "最高",
  ultra: "Ultra",
};
const effortLabel = (effort: string) => effortLabels[effort] ?? effort;

function SavedCitation({
  message,
  ordinal,
  onNode,
}: {
  message: HubMessage;
  ordinal: number;
  onNode?: (id: string) => void;
}) {
  const citation = useQuery({
    queryKey: ["hub-v2", "citation", message.id, ordinal],
    queryFn: async () =>
      unwrapHubResult(
        await Api.getHubCitationFn({
          data: { message_id: message.id, ordinal },
        }),
      ),
    retry: false,
  });
  const snapshot = citation.data?.source_snapshot;
  const title =
    typeof snapshot?.title === "string"
      ? snapshot.title
      : typeof snapshot?.relative_path === "string"
        ? snapshot.relative_path
        : `引用 ${ordinal}`;
  return (
    <li>
      <strong>
        [{ordinal}] {title}
      </strong>
      {citation.data && <small>知识版本：{citation.data.generation}</small>}
      {snapshot && typeof snapshot.start_line === "number" && (
        <small>
          行 {snapshot.start_line}–
          {typeof snapshot.end_line === "number"
            ? snapshot.end_line
            : snapshot.start_line}
        </small>
      )}
      {snapshot && typeof snapshot.source_id === "string" && onNode && (
        <button
          type="button"
          onClick={() => onNode("source:" + snapshot.source_id)}
        >
          查看资料
        </button>
      )}
      <HubErrorNotice
        error={citation.error}
        retry={() => void citation.refetch()}
      />
    </li>
  );
}

const actionKinds = {
  open_project: "打开项目文件夹",
  open_text: "打开文本文件",
  create_note: "创建笔记",
  calculator: "打开计算器",
};
const actionStates = {
  none: "本轮没有电脑操作",
  expired: "提议已过期",
  executing: "正在执行操作",
  executed: "操作已执行",
  denied: "操作已拒绝",
  failed: "操作未完成，请核对本机状态",
};

function ComputerActionCard({ turnId }: { turnId: string }) {
  const cache = useQueryClient();
  const key = ["hub-v2", "computer-action", turnId];
  const deciding = useRef(false);
  const status = useQuery({
    queryKey: key,
    queryFn: async () =>
      unwrapHubResult(await Api.getComputerActionFn({ data: { id: turnId } })),
    retry: false,
    gcTime: 0,
    refetchInterval: ({ state }) =>
      !state.error && state.data?.state === "executing" ? 1500 : false,
  });
  const decision = useMutation({
    retry: false,
    gcTime: 0,
    mutationFn: async (input: { nonce: string; approve: boolean }) =>
      unwrapHubResult(
        await Api.decideComputerActionFn({
          data: { id: turnId, decision: input },
        }),
      ),
    onSuccess: (data) => {
      cache.setQueryData(key, data);
    },
    onError: () => void status.refetch(),
  });
  if (status.error)
    return (
      <HubErrorNotice
        error={status.error}
        retry={() => void status.refetch()}
      />
    );
  const action = status.data;
  if (!action) return <p role="status">正在读取本轮操作…</p>;
  if (action.state !== "pending")
    return (
      <>
        <p role="status">{actionStates[action.state]}</p>
        {action.state === "failed" && <HubErrorNotice error={decision.error} />}
      </>
    );
  const proposal = action.proposal;
  const decide = (approve: boolean) => {
    if (deciding.current || status.isFetching) return;
    deciding.current = true;
    decision.mutate({ nonce: proposal.nonce, approve });
  };
  const locked = status.isFetching || !decision.isIdle;
  return (
    <section className="hub-detail-scroll" aria-label="本机操作确认">
      <strong>电脑操作提议：{actionKinds[proposal.kind]}</strong>
      <p>项目</p>
      <pre>{proposal.workspace}</pre>
      {"path" in proposal && (
        <>
          <p>路径</p>
          <pre>{proposal.path}</pre>
        </>
      )}
      {"content" in proposal && (
        <>
          <p>正文</p>
          <pre>{proposal.content}</pre>
        </>
      )}
      <div className="hub-row">
        <button type="button" disabled={locked} onClick={() => decide(false)}>
          拒绝
        </button>
        <button
          type="button"
          className="hub-primary"
          disabled={locked}
          onClick={() => decide(true)}
        >
          仅执行这一次
        </button>
      </div>
      <HubErrorNotice
        error={decision.error}
        retry={() => void status.refetch()}
      />
    </section>
  );
}

function MessageDetails({
  message,
  onNode,
  allowAction,
}: {
  message: HubMessage;
  onNode?: (id: string) => void;
  allowAction: boolean;
}) {
  const [open, setOpen] = useState(false);
  const cited = message.citations.filter((item) => item.used_in_answer).length;
  const details = useQuery({
    queryKey: ["hub-v2", "details", message.turn_id],
    enabled: open,
    queryFn: async () =>
      unwrapHubResult(
        await Api.getHubTurnDetailsFn({ data: { id: message.turn_id } }),
      ),
    retry: false,
  });
  return (
    <details
      className="hub-message-details"
      onToggle={(event) => setOpen(event.currentTarget.open)}
    >
      <summary>
        <BookOpen size={13} />
        {message.citations.length
          ? `召回 ${message.citations.length} 条 · 引用 ${cited} 条 · `
          : ""}
        活动与详情
        <ChevronDown size={13} />
      </summary>
      {open && (
        <div className="hub-detail-scroll">
          <ol>
            {message.citations.map((citation) => (
              <SavedCitation
                key={citation.ordinal}
                message={message}
                ordinal={citation.ordinal}
                onNode={onNode}
              />
            ))}
          </ol>
          {details.data && (
            <>
              <p>
                {details.data.tool_summary.length} 项活动 ·{" "}
                {typeof details.data.timings.total_ms === "number"
                  ? (details.data.timings.total_ms / 1000).toFixed(1) + " 秒"
                  : "耗时未记录"}
              </p>
              {typeof details.data.settings?.model_id === "string" && (
                <p>本轮选择：{details.data.settings.model_id}</p>
              )}
              {typeof details.data.settings?.reasoning_effort === "string" && (
                <p>
                  思考强度：
                  {effortLabel(details.data.settings.reasoning_effort)}
                </p>
              )}
              {allowAction &&
                details.data.tool_summary.some(
                  (item) => item.type === "computer_action",
                ) && <ComputerActionCard turnId={message.turn_id} />}
              {details.data.tool_summary
                .filter((item) => item.type !== "computer_action")
                .map((item, index) => (
                  <p key={String(item.type) + index}>
                    {item.type === "runtime"
                      ? "执行器"
                      : typeof item.type === "string"
                        ? item.type
                        : "原生活动"}
                    {typeof item.runtime === "string"
                      ? `：${item.runtime}`
                      : ""}
                    {typeof item.model === "string" ? ` · ${item.model}` : ""}
                    {item.runtime === "deepseek" &&
                      typeof item.input_tokens === "number" &&
                      typeof item.output_tokens === "number" &&
                      typeof item.total_tokens === "number" &&
                      ` · 输入 ${item.input_tokens} · 输出 ${item.output_tokens} · 合计 ${item.total_tokens} tokens`}
                    {typeof item.reasoning_effort === "string"
                      ? ` · 思考 ${effortLabel(item.reasoning_effort)}`
                      : ""}
                    {typeof item.query === "string" ? `：${item.query}` : ""}
                    {typeof item.status === "string" ? ` · ${item.status}` : ""}
                  </p>
                ))}
              <details>
                <summary>诊断数据</summary>
                <pre>
                  {JSON.stringify(
                    {
                      timings: details.data.timings,
                      retrieval: details.data.recall_items.map((item) => ({
                        kind: item.kind,
                        title: item.title,
                        score: item.score,
                      })),
                    },
                    null,
                    2,
                  )}
                </pre>
              </details>
            </>
          )}
          <HubErrorNotice
            error={details.error}
            retry={() => void details.refetch()}
          />
        </div>
      )}
    </details>
  );
}

export function HubConversationView({
  chat,
  onNode,
}: {
  chat: HubConversation;
  onNode?: (id: string) => void;
}) {
  const cache = useQueryClient();
  const [question, setQuestion] = useState("");
  const [computerUse, setComputerUse] = useState(false);
  const [actionTurn, setActionTurn] = useState<string>();
  const [collecting, setCollecting] = useState(false);
  const saved = chat.last_settings;
  const legacy = chat.runtime === "opencode";
  const selected = chat.runtime;
  const agent = selected === "codex" || selected === "deepseek";
  const [model, setModel] = useState(
    saved?.model_id ?? chat.preferred_model_id,
  );
  const [reasoningEffort, setReasoningEffort] = useState<string | null>(
    saved?.reasoning_effort ?? null,
  );
  const [knowledge, setKnowledge] = useState(
    saved ? saved.knowledge.enabled : true,
  );
  const [retrievalMode, setRetrievalMode] = useState<
    "bm25" | "vector" | "hybrid"
  >(saved ? saved.knowledge.retrieval_mode : "hybrid");
  const [rerankMode, setRerankMode] = useState<"off" | "local">(
    saved ? saved.knowledge.rerank_mode : "local",
  );
  const [answerMode, setAnswerMode] = useState<"chat" | "search">(
    saved ? saved.answer_mode : "chat",
  );
  const [turnId, setTurnId] = useState(chat.active_turn?.id);
  const activeTurnId = chat.active_turn?.id;
  useEffect(() => {
    if (activeTurnId) setTurnId(activeTurnId);
  }, [activeTurnId]);
  const [uncertain, setUncertain] = useState(false);
  const [modelMenu, setModelMenu] = useState(false);
  const submission = useRef(false);
  const mounted = useRef(true);
  const pending = useRef<HubTurnInput | null>(null);
  const codexDraft = useRef<{ turnId: string; text: string } | null>(null);
  const stream = useRef<HTMLDivElement>(null);
  const bottom = useRef<HTMLDivElement>(null);
  const nearBottom = useRef(true);
  const messages = useInfiniteQuery({
    queryKey: ["hub-v2", "messages", chat.id],
    initialPageParam: undefined as number | undefined,
    queryFn: async ({ pageParam }) =>
      unwrapHubResult(
        await Api.listHubMessagesFn({
          data: { id: chat.id, before_seq: pageParam },
        }),
      ),
    getNextPageParam: (page) => page.next_before_seq ?? undefined,
    retry: false,
  });
  const turn = useQuery({
    queryKey: ["hub-v2", "turn", turnId],
    enabled: Boolean(turnId),
    retry: false,
    queryFn: async () => {
      if (!turnId) throw new Error("未选择请求");
      return unwrapHubResult(await Api.getHubTurnFn({ data: { id: turnId } }));
    },
    refetchInterval: (query) =>
      query.state.data &&
      ["queued", "preparing", "submitting", "running"].includes(
        query.state.data.state,
      )
        ? 1200
        : false,
  });
  const runtime = useQuery({
    queryKey: ["hub-v2", "runtimes", chat.workspace_id],
    enabled: agent,
    retry: false,
    queryFn: async () =>
      unwrapHubResult(
        await Api.getHubRuntimesFn({
          data: { workspace_id: chat.workspace_id },
        }),
      ),
    refetchInterval: (query) => {
      const states = query.state.data?.items.map((item) => item.runtime_status);
      if (states?.some((state) => state.status === "checking")) return 1200;
      const expiries = states
        ?.filter((state) => state.status === "ready" && state.expires_at)
        .map((state) => Date.parse(state.expires_at as string));
      return expiries?.length
        ? Math.max(
            1000,
            Math.min(60000, Math.min(...expiries) - Date.now() + 50),
          )
        : false;
    },
  });
  const status = runtime.data?.items.find(
    (item) => item.runtime === chat.runtime,
  )?.runtime_status;
  const models = useQuery({
    queryKey: ["hub-v2", "models", chat.runtime, chat.workspace_id],
    enabled:
      agent &&
      (modelMenu ||
        (chat.runtime === "codex" &&
          (model !== null || reasoningEffort !== null))),
    retry: false,
    queryFn: async () => {
      if (!agent) throw new Error("该会话不使用模型目录");
      return unwrapHubResult(
        await Api.getHubModelsFn({
          data: { runtime: selected, workspace_id: chat.workspace_id },
        }),
      );
    },
  });
  const check = useMutation({
    retry: false,
    mutationFn: async () => {
      if (!agent) throw new Error("该会话不使用连接检查");
      return unwrapHubResult(
        await Api.checkHubRuntimeFn({
          data: { runtime: selected, workspace_id: chat.workspace_id },
        }),
      );
    },
    onSuccess: () =>
      cache.invalidateQueries({
        queryKey: ["hub-v2", "runtimes", chat.workspace_id],
      }),
  });
  const verify = useMutation({
    retry: false,
    mutationFn: async (id: string) => {
      return unwrapHubResult(
        await Api.getHubTurnFn({ data: { id, verify_native: true } }),
      );
    },
    onSuccess: (data, id) => {
      cache.setQueryData(["hub-v2", "turn", id], data);
      void messages.refetch();
    },
  });
  const send = useMutation({
    retry: false,
    mutationFn: async (input: HubTurnInput) =>
      unwrapHubResult(
        await Api.submitHubTurnFn({ data: { id: chat.id, input } }),
      ),
    onSuccess: (result, input) => {
      void cache.invalidateQueries({
        queryKey: ["hub-v2", "messages", chat.id],
      });
      void cache.invalidateQueries({
        queryKey: ["hub-v2", "conversation", chat.id],
      });
      if (mounted.current) {
        if (input.expected_native_revision) {
          codexDraft.current = { turnId: result.turn_id, text: input.question };
        }
        setTurnId(result.turn_id);
        setActionTurn(input.computer_use ? result.turn_id : undefined);
        setComputerUse(false);
        setQuestion("");
        setUncertain(false);
        pending.current = null;
        sessionStorage.removeItem("hub-request:" + chat.id);
      }
    },
    onError: (error) => {
      const status =
        "upstreamStatus" in error ? error.upstreamStatus : undefined;
      const rejected =
        status === 401 || status === 422 || status === 409 || status === 404;
      if (rejected) sessionStorage.removeItem("hub-request:" + chat.id);
      if ("reason" in error && error.reason === "NATIVE_BASELINE_CHANGED") {
        void cache.invalidateQueries({
          queryKey: ["hub-v2", "messages", chat.id],
        });
      }
      if (mounted.current) setUncertain(!rejected);
    },
    onSettled: () => {
      submission.current = false;
    },
  });
  const recover = useMutation({
    retry: false,
    mutationFn: async () => {
      const requestId =
        pending.current?.client_request_id ??
        sessionStorage.getItem("hub-request:" + chat.id);
      if (!requestId) throw new Error("缺少待核对的请求编号");
      return unwrapHubResult(
        await Api.getHubRequestFn({
          data: { conversation_id: chat.id, client_request_id: requestId },
        }),
      );
    },
    onSuccess: (data) => {
      if (!mounted.current) return;
      if (pending.current?.expected_native_revision) {
        codexDraft.current = {
          turnId: data.turn_id,
          text: pending.current.question,
        };
      }
      setTurnId(data.turn_id);
      setActionTurn(pending.current?.computer_use ? data.turn_id : undefined);
      setComputerUse(false);
      setUncertain(false);
      setQuestion("");
      pending.current = null;
      sessionStorage.removeItem("hub-request:" + chat.id);
      void messages.refetch();
    },
  });
  useEffect(() => {
    mounted.current = true;
    if (sessionStorage.getItem("hub-request:" + chat.id)) setUncertain(true);
    return () => {
      mounted.current = false;
    };
  }, [chat.id]);
  useEffect(() => {
    if (!turn.data || busyStates.has(turn.data.state)) return;
    const draft = codexDraft.current;
    if (draft && draft.turnId === turn.data.turn_id) {
      if (
        turn.data.error_reason === "NATIVE_BASELINE_CHANGED" ||
        turn.data.error_reason === "NATIVE_SESSION_BUSY"
      ) {
        setQuestion((current) => (current === "" ? draft.text : current));
      }
      codexDraft.current = null;
    }
    void cache.invalidateQueries({ queryKey: ["hub-v2", "messages", chat.id] });
    void cache.invalidateQueries({
      queryKey: ["hub-v2", "conversation", chat.id],
    });
    if (chat.runtime === "codex") {
      void cache.invalidateQueries({
        queryKey: ["hub-native", chat.workspace_id],
      });
      void cache.invalidateQueries({
        queryKey: ["hub-v2", "conversations", chat.workspace_id, "codex"],
      });
    }
  }, [turn.data, cache, chat.id, chat.runtime, chat.workspace_id]);
  const items = messages.data?.pages
    .slice()
    .reverse()
    .flatMap((page) => page.items);
  useEffect(() => {
    if (nearBottom.current) bottom.current?.scrollIntoView?.({ block: "end" });
  }, [items?.length, turn.data?.state]);
  const state = turn.data?.state ?? chat.active_turn?.state;
  const boundCodex =
    chat.runtime === "codex" && Boolean(chat.native_session_id);
  const revision = messages.data?.pages[0]?.native_revision;
  const historyUnavailable = boundCodex && (!revision || messages.isError);
  const busy =
    Boolean(state && busyStates.has(state)) ||
    send.isPending ||
    uncertain ||
    Boolean(turnId && turn.isPending);
  const nativeModelUnlisted =
    chat.runtime === "codex" &&
    model !== null &&
    Boolean(models.data) &&
    !models.data?.items.some((item) => item.id === model);
  const nativeModelUnverified =
    chat.runtime === "codex" && model !== null && !models.data;
  const selectedNativeModel = models.data?.items.find(
    (item) => item.id === (model ?? models.data?.configured_model),
  );
  const effortUnsupported =
    chat.runtime === "codex" &&
    reasoningEffort !== null &&
    !selectedNativeModel?.reasoning_efforts?.some(
      (item) => item.id === reasoningEffort,
    );
  const modelMissing =
    nativeModelUnlisted ||
    nativeModelUnverified ||
    effortUnsupported ||
    (chat.runtime !== "codex" && answerMode === "chat" && model === null);
  const requestNotFound = Boolean(
    recover.error &&
      "reason" in recover.error &&
      recover.error.reason === "CONVERSATION_NOT_FOUND" &&
      "upstreamStatus" in recover.error &&
      recover.error.upstreamStatus === 404,
  );
  function resubmitOriginal() {
    const original = pending.current;
    if (
      legacy ||
      !uncertain ||
      !requestNotFound ||
      !original ||
      submission.current ||
      recover.isPending ||
      send.isPending ||
      chat.archived_at
    )
      return;
    submission.current = true;
    recover.reset();
    send.mutate(original);
  }
  function submit() {
    if (
      legacy ||
      submission.current ||
      busy ||
      modelMissing ||
      historyUnavailable ||
      chat.native_read_only ||
      !question.trim() ||
      chat.archived_at
    )
      return;
    submission.current = true;
    const input: HubTurnInput = {
      client_request_id: crypto.randomUUID(),
      ...(chat.runtime === "deepseek" && computerUse
        ? { computer_use: true as const }
        : {}),
      ...(boundCodex ? { expected_native_revision: revision } : {}),
      question,
      model_id:
        answerMode === "search" && chat.runtime === "wiki" ? null : model,
      ...(chat.runtime === "codex"
        ? { reasoning_effort: reasoningEffort }
        : {}),
      answer_mode: answerMode,
      knowledge: {
        enabled: chat.runtime === "wiki" || knowledge,
        retrieval_mode: retrievalMode,
        rerank_mode: rerankMode,
      },
    };
    pending.current = input;
    sessionStorage.setItem("hub-request:" + chat.id, input.client_request_id);
    nearBottom.current = true;
    send.mutate(input);
  }
  return (
    <div className="hub-conversation">
      {chat.runtime === "codex" && chat.native_session_id && !busy && (
        <Suspense fallback={null}>
          <NativeSyncStatus
            conversationId={chat.id}
            readOnly={chat.native_read_only === true}
          />
        </Suspense>
      )}
      <div className="hub-capture-toolbar">
        <button
          type="button"
          disabled={!items?.length || busy}
          onClick={() => setCollecting(true)}
        >
          <BookOpen size={14} />
          保存到知识库
        </button>
      </div>
      {legacy && (
        <div className="hub-runtime-status">
          opencode 历史只读，不再连接原执行器。
        </div>
      )}
      {agent && (
        <div className="hub-runtime-status">
          <span
            className={`hub-status-dot ${status?.status === "ready" ? "is-ready" : ""}`}
          />
          {chat.runtime === "codex"
            ? "Codex · 当前账号额度 · 项目文件只读"
            : "DeepSeek Harness · 电脑操作需逐次确认"}
          <button
            type="button"
            disabled={check.isPending || status?.status === "checking"}
            onClick={() => check.mutate()}
          >
            {status?.status === "checking"
              ? "检查中…"
              : chat.runtime === "deepseek"
                ? "检查本机配置"
                : status?.status === "ready"
                  ? "重新检查连接"
                  : "检查连接"}
          </button>
          {status?.error && <span role="alert">{status.error.message}</span>}
          <HubErrorNotice error={check.error ?? runtime.error} />
        </div>
      )}
      <div
        className="hub-message-stream"
        ref={stream}
        onScroll={() => {
          const el = stream.current;
          if (el)
            nearBottom.current =
              el.scrollHeight - el.scrollTop - el.clientHeight < 100;
        }}
        aria-label="聊天消息"
      >
        <div className="hub-message-column">
          {messages.hasNextPage && (
            <button
              type="button"
              className="hub-load-older"
              disabled={messages.isFetchingNextPage}
              onClick={() => {
                nearBottom.current = false;
                void messages.fetchNextPage();
              }}
            >
              加载更早消息
            </button>
          )}
          {messages.isPending && <p className="hub-muted">读取本地聊天记录…</p>}
          <HubErrorNotice
            error={messages.error}
            retry={() => void messages.refetch()}
          />
          {legacy && items?.length === 0 && (
            <p className="hub-muted">暂无历史消息</p>
          )}
          {!legacy && items?.length === 0 && (
            <div className="hub-chat-empty">
              <BookOpen size={24} />
              <h2>
                {chat.runtime === "wiki"
                  ? "想从知识库了解什么？"
                  : "这个项目需要做什么？"}
              </h2>
              <p>
                {chat.runtime === "wiki"
                  ? "可以直接提问，也可以先去资料库浏览。"
                  : chat.runtime === "deepseek"
                    ? "仅使用最近三轮纯问答，按设置查询本地知识库。"
                    : "每个聊天保留独立的原生上下文。"}
              </p>
            </div>
          )}
          {items?.map((message) => (
            <article
              key={message.id}
              className={`hub-message is-${message.role}`}
              aria-label={message.role === "user" ? "用户消息" : "助手回答"}
            >
              {message.role === "user" ? (
                <div className="hub-user-text">{message.content_md}</div>
              ) : (
                <>
                  <HubMarkdown content={message.content_md} />
                  <MessageDetails
                    message={message}
                    onNode={onNode}
                    allowAction={
                      chat.runtime === "deepseek" &&
                      !chat.archived_at &&
                      !chat.native_read_only &&
                      message.turn_id !== actionTurn
                    }
                  />
                </>
              )}
            </article>
          ))}
          {chat.runtime === "deepseek" &&
            !chat.archived_at &&
            !chat.native_read_only &&
            actionTurn &&
            turn.data?.turn_id === actionTurn &&
            turn.data.state === "completed" && (
              <ComputerActionCard key={actionTurn} turnId={actionTurn} />
            )}
          {state && state !== "completed" && (
            <div
              role="status"
              className={`hub-turn-status ${busyStates.has(state) ? "" : "is-error"}`}
            >
              {["queued", "preparing", "submitting", "running"].includes(
                state,
              ) && <Loader2 size={15} className="animate-spin" />}
              {labels[state]}
              {turn.data?.error_reason && (
                <small>
                  {turn.data.error_reason === "NATIVE_BASELINE_CHANGED"
                    ? "本机聊天记录有变化，未发送。请刷新原生记录并核对草稿。"
                    : turn.data.error_reason === "NATIVE_SESSION_BUSY"
                      ? "本机会话正在使用，未发送。请等待任务结束后刷新。"
                      : turn.data.error_reason}
                </small>
              )}
              {state === "unknown" &&
                turnId &&
                !legacy &&
                chat.runtime !== "deepseek" && (
                  <button
                    type="button"
                    disabled={verify.isPending && verify.variables === turnId}
                    onClick={() => verify.mutate(turnId)}
                  >
                    核验原任务
                  </button>
                )}
            </div>
          )}
          <HubErrorNotice
            error={turn.error}
            retry={() => void turn.refetch()}
          />
          {verify.variables === turnId && (
            <HubErrorNotice error={verify.error} />
          )}
          <div ref={bottom} />
        </div>
      </div>
      <div className="hub-composer-wrap" hidden={legacy}>
        {historyUnavailable &&
          !messages.isPending &&
          !chat.native_read_only && (
            <p className="hub-error">
              未读到本机会话版本，发送已暂停。请检查本地服务版本并刷新。
            </p>
          )}
        {modelMissing && (
          <p className="hub-error">
            {nativeModelUnlisted
              ? "历史模型不在当前目录，请明确选择可用型号或使用本机配置。"
              : nativeModelUnverified
                ? "所选模型尚未通过目录核验，请查看模型菜单。"
                : effortUnsupported
                  ? "所选思考强度不在此模型的目录中，请明确选择支持的强度或继承原生设置。"
                  : "本轮模型未指定，请在模型菜单明确选择。"}
          </p>
        )}
        {uncertain && (
          <div className="hub-error">
            提交响应未确认，已暂停发送；核对原请求后继续。
            <button
              type="button"
              disabled={recover.isPending}
              onClick={() => recover.mutate()}
            >
              核对原请求
            </button>
            {requestNotFound &&
              (pending.current ? (
                <button
                  type="button"
                  disabled={
                    recover.isPending ||
                    send.isPending ||
                    Boolean(chat.archived_at)
                  }
                  onClick={resubmitOriginal}
                >
                  重新提交原请求
                </button>
              ) : (
                <p>当前页面未保留原请求内容，请继续核对，或新建聊天。</p>
              ))}
          </div>
        )}
        <HubErrorNotice error={recover.error ?? send.error} />
        {chat.runtime === "deepseek" && (
          <label className="hub-runtime-status">
            <input
              type="checkbox"
              checked={computerUse}
              disabled={
                busy || Boolean(chat.archived_at) || chat.native_read_only
              }
              onChange={(event) => setComputerUse(event.target.checked)}
            />
            本轮允许提出电脑操作
          </label>
        )}
        <form
          className="hub-composer"
          onSubmit={(event) => {
            event.preventDefault();
            submit();
          }}
        >
          <textarea
            aria-label="发送消息"
            placeholder={
              chat.runtime === "wiki"
                ? "询问知识库，或继续追问…"
                : "描述项目任务…"
            }
            value={question}
            maxLength={16000}
            disabled={
              legacy ||
              busy ||
              Boolean(chat.archived_at) ||
              chat.native_read_only === true
            }
            onChange={(event) => setQuestion(event.target.value)}
            onKeyDown={(event) => {
              if (
                event.key === "Enter" &&
                !event.shiftKey &&
                !event.nativeEvent.isComposing &&
                event.nativeEvent.keyCode !== 229
              ) {
                event.preventDefault();
                submit();
              }
            }}
          />
          <div className="hub-composer-tools">
            <details className="hub-settings">
              <summary>
                <Settings2 size={15} />
                设置
                <ChevronDown size={12} />
              </summary>
              <div className="hub-settings-panel">
                {chat.runtime === "wiki" && (
                  <label>
                    回答方式
                    <select
                      aria-label="回答方式"
                      value={answerMode}
                      disabled={busy}
                      onChange={(event) =>
                        setAnswerMode(event.target.value as "chat" | "search")
                      }
                    >
                      <option value="chat">知识库问答</option>
                      <option value="search">只查找资料</option>
                    </select>
                  </label>
                )}
                {chat.runtime !== "wiki" && (
                  <label>
                    <input
                      type="checkbox"
                      checked={knowledge}
                      disabled={busy}
                      onChange={(event) => setKnowledge(event.target.checked)}
                    />
                    {chat.runtime === "deepseek"
                      ? "回答前查询知识库"
                      : "查询知识库后执行"}
                  </label>
                )}
                <label>
                  检索
                  <select
                    aria-label="检索模式"
                    disabled={busy}
                    value={retrievalMode}
                    onChange={(event) =>
                      setRetrievalMode(
                        event.target.value as typeof retrievalMode,
                      )
                    }
                  >
                    <option value="hybrid">本地混合检索</option>
                    <option value="bm25">BM25</option>
                    <option value="vector">本地向量</option>
                  </select>
                </label>
                <label>
                  重排
                  <select
                    aria-label="重排模式"
                    disabled={busy}
                    value={rerankMode}
                    onChange={(event) =>
                      setRerankMode(event.target.value as typeof rerankMode)
                    }
                  >
                    <option value="local">本地 BGE 重排</option>
                    <option value="off">关闭重排</option>
                  </select>
                </label>
                <p>
                  向量与重排均在本机运行。Wiki 追问必要时会额外调用一次 DeepSeek
                  改写问题，仍计入本轮总预算。
                </p>
              </div>
            </details>
            <details
              className="hub-settings"
              onToggle={(event) => setModelMenu(event.currentTarget.open)}
            >
              <summary>
                <span>
                  {chat.runtime === "codex"
                    ? (model ?? "本机 Codex 配置")
                    : (model ?? "选择模型")}
                </span>
                {chat.runtime === "codex" && (
                  <span>
                    · 思考{" "}
                    {reasoningEffort
                      ? effortLabel(reasoningEffort)
                      : "继承原生设置"}
                  </span>
                )}
                <ChevronDown size={12} />
              </summary>
              <div className="hub-settings-panel">
                <label>
                  模型
                  <select
                    aria-label="模型"
                    disabled={busy}
                    value={model ?? ""}
                    onChange={(event) => setModel(event.target.value || null)}
                  >
                    {chat.runtime === "codex" &&
                      model !== null &&
                      !models.data?.items.some((item) => item.id === model) && (
                        <option value={model} disabled>
                          {model}（历史模型 ·{" "}
                          {models.data ? "当前目录未列出" : "正在核验目录"}）
                        </option>
                      )}
                    {chat.runtime === "codex" ? (
                      <option value="">使用本机 Codex 配置</option>
                    ) : (
                      <>
                        <option value="" disabled>
                          请选择模型
                        </option>
                        <option value="deepseek-flash">deepseek-flash</option>
                        <option value="deepseek-v4-pro">deepseek-v4-pro</option>
                      </>
                    )}
                    {models.data?.items
                      .filter(
                        (item) =>
                          chat.runtime === "codex" ||
                          !["deepseek-flash", "deepseek-v4-pro"].includes(
                            item.id,
                          ),
                      )
                      .map((item) => (
                        <option key={item.id} value={item.id}>
                          {item.name}
                        </option>
                      ))}
                  </select>
                </label>
                {chat.runtime === "codex" && (
                  <>
                    <label>
                      思考强度
                      <select
                        aria-label="思考强度"
                        value={reasoningEffort ?? ""}
                        disabled={busy}
                        onChange={(event) =>
                          setReasoningEffort(event.target.value || null)
                        }
                      >
                        <option value="">继承原生会话 / 本机配置</option>
                        {reasoningEffort !== null &&
                          !selectedNativeModel?.reasoning_efforts?.some(
                            (item) => item.id === reasoningEffort,
                          ) && (
                            <option value={reasoningEffort} disabled>
                              {effortLabel(reasoningEffort)}（待核验或不支持）
                            </option>
                          )}
                        {selectedNativeModel?.reasoning_efforts?.map((item) => (
                          <option key={item.id} value={item.id}>
                            {effortLabel(item.id)} · {item.id}
                          </option>
                        ))}
                      </select>
                    </label>
                    <p>
                      {selectedNativeModel?.default_reasoning_effort
                        ? `模型默认：${effortLabel(selectedNativeModel.default_reasoning_effort)}。继承选项沿用原生会话或本机配置，不强行改为模型默认。`
                        : "打开菜单读取原生支持的思考强度；未指定时沿用原生设置。"}
                    </p>
                  </>
                )}
                {chat.runtime !== "wiki" && (
                  <button
                    type="button"
                    disabled={models.isFetching}
                    onClick={() => void models.refetch()}
                  >
                    <RefreshCw size={13} />
                    {chat.runtime === "deepseek"
                      ? "刷新模型目录"
                      : "刷新原生模型目录"}
                  </button>
                )}
                <HubErrorNotice error={models.error} />
                {chat.runtime !== "wiki" && models.isFetching && (
                  <p className="hub-muted">正在读取原生模型目录…</p>
                )}
                {chat.runtime !== "wiki" && models.data?.items.length === 0 && (
                  <p className="hub-error">
                    原生目录为空，请核对本机客户端与账号。
                  </p>
                )}
              </div>
            </details>
            <span className="hub-knowledge-indicator">
              {chat.runtime === "wiki" || knowledge
                ? "知识库已启用"
                : "本轮不查询知识库"}
            </span>
            <button
              type="submit"
              className="hub-send"
              aria-label="发送"
              disabled={
                legacy ||
                busy ||
                modelMissing ||
                historyUnavailable ||
                !question.trim() ||
                Boolean(chat.archived_at) ||
                chat.native_read_only === true
              }
            >
              {send.isPending ? (
                <Loader2 size={17} className="animate-spin" />
              ) : (
                <ArrowUp size={19} />
              )}
            </button>
          </div>
        </form>
        <p className="hub-composer-note">
          Enter 发送 · Shift + Enter 换行 · 结果需结合来源核验
        </p>
      </div>
      {collecting && (
        <Suspense fallback={<p>正在读取消息…</p>}>
          <ChatKnowledgeCapture
            conversationId={chat.id}
            messages={items ?? []}
            close={() => setCollecting(false)}
          />
        </Suspense>
      )}
    </div>
  );
}
