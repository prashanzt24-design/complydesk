/** Client-side table with search, sort and pagination over already-loaded rows. */
import { ReactNode, useMemo, useState } from "react";
import { Empty } from "./ui";

export interface Column<T> {
  key: string;
  label: string;
  /** Value used for sorting and searching. */
  value: (row: T) => string | number | null | undefined;
  render?: (row: T) => ReactNode;
  sortable?: boolean;
}

export function DataTable<T extends { id: string }>({
  rows,
  columns,
  onRowClick,
  emptyTitle = "Nothing to show",
  pageSize = 25,
  searchPlaceholder = "Search",
  toolbar,
  initialSort,
}: {
  rows: T[];
  columns: Column<T>[];
  onRowClick?: (row: T) => void;
  emptyTitle?: string;
  pageSize?: number;
  searchPlaceholder?: string;
  toolbar?: ReactNode;
  initialSort?: { key: string; dir: "asc" | "desc" };
}) {
  const [search, setSearch] = useState("");
  const [sort, setSort] = useState(initialSort ?? { key: columns[0]?.key ?? "", dir: "asc" as "asc" | "desc" });
  const [page, setPage] = useState(0);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    const list = q ? rows.filter((r) => columns.some((c) => String(c.value(r) ?? "").toLowerCase().includes(q))) : rows;
    const col = columns.find((c) => c.key === sort.key);
    if (!col) return list;
    return [...list].sort((a, b) => {
      const av = col.value(a) ?? "";
      const bv = col.value(b) ?? "";
      const cmp = typeof av === "number" && typeof bv === "number" ? av - bv : String(av).localeCompare(String(bv), "en", { numeric: true });
      return sort.dir === "asc" ? cmp : -cmp;
    });
  }, [rows, columns, search, sort]);

  const pages = Math.max(1, Math.ceil(filtered.length / pageSize));
  const current = Math.min(page, pages - 1);
  const visible = filtered.slice(current * pageSize, current * pageSize + pageSize);

  return (
    <div className="table-wrap">
      <div className="table-toolbar">
        <input
          type="search"
          aria-label={searchPlaceholder}
          placeholder={searchPlaceholder}
          value={search}
          onChange={(e) => {
            setSearch(e.target.value);
            setPage(0);
          }}
        />
        <span className="muted">{filtered.length} {filtered.length === 1 ? "record" : "records"}</span>
        <div className="spacer" />
        {toolbar}
      </div>
      {filtered.length === 0 ? (
        <Empty title={search ? "No records match your search" : emptyTitle} />
      ) : (
        <table>
          <thead>
            <tr>
              {columns.map((c) => (
                <th key={c.key} aria-sort={sort.key === c.key ? (sort.dir === "asc" ? "ascending" : "descending") : undefined}>
                  {c.sortable === false ? (
                    c.label
                  ) : (
                    <button className="th-btn" onClick={() => setSort((s) => ({ key: c.key, dir: s.key === c.key && s.dir === "asc" ? "desc" : "asc" }))}>
                      {c.label} {sort.key === c.key ? (sort.dir === "asc" ? "▲" : "▼") : ""}
                    </button>
                  )}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {visible.map((r) => (
              <tr key={r.id} className={onRowClick ? "clickable" : undefined} onClick={onRowClick ? () => onRowClick(r) : undefined} tabIndex={onRowClick ? 0 : undefined} onKeyDown={onRowClick ? (e) => e.key === "Enter" && onRowClick(r) : undefined}>
                {columns.map((c) => (
                  <td key={c.key}>{c.render ? c.render(r) : String(c.value(r) ?? "—")}</td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      )}
      {pages > 1 && (
        <div className="pager">
          <button className="btn text" disabled={current === 0} onClick={() => setPage(current - 1)}>
            Previous
          </button>
          <span>
            Page {current + 1} of {pages}
          </span>
          <button className="btn text" disabled={current >= pages - 1} onClick={() => setPage(current + 1)}>
            Next
          </button>
        </div>
      )}
    </div>
  );
}
