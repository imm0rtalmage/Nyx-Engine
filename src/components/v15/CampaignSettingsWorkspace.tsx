import React, { useState } from "react";
import { useCampaignStore } from "../../store/CampaignStore";
import { THEME_PRESETS, BUBBLE_STYLE_PRESETS } from "../../utils/themes";
import { separateTriviaFromWorldSetting } from "../../lib/narratorPromptEngine";
import {
  Settings,
  CheckSquare,
  StickyNote,
  Database,
  Plus,
  Trash2,
  Check,
  RefreshCw,
  Download,
  Sparkles,
  Sliders,
} from "lucide-react";

type SettingsSection = "general" | "notes_tasks" | "rag_memory" | "storage_sync";

export const CampaignSettingsWorkspace: React.FC = () => {
  const {
    projects,
    activeProject,
    updateActiveProject,
    createProject,
    duplicateProject,
    deleteProject,
    messages,
    characters,
    loreSources,
    notes,
    setNotes,
    tasks,
    setTasks,
    user,
    syncStatus,
    lastSyncedAt,
    signInWithGoogle,
    openRightDrawerWithTab,
    showToast,
  } = useCampaignStore();

  const [activeSection, setActiveSection] = useState<SettingsSection>("general");
  const [newNoteTitle, setNewNoteTitle] = useState("");
  const [newNoteContent, setNewNoteContent] = useState("");
  const [newTaskText, setNewTaskText] = useState("");

  const handleAddNote = () => {
    if (!newNoteTitle.trim() && !newNoteContent.trim()) return;
    const note = {
      id: `note-${Date.now()}`,
      title: newNoteTitle.trim() || "Campaign Note",
      content: newNoteContent.trim(),
      updatedAt: new Date().toISOString(),
    };
    setNotes((prev) => [note, ...prev]);
    setNewNoteTitle("");
    setNewNoteContent("");
    showToast("Note Saved", "Added note to DM Scratchpad.", "success");
  };

  const handleDeleteNote = (id: string) => {
    setNotes((prev) => prev.filter((n) => n.id !== id));
  };

  const handleAddTask = () => {
    if (!newTaskText.trim()) return;
    const task = {
      id: `task-${Date.now()}`,
      text: newTaskText.trim(),
      completed: false,
    };
    setTasks((prev) => [task, ...prev]);
    setNewTaskText("");
  };

  const handleToggleTask = (id: string) => {
    setTasks((prev) =>
      prev.map((t) => (t.id === id ? { ...t, completed: !t.completed } : t))
    );
  };

  const handleDeleteTask = (id: string) => {
    setTasks((prev) => prev.filter((t) => t.id !== id));
  };

  const handleExportFullBackup = () => {
    const payload = {
      version: "1.5",
      exportedAt: new Date().toISOString(),
      project: activeProject,
      messages,
      characters,
      notes,
      tasks,
    };
    const blob = new Blob([JSON.stringify(payload, null, 2)], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `${activeProject.name.toLowerCase().replace(/[^a-z0-9]+/g, "-")}-full-backup.json`;
    a.click();
    URL.revokeObjectURL(url);
    showToast("Archive Exported", "Full campaign backup saved to JSON.", "success");
  };

  return (
    <div className="flex-1 flex flex-col h-full bg-[#090D16] text-slate-100 overflow-hidden">
      {/* Sub-header */}
      <div className="px-3 sm:px-6 py-2.5 sm:py-3 border-b border-slate-800/80 bg-slate-900/40 flex flex-col lg:flex-row lg:items-center justify-between gap-2.5 shrink-0">
        <div className="flex items-center gap-2 sm:gap-3 min-w-0">
          <Settings className="w-4 h-4 text-violet-400 shrink-0" />
          <h1 className="text-sm font-semibold text-slate-100 tracking-tight truncate">
            Campaign Settings & Studio Scratchpad
          </h1>
          <span className="text-slate-700 hidden sm:inline">·</span>
          <span className="text-xs text-slate-400 truncate hidden sm:inline">{activeProject.name}</span>
        </div>

        <div className="grid grid-cols-2 sm:flex items-center gap-1 bg-slate-950 border border-slate-800/80 rounded-lg p-1 w-full lg:w-auto">
          <button
            onClick={() => setActiveSection("general")}
            className={`px-2.5 sm:px-3 py-1.5 sm:py-1 rounded-md text-[11px] sm:text-xs font-medium transition-colors flex items-center justify-center gap-1.5 ${
              activeSection === "general"
                ? "bg-violet-600 text-white"
                : "text-slate-400 hover:text-slate-200"
            }`}
          >
            <Sliders className="w-3.5 h-3.5 shrink-0" />
            <span className="truncate">Campaign & Engine</span>
          </button>
          <button
            onClick={() => setActiveSection("notes_tasks")}
            className={`px-2.5 sm:px-3 py-1.5 sm:py-1 rounded-md text-[11px] sm:text-xs font-medium transition-colors flex items-center justify-center gap-1.5 ${
              activeSection === "notes_tasks"
                ? "bg-violet-600 text-white"
                : "text-slate-400 hover:text-slate-200"
            }`}
          >
            <StickyNote className="w-3.5 h-3.5 shrink-0" />
            <span className="truncate">
              Scratchpad ({notes.length + tasks.filter((t) => !t.completed).length})
            </span>
          </button>
          <button
            onClick={() => setActiveSection("rag_memory")}
            className={`px-2.5 sm:px-3 py-1.5 sm:py-1 rounded-md text-[11px] sm:text-xs font-medium transition-colors flex items-center justify-center gap-1.5 ${
              activeSection === "rag_memory"
                ? "bg-violet-600 text-white"
                : "text-slate-400 hover:text-slate-200"
            }`}
          >
            <Sparkles className="w-3.5 h-3.5 shrink-0" />
            <span className="truncate">RAG & Continuity</span>
          </button>
          <button
            onClick={() => setActiveSection("storage_sync")}
            className={`px-2.5 sm:px-3 py-1.5 sm:py-1 rounded-md text-[11px] sm:text-xs font-medium transition-colors flex items-center justify-center gap-1.5 ${
              activeSection === "storage_sync"
                ? "bg-violet-600 text-white"
                : "text-slate-400 hover:text-slate-200"
            }`}
          >
            <Database className="w-3.5 h-3.5 shrink-0" />
            <span className="truncate">Persistence & Cloud</span>
          </button>
        </div>
      </div>

      <div className="flex-1 w-full overflow-y-auto p-3 sm:p-6">
        <div className="w-full max-w-none space-y-6">
          {activeSection === "general" && (
            <div className="space-y-6">
              <div className="bg-slate-900/50 border border-slate-800/80 rounded-xl p-4 sm:p-6 space-y-5">
                <div>
                  <h2 className="text-sm font-semibold text-slate-100">
                    Campaign Identity & Storyteller Model
                  </h2>
                  <p className="text-xs text-slate-400 mt-0.5">
                    Configure default generation models, thinking budgets, and visual theme presets.
                  </p>
                </div>

                <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                  <div>
                    <label className="block text-xs text-slate-400 mb-1.5">Campaign Title</label>
                    <input
                      type="text"
                      value={activeProject.name}
                      onChange={(e) => updateActiveProject({ name: e.target.value })}
                      className="w-full bg-slate-950 border border-slate-800 rounded-lg px-3 py-2 text-sm text-slate-100 focus:outline-none focus:border-violet-500/60"
                    />
                  </div>

                  <div>
                    <label className="block text-xs text-slate-400 mb-1.5">
                      Primary Storyteller Model
                    </label>
                    <select
                      value={
                        activeProject.selectedModel?.includes("hydrogen")
                          ? "gemini-4-hydrogen"
                          : activeProject.selectedModel?.includes("neon") ||
                              activeProject.selectedModel?.includes("argon")
                            ? "gemini-4-neon"
                            : activeProject.selectedModel?.includes("3.5")
                              ? "gemini-3.5-flash"
                              : activeProject.selectedModel?.includes("3.8") ||
                                  activeProject.selectedModel?.includes("3-flash") ||
                                  activeProject.selectedModel?.includes("3.0")
                                ? "gemini-3.8-flash"
                                : "gemini-4-hydrogen"
                      }
                      onChange={(e) => updateActiveProject({ selectedModel: e.target.value })}
                      className="w-full bg-slate-950 border border-slate-800 rounded-lg px-3 py-2 text-sm text-slate-100 focus:outline-none focus:border-violet-500/60"
                    >
                      <option value="gemini-4-hydrogen">Gemini 4.0 Hydrogen — Free Tier (gemini-4-hydrogen)</option>
                      <option value="gemini-3.8-flash">Gemini 3.8 Flash (gemini-3.8-flash)</option>
                      <option value="gemini-3.5-flash">Gemini 3.5 Flash (gemini-3.5-flash)</option>
                      <option value="gemini-4-neon">Gemini 4.0 Neon (gemini-4-neon)</option>
                    </select>
                  </div>

                  <div>
                    <label className="block text-xs text-slate-400 mb-1.5">
                      Default Reasoning Depth
                    </label>
                    <select
                      value={activeProject.thinkingLevel || "Medium"}
                      onChange={(e) =>
                        updateActiveProject({
                          thinkingLevel: e.target.value as "Low" | "Medium" | "High",
                        })
                      }
                      className="w-full bg-slate-950 border border-slate-800 rounded-lg px-3 py-2 text-sm text-slate-100 focus:outline-none focus:border-violet-500/60"
                    >
                      <option value="Low">Low (Fastest turnaround)</option>
                      <option value="Medium">Medium (Balanced continuity & speed)</option>
                      <option value="High">High (Deep multi-character reasoning)</option>
                    </select>
                  </div>

                  <div>
                    <label className="block text-xs text-slate-400 mb-1.5">
                      Narrative Bubble Preset
                    </label>
                    <select
                      value={activeProject.chatBubbleStyle || "glass"}
                      onChange={(e) => updateActiveProject({ chatBubbleStyle: e.target.value })}
                      className="w-full bg-slate-950 border border-slate-800 rounded-lg px-3 py-2 text-sm text-slate-100 focus:outline-none focus:border-violet-500/60"
                    >
                      {Object.values(BUBBLE_STYLE_PRESETS).map((preset) => (
                        <option key={preset.id} value={preset.id}>
                          {preset.name}
                        </option>
                      ))}
                    </select>
                  </div>
                </div>

                <div>
                  <label className="block text-xs text-slate-400 mb-2">Studio Theme Accent</label>
                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
                    {Object.values(THEME_PRESETS).map((theme) => (
                      <button
                        key={theme.id}
                        onClick={() => updateActiveProject({ themeId: theme.id })}
                        className={`px-3 py-2 rounded-lg border text-left text-xs font-medium transition-colors ${
                          (activeProject.themeId || "slate") === theme.id
                            ? "bg-violet-950/40 border-violet-500/60 text-violet-200"
                            : "bg-slate-950 border-slate-800/80 text-slate-400 hover:text-slate-200"
                        }`}
                      >
                        {theme.name}
                      </button>
                    ))}
                  </div>
                </div>
              </div>

              {/* Core World Setting vs. Past Session Trivia Safeguard */}
              <div className="bg-slate-900/50 border border-slate-800/80 rounded-xl p-6 space-y-5">
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div>
                    <h2 className="text-sm font-semibold text-slate-100">
                      World Architecture vs. Past Session Trivia
                    </h2>
                    <p className="text-xs text-slate-400 mt-0.5">
                      Separate foundational world rules and immediate scene state from past conversation topics so NPCs never bring up out-of-scene trivia unprompted.
                    </p>
                  </div>
                  <button
                    onClick={() => {
                      const res = separateTriviaFromWorldSetting(
                        activeProject.setting,
                        activeProject.persistentContext,
                        activeProject.pastSessionTrivia
                      );
                      updateActiveProject({
                        setting: res.cleanSetting || activeProject.name,
                        persistentContext: res.cleanPersistentContext,
                        pastSessionTrivia: res.pastSessionTrivia,
                      });
                      showToast(
                        res.extractedCount > 0
                          ? `Separated ${res.extractedCount} past trivia item${res.extractedCount === 1 ? "" : "s"} into Silent Background Truth.`
                          : "Core World Setting is already clean of conversational trivia.",
                        "success"
                      );
                    }}
                    className="px-3 py-1.5 rounded-lg bg-slate-950 hover:bg-slate-800 text-violet-300 border border-violet-500/30 text-xs font-medium transition-colors"
                  >
                    Separate Past Trivia from Core Setting
                  </button>
                </div>

                <div className="space-y-4">
                  <div>
                    <label className="block text-xs font-medium text-slate-300 mb-1">
                      Core World Setting & Architecture (Always Active)
                    </label>
                    <p className="text-[11px] text-slate-500 mb-1.5">
                      Foundational universe rules, household structure, and physical setting. Keep free of one-off conversation topics.
                    </p>
                    <textarea
                      rows={2}
                      value={activeProject.setting || ""}
                      onChange={(e) => updateActiveProject({ setting: e.target.value })}
                      placeholder="e.g. AU Huntsville Alabama · Modern Architectural Estate"
                      className="w-full bg-slate-950 border border-slate-800 rounded-lg px-3 py-2 text-xs text-slate-100 leading-relaxed focus:outline-none focus:border-violet-500/60 resize-y"
                    />
                  </div>

                  <div>
                    <label className="block text-xs font-medium text-slate-300 mb-1">
                      Immediate Scene State & Grounding (Pinned to Current Scene)
                    </label>
                    <p className="text-[11px] text-slate-500 mb-1.5">
                      Current location, time of day, physical weather, and active situation right now.
                    </p>
                    <textarea
                      rows={3}
                      value={activeProject.persistentContext || ""}
                      onChange={(e) => updateActiveProject({ persistentContext: e.target.value })}
                      placeholder="Current room/location, time of day, who is physically present, and active scene tension..."
                      className="w-full bg-slate-950 border border-slate-800 rounded-lg px-3 py-2 text-xs text-slate-100 leading-relaxed focus:outline-none focus:border-violet-500/60 resize-y"
                    />
                  </div>

                  <div>
                    <label className="block text-xs font-medium text-slate-300 mb-1">
                      Past Session Trivia & Episodic Archive (Silent Background Truth)
                    </label>
                    <p className="text-[11px] text-slate-500 mb-1.5">
                      Mentioned topics from earlier sessions, minor personal trivia, or past banter. Held silently in reserve and only referenced when the current turn explicitly brings up that topic.
                    </p>
                    <textarea
                      rows={3}
                      value={activeProject.pastSessionTrivia || ""}
                      onChange={(e) => updateActiveProject({ pastSessionTrivia: e.target.value })}
                      placeholder="Past conversation topics, minor medical/domestic trivia, or resolved side banter..."
                      className="w-full bg-slate-950 border border-slate-800 rounded-lg px-3 py-2 text-xs text-slate-300 leading-relaxed focus:outline-none focus:border-violet-500/60 resize-y"
                    />
                  </div>
                </div>
              </div>

              {/* Campaign Roster Management */}
              <div className="bg-slate-900/50 border border-slate-800/80 rounded-xl p-6 space-y-4">
                <div className="flex items-center justify-between">
                  <div>
                    <h2 className="text-sm font-semibold text-slate-100">All Campaigns</h2>
                    <p className="text-xs text-slate-400 mt-0.5">
                      Manage, duplicate, or create campaigns across your studio workspace.
                    </p>
                  </div>
                  <div className="flex items-center gap-2">
                    <button
                      onClick={() => duplicateProject(activeProject.id)}
                      className="px-3 py-1.5 rounded-lg bg-slate-950 hover:bg-slate-800 text-slate-300 border border-slate-800 text-xs font-medium transition-colors"
                    >
                      Duplicate Active
                    </button>
                    <button
                      onClick={() => createProject()}
                      className="px-3 py-1.5 rounded-lg bg-violet-600 hover:bg-violet-500 text-white text-xs font-medium transition-colors flex items-center gap-1.5"
                    >
                      <Plus className="w-3.5 h-3.5" />
                      New Campaign
                    </button>
                  </div>
                </div>

                <div className="divide-y divide-slate-800/60 border border-slate-800/80 rounded-lg overflow-hidden bg-slate-950/60">
                  {projects.map((proj) => (
                    <div
                      key={proj.id}
                      className="px-4 py-3 flex items-center justify-between text-xs"
                    >
                      <div>
                        <span className="font-medium text-slate-200">{proj.name}</span>
                        {proj.id === activeProject.id && (
                          <span className="ml-2 text-violet-400 font-medium">· Active</span>
                        )}
                        <div className="text-[11px] text-slate-500 mt-0.5">
                          Model: {proj.selectedModel || "gemini-3.8-flash"} · Perspective:{" "}
                          {proj.narrativePerspective === "second_person" ? "2nd Person" : "3rd Person"}
                        </div>
                      </div>
                      {projects.length > 1 && (
                        <button
                          onClick={() => deleteProject(proj.id)}
                          className="p-1.5 rounded text-slate-500 hover:text-rose-400 transition-colors"
                          title="Delete campaign"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      )}
                    </div>
                  ))}
                </div>
              </div>
            </div>
          )}

          {activeSection === "notes_tasks" && (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
              {/* Scratchpad Notes */}
              <div className="bg-slate-900/50 border border-slate-800/80 rounded-xl p-5 flex flex-col space-y-4">
                <div>
                  <h2 className="text-sm font-semibold text-slate-100 flex items-center gap-2">
                    <StickyNote className="w-4 h-4 text-violet-400" />
                    DM Scratchpad Notes
                  </h2>
                  <p className="text-xs text-slate-400 mt-0.5">
                    Jot down plot hooks, mysteries, or session reminders.
                  </p>
                </div>

                <div className="space-y-2 bg-slate-950 border border-slate-800/80 rounded-lg p-3">
                  <input
                    type="text"
                    value={newNoteTitle}
                    onChange={(e) => setNewNoteTitle(e.target.value)}
                    placeholder="Note title..."
                    className="w-full bg-transparent text-xs font-medium text-slate-100 placeholder:text-slate-500 focus:outline-none"
                  />
                  <textarea
                    value={newNoteContent}
                    onChange={(e) => setNewNoteContent(e.target.value)}
                    rows={3}
                    placeholder="Write scratchpad note..."
                    className="w-full bg-transparent text-xs text-slate-300 placeholder:text-slate-600 focus:outline-none resize-none"
                  />
                  <div className="flex justify-end pt-1">
                    <button
                      onClick={handleAddNote}
                      disabled={!newNoteTitle.trim() && !newNoteContent.trim()}
                      className="px-3 py-1 rounded bg-violet-600 hover:bg-violet-500 disabled:opacity-40 text-white text-xs font-medium transition-colors"
                    >
                      Save Note
                    </button>
                  </div>
                </div>

                <div className="space-y-2.5 max-h-96 overflow-y-auto">
                  {notes.length === 0 ? (
                    <div className="text-center py-8 text-xs text-slate-500">
                      No scratchpad notes yet.
                    </div>
                  ) : (
                    notes.map((n) => (
                      <div
                        key={n.id}
                        className="p-3 rounded-lg bg-slate-950/90 border border-slate-800/80 space-y-1"
                      >
                        <div className="flex items-center justify-between">
                          <span className="text-xs font-semibold text-slate-200">{n.title}</span>
                          <button
                            onClick={() => handleDeleteNote(n.id)}
                            className="text-slate-500 hover:text-rose-400"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                        <p className="text-xs text-slate-300 whitespace-pre-wrap leading-relaxed">
                          {n.content}
                        </p>
                      </div>
                    ))
                  )}
                </div>
              </div>

              {/* Quest & Session Checklist */}
              <div className="bg-slate-900/50 border border-slate-800/80 rounded-xl p-5 flex flex-col space-y-4">
                <div>
                  <h2 className="text-sm font-semibold text-slate-100 flex items-center gap-2">
                    <CheckSquare className="w-4 h-4 text-emerald-400" />
                    Active Threads & Objectives
                  </h2>
                  <p className="text-xs text-slate-400 mt-0.5">
                    Track open quests, unresolved plot threads, and world triggers.
                  </p>
                </div>

                <div className="flex items-center gap-2">
                  <input
                    type="text"
                    value={newTaskText}
                    onChange={(e) => setNewTaskText(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === "Enter") handleAddTask();
                    }}
                    placeholder="Add objective or quest thread..."
                    className="flex-1 bg-slate-950 border border-slate-800 rounded-lg px-3 py-2 text-xs text-slate-100 focus:outline-none focus:border-violet-500/60"
                  />
                  <button
                    onClick={handleAddTask}
                    disabled={!newTaskText.trim()}
                    className="px-3 py-2 rounded-lg bg-violet-600 hover:bg-violet-500 disabled:opacity-40 text-white text-xs font-medium transition-colors"
                  >
                    Add
                  </button>
                </div>

                <div className="space-y-1.5 max-h-96 overflow-y-auto">
                  {tasks.length === 0 ? (
                    <div className="text-center py-8 text-xs text-slate-500">
                      No active quest threads recorded.
                    </div>
                  ) : (
                    tasks.map((t) => (
                      <div
                        key={t.id}
                        className="px-3 py-2.5 rounded-lg bg-slate-950/90 border border-slate-800/80 flex items-center justify-between gap-2"
                      >
                        <button
                          onClick={() => handleToggleTask(t.id)}
                          className="flex items-center gap-2.5 text-left flex-1 min-w-0"
                        >
                          <div
                            className={`w-4 h-4 rounded border flex items-center justify-center shrink-0 ${
                              t.completed
                                ? "bg-emerald-600 border-emerald-500 text-white"
                                : "border-slate-700"
                            }`}
                          >
                            {t.completed && <Check className="w-3 h-3" />}
                          </div>
                          <span
                            className={`text-xs truncate ${
                              t.completed ? "line-through text-slate-500" : "text-slate-200"
                            }`}
                          >
                            {t.text}
                          </span>
                        </button>
                        <button
                          onClick={() => handleDeleteTask(t.id)}
                          className="text-slate-500 hover:text-rose-400 shrink-0"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    ))
                  )}
                </div>
              </div>
            </div>
          )}

          {activeSection === "rag_memory" && (
            <div className="bg-slate-900/50 border border-slate-800/80 rounded-xl p-6 space-y-5">
              <div>
                <h2 className="text-sm font-semibold text-slate-100">
                  Rolling RAG Memory Anchor & Sliding Context Window
                </h2>
                <p className="text-xs text-slate-400 mt-0.5">
                  Configure how Nyx compresses older narrative turns into long-term memory anchors.
                </p>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <div className="p-4 rounded-xl bg-slate-950 border border-slate-800/80 flex items-center justify-between">
                  <div>
                    <div className="text-xs font-medium text-slate-200">
                      Strict Player Agency Protection
                    </div>
                    <div className="text-[11px] text-slate-400 mt-0.5">
                      Prevents Nyx from speaking for or assuming actions of your Player Character.
                    </div>
                  </div>
                  <input
                    type="checkbox"
                    checked={activeProject.strictPlayerAgency !== false}
                    onChange={(e) =>
                      updateActiveProject({ strictPlayerAgency: e.target.checked })
                    }
                    className="w-4 h-4 accent-violet-500"
                  />
                </div>

                <div className="p-4 rounded-xl bg-slate-950 border border-slate-800/80">
                  <div className="flex items-center justify-between mb-1">
                    <span className="text-xs font-medium text-slate-200">
                      Sliding Recent Memory Window
                    </span>
                    <span className="text-xs font-mono tabular-nums text-violet-300">
                      Last {activeProject.slidingContextTurns || 14} turns
                    </span>
                  </div>
                  <input
                    type="range"
                    min={4}
                    max={30}
                    step={2}
                    value={activeProject.slidingContextTurns || 14}
                    onChange={(e) =>
                      updateActiveProject({ slidingContextTurns: Number(e.target.value) })
                    }
                    className="w-full accent-violet-500"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs text-slate-400 mb-1.5">
                  Rolling RAG Memory Anchor (Injected into Storyteller Context)
                </label>
                <textarea
                  value={activeProject.ragSummary || ""}
                  onChange={(e) => updateActiveProject({ ragSummary: e.target.value })}
                  rows={8}
                  placeholder="Rolling summary of previous chapters, key decisions, and world state changes..."
                  className="w-full bg-slate-950 border border-slate-800 rounded-xl p-3.5 text-xs text-slate-200 leading-relaxed focus:outline-none focus:border-violet-500/60"
                />
              </div>

              <div className="pt-2 border-t border-slate-800/80 flex flex-wrap items-center justify-between gap-3">
                <div>
                  <div className="text-xs font-semibold text-slate-200">
                    7-Pillar RAG, Author Style & Character Voice Drift Suite
                  </div>
                  <div className="text-[11px] text-slate-400">
                    Inspect chunk coverage, probe retrieval hits, and audit prose for author style or character voice drift.
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => openRightDrawerWithTab("context")}
                  className="px-3.5 py-2 rounded-lg bg-violet-600 hover:bg-violet-500 text-white text-xs font-medium transition-colors shrink-0 cursor-pointer"
                >
                  Open Diagnostic Suite in HUD
                </button>
              </div>
            </div>
          )}

          {activeSection === "storage_sync" && (
            <div className="bg-slate-900/50 border border-slate-800/80 rounded-xl p-4 sm:p-6 space-y-5">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <h2 className="text-sm font-semibold text-slate-100">
                    Centralized Persistence & Cloud Firestore Sync
                  </h2>
                  <p className="text-xs text-slate-400 mt-0.5">
                    Every turn and codex update writes immediately to local storage and syncs automatically to Cloud Firestore.
                  </p>
                </div>
                <button
                  onClick={handleExportFullBackup}
                  className="px-3.5 py-2 rounded-lg bg-slate-950 hover:bg-slate-800 text-slate-200 border border-slate-800 text-xs font-medium transition-colors flex items-center gap-1.5"
                >
                  <Download className="w-3.5 h-3.5 text-violet-400" />
                  Export Full JSON Backup
                </button>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                <div className="p-4 rounded-xl bg-slate-950 border border-slate-800/80">
                  <div className="text-xs text-slate-400">Sync Status</div>
                  <div className="text-sm font-semibold text-slate-100 mt-1 capitalize">
                    {syncStatus}
                  </div>
                  {lastSyncedAt && (
                    <div className="text-[11px] font-mono tabular-nums text-slate-500 mt-1">
                      Last synced: {lastSyncedAt}
                    </div>
                  )}
                </div>

                <div className="p-4 rounded-xl bg-slate-950 border border-slate-800/80">
                  <div className="text-xs text-slate-400">Authenticated Account</div>
                  <div className="text-sm font-semibold text-slate-100 mt-1 truncate">
                    {user ? user.email || user.displayName || "Signed In" : "Local Offline Mode"}
                  </div>
                  <div className="text-[11px] text-slate-500 mt-1">
                    {user ? "Live Cloud Firestore Sync Active" : "Sign in to enable live Cloud Sync"}
                  </div>
                </div>

                <div className="p-4 rounded-xl bg-slate-950 border border-slate-800/80">
                  <div className="text-xs text-slate-400">Active Campaign Footprint</div>
                  <div className="text-sm font-mono tabular-nums font-semibold text-slate-100 mt-1">
                    {messages.length} turns · {characters.length} codex entries
                  </div>
                  <div className="text-[11px] text-slate-500 mt-1">
                    {loreSources.length} grounded sources
                  </div>
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-2.5 pt-2">
                {!user && (
                  <button
                    onClick={signInWithGoogle}
                    className="px-4 py-2 rounded-lg bg-violet-600 hover:bg-violet-500 text-white text-xs font-medium transition-colors"
                  >
                    Sign In with Google to Enable Live Cloud Sync
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => openRightDrawerWithTab("context")}
                  className="px-4 py-2 rounded-lg bg-slate-950 hover:bg-slate-800 text-slate-200 border border-slate-800 text-xs font-medium transition-colors cursor-pointer"
                >
                  Open 7-Pillar Wiring & Cloud Diagnostic
                </button>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
