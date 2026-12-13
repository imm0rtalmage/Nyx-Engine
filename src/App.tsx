import React from "react";
import {
  CampaignStoreProvider,
  useCampaignStore,
  safeLocalStorage,
  loadProjectMessagesSafely,
} from "./store/CampaignStore";
import { TopBar } from "./components/v15/TopBar";
import { LeftNavRail } from "./components/v15/LeftNavRail";
import { AdventureWorkspace } from "./components/v15/AdventureWorkspace";
import { LoreCodexWorkspace } from "./components/v15/LoreCodexWorkspace";
import { NarrativeSuiteWorkspace } from "./components/v15/NarrativeSuiteWorkspace";
import { WorkspaceSyncHub } from "./components/v15/WorkspaceSyncHub";
import { CampaignSettingsWorkspace } from "./components/v15/CampaignSettingsWorkspace";
import { RightContextDrawer } from "./components/v15/RightContextDrawer";
import { MobileBottomNav } from "./components/v15/MobileBottomNav";
import { ErrorBoundary } from "./components/ErrorBoundary";
import { X } from "lucide-react";

export { safeLocalStorage, loadProjectMessagesSafely };

const StudioWorkspaceShell: React.FC = () => {
  const { activeView, toasts, dismissToast } = useCampaignStore();

  return (
    <div className="h-screen w-screen overflow-hidden flex flex-col bg-[#090D16] text-slate-100">
      {/* Zone 0: Single-Row Contextual Top Bar */}
      <TopBar />

      {/* Main 3-Zone Workspace Canvas */}
      <div className="flex-1 w-full flex min-h-0 min-w-0 overflow-hidden relative">
        {/* Zone 1: Collapsible Left Navigation Rail */}
        <LeftNavRail />

        {/* Zone 2: Center Stage Viewport Router */}
        <main className="flex-1 w-full flex flex-col min-w-0 min-h-0 overflow-hidden bg-[#090D16] transition-all duration-200 pb-14 md:pb-0">
          {activeView === "adventure" && <AdventureWorkspace />}
          {activeView === "codex" && <LoreCodexWorkspace />}
          {activeView === "narrative" && <NarrativeSuiteWorkspace />}
          {activeView === "workspace" && <WorkspaceSyncHub />}
          {activeView === "settings" && <CampaignSettingsWorkspace />}
        </main>

        {/* Zone 3: Collapsible Right Context Drawer */}
        <RightContextDrawer />
      </div>

      {/* Zone 4: Mobile Ergonomic Bottom Navigation Bar */}
      <MobileBottomNav />

      {/* Subtle Toast Notifications */}
      {toasts.length > 0 && (
        <div className="fixed bottom-4 right-4 z-50 flex flex-col gap-2 max-w-sm">
          {toasts.map((toast) => (
            <div
              key={toast.id}
              className={`px-4 py-3 rounded-xl border shadow-xl flex items-start justify-between gap-3 text-xs ${
                toast.type === "error"
                  ? "bg-rose-950/95 border-rose-800/80 text-rose-100"
                  : toast.type === "success"
                  ? "bg-emerald-950/95 border-emerald-800/80 text-emerald-100"
                  : "bg-slate-900/95 border-slate-700/80 text-slate-100"
              }`}
            >
              <div>
                <div className="font-semibold">{toast.title}</div>
                <div className="text-slate-300 mt-0.5 leading-relaxed">{toast.description}</div>
              </div>
              <button
                onClick={() => dismissToast(toast.id)}
                className="text-slate-400 hover:text-white shrink-0 mt-0.5"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
          ))}
        </div>
      )}
    </div>
  );
};

export function App() {
  return (
    <ErrorBoundary>
      <CampaignStoreProvider>
        <StudioWorkspaceShell />
      </CampaignStoreProvider>
    </ErrorBoundary>
  );
}

export default App;
