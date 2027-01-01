import { useCallback, useEffect, useRef, useState } from "react";
import type { Result } from "@/lib/errors/error";
import * as Api from "../api/codex-window.admin.api";
import {
  type WindowEvent,
  WindowPair,
  WindowText,
  windowKeys,
} from "../schema/codex-window.schema";

const errors = new Map([
  ["CODEX_WINDOW_OFFLINE", "请先在本机授权 Codex 窗口。"],
  ["CODEX_WINDOW_UNPAIRED", "配对无效或已结束，请重新配对。"],
  [
    "CODEX_WINDOW_INACTIVE",
    "请保持所选 Codex 窗口在前台且未最小化，再刷新画面。",
  ],
  ["CODEX_WINDOW_STALE", "画面已失效，请刷新后再操作。"],
  ["CODEX_WINDOW_FAILED", "所选 Codex 窗口无法响应。"],
  ["HUB_CONFIG_INVALID", "博客的 Hub 连接配置无效。"],
  ["HUB_UNAUTHORIZED", "Hub 认证失败，请检查连接配置。"],
  ["HUB_INVALID_REQUEST", "窗口操作参数不合法。"],
  ["HUB_RESPONSE_INVALID", "窗口服务返回的数据不符合约定。"],
]);

async function request<T>(task: Promise<Result<T, { reason: string }>>) {
  try {
    return await task;
  } catch {
    return { data: null, error: { reason: "HUB_NETWORK_ERROR" } } as const;
  }
}

function revoke(session: string) {
  return request(Api.closeCodexWindowFn({ data: { session } }));
}

export default function CodexWindow({ onClose }: { onClose: () => void }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const mounted = useRef(false);
  const session = useRef<string | null>(null);
  const frame = useRef<string | null>(null);
  const reading = useRef<AbortController | null>(null);
  const revision = useRef(0);
  const locked = useRef(false);
  const [code, setCode] = useState("");
  const [text, setText] = useState("");
  const [message, setMessage] = useState("");
  const [connected, setConnected] = useState(false);
  const [ready, setReady] = useState(false);
  const [busy, setBusy] = useState(false);
  const [auto, setAuto] = useState(false);
  const expiry = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);

  const pause = useCallback(() => {
    // 隐藏发生时，尚在配对或发送中的旧请求也不能触发下一张画面。
    revision.current++;
    reading.current?.abort();
    frame.current = null;
    if (canvas.current) canvas.current.width = 0;
    setAuto(false);
    setReady(false);
  }, []);

  const detach = useCallback(() => {
    const id = session.current;
    session.current = null;
    clearTimeout(expiry.current);
    pause();
    setText("");
    setCode("");
    setConnected(false);
    return id;
  }, [pause]);

  useEffect(() => {
    const modal = dialog.current;
    if (!modal) return;
    mounted.current = true;
    if (!modal.open) modal.showModal();
    const hide = () => {
      if (document.visibilityState !== "visible") pause();
    };
    const exit = () => {
      const id = detach();
      if (id) void revoke(id);
    };
    const observer = new IntersectionObserver(([entry]) => {
      if (!entry.isIntersecting) pause();
    });
    observer.observe(modal);
    document.addEventListener("visibilitychange", hide);
    window.addEventListener("blur", pause);
    window.addEventListener("pagehide", exit);
    return () => {
      mounted.current = false;
      observer.disconnect();
      document.removeEventListener("visibilitychange", hide);
      window.removeEventListener("blur", pause);
      window.removeEventListener("pagehide", exit);
      exit();
    };
  }, [detach, pause]);

  const fail = useCallback(
    (reason: string) => {
      if (
        reason === "CODEX_WINDOW_UNPAIRED" ||
        reason === "CODEX_WINDOW_OFFLINE"
      )
        detach();
      else pause();
      const label = errors.get(reason);
      setMessage(
        label === undefined
          ? "未能确认结果，请核对连接和本机窗口。操作不会自动重试。"
          : label,
      );
    },
    [detach, pause],
  );

  const refresh = useCallback(async () => {
    const id = session.current;
    const target = canvas.current;
    if (
      !id ||
      !target ||
      locked.current ||
      document.visibilityState !== "visible"
    )
      return;
    locked.current = true;
    setBusy(true);
    frame.current = null;
    const controller = new AbortController();
    reading.current = controller;
    try {
      const response = await request(
        Api.getCodexFrameFn({
          data: { session: id },
          signal: controller.signal,
        }),
      );
      if (controller.signal.aborted) return;
      if (response.error) return fail(response.error.reason);
      const { jpeg, width, height, frame: token } = response.data;
      const bytes = Uint8Array.from(atob(jpeg), (value) => value.charCodeAt(0));
      const bitmap = await createImageBitmap(
        new Blob([bytes], { type: "image/jpeg" }),
      );
      try {
        if (controller.signal.aborted) return;
        const painter = target.getContext("2d");
        if (!painter || bitmap.width !== width || bitmap.height !== height)
          return fail("HUB_RESPONSE_INVALID");
        target.width = width;
        target.height = height;
        painter.drawImage(bitmap, 0, 0);
        frame.current = token;
        setMessage("");
        setReady(true);
      } finally {
        bitmap.close();
      }
    } catch {
      if (!controller.signal.aborted) fail("HUB_RESPONSE_INVALID");
    } finally {
      reading.current = null;
      locked.current = false;
      setBusy(false);
    }
  }, [fail]);

  useEffect(() => {
    if (!auto || !connected || busy) return;
    const timer = setTimeout(refresh, 5000);
    return () => clearTimeout(timer);
  }, [auto, connected, busy, refresh]);

  async function pair() {
    if (locked.current || !WindowPair.safeParse({ code }).success) return;
    locked.current = true;
    setBusy(true);
    setMessage("");
    setCode("");
    const started = revision.current;
    const result = await request(Api.pairCodexWindowFn({ data: { code } }));
    locked.current = false;
    setBusy(false);
    if (!mounted.current || started !== revision.current) {
      if (result.data) void revoke(result.data.session);
      if (mounted.current) setMessage("配对已中断，请重新授权。");
      return;
    }
    if (result.error) return fail(result.error.reason);
    session.current = result.data.session;
    expiry.current = setTimeout(
      () => fail("CODEX_WINDOW_UNPAIRED"),
      result.data.expires_in * 1000,
    );
    setConnected(true);
    void refresh();
  }

  async function send(event: WindowEvent) {
    const id = session.current;
    const token = frame.current;
    if (
      !id ||
      !token ||
      locked.current ||
      document.visibilityState !== "visible"
    )
      return;
    frame.current = null;
    locked.current = true;
    setBusy(true);
    if (event.kind === "text") setText("");
    const started = revision.current;
    const response = await request(
      Api.sendCodexInputFn({ data: { session: id, frame: token, event } }),
    );
    locked.current = false;
    setBusy(false);
    if (session.current !== id) return;
    if (response.error) return fail(response.error.reason);
    if (started === revision.current) void refresh();
  }

  async function disconnect(close: boolean) {
    const id = detach();
    if (id) {
      setBusy(true);
      const result = await revoke(id);
      setBusy(false);
      if (result.error) {
        setMessage("未确认远端已断开，请在本机关闭授权窗口。");
        return;
      }
    }
    setMessage("");
    if (close) onClose();
  }

  function scroll(direction: "up" | "down") {
    const target = canvas.current;
    if (!target) return;
    void send({
      kind: "scroll",
      direction,
      x: Math.floor(target.width / 2),
      y: Math.floor(target.height / 2),
    });
  }

  return (
    <dialog
      ref={dialog}
      className="hub-modal hub-material-modal"
      aria-label="Codex 窗口"
      style={{
        margin: "auto",
        width: connected ? "min(1080px, 94vw)" : "min(480px, 94vw)",
      }}
      onCancel={(e) => {
        e.preventDefault();
        void disconnect(true);
      }}
    >
      <div className="hub-row">
        <h2>Codex 窗口</h2>
        <button
          type="button"
          aria-label="关闭窗口连接"
          onClick={() => void disconnect(true)}
        >
          关闭
        </button>
      </div>
      {!connected && (
        <form
          onSubmit={(e) => {
            e.preventDefault();
            void pair();
          }}
        >
          <p className="hub-muted">
            在本机双击“授权 Codex 窗口.cmd”，选择一个窗口并让 Codex
            保持在前台。配对码 2 分钟内有效，连接最长 10
            分钟；关闭本机授权窗口即可撤销。
          </p>
          <label>
            一次性配对码
            <input
              type="password"
              autoComplete="one-time-code"
              maxLength={12}
              value={code}
              onChange={(e) => setCode(e.target.value.toUpperCase())}
              disabled={busy}
            />
          </label>
          <button
            className="hub-primary"
            type="submit"
            disabled={busy || !WindowPair.safeParse({ code }).success}
          >
            配对
          </button>
        </form>
      )}
      {message && (
        <p role="alert" className="hub-error">
          {message}
        </p>
      )}
      <div hidden={!connected}>
        <div className="hub-knowledge-actions">
          <button type="button" disabled={busy} onClick={() => void refresh()}>
            刷新画面
          </button>
          <label style={{ flexDirection: "row" }}>
            <input
              type="checkbox"
              checked={auto}
              onChange={(e) => setAuto(e.target.checked)}
            />
            自动刷新（每 5 秒）
          </label>
          <button
            type="button"
            disabled={busy}
            onClick={() => void disconnect(false)}
          >
            重新配对
          </button>
        </div>
        <p className="hub-muted">
          点击画面会操作本机窗口。每帧有效 30 秒，仅可操作一次。
        </p>
        <button
          type="button"
          style={{ width: "100%" }}
          disabled={!ready || busy}
          hidden={!ready}
          aria-label="点击 Codex 画面"
          onClick={(e) => {
            const target = canvas.current;
            if (!target) return;
            const box = target.getBoundingClientRect();
            if (box.width <= 0 || box.height <= 0) return;
            const x = Math.floor(
              ((e.clientX - box.left) * target.width) / box.width,
            );
            const y = Math.floor(
              ((e.clientY - box.top) * target.height) / box.height,
            );
            if (x >= 0 && y >= 0 && x < target.width && y < target.height)
              void send({ kind: "click", x, y });
          }}
        >
          <canvas
            ref={canvas}
            aria-label="Codex 窗口画面"
            style={{ width: "100%", height: "auto" }}
          />
        </button>
        <fieldset disabled={!ready || busy}>
          <div className="hub-knowledge-actions">
            <button type="button" onClick={() => scroll("up")}>
              上滚
            </button>
            <button type="button" onClick={() => scroll("down")}>
              下滚
            </button>
            {windowKeys.map((key) => (
              <button
                type="button"
                key={key}
                onClick={() => void send({ kind: "key", key })}
              >
                {key}
              </button>
            ))}
          </div>
          <div className="hub-row" style={{ marginTop: 12 }}>
            <input
              style={{ flex: 1 }}
              aria-label="窗口输入文本"
              autoComplete="off"
              placeholder="输入单行文本，最多 512 个字符"
              value={text}
              onChange={(e) => setText(e.target.value)}
            />
            <button
              type="button"
              className="hub-primary"
              disabled={!WindowText.safeParse(text).success}
              onClick={() => void send({ kind: "text", text })}
            >
              输入文本
            </button>
          </div>
        </fieldset>
      </div>
    </dialog>
  );
}
