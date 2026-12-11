import { useEffect, useState } from "react";
import { useDebouncedValue } from "@mantine/hooks";
import { searchProjects } from "../../store/platform_store";
import type { Project } from "../../lib/projectContracts";

export function useProjectSearch(version: number) {
  const [input, setInput] = useState("");
  const [debounced] = useDebouncedValue(input.trim(), 250);
  const query = input.trim() ? debounced : "";
  const [page, setPage] = useState(1);
  const [retry, setRetry] = useState(0);
  const [seenVersion, setSeenVersion] = useState(version);
  if (seenVersion !== version) {
    setSeenVersion(version);
    setPage(1);
  }
  const [result, setResult] = useState<{
    key: string;
    rows: Project[];
    total: number;
    error: string | null;
  }>({ key: "", rows: [], total: 0, error: null });
  const key = JSON.stringify([query, page, version, retry]);
  const active = Boolean(input.trim());
  const loading = active && (input.trim() !== query || result.key !== key);
  useEffect(() => {
    if (!query) return;
    let canceled = false;
    void searchProjects(query, page)
      .then(({ rows, total }) => {
        if (canceled) return;
        const lastPage = Math.max(1, Math.ceil(total / 25));
        if (page > lastPage) {
          setPage(lastPage);
          return;
        }
        setResult({ key, rows, total, error: null });
      })
      .catch((error) => {
        if (!canceled)
          setResult({
            key,
            rows: [],
            total: 0,
            error:
              error instanceof Error
                ? error.message
                : "Could not search projects.",
          });
      });
    return () => {
      canceled = true;
    };
  }, [query, page, key]);
  useEffect(() => {
    const refresh = () => setRetry((value) => value + 1);
    window.addEventListener("focus", refresh);
    return () => window.removeEventListener("focus", refresh);
  }, []);
  return {
    input,
    active,
    loading,
    rows: result.rows,
    total: result.total,
    error: result.error,
    page,
    setPage,
    retry: () => setRetry((value) => value + 1),
    setInput: (value: string) => {
      setInput(value);
      setPage(1);
    },
  };
}
