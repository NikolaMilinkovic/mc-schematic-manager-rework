import { useEffect, useState, type ReactNode } from "react";
import { ActionIcon, Button, Group, Text, TextInput } from "@mantine/core";
import {
  IconChevronLeft,
  IconChevronRight,
  IconFolder,
  IconSearch,
  IconX,
} from "@tabler/icons-react";
import SchematicCollectionLink from "./SchematicCollectionLink";
import customFetch from "../../lib/custom_fetch";
import {
  collectionAncestors,
  collectionPath,
  type LibraryNode,
} from "./libraryTree";

type SearchItem = { _id: string; name: string };
type SearchResult = {
  key: string;
  items: SearchItem[];
  total: number;
  error: string | null;
};
const PAGE_SIZE = 100;

export default function LibraryFolderSearch({
  id,
  expanded,
  nodes,
  onNavigate,
  children,
  systemViews,
  renderFolder,
  onSearchChange,
  clearVersion = 0,
}: {
  id: string;
  expanded: boolean;
  nodes: LibraryNode[];
  onNavigate: () => void;
  children: ReactNode;
  systemViews?: ReactNode;
  renderFolder?: (id: string, label: string) => ReactNode;
  onSearchChange?: (searching: boolean) => void;
  clearVersion?: number;
}) {
  const [input, setInput] = useState("");
  const [query, setQuery] = useState("");
  const [page, setPage] = useState(1);
  const [retry, setRetry] = useState(0);
  const [lastClear, setLastClear] = useState(clearVersion);
  if (lastClear !== clearVersion) {
    setLastClear(clearVersion); setInput(""); setQuery(""); setPage(1);
  }
  const [result, setResult] = useState<SearchResult>({
    key: "",
    items: [],
    total: 0,
    error: null,
  });
  const requestKey = JSON.stringify([query, page, retry]);
  const loading = result.key !== requestKey;
  const totalPages = Math.max(1, Math.ceil(result.total / PAGE_SIZE));

  useEffect(() => {
    if (input.trim() === query) return;
    const timer = window.setTimeout(() => {
      setQuery(input.trim());
      setPage(1);
    }, 350);
    return () => window.clearTimeout(timer);
  }, [input, query]);

  useEffect(() => {
    if (!query) return;
    const controller = new AbortController();
    const params = new URLSearchParams({
      search: query,
      page: String(page),
      pageSize: String(PAGE_SIZE),
    });
    void customFetch<{
      collections?: SearchItem[];
      totalCount?: number;
      message?: string;
    }>(`/get-collections?${params}`, "GET", undefined, {}, controller.signal)
      .then((response) => {
        if (controller.signal.aborted) return;
        if (
          response.status >= 400 ||
          !Array.isArray(response.data?.collections)
        )
          throw new Error(
            response.data?.message || "Could not search collections.",
          );
        const items = response.data.collections.filter(
          (item) =>
            typeof item._id === "string" && typeof item.name === "string",
        );
        const total = response.data.totalCount ?? items.length;
        const lastPage = Math.max(1, Math.ceil(total / PAGE_SIZE));
        if (page > lastPage) setPage(lastPage);
        setResult({ key: requestKey, items, total, error: null });
      })
      .catch((error) => {
        if (!controller.signal.aborted)
          setResult({
            key: requestKey,
            items: [],
            total: 0,
            error:
              error instanceof Error
                ? error.message
                : "Could not search collections.",
          });
      });
    return () => controller.abort();
  }, [query, page, requestKey, nodes]);

  return (
    <div
      id={id}
      className="library__folder-browser"
      inert={!expanded}
      aria-hidden={!expanded}
    >
      <TextInput
        aria-label="Search collections"
        placeholder="Search collections"
        value={input}
        onChange={(event) => { setInput(event.currentTarget.value); onSearchChange?.(Boolean(event.currentTarget.value.trim())); }}
        leftSection={<IconSearch size={16} />}
        rightSection={
          input ? (
            <ActionIcon
              variant="subtle"
              aria-label="Clear collection search"
              onClick={() => { setInput(""); setQuery(""); onSearchChange?.(false); }}
            >
              <IconX size={14} />
            </ActionIcon>
          ) : undefined
        }
        classNames={{ input: "ui-input-template library__input" }}
      />
      {systemViews}
      {!query ? (
        children
      ) : (
        <nav
          aria-label="Collection search results"
          className="library__rail-content"
        >
          {loading ? (
            <Text className="library__hint" role="status">
              Searching collections…
            </Text>
          ) : result.error ? (
            <div role="alert">
              <Text className="library__search-error">{result.error}</Text>
              <Button
                variant="subtle"
                size="xs"
                className="library__button"
                onClick={() => setRetry((value) => value + 1)}
              >
                Retry search
              </Button>
            </div>
          ) : result.items.length ? (
            <ul className="library__tree">
              {result.items.map((item) => {
                const path =
                  collectionAncestors(nodes, item._id)
                    .map((node) => node.name)
                    .join(" / ") || item.name;
                return (
                  <li key={item._id}>
                    {renderFolder ? renderFolder(item._id, path) : <SchematicCollectionLink
                      collectionId={item._id}
                      to={collectionPath(item._id)}
                      title={path}
                      className="library__folder-link"
                      onClick={onNavigate}
                    >
                      <IconFolder size={16} />
                      <span>{path}</span>
                    </SchematicCollectionLink>}
                  </li>
                );
              })}
            </ul>
          ) : (
            <Text className="library__hint">No matching collections.</Text>
          )}
          {!loading && !result.error && totalPages > 1 && (
            <Group gap="xs" justify="space-between" mt="sm">
              <ActionIcon
                variant="subtle"
                className="library__icon-button"
                aria-label="Previous collection search page"
                disabled={page <= 1}
                onClick={() => setPage((value) => value - 1)}
              >
                <IconChevronLeft size={16} />
              </ActionIcon>
              <Text className="library__hint">
                {page} / {totalPages}
              </Text>
              <ActionIcon
                variant="subtle"
                className="library__icon-button"
                aria-label="Next collection search page"
                disabled={page >= totalPages}
                onClick={() => setPage((value) => value + 1)}
              >
                <IconChevronRight size={16} />
              </ActionIcon>
            </Group>
          )}
        </nav>
      )}
    </div>
  );
}
