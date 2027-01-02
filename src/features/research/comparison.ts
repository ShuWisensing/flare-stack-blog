import { z } from "zod";
export const dimensions = {
  task: "研究任务",
  modality: "输入信号",
  hardware: "设备与平台",
  method: "核心方法",
  setting: "实验性质",
  split: "数据与划分",
  result: "论文报告",
  cost: "速度与成本",
  boundary: "适用边界",
  location: "原文证据",
  replication: "个人复现状态",
  observation: "个人复现记录",
};
const text = z.string().trim().min(1).max(700);
export const evidenceSchema = z.object({
  task: text,
  modality: text.optional(),
  hardware: text.optional(),
  method: text.optional(),
  setting: text,
  split: text.optional(),
  result: text,
  cost: text.optional(),
  boundary: text.optional(),
  location: text,
  replication: text,
  observation: text.optional(),
});
export type Evidence = z.infer<typeof evidenceSchema>;
export const axes = Object.keys(dimensions) as (keyof Evidence)[];
export type ComparisonItem = {
  short: string;
  ref: string;
  evidence?: Evidence;
};
export function comparison(papers: ComparisonItem[]) {
  return [
    ["研究维度", ...papers.map((p) => p.short)],
    ...axes.map((k) => [
      dimensions[k],
      ...papers.map((x) => x.evidence?.[k] ?? "未记录"),
    ]),
    ["原文", ...papers.map((p) => p.ref)],
  ];
}
export function exportComparison(rows: string[][], format: "md" | "csv") {
  if (format === "csv")
    return rows
      .map((row) =>
        row
          .map(
            (x) =>
              '"' +
              (/^[=+@\-\t\r]/.test(x) ? "'" : "") +
              x.replaceAll('"', '""') +
              '"',
          )
          .join(","),
      )
      .join("\r\n");
  const lines = rows.map(
    (row) =>
      "| " +
      row
        .map((x) => x.replaceAll("|", "\\|").replace(/\r?\n/g, " "))
        .join(" | ") +
      " |",
  );
  lines.splice(1, 0, "| " + "--- | ".repeat(rows[0].length));
  return lines.join("\n");
}
