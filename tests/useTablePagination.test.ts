import { describe, it, expect } from "vitest";
import { renderHook, act } from "@testing-library/react";
import { useTablePagination } from "@/hooks/useTablePagination";

const range = (n: number) => Array.from({ length: n }, (_, i) => i);

describe("useTablePagination", () => {
  it("25-item list, default pageSize 10 → totalPages 3, first paginated has 10 items", () => {
    const { result } = renderHook(() => useTablePagination(range(25)));
    expect(result.current.totalPages).toBe(3);
    expect(result.current.paginated).toHaveLength(10);
    expect(result.current.page).toBe(0);
  });

  it("setPage(2) → paginated returns items 20-24", () => {
    const { result } = renderHook(() => useTablePagination(range(25)));
    act(() => result.current.setPage(2));
    expect(result.current.paginated).toEqual([20, 21, 22, 23, 24]);
  });

  it("list shrinks so current page no longer exists → resets to page 0", () => {
    let list = range(25);
    const { result, rerender } = renderHook(({ l }) => useTablePagination(l), { initialProps: { l: list } });
    act(() => result.current.setPage(2));
    expect(result.current.page).toBe(2);

    list = range(5);
    rerender({ l: list });
    expect(result.current.page).toBe(0);
  });

  it("list grows → current page preserved if still valid", () => {
    let list = range(25);
    const { result, rerender } = renderHook(({ l }) => useTablePagination(l), { initialProps: { l: list } });
    act(() => result.current.setPage(1));
    expect(result.current.page).toBe(1);

    list = range(50);
    rerender({ l: list });
    expect(result.current.page).toBe(1);
  });

  it("empty list → totalPages 0, paginated [], page 0", () => {
    const { result } = renderHook(() => useTablePagination([]));
    expect(result.current.totalPages).toBe(0);
    expect(result.current.paginated).toEqual([]);
    expect(result.current.page).toBe(0);
  });

  it("custom pageSize 5 on 12-item list → totalPages 3", () => {
    const { result } = renderHook(() => useTablePagination(range(12), 5));
    expect(result.current.totalPages).toBe(3);
    expect(result.current.paginated).toHaveLength(5);
  });
});
