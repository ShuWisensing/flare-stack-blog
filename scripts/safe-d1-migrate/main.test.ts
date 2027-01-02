import { describe, expect, it } from "vitest";
import { normalizeCommandOutput, verificationRow } from "./main";

describe("safe d1 migrate command output", () => {
  it("接受查询结果，禁止将导入统计误当成新数据库", () => {
    const row = { hasPosts: 1, hasComments: 1, hasD1Migrations: 1 };
    expect(
      verificationRow([{ success: true, results: [row] }], Object.keys(row)),
    ).toEqual(row);
    expect(() =>
      verificationRow(
        [{ success: true, results: [{ num_queries: 1 }] }],
        Object.keys(row),
      ),
    ).toThrow("D1");
    expect(() =>
      verificationRow(
        [{ success: true, results: [{ totalPosts: null }] }],
        ["totalPosts"],
      ),
    ).toThrow("D1");
  });
  it("normalizes empty spawn output without throwing", () => {
    expect(normalizeCommandOutput(null)).toBe("");
    expect(normalizeCommandOutput(undefined)).toBe("");
    expect(normalizeCommandOutput("  ok\n")).toBe("ok");
  });
});
