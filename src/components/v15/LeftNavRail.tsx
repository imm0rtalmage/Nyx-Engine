import React, { useState, useMemo } from "react";
import { useCampaignStore, WorkspaceView } from "../../store/CampaignStore";
import { computeGranularLoreContext } from "../../lib/nyxLoreEngine";
import {
  PanelLeftClose,
  PanelLeftOpen,
  Plus,
  Copy,
  Trash2,
  BookOpen,
  Users,
  Feather,
  Cloud,
  MessageSquare,
  Check,
  Download,
  Upload,
  LogOut
} from "lucide-react";

export const LeftNavRail: React.FC = () => {
  const {
    isLeftRailCollapsed,
    setIsLeftRailCollapsed,
    activeView,
    setActiveView,
    projects,
    activeProject,
    selectProject,
    createProject,
    duplicateProject,
    deleteProject,
    characters,
    inspectEntityInCodex,
    messages,
    setMessages,
    bulkUpsertCharacters,
    updateActiveProject,
    user,
    signOutUser,
    syncStatus,
    lastSyncedAt,
    showToast
  } = useCampaignStore();

  const [isCreatingCampaign, setIsCreatingCampaign] = useState(false);
  const [newCampaignName, setNewCampaignName] = useState("");
  const [newCampaignSetting, setNewCampaignSetting] = useState("");
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);

  const handleCreateCampaign = (e: React.FormEvent) => {
    e.preventDefault();
    if (!newCampaignName.trim()) return;
    createProject({
      name: newCampaignName.trim(),
      setting: newCampaignSetting.trim() || "Custom World"
    });
    setNewCampaignName("");
    setNewCampaignSetting("");
    setIsCreatingCampaign(false);
  };

  const handleExportCampaignJson = () => {
    const payload = {
      version: "1.5",
      exportedAt: new Date().toISOString(),
      project: activeProject,
      messages,
      characters
    };
    const blob = new Blob([JSON.stringify(payload, null, 2)], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `${activeProject.name.toLowerCase().replace(/[^a-z0-9]+/g, "_")}_v15.json`;
    a.click();
    URL.revokeObjectURL(url);
    showToast("Campaign Exported", `Downloaded JSON archive for "${activeProject.name}".`, "success");
  };

  const handleImportCampaignJson = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      try {
        const parsed = JSON.parse(String(reader.result || "{}"));
        if (parsed.project && typeof parsed.project === "object") {
          updateActiveProject({
            ...parsed.project,
            id: activeProject.id
          });
        }
        if (Array.isArray(parsed.messages)) {
          setMessages(parsed.messages);
        }
        if (Array.isArray(parsed.characters)) {
          bulkUpsertCharacters(parsed.characters);
        }
        showToast("Archive Restored", `Imported data from ${file.name}.`, "success");
      } catch {
        showToast("Import Failed", "Could not parse the selected JSON archive.", "error");
      }
    };
    reader.readAsText(file);
    e.target.value = "";
  };

  const loreContext = useMemo(
    () => computeGranularLoreContext(characters, messages),
    [characters, messages]
  );

  const sceneRosterItems = useMemo(() => {
    const pcItems = loreContext.pcEntities.map((c) => ({
      char: c,
      isPc: true,
      weightPct: 100
    }));
    const activeItems = loreContext.granularEntities.map((g) => ({
      char: g.entity,
      isPc: false,
      weightPct: g.weightPercent
    }));
    if (pcItems.length === 0 && activeItems.length === 0 && characters.length > 0) {
      return characters.slice(0, 6).map((c) => ({
        char: c,
        isPc: Boolean(c.isPlayerCharacter || c.type === "pc"),
        weightPct: c.isPlayerCharacter || c.type === "pc" ? 100 : 0
      }));
    }
    return [...pcItems, ...activeItems];
  }, [loreContext, characters]);

  const navLinks: { id: WorkspaceView; label: string; icon: React.ReactNode; count?: number }[] = [
    { id: "adventure", label: "Adventure Log", icon: <MessageSquare size={16} />, count: messages.length },
    { id: "codex", label: "Lore Codex", icon: <Users size={16} />, count: characters.length },
    { id: "narrative", label: "Narrative Suite", icon: <Feather size={16} /> },
    { id: "workspace", label: "Workspace Sync", icon: <Cloud size={16} />, count: activeProject.sources?.length || 0 },
    { id: "settings", label: "Campaign & Notes", icon: <BookOpen size={16} /> }
  ];

  if (isLeftRailCollapsed) {
    return (
      <aside className="w-16 border-r border-slate-800/80 bg-[#0f172a] hidden md:flex flex-col items-center py-3 justify-between shrink-0 select-none">
        <div className="flex flex-col items-center gap-3 w-full">
          <button
            type="button"
            onClick={() => setIsLeftRailCollapsed(false)}
            className="w-10 h-10 rounded-lg flex items-center justify-center text-slate-400 hover:text-slate-100 hover:bg-slate-800/70 transition-colors cursor-pointer"
            title="Expand Navigation Rail"
          >
            <PanelLeftOpen size={18} />
          </button>

          <div className="w-8 h-px bg-slate-800" />

          {navLinks.map((item) => {
            const active = activeView === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => setActiveView(item.id)}
                className={`w-10 h-10 rounded-lg flex items-center justify-center transition-colors cursor-pointer ${
                  active
                    ? "bg-violet-600/20 text-violet-300 border border-violet-500/40"
                    : "text-slate-400 hover:text-slate-100 hover:bg-slate-800/60"
                }`}
                title={item.label}
              >
                {item.icon}
              </button>
            );
          })}
        </div>

        <div className="flex flex-col items-center gap-2">
          <button
            type="button"
            onClick={handleExportCampaignJson}
            className="w-10 h-10 rounded-lg flex items-center justify-center text-slate-400 hover:text-slate-100 hover:bg-slate-800/60 transition-colors cursor-pointer"
            title="Export Campaign JSON"
          >
            <Download size={16} />
          </button>
        </div>
      </aside>
    );
  }

  return (
    <div className="fixed inset-0 z-50 md:static md:z-auto flex select-none">
      {/* Mobile Backdrop */}
      <div
        className="fixed inset-0 bg-black/70 backdrop-blur-sm md:hidden"
        onClick={() => setIsLeftRailCollapsed(true)}
      />

      <aside className="relative w-80 max-w-[85vw] md:w-64 border-r border-slate-800/80 bg-[#0f172a] flex flex-col justify-between shrink-0 select-none overflow-hidden z-10 shadow-2xl md:shadow-none h-full">
        <div className="flex-1 overflow-y-auto p-4 space-y-6">
          {/* Rail Header */}
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold text-slate-400 tracking-tight">
              Workspace Navigation
            </span>
            <button
              type="button"
              onClick={() => setIsLeftRailCollapsed(true)}
              className="p-1.5 rounded-lg text-slate-400 hover:text-slate-100 hover:bg-slate-800/70 transition-colors cursor-pointer min-h-[36px] min-w-[36px] flex items-center justify-center"
              title="Close Navigation Rail"
            >
              <PanelLeftClose size={16} />
            </button>
          </div>

        {/* Section 1: Primary Workspace Views */}
        <div className="space-y-1">
          {navLinks.map((item) => {
            const active = activeView === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => {
                  setActiveView(item.id);
                  if (typeof window !== "undefined" && window.innerWidth < 768) {
                    setIsLeftRailCollapsed(true);
                  }
                }}
                className={`w-full flex items-center justify-between px-3 py-2 rounded-lg text-xs font-medium transition-colors cursor-pointer ${
                  active
                    ? "bg-violet-600/15 text-slate-100 border border-violet-500/30"
                    : "text-slate-300 hover:text-slate-100 hover:bg-slate-800/50 border border-transparent"
                }`}
              >
                <span className="flex items-center gap-2.5 truncate">
                  <span className={active ? "text-violet-400" : "text-slate-400"}>{item.icon}</span>
                  <span className="truncate">{item.label}</span>
                </span>
                {typeof item.count === "number" && (
                  <span className="text-[11px] text-slate-400 font-mono-tabular">
                    {item.count}
                  </span>
                )}
              </button>
            );
          })}
        </div>

        <div className="h-px bg-slate-800/80" />

        {/* Section 2: Active Campaigns */}
        <div className="space-y-2.5">
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold text-slate-300">Campaigns</span>
            <button
              type="button"
              onClick={() => setIsCreatingCampaign((prev) => !prev)}
              className="flex items-center gap-1 px-2 py-1 rounded-md text-xs font-medium text-violet-300 hover:text-white hover:bg-violet-600/20 transition-colors cursor-pointer"
            >
              <Plus size={13} />
              <span>New</span>
            </button>
          </div>

          {isCreatingCampaign && (
            <form
              onSubmit={handleCreateCampaign}
              className="p-3 rounded-lg bg-slate-950/90 border border-slate-800 space-y-2"
            >
              <input
                type="text"
                value={newCampaignName}
                onChange={(e) => setNewCampaignName(e.target.value)}
                placeholder="Campaign Name..."
                className="w-full px-2.5 py-1.5 rounded bg-slate-900 border border-slate-800 text-xs text-slate-100 placeholder-slate-500 outline-none focus:border-violet-500"
                autoFocus
              />
              <input
                type="text"
                value={newCampaignSetting}
                onChange={(e) => setNewCampaignSetting(e.target.value)}
                placeholder="World Setting (e.g. Cyberpunk, Fantasy)"
                className="w-full px-2.5 py-1.5 rounded bg-slate-900 border border-slate-800 text-xs text-slate-100 placeholder-slate-500 outline-none focus:border-violet-500"
              />
              <div className="flex items-center justify-end gap-1.5 pt-1">
                <button
                  type="button"
                  onClick={() => setIsCreatingCampaign(false)}
                  className="px-2.5 py-1 rounded text-xs text-slate-400 hover:text-slate-200 cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="px-3 py-1 rounded bg-violet-600 hover:bg-violet-500 text-white text-xs font-medium cursor-pointer"
                >
                  Create
                </button>
              </div>
            </form>
          )}

          <div className="space-y-1 max-h-52 overflow-y-auto pr-0.5">
            {projects.map((proj) => {
              const isSelected = proj.id === activeProject.id;
              return (
                <div
                  key={proj.id}
                  className={`group flex items-center justify-between px-2.5 py-2 rounded-lg text-xs transition-colors ${
                    isSelected
                      ? "bg-slate-950/90 text-slate-100 border border-slate-700/80"
                      : "text-slate-400 hover:text-slate-200 hover:bg-slate-800/40 border border-transparent"
                  }`}
                >
                  <button
                    type="button"
                    onClick={() => {
                      selectProject(proj.id);
                      if (typeof window !== "undefined" && window.innerWidth < 768) {
                        setIsLeftRailCollapsed(true);
                      }
                    }}
                    className="flex-1 text-left truncate cursor-pointer pr-2"
                  >
                    <div className="font-medium truncate">{proj.name}</div>
                    <div className="text-[11px] text-slate-500 truncate">
                      {proj.setting || "Custom World"}
                    </div>
                  </button>

                  <div className="flex items-center gap-1 opacity-100 md:opacity-0 md:group-hover:opacity-100 transition-opacity shrink-0">
                    <button
                      type="button"
                      onClick={() => duplicateProject(proj.id)}
                      className="p-1 rounded text-slate-400 hover:text-slate-100 hover:bg-slate-800 cursor-pointer"
                      title="Duplicate Campaign"
                    >
                      <Copy size={12} />
                    </button>
                    {projects.length > 1 && (
                      <button
                        type="button"
                        onClick={() =>
                          confirmDeleteId === proj.id
                            ? (deleteProject(proj.id), setConfirmDeleteId(null))
                            : setConfirmDeleteId(proj.id)
                        }
                        className={`p-1 rounded cursor-pointer ${
                          confirmDeleteId === proj.id
                            ? "bg-red-600 text-white"
                            : "text-slate-400 hover:text-red-400 hover:bg-slate-800"
                        }`}
                        title={confirmDeleteId === proj.id ? "Click again to confirm delete" : "Delete Campaign"}
                      >
                        <Trash2 size={12} />
                      </button>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        </div>

        <div className="h-px bg-slate-800/80" />

        {/* Section 3: Active Scene Roster (Live Narrative Snapshot) */}
        <div className="space-y-2">
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold text-slate-300">Active Scene Roster</span>
            <button
              type="button"
              onClick={() => {
                setActiveView("codex");
                if (typeof window !== "undefined" && window.innerWidth < 768) {
                  setIsLeftRailCollapsed(true);
                }
              }}
              className="text-[11px] text-violet-400 hover:text-violet-300 cursor-pointer"
            >
              Codex
            </button>
          </div>

          {sceneRosterItems.length === 0 ? (
            <div className="p-3 rounded-lg bg-slate-950/50 border border-slate-800/70 text-xs text-slate-400 space-y-2">
              <p>No active Scene entities yet.</p>
              <button
                type="button"
                onClick={() => {
                  setActiveView("codex");
                  if (typeof window !== "undefined" && window.innerWidth < 768) {
                    setIsLeftRailCollapsed(true);
                  }
                }}
                className="text-violet-400 hover:text-violet-300 font-medium cursor-pointer"
              >
                + Add Entry in Codex
              </button>
            </div>
          ) : (
            <div className="space-y-1 max-h-48 overflow-y-auto pr-0.5">
              {sceneRosterItems.slice(0, 10).map(({ char, isPc, weightPct }) => {
                return (
                  <div
                    key={char.id}
                    className="flex items-center justify-between px-2.5 py-1.5 rounded-lg bg-slate-950/60 border border-slate-800/70 text-xs"
                  >
                    <button
                      type="button"
                      onClick={() => {
                        inspectEntityInCodex(char.id);
                        if (typeof window !== "undefined" && window.innerWidth < 768) {
                          setIsLeftRailCollapsed(true);
                        }
                      }}
                      className="flex-1 text-left truncate pr-2 hover:text-violet-300 transition-colors cursor-pointer"
                    >
                      <span className="font-medium text-slate-200">{char.name}</span>
                      <span className="text-slate-500"> · </span>
                      <span className="text-[11px] text-slate-400">
                        {isPc
                          ? "PC"
                          : char.type === "companion"
                            ? "Companion"
                            : char.type === "location"
                              ? "Scene"
                              : char.role || "NPC"}
                      </span>
                    </button>

                    <span
                      className={`text-[10px] font-mono-tabular shrink-0 ${
                        isPc || weightPct >= 70
                          ? "text-emerald-400"
                          : weightPct > 0
                            ? "text-amber-400"
                            : "text-slate-500"
                      }`}
                    >
                      {isPc ? "PC" : weightPct > 0 ? `${weightPct}%` : "Codex"}
                    </span>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </div>

      {/* Bottom Persistence & Backup Bar */}
      <div className="p-3 border-t border-slate-800/80 bg-slate-950/60 space-y-2.5">
        <div className="flex items-center justify-between text-[11px] text-slate-400">
          <span>
            Cloud:{" "}
            <strong className="text-slate-200 font-medium">
              {syncStatus === "synced"
                ? "Live Synced"
                : syncStatus === "syncing"
                ? "Syncing..."
                : user
                ? "Connecting..."
                : "Sign In Required"}
            </strong>
          </span>
          {lastSyncedAt && <span className="font-mono-tabular">{lastSyncedAt}</span>}
        </div>

        <div className="flex items-center gap-1.5">
          <button
            type="button"
            onClick={handleExportCampaignJson}
            className="flex-1 flex items-center justify-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-slate-900 hover:bg-slate-800 border border-slate-800 text-xs text-slate-300 transition-colors cursor-pointer whitespace-nowrap"
          >
            <Download size={12} />
            <span>Export JSON</span>
          </button>
          <label className="flex-1 flex items-center justify-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-slate-900 hover:bg-slate-800 border border-slate-800 text-xs text-slate-300 transition-colors cursor-pointer whitespace-nowrap">
            <Upload size={12} />
            <span>Import</span>
            <input
              type="file"
              accept=".json"
              onChange={handleImportCampaignJson}
              className="hidden"
            />
          </label>
        </div>

        {user && (
          <div className="flex items-center justify-between pt-1 border-t border-slate-800/60 text-[11px] text-slate-400">
            <span className="truncate max-w-[150px]">{user.email || user.displayName}</span>
            <button
              type="button"
              onClick={signOutUser}
              className="flex items-center gap-1 text-slate-400 hover:text-slate-200 cursor-pointer"
            >
              <LogOut size={11} />
              <span>Sign Out</span>
            </button>
          </div>
        )}
      </div>
    </aside>
    </div>
  );
};
