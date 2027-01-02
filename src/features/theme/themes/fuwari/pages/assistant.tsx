import { useMutation, useQuery } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import { useState } from "react";
import * as Hub from "@/features/personal-ai-hub/api/hub-chat.admin.api";
import {
  getKnowledgeJobFn,
  submitKnowledgeImportFn,
} from "@/features/personal-ai-hub/api/hub-knowledge.admin.api";
import { researchMemorySettingsFn } from "@/features/research/catalog.api";
import { queryPersonalAiHubKnowledgeBaseFn } from "@/features/personal-ai-hub/api/personal-ai-hub.admin.api";
import {
  HubQueryInputSchema,
  unwrapHubResult as unwrap,
} from "@/features/personal-ai-hub/schema/personal-ai-hub.schema";
import {
  type Material,
  researchTurn,
  type Task,
  tasks,
  wikiMaterial,
} from "@/features/research/assistant";
import { copy } from "./paper-tools";

export default function Assistant({
  materials,
  full,
}: {
  materials: Material[];
  full?: Material;
}) {
  const [open, setOpen] = useState(false);
  return (
    <details
      className="study-box study-assistant"
      onToggle={(e) => {
        if (e.currentTarget.open) setOpen(true);
      }}
    >
      <summary>研究助手 · 仅管理员</summary>
      {open && <Workspace initial={materials} full={full} />}
    </details>
  );
}

function Workspace({
  initial,
  full,
}: {
  initial: Material[];
  full?: Material;
}) {
  const [materials, setMaterials] = useState(initial);
  const [task, choose] = useState<Task>(
    initial.length > 1 ? "compare" : "extract",
  );
  const [workspace, select] = useState("");
  const [term, query] = useState(initial.map((m) => m.title).join(" "));
  const [chat, setChat] = useState("");
  const [chatWorkspace, setChatWorkspace] = useState("");
  const [snapshot, setSnapshot] = useState<Material[]>([]);
  const workspaces = useQuery({
    queryKey: ["research", "workspaces"],
    retry: false,
    queryFn: async () =>
      unwrap(await Hub.listHubWorkspacesFn({ data: { kind: "agent" } })).items,
  });
  const wiki = useMutation({
    retry: false,
    mutationFn: async () =>
      unwrap(
        await queryPersonalAiHubKnowledgeBaseFn({
          data: HubQueryInputSchema.parse({
            question: term,
            topK: 5,
            rerankTopK: 5,
            answerMode: "local",
          }),
        }),
      ),
  });
  const ingest = useMutation({
    retry: false,
    mutationFn: async () => {
      if (!full) throw new Error("当前没有完整文章");
      return unwrap(
        await submitKnowledgeImportFn({ data: wikiMaterial(full) }),
      );
    },
  });
  const jobId = ingest.data?.id;
  const job = useQuery({
    queryKey: ["research", "job", jobId],
    enabled: !!jobId,
    retry: false,
    queryFn: async () =>
      unwrap(await getKnowledgeJobFn({ data: { id: jobId! } })),
    refetchInterval: (q) =>
      !q.state.error &&
      ["queued", "running"].includes(q.state.data?.state ?? "")
        ? 2000
        : false,
  });
  const generate = useMutation({
    retry: false,
    mutationFn: async () => {
      const input = researchTurn(task, materials);
      const workspace_id = workspace;
      if (!workspace_id) throw new Error("请选择工作区");
      if (
        unwrap(await researchMemorySettingsFn({ data: { workspace_id } }))
          .enabled
      )
        throw new Error(
          "该工作区会注入项目记忆。请选择未启用注入的工作区，配置不会被更改。",
        );
      const { conversation } = unwrap(
        await Hub.createHubConversationFn({
          data: {
            workspace_id,
            runtime: "deepseek",
            title: ("研究草稿 · " + materials[0].title).slice(0, 120),
            model_id: input.model_id,
          },
        }),
      );
      setChat(conversation.id);
      setChatWorkspace(workspace_id);
      setSnapshot(materials);
      return unwrap(
        await Hub.submitHubTurnFn({ data: { id: conversation.id, input } }),
      );
    },
  });
  const turnId = generate.data?.turn_id;
  const turn = useQuery({
    queryKey: ["research", "turn", turnId],
    enabled: !!turnId,
    retry: false,
    queryFn: async () =>
      unwrap(await Hub.getHubTurnFn({ data: { id: turnId! } })),
    refetchInterval: (q) =>
      !q.state.error &&
      ["queued", "preparing", "submitting", "running"].includes(
        q.state.data?.state ?? "",
      )
        ? 1600
        : false,
  });
  const answer = useQuery({
    queryKey: ["research", "draft", turnId],
    enabled: turn.data?.state === "completed",
    retry: false,
    queryFn: async () => {
      const page = unwrap(await Hub.listHubMessagesFn({ data: { id: chat } }));
      const reply = page.items.find(
        (x) => x.turn_id === turnId && x.role === "assistant",
      );
      if (!reply) throw new Error("未读取到本轮回答，请到本机会话核对。");
      return reply.content_md;
    },
  });
  const waiting =
    generate.isPending ||
    (!!turnId &&
      (!turn.data ||
        ["queued", "preparing", "submitting", "running"].includes(
          turn.data.state,
        )));
  return (
    <>
      <div className="study-actions">
        <input
          value={term}
          onChange={(e) => query(e.target.value)}
          aria-label="本地 Wiki 检索"
        />
        <button
          type="button"
          disabled={wiki.isPending || !term.trim()}
          onClick={() => wiki.mutate()}
        >
          检索本地 Wiki · 查重
        </button>
        {full && (
          <button
            type="button"
            disabled={ingest.isPending || !!jobId}
            onClick={() => {
              if (
                window.confirm(
                  "将完整公开正文作为文本导入本机 Wiki 资料库？不会自动发表。",
                )
              )
                ingest.mutate();
            }}
          >
            导入全文至本机
          </button>
        )}
      </div>
      {job.data && (
        <p>
          导入任务：{job.data.state} · {job.data.stage}{" "}
          {job.data.error?.message}{" "}
          <Link
            to="/admin/personal-ai-hub"
            search={{ view: "sources", scope: "knowledge" }}
          >
            核对资料与审核状态 →
          </Link>
        </p>
      )}
      {wiki.data && (
        <section>
          <p>
            本机检索结果 · {wiki.data.recall_items.length}{" "}
            条，不会自动发送给模型
          </p>
          {wiki.data.recall_items.map((x, i) => (
            <details key={i}>
              <summary>
                {i + 1}. {x.title}
              </summary>
              <p>{x.text}</p>
              <small>
                {x.citation?.heading} {x.citation?.start_line}–
                {x.citation?.end_line}
              </small>
            </details>
          ))}
        </section>
      )}
      <h3>研究草稿</h3>
      <p>
        {full
          ? "默认取正文前 2600 字，可换成实验段落；导入 Wiki 则使用全文。"
          : "默认选取笔记摘要和已整理的证据，可补充论文原文。"}
        确认后将标题、来源链接及下方选段发送至 DeepSeek
        Flash。每次建立独立本机会话，不启用 Wiki
        召回或电脑动作。仅使用关闭了项目记忆注入的工作区。生成结果需核对，不会自动发表。
      </p>
      <fieldset disabled={waiting}>
        {materials.map((row, i) => (
          <label key={row.url}>
            [{i + 1}] {row.title}
            <small className="block break-all">{row.url}</small>
            <textarea
              rows={4}
              value={row.text}
              onChange={(e) =>
                setMaterials(
                  materials.map((x, j) =>
                    j === i ? { ...x, text: e.target.value } : x,
                  ),
                )
              }
            />
          </label>
        ))}
        <div className="study-actions">
          <select
            aria-label="研究任务"
            value={task}
            onChange={(e) => choose(e.target.value as Task)}
          >
            <option value="extract">提取方法与实验</option>
            <option value="outline">综述提纲</option>
            {materials.length > 1 && (
              <>
                <option value="compare">论文对比草稿</option>
                <option value="overlap">检查贡献重合</option>
              </>
            )}
          </select>
          <select
            aria-label="选择工作区"
            value={workspace}
            onChange={(e) => select(e.target.value)}
          >
            <option value="">选择工作区</option>
            {workspaces.data?.map((w) => (
              <option key={w.id} value={w.id} disabled={!w.available}>
                {w.name}
              </option>
            ))}
          </select>
          <button
            className="study-button"
            type="button"
            disabled={!workspace || waiting}
            title={tasks[task]}
            onClick={() => {
              setChat("");
              generate.mutate();
            }}
          >
            {turn.error
              ? "等待核对状态"
              : waiting
                ? "生成中…"
                : "确认并生成一次"}
          </button>
        </div>
      </fieldset>
      {turn.error && (
        <button
          className="study-button"
          type="button"
          disabled={turn.isFetching}
          onClick={() => void turn.refetch()}
        >
          重查本轮状态
        </button>
      )}
      {answer.error && (
        <button
          className="study-button"
          type="button"
          disabled={answer.isFetching}
          onClick={() => void answer.refetch()}
        >
          重新读取本轮草稿
        </button>
      )}
      {chat && (
        <Link
          to="/admin/personal-ai-hub/agent-chat"
          search={{
            scope: "knowledge",
            view: "chat",
            chat,
            runtime: "deepseek",
            workspace: chatWorkspace,
          }}
        >
          在本机会话核对 →
        </Link>
      )}
      {turn.data && (
        <p>
          {turn.data.state} {turn.data.error_reason}
        </p>
      )}
      {[workspaces, wiki, ingest, job, generate, turn, answer].map(
        (q, i) =>
          q.error && (
            <p key={i} role="alert">
              {q.error.message}
            </p>
          ),
      )}
      {answer.data && (
        <section>
          <details>
            <summary>本轮原文</summary>
            {snapshot.map((m, i) => (
              <p key={m.url}>
                [{i + 1}] {m.text}
              </p>
            ))}
          </details>
          <p className="whitespace-pre-wrap">{answer.data}</p>
          <button type="button" onClick={() => copy(answer.data)}>
            复制草稿
          </button>
        </section>
      )}
    </>
  );
}
