import { BrowserRouter, Navigate, Route, Routes } from "react-router-dom";
import { PartFocusPage } from "../pages/part-focus/PartFocusPage";
import { SessionBootstrapPage } from "../pages/session-bootstrap/SessionBootstrapPage";
import { WorkspacePage } from "../pages/workspace/WorkspacePage";

export function AppRouter() {
  return (
    <BrowserRouter>
      <Routes>
        <Route path="/" element={<SessionBootstrapPage />} />
        <Route
          path="/sessions/:sessionId/workspace"
          element={<WorkspacePage />}
        />
        <Route
          path="/sessions/:sessionId/parts/:partId"
          element={<PartFocusPage />}
        />
        <Route path="*" element={<Navigate to="/" replace />} />
      </Routes>
    </BrowserRouter>
  );
}
