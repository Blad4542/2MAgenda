import { useState, useEffect, useMemo } from "react";

const DEFAULT_PAGE_SIZE = 10;

export function useTablePagination<T>(list: T[], pageSize: number = DEFAULT_PAGE_SIZE) {
  const [page, setPage] = useState(0);
  const totalPages = Math.ceil(list.length / pageSize);

  useEffect(() => {
    setPage((current) => (current >= totalPages ? 0 : current));
  }, [totalPages]);

  const paginated = useMemo(
    () => list.slice(page * pageSize, (page + 1) * pageSize),
    [list, page, pageSize],
  );

  return { page, paginated, totalPages, setPage, pageSize };
}
