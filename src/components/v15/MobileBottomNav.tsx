import React from "react";
import { useCampaignStore } from "../../store/CampaignStore";
import {
  MessageSquare,
  Users,
  Flame,
  Feather,
  Cloud,
  Menu
} from "lucide-react";
import { splitNarrativeAndNyxCommentary } from "../../lib/narratorPromptEngine";

export const MobileBottomNav: React.FC = () => {
  const {
    activeView,
    setActiveView,
    setIsLeftRailCollapsed,
    openRightDrawerWithTab,
    isRightDrawerOpen,
    setIsRightDrawerOpen,
    rightDrawerTab,
    messages,
    activeProject
  } = useCampaignStore();

  // Count unread or active Nyx commentary items
  const nyxCommentaryCount = React.useMemo(() => {
    let count = 0;
    for (const m of messages) {
      if (m.role !== "user") {
        const split = splitNarrativeAndNyxCommentary(m.content || "");
        if (m.nyxCommentary || split.nyxCommentary) {
          count++;
        }
      }
    }
    return count;
  }, [messages]);

  const isLiveOocActive = isRightDrawerOpen && rightDrawerTab === "live_ooc";

  const handleSelectView = (view: "adventure" | "codex" | "narrative" | "workspace") => {
    setActiveView(view);
    setIsRightDrawerOpen(false);
    setIsLeftRailCollapsed(true);
  };

  return (
    <nav
      aria-label="Mobile Navigation"
      className="md:hidden fixed bottom-0 left-0 right-0 z-40 bg-[#090d16]/95 backdrop-blur-lg border-t border-slate-800/80 px-1.5 py-1.5 flex items-center justify-around select-none safe-area-pb"
    >
      {/* 1. Adventure Chat */}
      <button
        type="button"
        onClick={() => handleSelectView("adventure")}
        className={`flex-1 flex flex-col items-center justify-center py-1 px-0.5 rounded-lg transition-colors cursor-pointer min-h-[48px] ${
          activeView === "adventure" && !isRightDrawerOpen
            ? "text-violet-400 font-semibold"
            : "text-slate-400 hover:text-slate-200"
        }`}
      >
        <MessageSquare size={18} className={activeView === "adventure" && !isRightDrawerOpen ? "text-violet-400" : ""} />
        <span className="text-[10px] mt-0.5 tracking-tight">Story</span>
      </button>

      {/* 2. Lore Codex */}
      <button
        type="button"
        onClick={() => handleSelectView("codex")}
        className={`flex-1 flex flex-col items-center justify-center py-1 px-0.5 rounded-lg transition-colors cursor-pointer min-h-[48px] ${
          activeView === "codex" && !isRightDrawerOpen
            ? "text-violet-400 font-semibold"
            : "text-slate-400 hover:text-slate-200"
        }`}
      >
        <Users size={18} className={activeView === "codex" && !isRightDrawerOpen ? "text-violet-400" : ""} />
        <span className="text-[10px] mt-0.5 tracking-tight">Codex</span>
      </button>

      {/* 3. Nyx Live OOC Commentary (Dedicated Central Button) */}
      <button
        type="button"
        onClick={() => {
          setIsLeftRailCollapsed(true);
          openRightDrawerWithTab("live_ooc");
        }}
        className={`flex-1 flex flex-col items-center justify-center py-1 px-0.5 rounded-lg transition-colors cursor-pointer relative min-h-[48px] ${
          isLiveOocActive
            ? "text-rose-400 font-semibold"
            : activeProject.extraSpicyMode
            ? "text-rose-300 hover:text-rose-200"
            : "text-slate-400 hover:text-slate-200"
        }`}
      >
        <div className="relative">
          <Flame
            size={19}
            className={
              isLiveOocActive || activeProject.extraSpicyMode
                ? "text-rose-400 fill-rose-500/20 animate-pulse"
                : "text-slate-400"
            }
          />
          {nyxCommentaryCount > 0 && (
            <span className="absolute -top-1 -right-2 px-1 min-w-[14px] h-[14px] bg-rose-600 text-white text-[9px] font-bold rounded-full flex items-center justify-center font-mono-tabular">
              {nyxCommentaryCount > 9 ? "9+" : nyxCommentaryCount}
            </span>
          )}
        </div>
        <span className="text-[10px] mt-0.5 tracking-tight flex items-center gap-0.5">
          <span>Live OOC</span>
          {activeProject.extraSpicyMode && <span className="text-[9px] text-rose-400">🔥</span>}
        </span>
      </button>

      {/* 4. Workspace Sync (Google Drive & RAG Sources) */}
      <button
        type="button"
        onClick={() => handleSelectView("workspace")}
        className={`flex-1 flex flex-col items-center justify-center py-1 px-0.5 rounded-lg transition-colors cursor-pointer min-h-[48px] ${
          activeView === "workspace" && !isRightDrawerOpen
            ? "text-violet-400 font-semibold"
            : "text-slate-400 hover:text-slate-200"
        }`}
      >
        <Cloud size={18} className={activeView === "workspace" && !isRightDrawerOpen ? "text-violet-400" : ""} />
        <span className="text-[10px] mt-0.5 tracking-tight">Sync</span>
      </button>

      {/* 5. Narrative Suite */}
      <button
        type="button"
        onClick={() => handleSelectView("narrative")}
        className={`flex-1 flex flex-col items-center justify-center py-1 px-0.5 rounded-lg transition-colors cursor-pointer min-h-[48px] ${
          activeView === "narrative" && !isRightDrawerOpen
            ? "text-violet-400 font-semibold"
            : "text-slate-400 hover:text-slate-200"
        }`}
      >
        <Feather size={18} className={activeView === "narrative" && !isRightDrawerOpen ? "text-violet-400" : ""} />
        <span className="text-[10px] mt-0.5 tracking-tight">Style</span>
      </button>

      {/* 6. Menu / Campaigns Tray */}
      <button
        type="button"
        onClick={() => {
          setIsRightDrawerOpen(false);
          setIsLeftRailCollapsed(false);
        }}
        className="flex-1 flex flex-col items-center justify-center py-1 px-0.5 rounded-lg text-slate-400 hover:text-slate-200 transition-colors cursor-pointer min-h-[48px]"
      >
        <Menu size={18} />
        <span className="text-[10px] mt-0.5 tracking-tight">Menu</span>
      </button>
    </nav>
  );
};
