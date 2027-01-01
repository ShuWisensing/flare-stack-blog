import { createServerFn } from "@tanstack/react-start";
import { setResponseHeader } from "@tanstack/react-start/server";
import type { z } from "zod";
import { adminMiddleware } from "@/lib/middlewares";
import type * as S from "../schema/codex-window.schema";
import * as WindowService from "../service/codex-window.service";

// 严格解析在服务内执行，避免无效输入被全局异常日志记录。
export const pairCodexWindowFn = createServerFn({ method: "POST" })
  .middleware([adminMiddleware])
  .inputValidator((data: z.infer<typeof S.WindowPair>) => data)
  .handler(({ context, data }) => {
    setResponseHeader("Cache-Control", "private, no-store");
    return WindowService.pairCodexWindow(context, data);
  });
export const getCodexFrameFn = createServerFn({ method: "POST" })
  .middleware([adminMiddleware])
  .inputValidator((data: z.infer<typeof S.WindowSession>) => data)
  .handler(({ context, data }) => {
    setResponseHeader("Cache-Control", "private, no-store");
    return WindowService.getCodexFrame(context, data);
  });
export const sendCodexInputFn = createServerFn({ method: "POST" })
  .middleware([adminMiddleware])
  .inputValidator((data: z.infer<typeof S.WindowInput>) => data)
  .handler(({ context, data }) => {
    setResponseHeader("Cache-Control", "private, no-store");
    return WindowService.sendCodexInput(context, data);
  });
export const closeCodexWindowFn = createServerFn({ method: "POST" })
  .middleware([adminMiddleware])
  .inputValidator((data: z.infer<typeof S.WindowSession>) => data)
  .handler(({ context, data }) => {
    setResponseHeader("Cache-Control", "private, no-store");
    return WindowService.closeCodexWindow(context, data);
  });
