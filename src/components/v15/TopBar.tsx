import React from "react";
import { useCampaignStore, WorkspaceView } from "../../store/CampaignStore";
import {
  PanelLeftClose,
  PanelLeftOpen,
  PanelRightClose,
  PanelRightOpen,
  Flame
} from "lucide-react";

const NAV_ITEMS: { id: WorkspaceView; label: string }[] = [
  { id: "adventure", label: "Adventure Log" },
  { id: "codex", label: "Lore Codex" },
  { id: "narrative", label: "Narrative Suite" },
  { id: "workspace", label: "Workspace Sync" },
  { id: "settings", label: "Campaign & Notes" }
];

export const TopBar: React.FC = () => {
  const {
    activeView,
    setActiveView,
    isLeftRailCollapsed,
    setIsLeftRailCollapsed,
    isRightDrawerOpen,
    setIsRightDrawerOpen,
    activeProject,
    updateActiveProject,
    user,
    isSigningIn,
    signInWithGoogle,
    showToast
  } = useCampaignStore();

  return (
    <header className="flex items-center justify-between gap-2 sm:gap-4 px-3 sm:px-6 py-2.5 sm:py-3 border-b border-slate-800/80 bg-[#090d16] shrink-0 min-w-0">
      {/* Zone 1: Left Tray Toggle + Wordmark */}
      <div className="flex items-center gap-2 sm:gap-3 shrink-0 min-w-0">
        <button
          type="button"
          onClick={() => setIsLeftRailCollapsed((prev) => !prev)}
          className={`p-1.5 rounded-lg border transition-colors cursor-pointer min-h-[36px] min-w-[36px] flex items-center justify-center ${
            !isLeftRailCollapsed
              ? "bg-violet-600/20 border-violet-500/40 text-violet-200"
              : "bg-slate-900 border-slate-800 text-slate-400 hover:text-slate-100"
          }`}
          title={isLeftRailCollapsed ? "Open Left Campaign Tray" : "Close Left Campaign Tray"}
        >
          {isLeftRailCollapsed ? <PanelLeftOpen size={16} /> : <PanelLeftClose size={16} />}
        </button>

        <a
          href="#adventure"
          onClick={(e) => {
            e.preventDefault();
            setActiveView("adventure");
          }}
          className="text-sm sm:text-base font-bold tracking-tight text-slate-100 font-display whitespace-nowrap shrink-0"
        >
          Nyx Studio
        </a>

        {/* Mobile-only Campaign Name pill */}
        <div className="md:hidden flex items-center gap-1.5 max-w-[120px] xs:max-w-[160px] truncate text-slate-400 text-xs pl-1 border-l border-slate-800">
          <span className="truncate text-slate-200 font-medium">{activeProject.name}</span>
        </div>
      </div>

      {/* Zone 2: Desktop clean single-line text navigation links */}
      <nav className="hidden md:flex items-center gap-6 text-sm font-medium text-slate-400 overflow-x-auto no-scrollbar">
        {NAV_ITEMS.map((item) => {
          const isActive = activeView === item.id;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => setActiveView(item.id)}
              className={`py-1 transition-colors whitespace-nowrap shrink-0 cursor-pointer border-b-2 ${
                isActive
                  ? "text-slate-100 border-violet-500 font-semibold"
                  : "text-slate-400 border-transparent hover:text-slate-200 hover:border-slate-700"
              }`}
            >
              {item.label}
            </button>
          );
        })}
      </nav>

      {/* Zone 3: Mobile Quick Spicy Toggle + Sign In (if unauthenticated) + Right Tray Toggle */}
      <div className="flex items-center gap-1.5 sm:gap-2.5 shrink-0">
        {/* Quick Extra Spicy Toggle button (Mobile & Desktop) */}
        <button
          type="button"
          onClick={() => {
            const nextVal = !activeProject.extraSpicyMode;
            updateActiveProject({ extraSpicyMode: nextVal });
            showToast(
              nextVal ? "Extra Spicy Mode: ON" : "Extra Spicy Mode: OFF",
              nextVal
                ? "Bold romance & heat unlocked in IC prose and Nyx's Live OOC commentary."
                : "Standard campaign heat calibration restored.",
              "info"
            );
          }}
          className={`p-1.5 sm:px-2.5 sm:py-1.5 rounded-lg border text-xs font-semibold flex items-center gap-1 transition-colors cursor-pointer min-h-[36px] ${
            activeProject.extraSpicyMode
              ? "bg-rose-600/25 border-rose-500/60 text-rose-200"
              : "bg-slate-900 border-slate-800 text-slate-400 hover:text-slate-200"
          }`}
          title="Toggle Extra Spicy Mode (Romantic/Sensual Tension in IC & Nyx OOC)"
        >
          <Flame size={14} className={activeProject.extraSpicyMode ? "text-rose-400 fill-rose-500/30" : "text-slate-400"} />
          <span className="hidden sm:inline">Spicy: {activeProject.extraSpicyMode ? "ON" : "OFF"}</span>
        </button>

        {!user && (
          <button
            type="button"
            disabled={isSigningIn}
            onClick={signInWithGoogle}
            className="px-2.5 sm:px-3.5 py-1.5 text-xs font-medium text-white bg-violet-600 rounded-lg hover:bg-violet-500 disabled:opacity-50 transition-colors whitespace-nowrap shrink-0 cursor-pointer min-h-[36px] flex items-center"
          >
            {isSigningIn ? "..." : <span className="hidden sm:inline">Sign in with Google</span>}
            {!isSigningIn && <span className="sm:hidden">Sign In</span>}
          </button>
        )}

        <button
          type="button"
          onClick={() => setIsRightDrawerOpen((prev) => !prev)}
          className={`p-1.5 rounded-lg border transition-colors cursor-pointer min-h-[36px] min-w-[36px] flex items-center justify-center ${
            isRightDrawerOpen
              ? "bg-violet-600/20 border-violet-500/40 text-violet-200"
              : "bg-slate-900 border-slate-800 text-slate-400 hover:text-slate-100"
          }`}
          title={isRightDrawerOpen ? "Close Right Context Tray" : "Open Right Context Tray"}
        >
          {isRightDrawerOpen ? <PanelRightClose size={16} /> : <PanelRightOpen size={16} />}
        </button>
      </div>
    </header>
  );
};
