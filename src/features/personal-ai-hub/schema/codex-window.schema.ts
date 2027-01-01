import { z } from "zod";

const session = z.string().regex(/^[a-f0-9]{64}$/);
const frame = z.string().regex(/^[a-f0-9]{32}$/);
const point = {
  x: z.int().min(0).lt(1920),
  y: z.int().min(0).lt(1200),
};
export const windowKeys = ["Enter", "Backspace", "Escape", "Tab"] as const;
export const WindowText = z
  .string()
  .min(1)
  .max(1024)
  .refine(
    (text) => [...text].length <= 512 && !/[\p{C}\p{Zl}\p{Zp}]/u.test(text),
  );
const WindowEventSchema = z.discriminatedUnion("kind", [
  z.strictObject({ kind: z.literal("click"), ...point }),
  z.strictObject({
    kind: z.literal("scroll"),
    ...point,
    direction: z.enum(["up", "down"]),
  }),
  z.strictObject({ kind: z.literal("text"), text: WindowText }),
  z.strictObject({ kind: z.literal("key"), key: z.enum(windowKeys) }),
]);
export type WindowEvent = z.infer<typeof WindowEventSchema>;

export const WindowPair = z.strictObject({
  code: z.string().regex(/^[A-F0-9]{12}$/),
});
export const WindowSession = z.strictObject({ session });
export const WindowInput = z.strictObject({
  session,
  frame,
  event: WindowEventSchema,
});
export const WindowPaired = z.strictObject({
  session,
  expires_in: z.int().positive().max(600),
});
export const WindowFrame = z.strictObject({
  frame,
  jpeg: z.base64().min(4).max(3_000_000),
  width: z.int().positive().max(1920),
  height: z.int().positive().max(1200),
});
export const WindowAck = z.strictObject({ ok: z.literal(true) });
