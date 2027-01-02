import { z } from "zod";
import { evidenceSchema } from "./comparison";

const line = z
  .string()
  .trim()
  .min(1)
  .max(500)
  .regex(/^[^\r\n{}]+$/);
export const paperSchema = z
  .object({
    evidence: evidenceSchema.optional(),
    brief: z.tuple([line, line, line]).optional(),
    title: line,
    short: line.max(90),
    year: z.number().int().min(1800).max(2100),
    authors: z.array(line).min(1).max(200),
    venue: line,
    partialAuthors: z.boolean().optional(),
    groupAuthor: z.boolean().optional(),
    arxiv: z
      .string()
      .regex(/^\d{4}\.\d{4,5}(v\d+)?$/)
      .optional(),
    doi: z
      .string()
      .regex(/^10\.\d{4,9}\/[-._;()/:a-zA-Z0-9]+$/)
      .optional(),
    code: z.url().startsWith("https://").optional(),
    dataset: z.url().startsWith("https://").optional(),
  })
  .refine((p) => !!(p.arxiv || p.doi), "请提供 arXiv 编号或 DOI");
export type Paper = z.infer<typeof paperSchema>;
export const source = (p: Paper) =>
  p.arxiv ? "https://arxiv.org/abs/" + p.arxiv : "https://doi.org/" + p.doi;
const tex = (s: string) =>
  s
    .replace(/\\/g, "\\textbackslash{}")
    .replace(/[&#%_$]/g, "\\$&")
    .replace(/\^/g, "\\textasciicircum{}")
    .replace(/~/g, "\\textasciitilde{}");
function risAuthor(name: string) {
  if (name.includes(",") || !name.includes(" ")) return name;
  const i = name.lastIndexOf(" ");
  return name.slice(i + 1) + ", " + name.slice(0, i);
}
export function citation(p: Paper, format: "bib" | "ris") {
  if (p.partialAuthors) throw new Error("作者名单尚未核全");
  const link = source(p);
  const key = (p.arxiv ?? p.doi!).replace(/[^a-z0-9]/gi, "");
  if (format === "ris")
    return [
      p.arxiv ? "TY  - UNPB" : "TY  - GEN",
      "TI  - " + p.title,
      ...p.authors.map(
        (n) => "AU  - " + (p.groupAuthor ? n + "," : risAuthor(n)),
      ),
      "PY  - " + p.year,
      "PB  - " + p.venue,
      "UR  - " + link,
      p.arxiv ? "AN  - arXiv:" + p.arxiv : "DO  - " + p.doi,
      "ER  - ",
      "",
    ].join("\r\n");
  return [
    "@misc{ref" + key + ",",
    "  title = {{" + tex(p.title) + "}},",
    "  author = {" +
      p.authors
        .map((n) => (p.groupAuthor ? "{" + tex(n) + "}" : tex(n)))
        .join(" and ") +
      "},",
    "  year = {" + p.year + "},",
    p.arxiv
      ? "  archivePrefix = {arXiv},\n  eprint = {" + p.arxiv + "},"
      : "  doi = {" + tex(p.doi!) + "},",
    "  url = {" + tex(link) + "}",
    "}",
  ].join("\n");
}
