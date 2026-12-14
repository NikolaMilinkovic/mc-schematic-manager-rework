import { useEffect, type ReactNode } from "react";
import { ActionIcon, Affix, Transition } from "@mantine/core";
import { useWindowScroll } from "@mantine/hooks";
import { IconArrowUp } from "@tabler/icons-react";
import { Navigate, Outlet, Route, Routes, useNavigate, useLocation } from "react-router-dom";
import "./App.css";
import { requestLogout } from "./lib/auth.ts";
import { selectIsAuthenticated, useUserStore } from "./store/user_store";
import Login from "./pages/login/Login";
import Register from "./pages/register/Register";
import ResetPassword from "./pages/reset_password/ResetPassword";
import ResetNewPassword from "./pages/reset_password_input_new/ResetNewPassword";
import Library, { LegacyCollectionRedirect } from "./pages/library/Library";
import Navbar from "./components/navbar/Navbar";
import UploadSchematic from "./pages/upload_schematics/UploadSchematic";
import { Bounce, ToastContainer } from "react-toastify";
import { useThemeContext } from "./store/theme_context";
import Profile from "./pages/profile/Profile";
import SchematicAssetRoute from "./pages/library/SchematicAssetRoute";
import { schematicBackground, loginReturnPath } from "./lib/schematicLinks";
import UploadQueueHost from "./components/uploads/UploadQueueHost";
import Tags from "./pages/tags/Tags";
import PlatformLibrary from "./pages/projects/PlatformLibrary";
import { ProjectSchematicRedirect } from "./pages/projects/ProjectSchematicRedirect";
import { loadPlatformCapabilities } from "./store/platform_store";

type StackGuardProps = {
  redirectTo: string;
  allowAccess: boolean;
  children?: ReactNode;
};

function StackGuard({ redirectTo, allowAccess, children }: StackGuardProps) {
  if (!allowAccess) {
    return <Navigate to={redirectTo} replace />;
  }

  return children ? <>{children}</> : <Outlet />;
}

function AuthenticatedStack() {
  const isAuthenticated = useUserStore(selectIsAuthenticated);
  const location = useLocation();
  if (!isAuthenticated) return <Navigate to="/login" replace state={{ returnTo: location.pathname }} />;
  return <Outlet />;
}

function UnauthenticatedStack() {
  const isAuthenticated = useUserStore(selectIsAuthenticated);

  useEffect(() => {
    const previousBodyOverflow = document.body.style.overflow;
    const previousHtmlOverflow = document.documentElement.style.overflow;

    document.body.style.overflow = "hidden";
    document.documentElement.style.overflow = "hidden";

    return () => {
      document.body.style.overflow = previousBodyOverflow;
      document.documentElement.style.overflow = previousHtmlOverflow;
    };
  }, []);

  const location = useLocation();
  return <StackGuard allowAccess={!isAuthenticated} redirectTo={loginReturnPath(location.state, location.search)} />;
}

function AuthenticatedLayout() {
  const user = useUserStore((state) => state.activeUser);
  const epoch = useUserStore((state) => state.sessionEpoch);
  useEffect(() => { void loadPlatformCapabilities(); }, [user, epoch]);
  return (
    <>
      <Navbar />
      <Outlet />
    </>
  );
}

type PlaceholderPageProps = {
  title: string;
};

function PlaceholderPage({ title }: PlaceholderPageProps) {
  const navigate = useNavigate();
  const isAuthenticated = useUserStore(selectIsAuthenticated);
  const clearActiveUser = useUserStore((state) => state.clearActiveUser);

  async function handleLogout() {
    await requestLogout();
    clearActiveUser();
    navigate("/login", { replace: true });
  }

  return (
    <main className="app-placeholder">
      <h1>{title}</h1>
      <p>Route scaffold ready. Replace with real screen component.</p>
      {isAuthenticated && (
        <button type="button" onClick={handleLogout}>
          Logout
        </button>
      )}
    </main>
  );
}

function App() {
  const location = useLocation();
  const isAuthenticated = useUserStore(selectIsAuthenticated);
  const sessionEpoch = useUserStore((state) => state.sessionEpoch);
  const background = isAuthenticated ? schematicBackground(location) : undefined;
  const [scroll, scrollTo] = useWindowScroll();
  const { colorScheme } = useThemeContext();

  return (
    <>
      <ToastContainer
        theme={colorScheme}
        position="bottom-right"
        autoClose={3000}
        hideProgressBar
        newestOnTop
        closeOnClick
        rtl={false}
        pauseOnFocusLoss
        draggable
        pauseOnHover
        transition={Bounce}
      />

      <UploadQueueHost />
      {/* UNAUTHENTICATED ROUTES */}
      <Routes location={background ?? location}>
        <Route element={<UnauthenticatedStack />}>
          <Route path="/login" element={<Login />} />
          <Route path="/register" element={<Register />} />
          <Route path="/reset-password" element={<ResetPassword />} />
          <Route
            path="/set-new-password/:token"
            element={<ResetNewPassword />}
          />
        </Route>

        {/* AUTHENTICATED ROUTES */}
        <Route element={<AuthenticatedStack />}>
          <Route element={<AuthenticatedLayout />}>
            <Route path="/" element={<Library restore />} />
            <Route path="/library" element={<Library />} />
            <Route path="/library/schematics/:schematicId" element={<Library />} />
            <Route path="/library/favorites" element={<Library view="favorites" />} />
            <Route path="/library/frequently-used" element={<Library view="frequently-used" />} />
            <Route path="/library/collections/:id" element={<Library />} />
            <Route path="/library/models-entities" element={<PlatformLibrary assetType="model_entity" />} />
            <Route path="/library/models-entities/:assetId" element={<PlatformLibrary assetType="model_entity" />} />
            <Route path="/projects/:projectId/models-entities" element={<PlatformLibrary assetType="model_entity" />} />
            <Route path="/projects" element={<Navigate to="/library" replace />} />
            <Route path="/projects/:projectId" element={<ProjectSchematicRedirect />} />
            <Route path="/projects/:projectId/schematics" element={<PlatformLibrary />} />
            <Route
              path="/collections"
              element={<Navigate to="/library" replace />}
            />
            <Route
              path="/collections/:id"
              element={<LegacyCollectionRedirect />}
            />
            <Route path="/upload-schematic" element={<UploadSchematic />} />
            <Route
              path="/edit-schematic/:id"
              element={<PlaceholderPage title="Edit Schematic" />}
            />
            <Route path="/profile/:id" element={<Profile />} />
            <Route path="/settings/tags" element={<Tags />} />
          </Route>
        </Route>

        <Route
          path="/error/401"
          element={<PlaceholderPage title="Error 401" />}
        />
        <Route
          path="/error/403"
          element={<PlaceholderPage title="Error 403" />}
        />
        <Route
          path="/error/404"
          element={<PlaceholderPage title="Error 404" />}
        />
        <Route path="*" element={<Navigate to="/error/404" replace />} />
      </Routes>
      <Routes>
        <Route element={<AuthenticatedStack />}>
          <Route path="/library/schematics/:schematicId" element={<SchematicAssetRoute key={sessionEpoch} />} />
        </Route>
        <Route path="*" element={null} />
      </Routes>

      <Affix position={{ bottom: 24, right: 24 }}>
        <Transition transition="slide-up" mounted={scroll.y > 140}>
          {(transitionStyles) => (
            <ActionIcon
              aria-label="Scroll to top"
              radius="xl"
              size="lg"
              variant="filled"
              style={transitionStyles}
              onClick={() => scrollTo({ y: 0 })}
            >
              <IconArrowUp size={18} />
            </ActionIcon>
          )}
        </Transition>
      </Affix>
    </>
  );
}

export default App;
