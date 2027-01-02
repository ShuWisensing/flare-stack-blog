import { queryOptions } from "@tanstack/react-query";
import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { hubFetch } from "@/features/personal-ai-hub/service/personal-ai-hub.service";
import { adminMiddleware, dbMiddleware } from "@/lib/middlewares";
import { publishedPapers, publishedTimeline, savePaper } from "./catalog";
import { paperSchema } from "./papers";

// 研究页只读取所选项目的注入开关，不暴露记忆写入与配置接口。
export const researchMemorySettingsFn = createServerFn({ method: "GET" })
  .middleware([adminMiddleware])
  .inputValidator(z.object({ workspace_id: z.string().min(1).max(200) }))
  .handler(({ context, data }) =>
    hubFetch(
      context,
      "/hub/memory/injection-settings?" + new URLSearchParams(data),
      z.object({
        enabled: z.boolean(),
        scope: z.object({
          kind: z.literal("project"),
          workspace_id: z.literal(data.workspace_id),
        }),
      }),
      { method: "GET" },
    ),
  );

export const getPapersFn = createServerFn()
  .middleware([dbMiddleware])
  .handler(({ context }) => publishedPapers(context.db));
export const getTimelineFn = createServerFn()
  .middleware([dbMiddleware])
  .inputValidator(
    z.object({
      slug: z.string().min(1).max(128),
      entry: z.string().optional(),
    }),
  )
  .handler(({ context, data }) =>
    publishedTimeline(context.db, data.slug, data.entry, context.edition),
  );
export const paperQuery = queryOptions({
  queryKey: ["research", "papers"],
  queryFn: () => getPapersFn(),
});
export const editPaperFn = createServerFn({ method: "POST" })
  .middleware([adminMiddleware])
  .inputValidator(
    z.object({ postId: z.number().int().positive(), record: paperSchema }),
  )
  .handler(({ context, data }) =>
    savePaper(context.db, data.postId, data.record),
  );
