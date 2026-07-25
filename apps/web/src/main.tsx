import { lazy, Suspense } from "react";
import { createRoot } from "react-dom/client";
import { BrowserRouter, Route, Routes } from "react-router-dom";
import "./styles.css";

// Route-level code splitting: the landing page loads without pulling in the
// canvas stack (Konva, Yjs, Matter.js live in the room chunk).
const Landing = lazy(() =>
  import("./pages/Landing").then((m) => ({ default: m.Landing })),
);
const Room = lazy(() =>
  import("./pages/Room").then((m) => ({ default: m.Room })),
);

function Fallback() {
  return (
    <div className="loading-screen">
      <div className="spinner" />
    </div>
  );
}

// No StrictMode: its dev-only double-mount tears down and recreates the
// Hocuspocus websocket + IndexedDB persistence on every load.
createRoot(document.getElementById("root")!).render(
  <BrowserRouter>
    <Suspense fallback={<Fallback />}>
      <Routes>
        <Route path="/" element={<Landing />} />
        <Route path="/r/:slug" element={<Room />} />
      </Routes>
    </Suspense>
  </BrowserRouter>,
);
