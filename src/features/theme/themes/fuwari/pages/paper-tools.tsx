import { useMutation, useQueryClient } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import { useState } from "react";
import { toast } from "sonner";
import type { LibraryNote } from "@/features/research/catalog";
import { editPaperFn, paperQuery } from "@/features/research/catalog.api";
import { axes, dimensions } from "@/features/research/comparison";
import {
  citation,
  type Paper,
  paperSchema,
  source,
} from "@/features/research/papers";
import { m } from "@/paraglide/messages";

export function download(name: string, content: string, type: string) {
  const link = document.createElement("a");
  link.href = URL.createObjectURL(
    new Blob([content], { type: type + ";charset=utf-8" }),
  );
  link.download = name;
  link.click();
  setTimeout(() => URL.revokeObjectURL(link.href), 3000);
}
export async function copy(value: string) {
  try {
    await navigator.clipboard.writeText(value);
    toast.success(m.study_copied());
  } catch {
    toast.error(m.post_share_error());
  }
}
export function PaperActions({ paper: p }: { paper: Paper }) {
  return (
    <div className="study-actions">
      <a target="_blank" rel="noreferrer" href={source(p)}>
        {p.arxiv ? "arXiv:" + p.arxiv : "DOI"} ↗
      </a>
      {p.arxiv && (
        <a
          href={"https://arxiv.org/pdf/" + p.arxiv}
          target="_blank"
          rel="noreferrer"
        >
          PDF ↗
        </a>
      )}
      {p.arxiv && p.doi && (
        <a href={"https://doi.org/" + p.doi} target="_blank" rel="noreferrer">
          DOI ↗
        </a>
      )}
      {p.code && (
        <a href={p.code} target="_blank" rel="noreferrer">
          Code ↗
        </a>
      )}
      {p.dataset && (
        <a href={p.dataset} target="_blank" rel="noreferrer">
          Dataset ↗
        </a>
      )}
      {p.partialAuthors ? (
        <span className="study-muted">{m.study_incomplete()}</span>
      ) : (
        <>
          <button type="button" onClick={() => copy(citation(p, "bib"))}>
            {m.study_bib()}
          </button>
          <button
            type="button"
            onClick={() =>
              download(
                "paper-" + (p.arxiv ?? p.year) + ".ris",
                citation(p, "ris"),
                "application/x-research-info-systems",
              )
            }
          >
            {m.study_ris()}
          </button>
        </>
      )}
    </div>
  );
}
export function PaperCard({
  note,
  author,
  domain,
  admin,
}: {
  note: LibraryNote;
  author: string;
  domain: string;
  admin: boolean;
}) {
  const p = note.record;
  return (
    <details className="study-box study-info">
      <summary>
        {m.study_info()} <span>{p?.short}</span>
      </summary>
      {p ? (
        <>
          <p>{p.title}</p>
          <p>
            {p.authors.join(", ")}
            {p.partialAuthors ? " et al." : ""} · {p.venue} · {p.year}
          </p>
          <PaperActions paper={p} />
          {p.evidence && (
            <dl>
              {axes.map(
                (k) =>
                  p.evidence?.[k] && (
                    <div key={k}>
                      <dt>{dimensions[k]}</dt>
                      <dd>{p.evidence[k]}</dd>
                    </div>
                  ),
              )}
            </dl>
          )}
        </>
      ) : (
        <p>{m.study_unknown()}</p>
      )}
      <div className="study-actions">
        <button
          type="button"
          onClick={() =>
            copy(
              author +
                ". " +
                note.title +
                " [阅读笔记]. " +
                note.publishedAt?.toISOString().slice(0, 10) +
                ". https://" +
                domain +
                "/post/" +
                encodeURIComponent(note.slug),
            )
          }
        >
          {m.study_note_ref()}
        </button>
        <Link to="/papers" search={{ pick: String(note.id) }}>
          {m.study_compare()} →
        </Link>
      </div>
      {admin && <RecordEditor note={note} />}
    </details>
  );
}

function RecordEditor({ note }: { note: LibraryNote }) {
  const queryClient = useQueryClient();
  const [error, setError] = useState("");
  const save = useMutation({
    retry: false,
    mutationFn: (record: Paper) =>
      editPaperFn({ data: { postId: note.id, record } }),
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: paperQuery.queryKey });
      toast.success("公开题录已保存");
    },
  });
  const p = note.record;
  return (
    <details>
      <summary>维护公开题录与实际复现情况</summary>
      <form
        className="study-editor"
        onSubmit={(e) => {
          e.preventDefault();
          const form = new FormData(e.currentTarget);
          const fields = Object.fromEntries(
            [...form].filter(([, v]) => v !== ""),
          );
          const evidence = Object.fromEntries(
            axes.filter((k) => fields[k]).map((k) => [k, fields[k]]),
          );
          const result = paperSchema.safeParse({
            ...fields,
            year: Number(fields.year),
            authors:
              typeof fields.authors === "string"
                ? fields.authors.split(";")
                : undefined,
            groupAuthor: form.has("groupAuthor"),
            partialAuthors: form.has("partialAuthors"),
            brief:
              fields.question || fields.resultBrief || fields.limit
                ? [fields.question, fields.resultBrief, fields.limit]
                : undefined,
            evidence: Object.keys(evidence).length ? evidence : undefined,
          });
          if (!result.success) {
            setError(
              result.error.issues
                .map((x) =>
                  x.path[0] === "authors"
                    ? "请填写论文作者，多位作者用英文分号分隔。"
                    : x.path.join(".") + ": " + x.message,
                )
                .join("；"),
            );
            return;
          }
          setError("");
          save.mutate(result.data);
        }}
      >
        {(
          [
            ["title", "原论文题目", p?.title],
            ["short", "短标题", p?.short],
            ["authors", "作者（英文分号分隔）", p?.authors.join("; ")],
            ["venue", "来源", p?.venue],
            ["year", "年份", p?.year],
            ["arxiv", "arXiv（含所读版本）", p?.arxiv],
            ["doi", "DOI", p?.doi],
            ["code", "代码 HTTPS", p?.code],
            ["dataset", "数据集 HTTPS", p?.dataset],
            ["question", "导读 · 问题", p?.brief?.[0]],
            ["resultBrief", "导读 · 发现", p?.brief?.[1]],
            ["limit", "导读 · 局限", p?.brief?.[2]],
          ] as const
        ).map(([k, label, v]) => (
          <label key={k}>
            {label}
            <input name={k} defaultValue={v} />
          </label>
        ))}
        <label>
          <input
            type="checkbox"
            name="partialAuthors"
            defaultChecked={p?.partialAuthors}
          />{" "}
          作者尚不完整（暂停论文导出）
        </label>
        <label>
          <input
            type="checkbox"
            name="groupAuthor"
            defaultChecked={p?.groupAuthor}
          />{" "}
          机构署名
        </label>
        <p>
          录入实验信息时，任务、性质、论文报告、原文证据及个人复现状态必填。不要写入私有资料。
        </p>
        {axes.map((k) => (
          <label key={k}>
            {dimensions[k]}
            <textarea name={k} defaultValue={p?.evidence?.[k]} />
          </label>
        ))}
        {(error || save.error) && (
          <p role="alert">{error || save.error?.message}</p>
        )}
        <button
          disabled={save.isPending}
          type="submit"
          className="study-button"
        >
          确认并保存到公开论文库
        </button>
      </form>
    </details>
  );
}
