import { z } from "zod";
import { err, ok, type Result } from "@/lib/errors/error";
import * as S from "../schema/codex-window.schema";
import {
  getHubApiConfig,
  type HubRequestContext,
} from "./personal-ai-hub.service";

const WindowError = z.object({
  error: z.object({
    reason: z.enum([
      "CODEX_WINDOW_OFFLINE",
      "CODEX_WINDOW_UNPAIRED",
      "CODEX_WINDOW_INACTIVE",
      "CODEX_WINDOW_STALE",
      "CODEX_WINDOW_FAILED",
      "HUB_UNAUTHORIZED",
      "HUB_INVALID_REQUEST",
    ]),
  }),
});

// 窗口配对、画面和输入不进入 Hub 日志，仅返回已知错误码。
function endpoint<T>(
  path: "pair" | "frame" | "input" | "close",
  request: z.ZodType,
  response: z.ZodType<T>,
) {
  return async (
    context: HubRequestContext,
    input: unknown,
  ): Promise<Result<T, { reason: string }>> => {
    const parsed = request.safeParse(input);
    if (!parsed.success) return err({ reason: "HUB_INVALID_REQUEST" });
    let config: ReturnType<typeof getHubApiConfig>;
    try {
      config = getHubApiConfig(context.env);
    } catch {
      return err({ reason: "HUB_CONFIG_INVALID" });
    }
    try {
      const reply = await (context.fetch ?? fetch)(
        config.apiUrl + "/hub/codex-window/" + path,
        {
          method: "POST",
          cache: "no-store",
          redirect: "error",
          signal: AbortSignal.timeout(10000),
          headers: {
            "Content-Type": "application/json",
            "X-Hub-Token": config.token,
          },
          body: JSON.stringify(parsed.data),
        },
      );
      const body: unknown = await reply.json();
      if (!reply.ok) {
        const error = WindowError.safeParse(body);
        if (error.success) return err(error.data.error);
        return err({ reason: "HUB_UPSTREAM_ERROR" });
      }
      const result = response.safeParse(body);
      if (!result.success) return err({ reason: "HUB_RESPONSE_INVALID" });
      return ok(result.data);
    } catch {
      return err({ reason: "HUB_NETWORK_ERROR" });
    }
  };
}

export const pairCodexWindow = endpoint("pair", S.WindowPair, S.WindowPaired);
export const getCodexFrame = endpoint("frame", S.WindowSession, S.WindowFrame);
export const sendCodexInput = endpoint("input", S.WindowInput, S.WindowAck);
export const closeCodexWindow = endpoint("close", S.WindowSession, S.WindowAck);
