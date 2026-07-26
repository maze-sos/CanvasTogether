import { lazy, Suspense } from "react";
import { createRoot } from "react-dom/client";
import {
  BrowserRouter,
  Navigate,
  Route,
  Routes,
  useLocation,
  useParams,
} from "react-router-dom";
import { RequireAccount } from "./components/RequireAccount";
import { startThemeSync } from "./lib/theme";
import "./styles.css";
import "./styles-platform.css";
import "./styles-site.css";
import "./styles-canvas.css";

// Route-level code splitting: the public pages load without pulling in the
// canvas stack (Konva, Yjs, Matter.js live in the room chunk).
const Landing = lazy(() =>
  import("./pages/Landing").then((m) => ({ default: m.Landing })),
);
const Room = lazy(() =>
  import("./pages/Room").then((m) => ({ default: m.Room })),
);
const Login = lazy(() =>
  import("./pages/Login").then((m) => ({ default: m.Login })),
);
const Register = lazy(() =>
  import("./pages/Register").then((m) => ({ default: m.Register })),
);
const Dashboard = lazy(() =>
  import("./pages/Dashboard").then((m) => ({ default: m.Dashboard })),
);
const ProjectPage = lazy(() =>
  import("./pages/ProjectPage").then((m) => ({ default: m.ProjectPage })),
);
const Settings = lazy(() =>
  import("./pages/Settings").then((m) => ({ default: m.Settings })),
);
const Tutorials = lazy(() =>
  import("./pages/Tutorials").then((m) => ({ default: m.Tutorials })),
);

function Fallback() {
  return (
    <div className="loading-screen">
      <div className="spinner" />
    </div>
  );
}

/** Canvases used to live at /r/:slug. Those links are in the wild — keep them. */
function LegacyRoomRedirect() {
  const { slug = "" } = useParams();
  const { search } = useLocation();
  return <Navigate to={`/f/${slug}${search}`} replace />;
}

// Keeps `data-theme` following the OS while the preference is "system".
startThemeSync();

// No StrictMode: its dev-only double-mount tears down and recreates the
// Hocuspocus websocket + IndexedDB persistence on every load.
createRoot(document.getElementById("root")!).render(
  <BrowserRouter>
    <Suspense fallback={<Fallback />}>
      <Routes>
        <Route path="/" element={<Landing />} />
        <Route path="/tutorials" element={<Tutorials />} />
        <Route path="/login" element={<Login />} />
        <Route path="/register" element={<Register />} />
        <Route
          path="/dashboard"
          element={
            <RequireAccount>
              <Dashboard />
            </RequireAccount>
          }
        />
        <Route
          path="/p/:projectId"
          element={
            <RequireAccount>
              <ProjectPage />
            </RequireAccount>
          }
        />
        <Route
          path="/settings"
          element={
            <RequireAccount>
              <Settings />
            </RequireAccount>
          }
        />
        <Route path="/f/:slug" element={<Room />} />
        <Route path="/r/:slug" element={<LegacyRoomRedirect />} />
      </Routes>
    </Suspense>
  </BrowserRouter>,
);
