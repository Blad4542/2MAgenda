import { describe, it, expect } from "vitest";

describe("test setup", () => {
  it("passes a sample test", () => {
    expect(1 + 1).toBe(2);
  });

  it("resolves @/ path alias", async () => {
    const { createSupabaseMock } = await import("@/tests/__mocks__/supabase");
    const client = createSupabaseMock();
    expect(client.from).toBeDefined();
  });
});
