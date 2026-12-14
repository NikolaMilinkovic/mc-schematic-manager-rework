import { useEffect, useRef, useState } from "react";
import {
  ActionIcon,
  Alert,
  Breadcrumbs,
  Button,
  Drawer,
  Group,
  Loader,
  Text,
} from "@mantine/core";
import { useLocalStorage, useMediaQuery } from "@mantine/hooks";
import { IconChevronRight, IconMenu2 } from "@tabler/icons-react";
import {
  Link,
  Navigate,
  useLocation,
  useNavigate,
  useParams,
} from "react-router-dom";
import {
  loadPlatformCapabilities,
  loadProject,
  loadProjects,
  removeProject,
  usePlatformStore,
} from "../../store/platform_store";
import { useUserStore } from "../../store/user_store";
import { useLibraryStore } from "../../store/library_store";
import { useSchematicPersonalStore } from "../../store/schematic_personal_store";
import type { SchematicView } from "../../store/schematic_store";
import {
  platformLocation,
  projectPermission,
  type Project,
} from "../../lib/projectContracts";
import ModelEntityWorkspace from "../model_entities/ModelEntityWorkspace";
import BrowseSchematics from "../browse_schematics/BrowseSchematics";
import SchematicDragProvider from "../library/SchematicDragProvider";
import LibraryFileDrop from "../library/LibraryFileDrop";
import { usePersonalWorkspace } from "../library/usePersonalWorkspace";
import ActionConfirmModal from "../../components/actionConfirmModal/ActionConfirmModal";
import ProjectEditor from "./ProjectEditor";
import PlatformNavigation, { type ProjectAction } from "./PlatformNavigation";
import WorkspaceViewToggle from "./WorkspaceViewToggle";
import { useWorkspaceView } from "../../store/workspace_view_store";
import "../library/library.scss";
import "./platform.scss";

export default function PlatformLibrary(props: {
  restore?: boolean;
  view?: SchematicView;
  assetType?: "schematic" | "model_entity";
}) {
  const user = useUserStore((state) => state.activeUser);
  const epoch = useUserStore((state) => state.sessionEpoch);
  const legacy = useWorkspaceView((state) => state.legacy);
  if (legacy && props.assetType !== "model_entity") return <Navigate to="/library" replace />;
  return (
    <SchematicDragProvider key={`${String(user?._id)}:${epoch}`}>
      <PlatformWorkspace {...props} />
    </SchematicDragProvider>
  );
}

function PlatformWorkspace({
  restore = false,
  view = "library",
  assetType = "schematic",
}: {
  restore?: boolean;
  view?: SchematicView;
  assetType?: "schematic" | "model_entity";
}) {
  const { projectId: rawProjectId } = useParams();
  const projectId = rawProjectId?.toLowerCase();
  const location = useLocation();
  const navigate = useNavigate();
  const user = useUserStore((state) => state.activeUser);
  const { catalog, projectsEnabled, modelEntitiesEnabled, byId, status } = usePlatformStore();
  const { studioId, fetchTree, error: treeError } = useLibraryStore();
  const personalCapability = useSchematicPersonalStore(
    (state) => state.capability,
  );
  const small = useMediaQuery("(max-width: 980px)");
  const [drawer, setDrawer] = useState(false);
  const [collapsed, setCollapsed] = useLocalStorage({
    key: "platform-navigation-collapsed",
    defaultValue: false,
    getInitialValueInEffect: false,
  });
  const preferenceKey = `platform:${String(user?.role)}:${String(user?._id)}:${studioId ?? "pending"}`;
  const [editor, setEditor] = useState<Project | "new" | null>(null);
  const [deleting, setDeleting] = useState<Project | null>(null);
  const [deletingBusy, setDeletingBusy] = useState(false);
  const [deleteError, setDeleteError] = useState<string | null>(null);
  const [projectResult, setProjectResult] = useState<{
    id: string;
    error: string | null;
    missing: boolean;
  } | null>(null);
  const projectError =
    projectResult && projectResult.id === projectId
      ? projectResult.error
      : null;
  const missing = projectResult?.missing ? projectResult.id : null;
  const project =
    projectId && missing !== projectId ? byId[projectId] : undefined;
  const mounted = useRef(true);
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);
  usePersonalWorkspace();
  useEffect(() => {
    void fetchTree();
  }, [fetchTree]);
  useEffect(() => {
    if (studioId) void useSchematicPersonalStore.getState().loadCapabilities();
  }, [studioId]);
  useEffect(() => {
    if (catalog && projectPermission(user, "read")) void loadProjects();
  }, [catalog, user]);
  useEffect(() => {
    if (!projectId || !catalog || !projectPermission(user, "read")) return;
    let canceled = false;
    void loadProject(projectId)
      .then(() => {
        if (!canceled)
          setProjectResult({ id: projectId, error: null, missing: false });
      })
      .catch((error) => {
        if (!canceled)
          setProjectResult({
            id: projectId,
            error: error.message,
            missing: error.status === 404,
          });
      });
    return () => {
      canceled = true;
    };
  }, [projectId, catalog, location.key, user]);
  useEffect(() => {
    if (!studioId || !projectsEnabled) return;
    if (restore) {
      let saved: string | null = null;
      try {
        saved = localStorage.getItem(`${preferenceKey}:last`);
      } catch {
        /* Storage is optional. */
      }
      navigate(platformLocation(saved), { replace: true });
      return;
    }
    if (
      window.location.pathname !== location.pathname ||
      (missing === projectId && projectId)
    )
      return;
    try {
      localStorage.setItem(
        `${preferenceKey}:last`,
        JSON.stringify(location.pathname),
      );
    } catch {
      /* Storage is optional. */
    }
  }, [
    studioId,
    projectsEnabled,
    restore,
    preferenceKey,
    location.pathname,
    projectId,
    missing,
    navigate,
  ]);
  function handleAction(action: ProjectAction, row: Project | null) {
    setDrawer(false);
    if (action === "create") setEditor("new");
    else if (action === "edit" && row) setEditor(row);
    else if (action === "delete" && row) {
      setDeleting(row);
      setDeleteError(null);
    }
  }
  async function confirmDelete() {
    if (!deleting || deletingBusy) return;
    setDeletingBusy(true);
    setDeleteError(null);
    try {
      await removeProject(deleting);
      if (mounted.current) {
        setDeleting(null);
        if (deleting._id === projectId) navigate("/library", { replace: true });
      }
    } catch (error) {
      if (mounted.current)
        setDeleteError(
          error instanceof Error ? error.message : "Could not delete project.",
        );
    } finally {
      if (mounted.current) setDeletingBusy(false);
    }
  }
  function navigation(inDrawer = false) {
    // Wait for the studio-scoped storage key before mounting saved expansion state.
    if (!studioId && !treeError) return null;
    return (
      <PlatformNavigation
        key={preferenceKey}
        expanded={inDrawer || !collapsed}
        drawer={inDrawer}
        preferenceKey={preferenceKey}
        onToggle={() =>
          inDrawer ? setDrawer(false) : setCollapsed(!collapsed)
        }
        onNavigate={() => setDrawer(false)}
        onAction={handleAction}
      />
    );
  }
  const titles = {
    library: "Library",
    favorites: "Favorites",
    "frequently-used": "Frequently Used",
  };
  const canRead = projectPermission(user, "read");
  const canUpload = (
    user?.permissions as { schematic?: { edit_schematic?: boolean } }
  )?.schematic?.edit_schematic;
  return (
    <section
      className="library platform-workspace page-fade-in"
      data-collapsed={collapsed && !small}
    >
      {!small && <aside className="library__sidebar">{navigation()}</aside>}
      <Drawer
        opened={drawer}
        onClose={() => setDrawer(false)}
        title="Navigation"
        size={320}
        classNames={{
          content: "library__drawer",
          body: "library__drawer-body",
        }}
      >
        {navigation(true)}
      </Drawer>
      {assetType === "schematic" && projectsEnabled &&
        (!projectId || (canRead && project && !projectError)) &&
        canUpload && <LibraryFileDrop projectId={projectId ?? null} flat />}
      <main className="library__workspace">
        <header className="library__header">
          <Group gap="xs" wrap="nowrap" className="library__navigation">
            {small && (
              <ActionIcon
                aria-label="Open navigation"
                variant="subtle"
                className="library__icon-button"
                onClick={() => setDrawer(true)}
              >
                <IconMenu2 size={20} />
              </ActionIcon>
            )}
            <Breadcrumbs
              className="library__breadcrumbs"
              separator={<IconChevronRight size={14} />}
            >
              {projectId ? (
                <span className="library__crumb">Projects</span>
              ) : (
                <Link
                  className="library__crumb"
                  to={view === "library" ? "/library" : `/library/${view}`}
                >
                  {titles[view]}
                </Link>
              )}
              {project && (
                <span className="library__crumb">{project.name}</span>
              )}
              <Text className="library__crumb" aria-current="page">
                {assetType === "model_entity" ? "Models & Entities" : "Schematics"}
              </Text>
            </Breadcrumbs>
          </Group>
          <WorkspaceViewToggle />
        </header>
        <div className="library__body">
          {status === "idle" || status === "loading" || restore ? (
            <Loader />
          ) : !catalog || !(assetType === "model_entity" ? modelEntitiesEnabled : projectsEnabled) ? (
            <Alert>
              Project workspace is unavailable.{" "}
              <Button
                variant="subtle"
                className="library__button"
                onClick={() => void loadPlatformCapabilities(true)}
              >
                Retry
              </Button>
              <Link to="/library">Return to Library</Link>
            </Alert>
          ) : projectId && !canRead ? (
            <Alert role="alert">
              You do not have permission to view projects.
            </Alert>
          ) : projectId && (!project || projectError) ? (
            projectError ? (
              <Alert color="red" role="alert">
                {projectError}
                <Button
                  variant="subtle"
                  className="library__button"
                  onClick={() => navigate(location.pathname, { replace: true })}
                >
                  Retry
                </Button>
                <Link className="library__crumb" to="/library">
                  Return to Library
                </Link>
              </Alert>
            ) : (
              <Loader />
            )
          ) : assetType === "model_entity" ? (
            <ModelEntityWorkspace key={`${String(user?._id)}:${projectId ?? "all"}:${location.pathname}`} projectId={projectId} />
          ) : view !== "library" && personalCapability !== "supported" ? (
            <Alert>Personal schematic features are unavailable.</Alert>
          ) : (
            <BrowseSchematics
              key={`${projectId ?? "all"}:${view}`}
              embedded
              flat
              view={view}
              projectScope={projectId ?? "all"}
            />
          )}
        </div>
      </main>
      {editor && (
        <ProjectEditor
          key={editor === "new" ? "new" : `${editor._id}:${editor.revision}`}
          project={editor === "new" ? null : editor}
          onClose={() => setEditor(null)}
          onSaved={(row) => {
            setEditor(null);
            navigate(`/projects/${row._id}/schematics`);
          }}
        />
      )}
      {deleting && (
        <ActionConfirmModal
          opened
          onClose={() => {
            if (!deletingBusy) setDeleting(null);
          }}
          onConfirm={() => void confirmDelete()}
          title="Delete project"
          confirmLabel="Delete project"
          description={`Delete ${deleting.name}? Only empty projects can be deleted. Move or remove its assets first.`}
          isLoading={deletingBusy}
          error={deleteError}
        />
      )}
    </section>
  );
}
