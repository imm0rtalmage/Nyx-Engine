import React, { useState, useMemo, useEffect } from "react";
import { useCampaignStore } from "../../store/CampaignStore";
import { CharacterProfile, RelationshipTrack } from "../../types";
import { useLoreStore, LoreFact } from "../../data/loreStore";
import { safeFetchJson } from "../../utils/apiClient";
import { isPlaceholderEntityName } from "../../lib/nyxLoreEngine";
import {
  Plus,
  Search,
  Trash2,
  Check,
  RefreshCw,
  BookOpen,
  Users,
  Shield,
  MapPin,
  Compass,
  Wrench,
  ScrollText,
  Edit3,
  ChevronLeft,
  FolderDown
} from "lucide-react";
import { LoreDocImportModal } from "./LoreDocImportModal";

type EntityCategoryFilter =
  | "all"
  | "pc"
  | "companion"
  | "npc"
  | "location"
  | "faction"
  | "vehicle"
  | "equipment"
  | "chronicle";

type EditorSubTab = "identity" | "accuracy" | "relationships" | "canon_delta";

const ENTITY_CATEGORIES: { id: EntityCategoryFilter; label: string }[] = [
  { id: "all", label: "All Entries" },
  { id: "pc", label: "Protagonist (PC)" },
  { id: "companion", label: "Companions" },
  { id: "npc", label: "NPCs" },
  { id: "location", label: "Locations" },
  { id: "faction", label: "Factions" },
  { id: "vehicle", label: "Vehicles" },
  { id: "equipment", label: "Equipment" },
  { id: "chronicle", label: "Chronicles" }
];

export const LoreCodexWorkspace: React.FC = () => {
  const {
    activeProject,
    updateActiveProject,
    characters,
    upsertCharacter,
    bulkUpsertCharacters,
    deleteCharacterById,
    toggleEntityInScene,
    messages,
    selectedCodexEntityId,
    setSelectedCodexEntityId,
    addSyncLog,
    showToast
  } = useCampaignStore();

  const {
    facts,
    categories: factCategories,
    saveFact,
    deleteFact
  } = useLoreStore();

  const [codexMode, setCodexMode] = useState<"entities" | "facts">("entities");
  const [categoryFilter, setCategoryFilter] = useState<EntityCategoryFilter>("all");
  const [searchQuery, setSearchQuery] = useState("");
  const [editorTab, setEditorTab] = useState<EditorSubTab>("identity");

  // AI Generation / Canon Scan states
  const [aiConceptPrompt, setAiConceptPrompt] = useState("");
  const [isGeneratingEntity, setIsGeneratingEntity] = useState(false);
  const [isScanningLogDeltas, setIsScanningLogDeltas] = useState(false);
  const [isResearchingCanon, setIsResearchingCanon] = useState(false);
  const [isReconcilingDelta, setIsReconcilingDelta] = useState(false);

  // Fact Index states
  const [factCategoryFilter, setFactCategoryFilter] = useState<string>("all");
  const [editingFact, setEditingFact] = useState<Partial<LoreFact> | null>(null);
  const [isImportModalOpen, setIsImportModalOpen] = useState(false);

  // Draft Entity state in Split Editor
  const selectedEntity = useMemo(() => {
    if (!selectedCodexEntityId) return characters[0] || null;
    return characters.find((c) => c.id === selectedCodexEntityId) || characters[0] || null;
  }, [characters, selectedCodexEntityId]);

  const [draft, setDraft] = useState<CharacterProfile | null>(null);

  useEffect(() => {
    if (selectedEntity) {
      setDraft({ ...selectedEntity });
    } else {
      setDraft(null);
    }
  }, [selectedEntity]);

  const filteredEntities = useMemo(() => {
    return characters.filter((c) => {
      const resolvedType = c.type || (c.isPlayerCharacter ? "pc" : "npc");
      if (categoryFilter !== "all" && resolvedType !== categoryFilter) {
        return false;
      }
      if (!searchQuery.trim()) return true;
      const q = searchQuery.toLowerCase().trim();
      return (
        (c.name || "").toLowerCase().includes(q) ||
        (c.role || "").toLowerCase().includes(q) ||
        (c.factionName || "").toLowerCase().includes(q) ||
        (c.description || "").toLowerCase().includes(q)
      );
    });
  }, [characters, categoryFilter, searchQuery]);

  const filteredFacts = useMemo(() => {
    return facts.filter((f) => {
      if (factCategoryFilter !== "all" && f.category.toLowerCase() !== factCategoryFilter.toLowerCase()) {
        return false;
      }
      if (!searchQuery.trim()) return true;
      const q = searchQuery.toLowerCase().trim();
      return (
        f.fact.toLowerCase().includes(q) ||
        f.universe.toLowerCase().includes(q) ||
        f.tags.some((t) => t.toLowerCase().includes(q))
      );
    });
  }, [facts, factCategoryFilter, searchQuery]);

  const handleCreateNewEntity = () => {
    const defaultType = categoryFilter === "all" ? "npc" : categoryFilter;
    const newEntity: CharacterProfile = {
      id: `char-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      name: "New Codex Entry",
      role: defaultType === "pc" ? "Protagonist" : defaultType === "companion" ? "Companion" : "Notable Figure",
      portraitUrl: "",
      description: "",
      backstory: "",
      projectId: activeProject.id,
      type: defaultType,
      isPlayerCharacter: defaultType === "pc",
      isInScene: false,
      activationKeys: [],
      romanceTracks: []
    };
    upsertCharacter(newEntity);
    setSelectedCodexEntityId(newEntity.id);
    setEditorTab("identity");
    showToast("Entry Created", "Enter a name and details for your new Codex entry, then click Save.", "info");
  };

  const handleSaveDraft = (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    if (!draft || !draft.name.trim()) return;
    if (isPlaceholderEntityName(draft.name)) {
      showToast("Name Required", "Please give this Codex entry a real name before saving.", "error");
      return;
    }

    const updated: CharacterProfile = {
      ...draft,
      name: draft.name.trim(),
      isPlayerCharacter: draft.type === "pc"
    };
    upsertCharacter(updated);
    showToast("Codex Saved", `Saved changes to "${updated.name}".`, "success");
  };

  const handleAiGenerateEntity = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!aiConceptPrompt.trim() || isGeneratingEntity) return;
    setIsGeneratingEntity(true);
    try {
      const data = await safeFetchJson<any>("/api/ai-generate-character", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          prompt: aiConceptPrompt.trim(),
          setting: activeProject.setting,
          category: categoryFilter === "all" ? "npc" : categoryFilter,
          existingCharacters: characters
        })
      });

      const generated = data.character || data;
      if (generated && generated.name) {
        const newChar: CharacterProfile = {
          id: `char-${Date.now()}`,
          projectId: activeProject.id,
          name: generated.name,
          role: generated.role || "Generated Entry",
          type: generated.type || (categoryFilter === "all" ? "npc" : categoryFilter),
          isPlayerCharacter: generated.type === "pc",
          isInScene: Boolean(generated.isInScene),
          portraitUrl: generated.portraitUrl || "",
          description: generated.description || "",
          backstory: generated.backstory || "",
          factionName: generated.factionName || "",
          appearanceBuild: generated.appearanceBuild || "",
          distinguishingMarks: generated.distinguishingMarks || "",
          attireWardrobe: generated.attireWardrobe || "",
          voiceCadence: generated.voiceCadence || "",
          mannerisms: generated.mannerisms || "",
          temperament: generated.temperament || "",
          motivationsSecrets: generated.motivationsSecrets || "",
          tacticalStyle: generated.tacticalStyle || "",
          signatureItems: generated.signatureItems || "",
          activationKeys: Array.isArray(generated.activationKeys) ? generated.activationKeys : []
        };
        upsertCharacter(newChar);
        setSelectedCodexEntityId(newChar.id);
        setAiConceptPrompt("");
        showToast("Entity Generated", `Added "${newChar.name}" to your Lore Codex.`, "success");
      }
    } catch (err: any) {
      showToast("Generation Error", err?.message || "Could not generate codex entry.", "error");
    } finally {
      setIsGeneratingEntity(false);
    }
  };

  const handleScanAdventureLogDeltas = async () => {
    if (messages.length === 0) {
      showToast("No Log Turns", "Play or import adventure turns first to scan for canon deltas.", "info");
      return;
    }
    setIsScanningLogDeltas(true);
    try {
      const data = await safeFetchJson<any>("/api/canon/extract-from-logs", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          messages: messages.slice(-20),
          existingCharacters: characters,
          setting: activeProject.setting
        })
      });

      const extracted: CharacterProfile[] = Array.isArray(data.characters)
        ? data.characters
        : Array.isArray(data.entities)
        ? data.entities
        : [];

      if (extracted.length > 0) {
        bulkUpsertCharacters(extracted);
        addSyncLog("Canon Delta Studio", `Extracted/updated ${extracted.length} codex entries from adventure logs`, "success");
        showToast("Canon Delta Scan Complete", `Synced ${extracted.length} entities from recent turns.`, "success");
      } else {
        showToast("Scan Complete", "All codex entries are already aligned with recent turns.", "info");
      }
    } catch (err: any) {
      showToast("Delta Scan Error", err?.message || "Failed to scan logs for canon deltas.", "error");
    } finally {
      setIsScanningLogDeltas(false);
    }
  };

  const handleResearchCanonBaseline = async () => {
    if (!draft || isResearchingCanon) return;
    setIsResearchingCanon(true);
    try {
      const data = await safeFetchJson<any>("/api/canon/research", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          entityName: draft.name,
          setting: activeProject.setting,
          currentDescription: draft.description
        })
      });

      const summary = data.canonBaseline || data.summary || data.result || "";
      if (summary) {
        const nextDraft: CharacterProfile = {
          ...draft,
          canonSource: draft.canonSource || `${activeProject.setting} Canon Baseline`,
          description: draft.description
            ? `${draft.description}\n\n[Canon Baseline]:\n${summary}`
            : summary
        };
        setDraft(nextDraft);
        upsertCharacter(nextDraft);
        showToast("Canon Researched", `Updated baseline lore for "${draft.name}".`, "success");
      }
    } catch (err: any) {
      showToast("Canon Research Error", err?.message || "Could not research baseline canon.", "error");
    } finally {
      setIsResearchingCanon(false);
    }
  };

  const handleReconcileCanonDelta = async () => {
    if (!draft || isReconcilingDelta) return;
    setIsReconcilingDelta(true);
    try {
      const data = await safeFetchJson<any>("/api/canon/reconcile-delta", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          character: draft,
          messages: messages.slice(-20),
          setting: activeProject.setting
        })
      });

      const deltaText = data.canonDelta || data.delta || data.summary || "";
      if (deltaText) {
        const nextDraft: CharacterProfile = {
          ...draft,
          canonDelta: deltaText,
          timelineStage: data.timelineStage || draft.timelineStage || "Active Campaign Timeline"
        };
        setDraft(nextDraft);
        upsertCharacter(nextDraft);
        showToast("Canon Delta Reconciled", `Updated campaign divergence notes for "${draft.name}".`, "success");
      }
    } catch (err: any) {
      showToast("Reconcile Error", err?.message || "Could not reconcile canon delta.", "error");
    } finally {
      setIsReconcilingDelta(false);
    }
  };

  const addRelationshipTrack = () => {
    if (!draft) return;
    const newTrack: RelationshipTrack = {
      id: `rel-${Date.now()}`,
      npcName: "",
      relationshipStatus: "Neutral / Acquaintance",
      milestones: "",
      openness: ""
    };
    setDraft({
      ...draft,
      romanceTracks: [...(draft.romanceTracks || []), newTrack]
    });
  };

  const updateRelationshipTrack = (trackId: string, updates: Partial<RelationshipTrack>) => {
    if (!draft) return;
    setDraft({
      ...draft,
      romanceTracks: (draft.romanceTracks || []).map((t) =>
        t.id === trackId ? { ...t, ...updates } : t
      )
    });
  };

  const removeRelationshipTrack = (trackId: string) => {
    if (!draft) return;
    setDraft({
      ...draft,
      romanceTracks: (draft.romanceTracks || []).filter((t) => t.id !== trackId)
    });
  };

  const toggleUniverseIndexForCampaign = (catId: string) => {
    const current = Array.isArray(activeProject.activeFactIndexes)
      ? activeProject.activeFactIndexes
      : [];
    const exists = current.includes(catId);
    const next = exists ? current.filter((id) => id !== catId) : [...current, catId];
    updateActiveProject({ activeFactIndexes: next });
  };

  return (
    <div className="flex-1 w-full min-w-0 flex flex-col h-full bg-[#090d16] overflow-hidden">
      {/* Top Toolbar */}
      <div className="flex flex-wrap items-center justify-between gap-2.5 sm:gap-4 px-3 sm:px-6 py-2.5 sm:py-3 border-b border-slate-800/80 bg-[#0f172a]/70 shrink-0">
        <div className="flex flex-wrap items-center gap-2 sm:gap-3 w-full sm:w-auto">
          {/* Primary Codex Mode Switcher */}
          <div className="grid grid-cols-2 sm:flex items-center gap-1 p-1 bg-slate-950 border border-slate-800 rounded-lg w-full sm:w-auto">
            <button
              type="button"
              onClick={() => setCodexMode("entities")}
              className={`px-2.5 sm:px-3 py-1.5 rounded-md text-xs font-medium transition-colors cursor-pointer whitespace-nowrap text-center ${
                codexMode === "entities"
                  ? "bg-violet-600 text-white"
                  : "text-slate-400 hover:text-slate-200"
              }`}
            >
              Campaign Entities ({characters.length})
            </button>
            <button
              type="button"
              onClick={() => setCodexMode("facts")}
              className={`px-2.5 sm:px-3 py-1.5 rounded-md text-xs font-medium transition-colors cursor-pointer whitespace-nowrap text-center ${
                codexMode === "facts"
                  ? "bg-violet-600 text-white"
                  : "text-slate-400 hover:text-slate-200"
              }`}
            >
              Universe Fact Index ({facts.length})
            </button>
          </div>

          {/* Search Input */}
          <div className="flex items-center gap-2 px-3 py-1.5 rounded-lg bg-slate-950 border border-slate-800 w-full sm:w-64">
            <Search size={14} className="text-slate-400 shrink-0" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder={
                codexMode === "entities"
                  ? "Search characters, factions, locations..."
                  : "Search lore facts & tags..."
              }
              className="w-full bg-transparent text-xs text-slate-100 placeholder-slate-500 outline-none"
            />
          </div>
        </div>

        {/* Right Actions */}
        {codexMode === "entities" ? (
          <div className="flex flex-wrap items-center gap-1.5 sm:gap-2 w-full sm:w-auto">
            <button
              type="button"
              onClick={() => setIsImportModalOpen(true)}
              className="px-2.5 sm:px-3 py-1.5 rounded-lg bg-slate-900 hover:bg-slate-800 border border-violet-500/40 text-xs font-medium text-violet-200 hover:text-white flex items-center gap-1.5 transition-colors cursor-pointer whitespace-nowrap shadow-sm"
              title="Import lore documents from Google Drive or local files into campaign memory & codex"
            >
              <FolderDown size={13} className="text-violet-400" />
              <span>Import Lore</span>
            </button>

            <button
              type="button"
              disabled={isScanningLogDeltas}
              onClick={handleScanAdventureLogDeltas}
              className="px-2.5 sm:px-3 py-1.5 rounded-lg bg-slate-900 hover:bg-slate-800 border border-slate-800 text-xs font-medium text-slate-200 flex items-center gap-1.5 transition-colors cursor-pointer whitespace-nowrap"
            >
              <RefreshCw size={13} className={isScanningLogDeltas ? "animate-spin text-violet-400" : ""} />
              <span>{isScanningLogDeltas ? "Scanning..." : "Scan Log Deltas"}</span>
            </button>

            <button
              type="button"
              onClick={handleCreateNewEntity}
              className="px-3 sm:px-3.5 py-1.5 rounded-lg bg-violet-600 hover:bg-violet-500 text-white text-xs font-semibold flex items-center gap-1.5 transition-colors cursor-pointer whitespace-nowrap ml-auto sm:ml-0"
            >
              <Plus size={14} />
              <span>New Entity</span>
            </button>
          </div>
        ) : (
          <button
            type="button"
            onClick={() =>
              setEditingFact({
                id: `lore-custom-${Date.now()}`,
                category: factCategoryFilter === "all" ? "star-wars" : factCategoryFilter,
                universe: activeProject.setting || "Custom Universe",
                fact: "",
                tags: [],
                isCustom: true
              })
            }
            className="px-3.5 py-1.5 rounded-lg bg-violet-600 hover:bg-violet-500 text-white text-xs font-semibold flex items-center gap-1.5 transition-colors cursor-pointer whitespace-nowrap"
          >
            <Plus size={14} />
            <span>Add Lore Fact</span>
          </button>
        )}
      </div>

      {/* Category Filter Strip */}
      {codexMode === "entities" ? (
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 px-3 sm:px-6 py-2.5 border-b border-slate-800/80 bg-[#090d16] shrink-0">
          <div className="flex items-center gap-1 overflow-x-auto no-scrollbar pb-0.5 sm:pb-0">
            {ENTITY_CATEGORIES.map((cat) => {
              const active = categoryFilter === cat.id;
              return (
                <button
                  key={cat.id}
                  type="button"
                  onClick={() => setCategoryFilter(cat.id)}
                  className={`px-2.5 sm:px-3 py-1 rounded-md text-xs font-medium transition-colors cursor-pointer whitespace-nowrap ${
                    active
                      ? "bg-slate-800 text-slate-100"
                      : "text-slate-400 hover:text-slate-200 hover:bg-slate-900"
                  }`}
                >
                  {cat.label}
                </button>
              );
            })}
          </div>

          {/* Quick AI Concept Generator */}
          <form onSubmit={handleAiGenerateEntity} className="flex items-center gap-2 shrink-0 w-full sm:w-auto">
            <input
              type="text"
              value={aiConceptPrompt}
              onChange={(e) => setAiConceptPrompt(e.target.value)}
              placeholder="Quick AI draft (e.g. 'Smuggler captain')..."
              className="flex-1 sm:w-72 px-3 py-1 rounded-lg bg-slate-950 border border-slate-800 text-xs text-slate-100 placeholder-slate-500 outline-none focus:border-violet-500"
            />
            <button
              type="submit"
              disabled={!aiConceptPrompt.trim() || isGeneratingEntity}
              className="px-3 py-1 rounded-lg bg-violet-600/20 hover:bg-violet-600/30 border border-violet-500/40 text-violet-200 text-xs font-medium disabled:opacity-40 cursor-pointer whitespace-nowrap"
            >
              {isGeneratingEntity ? "Drafting..." : "AI Draft"}
            </button>
          </form>
        </div>
      ) : (
        <div className="flex items-center gap-1.5 px-3 sm:px-6 py-2.5 border-b border-slate-800/80 bg-[#090d16] overflow-x-auto no-scrollbar shrink-0">
          <button
            type="button"
            onClick={() => setFactCategoryFilter("all")}
            className={`px-3 py-1 rounded-md text-xs font-medium transition-colors cursor-pointer whitespace-nowrap ${
              factCategoryFilter === "all"
                ? "bg-slate-800 text-slate-100"
                : "text-slate-400 hover:text-slate-200"
            }`}
          >
            All Universes
          </button>
          {factCategories.map((cat) => {
            const active = factCategoryFilter === cat.id;
            const isGroundedInCampaign = activeProject.activeFactIndexes?.includes(cat.id);
            return (
              <div key={cat.id} className="flex items-center gap-1 shrink-0">
                <button
                  type="button"
                  onClick={() => setFactCategoryFilter(cat.id)}
                  className={`px-3 py-1 rounded-md text-xs font-medium transition-colors cursor-pointer whitespace-nowrap ${
                    active
                      ? "bg-slate-800 text-slate-100"
                      : "text-slate-400 hover:text-slate-200"
                  }`}
                >
                  {cat.name}
                </button>
                <button
                  type="button"
                  onClick={() => toggleUniverseIndexForCampaign(cat.id)}
                  className={`px-1.5 py-0.5 rounded text-[10px] font-mono-tabular cursor-pointer ${
                    isGroundedInCampaign
                      ? "bg-emerald-950 text-emerald-300 border border-emerald-700/50"
                      : "bg-slate-900 text-slate-500 border border-slate-800"
                  }`}
                  title="Toggle grounding this Universe Fact Index in active campaign turns"
                >
                  {isGroundedInCampaign ? "Active" : "Off"}
                </button>
              </div>
            );
          })}
        </div>
      )}

      {/* Main Content Split View */}
      {codexMode === "entities" ? (
        <div className="flex-1 w-full min-w-0 flex overflow-hidden">
          {/* Left Pane: High-Density Entity List */}
          <div className={`w-full md:w-80 lg:w-96 border-r border-slate-800/80 bg-[#0f172a]/40 overflow-y-auto p-3 sm:p-4 space-y-2 shrink-0 ${selectedCodexEntityId ? "hidden md:block" : "block"}`}>
            {filteredEntities.length === 0 ? (
              <div className="p-6 rounded-xl border border-slate-800/80 bg-slate-950/50 text-center space-y-3">
                <p className="text-xs text-slate-400">
                  No codex entries found in this filter. Create a character, companion, location, or faction to ground your Storyteller Engine.
                </p>
                <div className="flex flex-wrap items-center justify-center gap-2 pt-1">
                  <button
                    type="button"
                    onClick={handleCreateNewEntity}
                    className="px-3.5 py-1.5 rounded-lg bg-violet-600 hover:bg-violet-500 text-white text-xs font-medium cursor-pointer"
                  >
                    + Create First Entry
                  </button>
                  <button
                    type="button"
                    onClick={() => setIsImportModalOpen(true)}
                    className="px-3.5 py-1.5 rounded-lg bg-slate-900 hover:bg-slate-800 border border-violet-500/40 text-violet-300 hover:text-white text-xs font-medium flex items-center gap-1.5 cursor-pointer"
                  >
                    <FolderDown size={13} className="text-violet-400" />
                    <span>Import from Drive / File</span>
                  </button>
                </div>
              </div>
            ) : (
              filteredEntities.map((entity) => {
                const isSelected = selectedEntity?.id === entity.id;
                const isPc = entity.isPlayerCharacter || entity.type === "pc";
                const resolvedType = entity.type || (isPc ? "pc" : "npc");

                return (
                  <div
                    key={entity.id}
                    onClick={() => setSelectedCodexEntityId(entity.id)}
                    className={`p-3 rounded-xl border transition-colors cursor-pointer ${
                      isSelected
                        ? "bg-slate-900 border-violet-500/50"
                        : "bg-slate-950/60 border-slate-800/80 hover:border-slate-700"
                    }`}
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <div className="text-sm font-semibold text-slate-100 truncate">
                          {entity.name}
                        </div>
                        {/* Zero-Pill Metadata Discipline */}
                        <div className="text-[11px] text-slate-400 truncate mt-0.5">
                          <span className="uppercase font-mono-tabular text-violet-300">
                            {resolvedType === "location" ? "SCENE" : resolvedType}
                          </span>
                          {entity.role && (
                            <>
                              <span> · </span>
                              <span>{entity.role}</span>
                            </>
                          )}
                          {entity.factionName && (
                            <>
                              <span> · </span>
                              <span>{entity.factionName}</span>
                            </>
                          )}
                        </div>
                      </div>
                    </div>

                    {entity.description && (
                      <p className="text-xs text-slate-400 line-clamp-2 mt-2 leading-relaxed">
                        {entity.description}
                      </p>
                    )}
                  </div>
                );
              })
            )}
          </div>

          {/* Right Pane: Split-Pane Entity Editor & Canon Delta Studio */}
          <div className={`flex-1 min-w-0 overflow-y-auto p-3.5 sm:p-6 ${!selectedCodexEntityId ? "hidden md:block" : "block"}`}>
            {selectedCodexEntityId && (
              <div className="md:hidden mb-3">
                <button
                  type="button"
                  onClick={() => setSelectedCodexEntityId(null)}
                  className="px-3 py-1.5 rounded-lg bg-slate-900 border border-slate-800 text-xs text-slate-300 flex items-center gap-1.5 cursor-pointer"
                >
                  <ChevronLeft size={14} />
                  <span>Back to Entities</span>
                </button>
              </div>
            )}
            {!draft ? (
              <div className="max-w-lg mx-auto my-16 p-8 rounded-xl border border-slate-800 bg-[#0f172a]/50 text-center space-y-3">
                <h3 className="text-base font-bold text-slate-100 font-display">
                  Select or Create a Lore Codex Entry
                </h3>
                <p className="text-xs text-slate-400 leading-relaxed">
                  Choose any character, companion, location, faction, or item on the left to inspect its voice cadence, relationship tracks, and Canon Delta divergence.
                </p>
              </div>
            ) : (
              <div className="w-full max-w-none space-y-6">
                {/* Entity Inspector Header */}
                <div className="flex flex-wrap items-center justify-between gap-4 pb-4 border-b border-slate-800">
                  <div>
                    <h2 className="text-xl font-bold text-slate-100 font-display">
                      {draft.name || "Untitled Entry"}
                    </h2>
                    <div className="text-xs text-slate-400 mt-0.5">
                      <span>{draft.type?.toUpperCase() || "NPC"}</span>
                      <span> · </span>
                      <span>{draft.role || "No subclass specified"}</span>
                      {draft.canonSource && (
                        <>
                          <span> · </span>
                          <span>Canon: {draft.canonSource}</span>
                        </>
                      )}
                    </div>
                  </div>

                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => deleteCharacterById(draft.id)}
                      className="px-3 py-1.5 rounded-lg bg-slate-900 hover:bg-red-950/60 border border-slate-800 hover:border-red-800/60 text-xs text-slate-400 hover:text-red-300 flex items-center gap-1.5 transition-colors cursor-pointer"
                    >
                      <Trash2 size={13} />
                      <span>Delete</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => handleSaveDraft()}
                      className="px-4 py-1.5 rounded-lg bg-violet-600 hover:bg-violet-500 text-white text-xs font-semibold flex items-center gap-1.5 transition-colors cursor-pointer"
                    >
                      <Check size={14} />
                      <span>Save Changes</span>
                    </button>
                  </div>
                </div>

                {/* Inspector Sub-navigation Tabs */}
                <div className="grid grid-cols-2 sm:flex items-center gap-1 p-1 bg-slate-950 border border-slate-800 rounded-lg w-full sm:w-fit">
                  {(
                    [
                      { id: "identity", label: "Identity & Bio" },
                      { id: "accuracy", label: "Persona & Inner Life" },
                      { id: "relationships", label: "Relationships" },
                      { id: "canon_delta", label: "Canon Delta Studio" }
                    ] as const
                  ).map((t) => (
                    <button
                      key={t.id}
                      type="button"
                      onClick={() => setEditorTab(t.id)}
                      className={`px-2.5 sm:px-3 py-1.5 rounded-md text-[11px] sm:text-xs font-medium transition-colors cursor-pointer whitespace-nowrap text-center ${
                        editorTab === t.id
                          ? "bg-slate-800 text-slate-100"
                          : "text-slate-400 hover:text-slate-200"
                      }`}
                    >
                      {t.label}
                    </button>
                  ))}
                </div>

                {/* Tab 1: Identity & Bio */}
                {editorTab === "identity" && (
                  <form onSubmit={handleSaveDraft} className="space-y-4">
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                      <div className="space-y-1.5">
                        <label className="text-xs font-medium text-slate-300">Entity Name</label>
                        <input
                          type="text"
                          value={draft.name}
                          onChange={(e) => setDraft({ ...draft, name: e.target.value })}
                          className="w-full px-3 py-2 rounded-lg bg-slate-950 border border-slate-800 text-xs text-slate-100 outline-none focus:border-violet-500"
                        />
                      </div>

                      <div className="space-y-1.5">
                        <label className="text-xs font-medium text-slate-300">Codex Category</label>
                        <select
                          value={draft.type || (draft.isPlayerCharacter ? "pc" : "npc")}
                          onChange={(e) =>
                            setDraft({
                              ...draft,
                              type: e.target.value as any,
                              isPlayerCharacter: e.target.value === "pc"
                            })
                          }
                          className="w-full px-3 py-2 rounded-lg bg-slate-950 border border-slate-800 text-xs text-slate-100 outline-none focus:border-violet-500"
                        >
                          <option value="pc">Player Character (PC)</option>
                          <option value="companion">Party Companion</option>
                          <option value="npc">Notable NPC</option>
                          <option value="location">Scene / Environment / Locale</option>
                          <option value="faction">Faction / Organization</option>
                          <option value="vehicle">Starship / Vehicle</option>
                          <option value="equipment">Relic / Equipment</option>
                          <option value="chronicle">Chronicle / Historical Event</option>
                        </select>
                      </div>

                      <div className="space-y-1.5">
                        <label className="text-xs font-medium text-slate-300">Role / Archetype</label>
                        <input
                          type="text"
                          value={draft.role || ""}
                          onChange={(e) => setDraft({ ...draft, role: e.target.value })}
                          placeholder="e.g. Companion, Heavy Cruiser, Syndicate"
                          className="w-full px-3 py-2 rounded-lg bg-slate-950 border border-slate-800 text-xs text-slate-100 outline-none focus:border-violet-500"
                        />
                      </div>

                      <div className="space-y-1.5">
                        <label className="text-xs font-medium text-slate-300">Faction Affiliation</label>
                        <input
                          type="text"
                          value={draft.factionName || ""}
                          onChange={(e) => setDraft({ ...draft, factionName: e.target.value })}
                          placeholder="Optional organization or group"
                          className="w-full px-3 py-2 rounded-lg bg-slate-950 border border-slate-800 text-xs text-slate-100 outline-none focus:border-violet-500"
                        />
                      </div>
                    </div>

                    <div className="space-y-1.5">
                      <label className="text-xs font-medium text-slate-300">Portrait / Visual Asset URL</label>
                      <input
                        type="text"
                        value={draft.portraitUrl || ""}
                        onChange={(e) => setDraft({ ...draft, portraitUrl: e.target.value })}
                        placeholder="Optional image URL or data URI"
                        className="w-full px-3 py-2 rounded-lg bg-slate-950 border border-slate-800 text-xs text-slate-100 outline-none focus:border-violet-500"
                      />
                    </div>

                    <div className="space-y-1.5">
                      <label className="text-xs font-medium text-slate-300">
                        Core Overview & Specifications
                      </label>
                      <textarea
                        rows={5}
                        value={draft.description || ""}
                        onChange={(e) => setDraft({ ...draft, description: e.target.value })}
                        placeholder="Core biography, personality summary, physical traits, or location layout..."
                        className="w-full p-3 rounded-lg bg-slate-950 border border-slate-800 text-xs text-slate-100 leading-relaxed outline-none focus:border-violet-500 resize-y"
                      />
                    </div>

                    <div className="space-y-1.5">
                      <label className="text-xs font-medium text-slate-300">
                        Extended Backstory & History
                      </label>
                      <textarea
                        rows={5}
                        value={draft.backstory || ""}
                        onChange={(e) => setDraft({ ...draft, backstory: e.target.value })}
                        placeholder="Long-form history, formative events, and secrets..."
                        className="w-full p-3 rounded-lg bg-slate-950 border border-slate-800 text-xs text-slate-100 leading-relaxed outline-none focus:border-violet-500 resize-y"
                      />
                    </div>
                  </form>
                )}

                {/* Tab 2: Living Persona Synthesis & Character Ingredients */}
                {editorTab === "accuracy" && (
                  <div className="space-y-5">
                    <div className="p-4 rounded-xl bg-violet-950/20 border border-violet-500/30 space-y-4">
                      <div>
                        <h4 className="text-xs font-semibold text-violet-200 uppercase tracking-wider">
                          Living Persona Synthesis (Whole-Person Portrait)
                        </h4>
                        <p className="text-[11px] text-slate-400 mt-0.5 leading-relaxed">
                          The Storyteller weaves these fields into a living, flexible persona—treating facts as ingredients for a whole human being who converses naturally with both the protagonist and other NPCs.
                        </p>
                      </div>

                      <div className="space-y-1.5">
                        <label className="text-xs font-medium text-slate-200">
                          Holistic Persona & Worldview
                        </label>
                        <textarea
                          rows={3}
                          value={draft.personaSynthesis || ""}
                          onChange={(e) => setDraft({ ...draft, personaSynthesis: e.target.value })}
                          placeholder="How their history, humor, outlook, and everyday presence fuse into a living person greater than the sum of their facts..."
                          className="w-full p-2.5 rounded-lg bg-slate-950 border border-slate-800 text-xs text-slate-100 outline-none focus:border-violet-500"
                        />
                      </div>

                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                        <div className="space-y-1.5">
                          <label className="text-xs font-medium text-slate-200">
                            Inner Contradiction (Mask vs. Truth / Want vs. Need)
                          </label>
                          <textarea
                            rows={3}
                            value={draft.coreContradiction || ""}
                            onChange={(e) => setDraft({ ...draft, coreContradiction: e.target.value })}
                            placeholder="What they project on the surface vs. what makes them human and vulnerable underneath..."
                            className="w-full p-2.5 rounded-lg bg-slate-950 border border-slate-800 text-xs text-slate-100 outline-none focus:border-violet-500"
                          />
                        </div>

                        <div className="space-y-1.5">
                          <label className="text-xs font-medium text-slate-200">
                            Ensemble Chemistry & Social Energy
                          </label>
                          <textarea
                            rows={3}
                            value={draft.ensembleDynamic || ""}
                            onChange={(e) => setDraft({ ...draft, ensembleDynamic: e.target.value })}
                            placeholder="How they interact in a group, how they banter/disagree with other NPCs, and the energy they bring into a room..."
                            className="w-full p-2.5 rounded-lg bg-slate-950 border border-slate-800 text-xs text-slate-100 outline-none focus:border-violet-500"
                          />
                        </div>
                      </div>
                    </div>

                    <div className="space-y-3">
                      <div>
                        <h4 className="text-xs font-semibold text-slate-300 uppercase tracking-wider">
                          Flexible Character Ingredients (Subtle Seasoning)
                        </h4>
                        <p className="text-[11px] text-slate-400 mt-0.5">
                          Specific voice, mannerism, and visual ingredients for the Storyteller to draw from organically when relevant to the scene.
                        </p>
                      </div>

                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                        <div className="space-y-1.5">
                          <label className="text-xs font-medium text-slate-300">Voice Cadence & Dialogue Style</label>
                          <textarea
                            rows={3}
                            value={draft.voiceCadence || ""}
                            onChange={(e) => setDraft({ ...draft, voiceCadence: e.target.value })}
                            placeholder="Pitch, speed, accent, verbal habits, humor..."
                            className="w-full p-2.5 rounded-lg bg-slate-950 border border-slate-800 text-xs text-slate-100 outline-none focus:border-violet-500"
                          />
                        </div>

                        <div className="space-y-1.5">
                          <label className="text-xs font-medium text-slate-300">Temperament & Outlook</label>
                          <textarea
                            rows={3}
                            value={draft.temperament || ""}
                            onChange={(e) => setDraft({ ...draft, temperament: e.target.value })}
                            placeholder="Emotional baseline, warmth, edge, moral compass..."
                            className="w-full p-2.5 rounded-lg bg-slate-950 border border-slate-800 text-xs text-slate-100 outline-none focus:border-violet-500"
                          />
                        </div>

                        <div className="space-y-1.5">
                          <label className="text-xs font-medium text-slate-300">Core Motivations & Inner Life</label>
                          <textarea
                            rows={3}
                            value={draft.motivationsSecrets || ""}
                            onChange={(e) => setDraft({ ...draft, motivationsSecrets: e.target.value })}
                            placeholder="Personal hopes, quiet worries, long-term ambitions, secrets..."
                            className="w-full p-2.5 rounded-lg bg-slate-950 border border-slate-800 text-xs text-slate-100 outline-none focus:border-violet-500"
                          />
                        </div>

                        <div className="space-y-1.5">
                          <label className="text-xs font-medium text-slate-300">Physical Mannerisms & Habits</label>
                          <textarea
                            rows={3}
                            value={draft.mannerisms || ""}
                            onChange={(e) => setDraft({ ...draft, mannerisms: e.target.value })}
                            placeholder="Body language, relaxed gestures, habits when thinking..."
                            className="w-full p-2.5 rounded-lg bg-slate-950 border border-slate-800 text-xs text-slate-100 outline-none focus:border-violet-500"
                          />
                        </div>

                        <div className="space-y-1.5">
                          <label className="text-xs font-medium text-slate-300">
                            Permanent Physiology, Build & Silhouette
                          </label>
                          <textarea
                            rows={3}
                            value={draft.appearanceBuild || ""}
                            onChange={(e) => setDraft({ ...draft, appearanceBuild: e.target.value })}
                            placeholder="Height, build, posture, species physiology, physical presence..."
                            className="w-full p-2.5 rounded-lg bg-slate-950 border border-slate-800 text-xs text-slate-100 outline-none focus:border-violet-500"
                          />
                        </div>

                        <div className="space-y-1.5">
                          <label className="text-xs font-medium text-slate-300">
                            Permanent Features, Marks & Cyberware
                          </label>
                          <textarea
                            rows={3}
                            value={draft.distinguishingMarks || ""}
                            onChange={(e) => setDraft({ ...draft, distinguishingMarks: e.target.value })}
                            placeholder="Eyes, hair, scars, tattoos, implanted cybernetics/bioware..."
                            className="w-full p-2.5 rounded-lg bg-slate-950 border border-slate-800 text-xs text-slate-100 outline-none focus:border-violet-500"
                          />
                        </div>

                        <div className="space-y-1.5">
                          <label className="text-xs font-medium text-slate-300">
                            Context-Aware Attire, Armor & Wardrobe Aesthetic
                          </label>
                          <textarea
                            rows={3}
                            value={draft.attireWardrobe || ""}
                            onChange={(e) => setDraft({ ...draft, attireWardrobe: e.target.value })}
                            placeholder="On-duty suits/armor/uniforms and off-duty/everyday wardrobe style, fabrics, and colors..."
                            className="w-full p-2.5 rounded-lg bg-slate-950 border border-slate-800 text-xs text-slate-100 outline-none focus:border-violet-500"
                          />
                          <p className="text-[10px] text-slate-500 leading-snug">
                            Automatically adapts to genre & scene context: iconic suits/armor are worn on duty or patrol, while off-duty and everyday garments rotate naturally within their style across new scenes.
                          </p>
                        </div>

                        <div className="space-y-1.5">
                          <label className="text-xs font-medium text-slate-300">
                            Tactical Style & Combat Doctrine
                          </label>
                          <textarea
                            rows={3}
                            value={draft.tacticalStyle || ""}
                            onChange={(e) => setDraft({ ...draft, tacticalStyle: e.target.value })}
                            placeholder="Combat doctrine, powers, force/magic/netrunning abilities, operational style..."
                            className="w-full p-2.5 rounded-lg bg-slate-950 border border-slate-800 text-xs text-slate-100 outline-none focus:border-violet-500"
                          />
                        </div>
                      </div>
                    </div>
                  </div>
                )}

                {/* Tab 3: Relationships & Romance Tracks */}
                {editorTab === "relationships" && (
                  <div className="space-y-5">
                    <div className="space-y-1.5">
                      <label className="text-xs font-medium text-slate-300">
                        General Relationships & Affiliations Summary
                      </label>
                      <textarea
                        rows={3}
                        value={draft.relationships || ""}
                        onChange={(e) => setDraft({ ...draft, relationships: e.target.value })}
                        placeholder="Key allies, rivals, family ties, or mentors..."
                        className="w-full p-3 rounded-lg bg-slate-950 border border-slate-800 text-xs text-slate-100 outline-none focus:border-violet-500"
                      />
                    </div>

                    <div className="space-y-3">
                      <div className="flex items-center justify-between">
                        <span className="text-xs font-semibold text-slate-200">
                          Dynamic Relationship & Affinity Tracks
                        </span>
                        <button
                          type="button"
                          onClick={addRelationshipTrack}
                          className="px-3 py-1 rounded-lg bg-violet-600/20 hover:bg-violet-600/30 border border-violet-500/40 text-violet-200 text-xs font-medium cursor-pointer"
                        >
                          + Add Track
                        </button>
                      </div>

                      {(draft.romanceTracks || []).length === 0 ? (
                        <div className="p-4 rounded-lg bg-slate-950/60 border border-slate-800 text-xs text-slate-400">
                          No relationship tracks added yet. Add a track to monitor evolving trust, milestones, and dynamic rapport with PCs or NPCs.
                        </div>
                      ) : (
                        <div className="space-y-3">
                          {(draft.romanceTracks || []).map((track) => (
                            <div
                              key={track.id}
                              className="p-4 rounded-xl bg-slate-950 border border-slate-800 space-y-3"
                            >
                              <div className="flex items-center justify-between gap-3">
                                <input
                                  type="text"
                                  value={track.npcName}
                                  onChange={(e) =>
                                    updateRelationshipTrack(track.id, { npcName: e.target.value })
                                  }
                                  placeholder="Target Character Name (e.g. Shima, Commander Vance)"
                                  className="flex-1 px-3 py-1.5 rounded bg-slate-900 border border-slate-800 text-xs text-slate-100 outline-none focus:border-violet-500"
                                />
                                <button
                                  type="button"
                                  onClick={() => removeRelationshipTrack(track.id)}
                                  className="text-xs text-slate-400 hover:text-red-400 cursor-pointer"
                                >
                                  Remove
                                </button>
                              </div>

                              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                                <div className="space-y-1">
                                  <label className="text-[11px] text-slate-400">Current Standing</label>
                                  <input
                                    type="text"
                                    value={track.relationshipStatus}
                                    onChange={(e) =>
                                      updateRelationshipTrack(track.id, {
                                        relationshipStatus: e.target.value
                                      })
                                    }
                                    placeholder="e.g. Guarded trust, growing bond"
                                    className="w-full px-2.5 py-1.5 rounded bg-slate-900 border border-slate-800 text-xs text-slate-200 outline-none"
                                  />
                                </div>
                                <div className="space-y-1">
                                  <label className="text-[11px] text-slate-400">Key Milestones</label>
                                  <input
                                    type="text"
                                    value={track.milestones}
                                    onChange={(e) =>
                                      updateRelationshipTrack(track.id, {
                                        milestones: e.target.value
                                      })
                                    }
                                    placeholder="e.g. Survived siege in Ep 3"
                                    className="w-full px-2.5 py-1.5 rounded bg-slate-900 border border-slate-800 text-xs text-slate-200 outline-none"
                                  />
                                </div>
                                <div className="space-y-1">
                                  <label className="text-[11px] text-slate-400">Emotional Openness</label>
                                  <input
                                    type="text"
                                    value={track.openness}
                                    onChange={(e) =>
                                      updateRelationshipTrack(track.id, {
                                        openness: e.target.value
                                      })
                                    }
                                    placeholder="e.g. Shares dry humor, protective"
                                    className="w-full px-2.5 py-1.5 rounded bg-slate-900 border border-slate-800 text-xs text-slate-200 outline-none"
                                  />
                                </div>
                              </div>
                            </div>
                          ))}
                        </div>
                      )}
                    </div>
                  </div>
                )}

                {/* Tab 4: Canon Delta Studio */}
                {editorTab === "canon_delta" && (
                  <div className="space-y-5">
                    <div className="p-4 rounded-xl bg-slate-950 border border-slate-800 flex flex-wrap items-center justify-between gap-4">
                      <div className="space-y-1 max-w-lg">
                        <div className="text-xs font-semibold text-slate-100">
                          Canon vs. Campaign Reality Reconciliation
                        </div>
                        <p className="text-xs text-slate-400 leading-relaxed">
                          Track how {draft.name}'s story in your campaign diverges from official canon or baseline lore so the Storyteller never reverts your campaign's consequences.
                        </p>
                      </div>

                      <div className="flex items-center gap-2">
                        <button
                          type="button"
                          disabled={isResearchingCanon}
                          onClick={handleResearchCanonBaseline}
                          className="px-3 py-1.5 rounded-lg bg-slate-900 hover:bg-slate-800 border border-slate-700 text-xs text-slate-200 cursor-pointer whitespace-nowrap"
                        >
                          {isResearchingCanon ? "Researching..." : "Research Canon Baseline"}
                        </button>
                        <button
                          type="button"
                          disabled={isReconcilingDelta}
                          onClick={handleReconcileCanonDelta}
                          className="px-3 py-1.5 rounded-lg bg-violet-600 hover:bg-violet-500 text-white text-xs font-medium cursor-pointer whitespace-nowrap"
                        >
                          {isReconcilingDelta ? "Reconciling..." : "Compute Campaign Delta"}
                        </button>
                      </div>
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                      <div className="space-y-1.5">
                        <label className="text-xs font-medium text-slate-300">Canon Source</label>
                        <input
                          type="text"
                          value={draft.canonSource || ""}
                          onChange={(e) => setDraft({ ...draft, canonSource: e.target.value })}
                          placeholder="e.g. Official Lore / Campaign Original"
                          className="w-full px-3 py-2 rounded-lg bg-slate-950 border border-slate-800 text-xs text-slate-100 outline-none focus:border-violet-500"
                        />
                      </div>

                      <div className="space-y-1.5">
                        <label className="text-xs font-medium text-slate-300">Timeline Stage</label>
                        <input
                          type="text"
                          value={draft.timelineStage || ""}
                          onChange={(e) => setDraft({ ...draft, timelineStage: e.target.value })}
                          placeholder="e.g. Pre-Canon, Alternate Branch, Post-Episode 4"
                          className="w-full px-3 py-2 rounded-lg bg-slate-950 border border-slate-800 text-xs text-slate-100 outline-none focus:border-violet-500"
                        />
                      </div>
                    </div>

                    <div className="space-y-1.5">
                      <label className="text-xs font-medium text-slate-300">
                        Active Canon Delta (How Campaign Events Override Baseline Lore)
                      </label>
                      <textarea
                        rows={7}
                        value={draft.canonDelta || ""}
                        onChange={(e) => setDraft({ ...draft, canonDelta: e.target.value })}
                        placeholder="Document key butterfly effects, survival changes, faction shifts, or personal choices made in this campaign..."
                        className="w-full p-3 rounded-lg bg-slate-950 border border-slate-800 text-xs text-slate-100 leading-relaxed outline-none focus:border-violet-500 resize-y"
                      />
                    </div>
                  </div>
                )}
              </div>
            )}
          </div>
        </div>
      ) : (
        /* Universe Fact Index View */
        <div className="flex-1 w-full min-w-0 overflow-y-auto p-6">
          <div className="w-full max-w-none space-y-4">
            {editingFact && (
              <div className="p-4 rounded-xl bg-slate-900 border border-violet-500/40 space-y-3">
                <div className="text-xs font-semibold text-slate-100">
                  {editingFact.id?.startsWith("lore-fact-") ? "Edit Universe Fact" : "New Universe Lore Fact"}
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <input
                    type="text"
                    value={editingFact.universe || ""}
                    onChange={(e) => setEditingFact({ ...editingFact, universe: e.target.value })}
                    placeholder="Universe Name (e.g. Star Wars, Cyberpunk, Forgotten Realms)"
                    className="px-3 py-1.5 rounded-lg bg-slate-950 border border-slate-800 text-xs text-slate-100 outline-none"
                  />
                  <select
                    value={editingFact.category || "star-wars"}
                    onChange={(e) => setEditingFact({ ...editingFact, category: e.target.value })}
                    className="px-3 py-1.5 rounded-lg bg-slate-950 border border-slate-800 text-xs text-slate-100 outline-none"
                  >
                    {factCategories.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.name}
                      </option>
                    ))}
                  </select>
                </div>
                <textarea
                  rows={3}
                  value={editingFact.fact || ""}
                  onChange={(e) => setEditingFact({ ...editingFact, fact: e.target.value })}
                  placeholder="Write the canonical world fact or rule..."
                  className="w-full p-3 rounded-lg bg-slate-950 border border-slate-800 text-xs text-slate-100 outline-none"
                />
                <div className="flex items-center justify-end gap-2">
                  <button
                    type="button"
                    onClick={() => setEditingFact(null)}
                    className="px-3 py-1.5 rounded-lg text-xs text-slate-400 hover:text-slate-200 cursor-pointer"
                  >
                    Cancel
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      if (!editingFact.fact?.trim()) return;
                      saveFact({
                        id: editingFact.id || `lore-custom-${Date.now()}`,
                        category: editingFact.category || "star-wars",
                        universe: editingFact.universe || "Custom",
                        fact: editingFact.fact.trim(),
                        tags: editingFact.tags || [],
                        isCustom: true
                      });
                      setEditingFact(null);
                      showToast("Lore Fact Saved", "Updated Universe Fact Index.", "success");
                    }}
                    className="px-4 py-1.5 rounded-lg bg-violet-600 hover:bg-violet-500 text-white text-xs font-semibold cursor-pointer"
                  >
                    Save Fact
                  </button>
                </div>
              </div>
            )}

            <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
              {filteredFacts.slice(0, 80).map((f) => (
                <div
                  key={f.id}
                  className="p-4 rounded-xl bg-[#0f172a]/70 border border-slate-800/80 flex flex-col justify-between gap-3"
                >
                  <div className="space-y-1.5">
                    <div className="flex items-center justify-between text-[11px] text-slate-400">
                      <span>
                        <strong className="text-slate-200">{f.universe}</strong> · {f.category}
                      </span>
                      <div className="flex items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => setEditingFact(f)}
                          className="text-slate-400 hover:text-slate-100 cursor-pointer"
                          title="Edit Fact"
                        >
                          <Edit3 size={12} />
                        </button>
                        <button
                          type="button"
                          onClick={() => deleteFact(f.id)}
                          className="text-slate-400 hover:text-red-400 cursor-pointer"
                          title="Delete Fact"
                        >
                          <Trash2 size={12} />
                        </button>
                      </div>
                    </div>
                    <p className="text-xs text-slate-200 leading-relaxed">{f.fact}</p>
                  </div>
                  {f.tags && f.tags.length > 0 && (
                    <div className="text-[11px] text-slate-500">
                      {f.tags.join(" · ")}
                    </div>
                  )}
                </div>
              ))}
            </div>
          </div>
        </div>
      )}

      {/* Lore Document Import Modal (Google Drive & Local Files) */}
      <LoreDocImportModal
        isOpen={isImportModalOpen}
        onClose={() => setIsImportModalOpen(false)}
      />
    </div>
  );
};
