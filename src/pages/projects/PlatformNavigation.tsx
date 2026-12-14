import {
  useState,
  useId,
  type KeyboardEvent,
  type MouseEvent,
  type ReactNode,
} from "react";
import {
  ActionIcon,
  Button,
  Collapse,
  Menu,
  Portal,
  Text,
  TextInput,
  Group,
} from "@mantine/core";
import { useLocalStorage, useReducedMotion } from "@mantine/hooks";
import {
  IconChartBar,
  IconChevronLeft,
  IconChevronRight,
  IconCube,
  IconEdit,
  IconFolder,
  IconFolderPlus,
  IconFold,
  IconPin,
  IconPinnedOff,
  IconSearch,
  IconLibrary,
  IconStar,
  IconTrash,
  IconX,
} from "@tabler/icons-react";
import { Link, useLocation } from "react-router-dom";
import {
  loadProject,
  loadProjects,
  platformIdentity,
  setProjectPinned,
  usePlatformStore,
} from "../../store/platform_store";
import { useUserStore } from "../../store/user_store";
import {
  compareProjects,
  projectPermission,
  type Project,
} from "../../lib/projectContracts";
import { assetTypes } from "../../lib/assetTypes";
import { popupMessage } from "../../lib/popupMessage";
import { useProjectSearch } from "./useProjectSearch";

export type ProjectAction = "create" | "edit" | "delete";
type ContextEvent = MouseEvent<HTMLElement> | KeyboardEvent<HTMLElement>;
const sections = [
  { key: "library", label: "Library", path: "/library", icon: IconLibrary },
  {
    key: "favorites",
    label: "Favorites",
    path: "/library/favorites",
    icon: IconStar,
  },
  {
    key: "frequently-used",
    label: "Frequently Used",
    path: "/library/frequently-used",
    icon: IconChartBar,
  },
];

export default function PlatformNavigation({
  expanded,
  drawer = false,
  preferenceKey,
  onToggle,
  onNavigate,
  onAction,
}: {
  expanded: boolean;
  drawer?: boolean;
  preferenceKey: string;
  onToggle: () => void;
  onNavigate: () => void;
  onAction: (action: ProjectAction, project: Project | null) => void;
}) {
  const user = useUserStore((state) => state.activeUser);
  const {
    projects,
    byId,
    total,
    loading,
    error,
    catalog,
    modelEntitiesEnabled,
    projectVersion,
    pendingPins,
    uncertainPins,
  } = usePlatformStore();
  const search = useProjectSearch(projectVersion);
  const location = useLocation();
  const reduced = useReducedMotion();
  const duration = reduced ? 0 : 220;
  const id = useId();
  const [expansion, setExpansion] = useLocalStorage<Record<string, boolean>>({
    key: `${preferenceKey}:expanded`,
    defaultValue: {},
    getInitialValueInEffect: false,
  });
  const [menu, setMenu] = useState<{
    project: Project | null;
    x: number;
    y: number;
    origin: HTMLElement;
  } | null>(null);
  const currentId = /^\/projects\/([a-f\d]{24})/i.exec(location.pathname)?.[1];
  const current = currentId ? byId[currentId] : undefined;
  const catalogRows =
    current && !projects.some((row) => row._id === current._id)
      ? [...projects, current]
      : projects;
  const rows = (search.active ? search.rows : catalogRows)
    .map((row) => byId[row._id] ?? row)
    .sort(compareProjects);
  const canCreate = projectPermission(user, "create");
  const canEdit = projectPermission(user, "edit");
  const canDelete = projectPermission(user, "delete");
  const open = (key: string) => expansion[key] ?? expansion.__default ?? true;
  const toggle = (key: string) =>
    setExpansion((state) => ({
      ...state,
      [key]: !(state[key] ?? state.__default ?? true),
    }));
  function collapseAll() {
    setMenu(null);
    setExpansion({ __default: false });
  }

  function openMenu(event: ContextEvent, project: Project | null) {
    if ((event.target as HTMLElement).closest("input, textarea")) return;
    event.preventDefault();
    event.stopPropagation();
    const rect = event.currentTarget.getBoundingClientRect();
    const pointer =
      "clientX" in event && Boolean(event.clientX || event.clientY);
    setMenu({
      project,
      x: pointer ? event.clientX : rect.left,
      y: pointer ? event.clientY : rect.bottom,
      origin:
        (event.target as HTMLElement).closest<HTMLElement>("button") ??
        event.currentTarget,
    });
  }
  function context(project: Project | null) {
    return {
      onContextMenu: (event: MouseEvent<HTMLElement>) =>
        openMenu(event, project),
      onKeyDown: (event: KeyboardEvent<HTMLElement>) => {
        if (
          event.key === "ContextMenu" ||
          (event.shiftKey && event.key === "F10")
        )
          openMenu(event, project);
      },
    };
  }
  function action(kind: ProjectAction) {
    const project = menu?.project ?? null;
    setMenu(null);
    onAction(kind, project);
  }
  async function togglePin(row: Project) {
    const account = platformIdentity();
    setMenu(null);
    try {
      await setProjectPinned(row, !row.is_pinned);
    } catch (error) {
      if (account === platformIdentity())
        popupMessage(
          error instanceof Error
            ? error.message
            : "Could not save project pin.",
          "error",
        );
    }
  }
  async function reloadPin(row: Project) {
    const account = platformIdentity();
    setMenu(null);
    try {
      await loadProject(row._id);
      await loadProjects(false, true);
    } catch {
      if (account === platformIdentity())
        popupMessage("Could not reload project.", "error");
    }
  }
  function pinActions(row: Project) {
    return (
      canEdit && (
        <>
          <Menu.Item
            disabled={pendingPins.has(row._id) || uncertainPins.has(row._id)}
            leftSection={
              row.is_pinned ? (
                <IconPinnedOff size={16} />
              ) : (
                <IconPin size={16} />
              )
            }
            onClick={() => void togglePin(row)}
          >
            {row.is_pinned ? "Unpin project" : "Pin to top"}
          </Menu.Item>
          {uncertainPins.has(row._id) && (
            <Menu.Item onClick={() => void reloadPin(row)}>
              Reload project
            </Menu.Item>
          )}
        </>
      )
    );
  }
  function searchInput() {
    return (
      <TextInput
        aria-label="Search projects"
        placeholder="Search projects"
        value={search.input}
        maxLength={120}
        leftSection={<IconSearch size={16} />}
        rightSection={
          search.input ? (
            <ActionIcon
              variant="subtle"
              aria-label="Clear project search"
              onClick={() => search.setInput("")}
            >
              <IconX size={14} />
            </ActionIcon>
          ) : undefined
        }
        onChange={(event) => {
          search.setInput(event.currentTarget.value);
          setExpansion((state) => ({ ...state, projects: true }));
        }}
        classNames={{ input: "ui-input-template library__input" }}
      />
    );
  }
  function leaf(path: string, popup = false, label: string = assetTypes.schematic.label) {
    return popup ? (
      <Menu.Item
        component={Link}
        to={path}
        aria-current={location.pathname === path ? "page" : undefined}
        leftSection={<IconCube size={16} />}
        onClick={onNavigate}
      >
        {label}
      </Menu.Item>
    ) : (
      <Link
        to={path}
        className="platform-nav__leaf"
        aria-current={location.pathname === path ? "page" : undefined}
        onClick={onNavigate}
      >
        <IconCube size={16} />
        <span>{label}</span>
      </Link>
    );
  }
  function modelLeaf(path: string, popup = false) {
    const permissions = user?.permissions as { model_entity?: { read?: boolean } } | undefined;
    return modelEntitiesEnabled && (user?.role === "owner" || permissions?.model_entity?.read === true)
      ? leaf(path, popup, assetTypes.model_entity.label) : null;
  }
  function branch(
    key: string,
    label: string,
    icon: ReactNode,
    children: ReactNode,
    project?: Project | null,
  ) {
    return (
      <div className="platform-nav__section" key={key}>
        <div
          className="platform-nav__row"
          {...(project !== undefined ? context(project) : {})}
        >
          <button
            type="button"
            className="platform-nav__branch"
            aria-label={label}
            data-project-id={project?._id}
            aria-expanded={open(key)}
            aria-controls={`${id}-${key}`}
            onClick={() => toggle(key)}
            onKeyDown={(event) => {
              if (
                (event.key === "ArrowRight" && !open(key)) ||
                (event.key === "ArrowLeft" && open(key))
              ) {
                event.preventDefault();
                toggle(key);
              }
            }}
          >
            {icon}
            <span>{label}</span>
            {project?.is_pinned && (
              <IconPin
                size={14}
                className="library__pin"
                aria-label="Pinned project"
              />
            )}
            <IconChevronRight
              size={14}
              className="platform-nav__chevron"
              data-open={open(key)}
            />
          </button>
        </div>
        <Collapse expanded={open(key)} transitionDuration={duration}>
          <div id={`${id}-${key}`} className="platform-nav__children">
            {children}
          </div>
        </Collapse>
      </div>
    );
  }
  function projectItems(popup: boolean) {
    if (search.active && search.loading)
      return (
        <Text size="sm" c="dimmed" p="xs" role="status">
          Searching projects…
        </Text>
      );
    const listError = search.active ? search.error : error;
    const listLoading = search.active ? search.loading : loading;
    return (
      <>
        {rows.map((row) =>
          popup ? (
            <Menu.Sub
              key={row._id}
              withinPortal
              position="right-start"
              floatingStrategy="fixed"
              offset={12}
              width={240}
              closeDelay={150}
              middlewares={{
                flip: true,
                shift: { crossAxis: false, padding: 8 },
              }}
              transitionProps={{ duration }}
            >
              <Menu.Sub.Target>
                <Menu.Sub.Item
                  data-project-id={row._id}
                  leftSection={<IconFolder size={16} />}
                  rightSection={
                    row.is_pinned ? (
                      <Group gap={6} wrap="nowrap">
                        <IconPin
                          size={14}
                          className="library__pin"
                          aria-label="Pinned project"
                        />
                        <IconChevronRight size={14} />
                      </Group>
                    ) : undefined
                  }
                  {...context(row)}
                >
                  {row.name}
                </Menu.Sub.Item>
              </Menu.Sub.Target>
              <Menu.Sub.Dropdown className="schematic-context-menu platform-nav__project-flyout">
                {canEdit && (
                  <Menu.Item
                    disabled={pendingPins.has(row._id)}
                    leftSection={<IconEdit size={16} />}
                    onClick={() => onAction("edit", row)}
                  >
                    Edit
                  </Menu.Item>
                )}
                {canDelete && (
                  <Menu.Item
                    disabled={pendingPins.has(row._id)}
                    leftSection={<IconTrash size={16} />}
                    color="red"
                    onClick={() => onAction("delete", row)}
                  >
                    Delete
                  </Menu.Item>
                )}
                {pinActions(row)}
                {(canEdit || canDelete) && <Menu.Divider />}
                {leaf(`/projects/${row._id}/schematics`, true)}
                {modelLeaf(`/projects/${row._id}/models-entities`, true)}
              </Menu.Sub.Dropdown>
            </Menu.Sub>
          ) : (
            branch(
              row._id,
              row.name,
              <IconFolder size={17} />,
              <>{leaf(`/projects/${row._id}/schematics`)}{modelLeaf(`/projects/${row._id}/models-entities`)}</>,
              row,
            )
          ),
        )}
        {listError && (
          <Text size="sm" c="red" role="alert">
            {listError}
          </Text>
        )}
        {!listLoading && !listError && !rows.length && (
          <Text size="sm" c="dimmed" p="xs">
            {search.active ? "No matching projects." : "No projects yet."}
          </Text>
        )}
        {search.active && (search.total > 25 || listError) && (
          <Group gap="xs" justify="space-between" mt="xs">
            {listError ? (
              <Button size="xs" variant="subtle" onClick={search.retry}>
                Retry search
              </Button>
            ) : (
              <>
                <ActionIcon
                  variant="subtle"
                  aria-label="Previous project search page"
                  disabled={search.page <= 1}
                  onClick={() => search.setPage(search.page - 1)}
                >
                  <IconChevronLeft size={16} />
                </ActionIcon>
                <Text size="sm" c="dimmed">
                  {search.page} / {Math.max(1, Math.ceil(search.total / 25))}
                </Text>
                <ActionIcon
                  variant="subtle"
                  aria-label="Next project search page"
                  disabled={search.page * 25 >= search.total}
                  onClick={() => search.setPage(search.page + 1)}
                >
                  <IconChevronRight size={16} />
                </ActionIcon>
              </>
            )}
          </Group>
        )}
        {!search.active && (rows.length < total || error) && (
          <Button
            size="xs"
            variant="subtle"
            className="ui-button-template ui-button-template--surface"
            loading={loading}
            onClick={() => void loadProjects(!error)}
          >
            Load more projects
          </Button>
        )}
      </>
    );
  }
  function flyout(
    key: string,
    label: string,
    icon: ReactNode,
    children: ReactNode,
    projects = false,
  ) {
    return (
      <Menu
        key={key}
        trigger="click-hover"
        position="right-start"
        openDelay={100}
        closeDelay={150}
        width={250}
        withinPortal
        transitionProps={{ duration }}
        classNames={{
          dropdown: "schematic-context-menu platform-nav__flyout",
          item: "schematic-context-menu__item",
        }}
      >
        <Menu.Target>
          <button
            type="button"
            className="platform-nav__branch platform-nav__branch--icon"
            aria-label={label}
            {...(projects ? context(null) : {})}
          >
            {icon}
          </button>
        </Menu.Target>
        <Menu.Dropdown>
          <Menu.Label>{label}</Menu.Label>
          {projects && canCreate && (
            <>
              <Menu.Item
                leftSection={<IconFolderPlus size={16} />}
                onClick={() => onAction("create", null)}
              >
                New Project
              </Menu.Item>
              <Menu.Divider />
            </>
          )}
          {projects && (
            <div className="platform-nav__flyout-search">{searchInput()}</div>
          )}
          {children}
        </Menu.Dropdown>
      </Menu>
    );
  }
  return (
    <div
      className="library__rail platform-nav"
      data-collapsed={!expanded}
      tabIndex={-1}
      {...context(null)}
    >
      <div className="library__rail-header">
        <Text className="library__rail-title">Workspace</Text>
        <ActionIcon
          variant="subtle"
          className="library__rail-toggle"
          aria-label={
            drawer
              ? "Close navigation"
              : expanded
                ? "Collapse navigation"
                : "Expand navigation"
          }
          aria-expanded={expanded}
          onClick={onToggle}
        >
          {drawer ? (
            <IconX size={16} />
          ) : expanded ? (
            <IconChevronLeft size={16} />
          ) : (
            <IconChevronRight size={16} />
          )}
        </ActionIcon>
      </div>
      <nav aria-label="Studio assets" className="platform-nav__scroll">
        {sections.map(({ key, label, path, icon: Icon }) =>
          expanded
            ? branch(key, label, <Icon size={18} />, <>{leaf(path)}{key === "library" && modelLeaf("/library/models-entities")}</>)
            : flyout(key, label, <Icon size={18} />, <>{leaf(path, true)}{key === "library" && modelLeaf("/library/models-entities", true)}</>),
        )}
        {catalog &&
          projectPermission(user, "read") &&
          (expanded ? (
            <section
              className="platform-nav__projects"
              aria-label="Projects navigation"
            >
              {searchInput()}
              {branch(
                "projects",
                "Projects",
                <IconFolder size={18} />,
                projectItems(false),
                null,
              )}
            </section>
          ) : (
            flyout(
              "projects",
              "Projects",
              <IconFolder size={18} />,
              projectItems(true),
              true,
            )
          ))}
      </nav>
      <Menu
        opened={Boolean(menu)}
        onChange={(opened) => {
          if (!opened) {
            menu?.origin.focus();
            setMenu(null);
          }
        }}
        position="bottom-start"
        offset={0}
        floatingStrategy="fixed"
        returnFocus={false}
        trapFocus
        withinPortal
        width={230}
        zIndex={500}
        classNames={{
          dropdown: "schematic-context-menu library__context-menu",
          item: "schematic-context-menu__item",
        }}
      >
        <Portal>
          <Menu.Target>
            <span
              aria-hidden="true"
              style={{
                position: "fixed",
                left: menu?.x ?? 0,
                top: menu?.y ?? 0,
                width: 0,
                height: 0,
                pointerEvents: "none",
              }}
            />
          </Menu.Target>
        </Portal>
        <Menu.Dropdown>
          {menu?.project && <Menu.Label>{menu.project.name}</Menu.Label>}
          {menu?.project && pinActions(menu.project)}
          {menu?.project && canEdit && (
            <Menu.Item
              disabled={pendingPins.has(menu.project._id)}
              leftSection={<IconEdit size={16} />}
              onClick={() => action("edit")}
            >
              Edit
            </Menu.Item>
          )}
          {menu?.project && canDelete && (
            <Menu.Item
              disabled={pendingPins.has(menu.project._id)}
              color="red"
              leftSection={<IconTrash size={16} />}
              onClick={() => action("delete")}
            >
              Delete
            </Menu.Item>
          )}
          {menu?.project && (canEdit || canDelete) && <Menu.Divider />}
          {canCreate && (
            <Menu.Item
              leftSection={<IconFolderPlus size={16} />}
              onClick={() => action("create")}
            >
              New Project
            </Menu.Item>
          )}
          <Menu.Item leftSection={<IconFold size={16} />} onClick={collapseAll}>
            Collapse all
          </Menu.Item>
        </Menu.Dropdown>
      </Menu>
    </div>
  );
}
