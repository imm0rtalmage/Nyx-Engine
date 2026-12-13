import React, { useState, useMemo } from "react";
import { useCampaignStore } from "../../store/CampaignStore";
import { generateAuthorStyleBlueprint } from "../../lib/authorStyles";
import { THEME_PRESETS } from "../../utils/themes";
import { separateTriviaFromWorldSetting } from "../../lib/narratorPromptEngine";
import { safeFetchJson } from "../../utils/apiClient";
import {
  Check,
  RefreshCw,
  FileText,
  Send,
  BookOpen,
  Feather,
  Sliders,
  Sparkles,
  Flame
} from "lucide-react";

type SuiteSubTab = "voice_blender" | "manuscript" | "world_directives";

const CURATED_CREATORS = [
  "Matt Mercer",
  "Brennan Lee Mulligan",
  "R.A. Salvatore",
  "Timothy Zahn",
  "Andor Writing Room",
  "Arcane Writing Team",
  "The Expanse Writers",
  "Avatar: The Last Airbender Writing Room",
  "William Gibson",
  "Brandon Sanderson",
  "George R. R. Martin",
  "Frank Herbert",
  "Joe Abercrombie",
  "Denis Villeneuve"
];

export const NarrativeSuiteWorkspace: React.FC = () => {
  const {
    activeProject,
    updateActiveProject,
    messages,
    appendMessage,
    upsertLoreSource,
    showToast
  } = useCampaignStore();

  const [subTab, setSubTab] = useState<SuiteSubTab>("voice_blender");

  // Author Voice Blender State
  const [authorInput, setAuthorInput] = useState(activeProject.creatorNames || "");
  const [pacingInput, setPacingInput] = useState(activeProject.pacing || "Default to Author(s)");
  const [toneInput, setToneInput] = useState(activeProject.emotionalTone || "Default to Author(s)");

  const blueprint = useMemo(() => {
    return generateAuthorStyleBlueprint(authorInput);
  }, [authorInput]);

  const handleAddCreatorToMix = (creator: string) => {
    const current = authorInput.trim();
    if (!current || current.toLowerCase() === "custom authors") {
      setAuthorInput(creator);
      return;
    }
    if (current.toLowerCase().includes(creator.toLowerCase())) return;
    setAuthorInput(`${current} + ${creator}`);
  };

  const handleApplyAuthorVoice = () => {
    updateActiveProject({
      creatorNames: authorInput.trim() || "Master-Level Literary Fiction",
      stAuthorsMix: authorInput.trim() || "Master-Level Literary Fiction",
      pacing: pacingInput.trim() || "Default to Author(s)",
      emotionalTone: toneInput.trim() || "Default to Author(s)",
      styleGuide: blueprint.synthesizedBlueprint
    });
    showToast(
      "Author Voice Active",
      `Storyteller prose anchored to "${blueprint.targetAuthors}".`,
      "success"
    );
  };

  // Manuscript & AI Polish State
  const [manuscriptTitle, setManuscriptTitle] = useState(`${activeProject.name} — Chapter Draft`);
  const [manuscriptText, setManuscriptText] = useState(() => {
    const recentNyx = messages
      .filter((m) => m.role !== "user")
      .slice(-3)
      .map((m) => m.content)
      .join("\n\n");
    return recentNyx || "";
  });
  const [rewriteCommand, setRewriteCommand] = useState("");
  const [isPolishing, setIsPolishing] = useState(false);

  const handleLoadFromAdventureLog = () => {
    if (messages.length === 0) {
      showToast("Adventure Log Empty", "No turns in the current log to load yet.", "info");
      return;
    }
    const transcript = messages
      .slice(-10)
      .map((m) => m.content)
      .join("\n\n");
    setManuscriptText(transcript);
    showToast("Loaded Recent Turns", "Imported the last 10 turns into the Manuscript Studio.", "info");
  };

  const handleRunNarrativePolish = async (customCmd?: string) => {
    const cmd = (customCmd || rewriteCommand).trim();
    if (!manuscriptText.trim() || !cmd || isPolishing) return;

    setIsPolishing(true);
    try {
      const data = await safeFetchJson<any>("/api/narrative-edit", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          text: manuscriptText,
          command: cmd,
          authorStyle: activeProject.creatorNames || blueprint.targetAuthors,
          setting: activeProject.setting,
          ragSummary: activeProject.ragSummary
        })
      });

      const updatedText = data.editedText || data.result || data.text || "";
      if (updatedText) {
        setManuscriptText(updatedText);
        if (data.ragSummary) {
          updateActiveProject({ ragSummary: data.ragSummary });
        }
        setRewriteCommand("");
        showToast("Manuscript Polished", `Applied directive: "${cmd}".`, "success");
      }
    } catch (err: any) {
      showToast("Polish Error", err?.message || "Failed to run narrative polish.", "error");
    } finally {
      setIsPolishing(false);
    }
  };

  const handleSaveManuscriptAsLoreSource = () => {
    if (!manuscriptText.trim()) return;
    upsertLoreSource({
      id: `src-ms-${Date.now()}`,
      name: manuscriptTitle.trim() || "Manuscript Chapter",
      type: "text_snippet",
      category: "narrative",
      content: manuscriptText.trim(),
      summary: manuscriptText.trim().slice(0, 280),
      addedAt: new Date().toLocaleDateString(),
      isActive: true
    });
    showToast("Saved to Lore Sources", `"${manuscriptTitle}" is now grounded in campaign memory.`, "success");
  };

  const handleAppendManuscriptToLog = () => {
    if (!manuscriptText.trim()) return;
    appendMessage({
      id: `msg-ms-${Date.now()}`,
      role: "nyx",
      content: manuscriptText.trim(),
      timestamp: new Date().toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" }),
      turnHeader: manuscriptTitle.trim() || undefined,
      projectId: activeProject.id,
      modelUsed: activeProject.selectedModel || "gemini-3.8-flash",
      thinkingLevel: activeProject.thinkingLevel || "Low"
    });
    showToast("Sent to Adventure Log", "Appended manuscript prose as a new Storyteller turn.", "success");
  };

  return (
    <div className="flex-1 w-full min-w-0 flex flex-col h-full bg-[#090d16] overflow-hidden">
      {/* Sub-navigation Header */}
      <div className="flex flex-wrap items-center justify-between gap-3 px-3 sm:px-6 py-2 sm:py-3 border-b border-slate-800/80 bg-[#0f172a]/70 shrink-0">
        <div className="flex items-center gap-1 p-1 bg-slate-950 border border-slate-800 rounded-lg overflow-x-auto max-w-full no-scrollbar">
          {(
            [
              { id: "voice_blender", label: "01. Author Voice & Style Blender" },
              { id: "manuscript", label: "02. Manuscript & Prose Polish" },
              { id: "world_directives", label: "03. Campaign & World Directives" }
            ] as const
          ).map((tab) => (
            <button
              key={tab.id}
              type="button"
              onClick={() => setSubTab(tab.id)}
              className={`px-3.5 py-1.5 rounded-md text-xs font-medium transition-colors cursor-pointer whitespace-nowrap ${
                subTab === tab.id
                  ? "bg-violet-600 text-white"
                  : "text-slate-400 hover:text-slate-200"
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>

        <div className="text-xs text-slate-400">
          Active Voice:{" "}
          <strong className="text-slate-100">{activeProject.creatorNames || "Master Literary"}</strong>
          <span> · </span>
          <span>
            {activeProject.narrativePerspective === "second_person" ? "2nd Person" : "3rd Person"}
          </span>
        </div>
      </div>

      {/* Main Content Body */}
      <div className="flex-1 w-full overflow-y-auto p-6">
        <div className="w-full max-w-none">
          {/* Sub-Tab 1: Author Voice & Style Blender */}
          {subTab === "voice_blender" && (
            <div className="space-y-6">
              <div className="p-6 rounded-xl bg-[#0f172a]/70 border border-slate-800 space-y-5">
                <div className="flex flex-wrap items-start justify-between gap-4">
                  <div className="space-y-1">
                    <h2 className="text-lg font-bold text-slate-100 font-display">
                      Free-Form Author & Writing Room Synthesis
                    </h2>
                    <p className="text-xs text-slate-400 max-w-2xl leading-relaxed">
                      Combine any novelist, TTRPG Dungeon Master, television writing room, or film director. The Dual-Voice Firewall enforces 100% adherence to this style in story prose while keeping Nyx OOC commentary strictly inside brackets.
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={handleApplyAuthorVoice}
                    className="px-4 py-2 rounded-lg bg-violet-600 hover:bg-violet-500 text-white text-xs font-semibold flex items-center gap-1.5 cursor-pointer shrink-0"
                  >
                    <Check size={14} />
                    <span>Apply Author Blueprint</span>
                  </button>
                </div>

                <div className="space-y-2">
                  <label className="text-xs font-medium text-slate-300">
                    Author / Creator Mix (Separate multiple influences with + or commas)
                  </label>
                  <input
                    type="text"
                    value={authorInput}
                    onChange={(e) => setAuthorInput(e.target.value)}
                    placeholder="e.g. Matt Mercer + Timothy Zahn + Andor Writing Room"
                    className="w-full px-4 py-2.5 rounded-lg bg-slate-950 border border-slate-800 text-sm text-slate-100 outline-none focus:border-violet-500"
                  />
                </div>

                {/* Curated Influence Quick-Add Buttons */}
                <div className="space-y-2">
                  <span className="text-xs text-slate-400">
                    Click to blend known stylistic DNA:
                  </span>
                  <div className="flex flex-wrap gap-1.5">
                    {CURATED_CREATORS.map((creator) => (
                      <button
                        key={creator}
                        type="button"
                        onClick={() => handleAddCreatorToMix(creator)}
                        className="px-2.5 py-1 rounded-md bg-slate-950 hover:bg-slate-800 border border-slate-800 text-xs text-slate-300 hover:text-white transition-colors cursor-pointer"
                      >
                        + {creator}
                      </button>
                    ))}
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 pt-2">
                  <div className="space-y-1.5">
                    <label className="text-xs font-medium text-slate-300">Narrative Pacing</label>
                    <input
                      type="text"
                      value={pacingInput}
                      onChange={(e) => setPacingInput(e.target.value)}
                      placeholder="Default to Author(s), Slow-burn, or Kinetic"
                      className="w-full px-3 py-2 rounded-lg bg-slate-950 border border-slate-800 text-xs text-slate-100 outline-none focus:border-violet-500"
                    />
                  </div>
                  <div className="space-y-1.5">
                    <label className="text-xs font-medium text-slate-300">Emotional Tone & Mood</label>
                    <input
                      type="text"
                      value={toneInput}
                      onChange={(e) => setToneInput(e.target.value)}
                      placeholder="Default to Author(s), Gritty Espionage, or High Adventure"
                      className="w-full px-3 py-2 rounded-lg bg-slate-950 border border-slate-800 text-xs text-slate-100 outline-none focus:border-violet-500"
                    />
                  </div>
                </div>

                {/* Extra Spicy Mode Calibration Card */}
                <div className="p-4 rounded-xl bg-slate-950/80 border border-slate-800 flex flex-wrap items-center justify-between gap-4">
                  <div className="space-y-1">
                    <div className="text-xs font-bold text-slate-100 flex items-center gap-1.5">
                      <Flame size={14} className={activeProject.extraSpicyMode ? "text-rose-400" : "text-slate-500"} />
                      <span>Extra Spicy Mode (`&lt;romance_and_heat_calibration&gt;`)</span>
                    </div>
                    <p className="text-xs text-slate-400 max-w-2xl leading-relaxed">
                      When enabled, unlocks bold romantic chemistry, intense physical intimacy, and tactile sensual heat in In-Character prose (without premature fade-to-black) while dialing up Nyx's flirty, unfiltered director's commentary in the Live OOC scroll bar.
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      const nextVal = !activeProject.extraSpicyMode;
                      updateActiveProject({ extraSpicyMode: nextVal });
                      showToast(
                        nextVal ? "Extra Spicy Mode: ON" : "Extra Spicy Mode: OFF",
                        nextVal
                          ? "Bold romance & heat calibration enabled in Narrator System Prompt."
                          : "Standard campaign romance & heat calibration restored.",
                        "info"
                      );
                    }}
                    className={`px-4 py-2 rounded-lg border text-xs font-semibold flex items-center gap-1.5 transition-colors cursor-pointer shrink-0 ${
                      activeProject.extraSpicyMode
                        ? "bg-rose-600/25 border-rose-500/60 text-rose-200"
                        : "bg-slate-900 border-slate-800 text-slate-400 hover:text-slate-200"
                    }`}
                  >
                    <Flame size={14} className={activeProject.extraSpicyMode ? "text-rose-400" : "text-slate-500"} />
                    <span>Extra Spicy: {activeProject.extraSpicyMode ? "ON" : "OFF"}</span>
                  </button>
                </div>
              </div>

              {/* Synthesized Blueprint Live Preview */}
              <div className="p-6 rounded-xl bg-[#0f172a]/40 border border-slate-800/80 space-y-4">
                <div className="flex items-center justify-between border-b border-slate-800 pb-3">
                  <div>
                    <h3 className="text-sm font-bold text-slate-100 font-display">
                      Synthesized DNA Blueprint: {blueprint.targetAuthors}
                    </h3>
                    <p className="text-xs text-slate-400 mt-0.5">{blueprint.synthesizedBlueprint}</p>
                  </div>
                </div>

                <div className="grid grid-cols-1 md:grid-cols-2 gap-4 text-xs">
                  <div className="p-4 rounded-lg bg-slate-950/70 border border-slate-800/80 space-y-1.5">
                    <div className="font-semibold text-slate-200">Prose Architecture</div>
                    <p className="text-slate-400 whitespace-pre-line leading-relaxed">
                      {blueprint.proseArchitecture}
                    </p>
                  </div>

                  <div className="p-4 rounded-lg bg-slate-950/70 border border-slate-800/80 space-y-1.5">
                    <div className="font-semibold text-slate-200">Sensory Palette</div>
                    <p className="text-slate-400 whitespace-pre-line leading-relaxed">
                      {blueprint.sensoryPalette}
                    </p>
                  </div>

                  <div className="p-4 rounded-lg bg-slate-950/70 border border-slate-800/80 space-y-1.5">
                    <div className="font-semibold text-slate-200">Dialogue Cadence</div>
                    <p className="text-slate-400 whitespace-pre-line leading-relaxed">
                      {blueprint.dialogueCadence}
                    </p>
                  </div>

                  <div className="p-4 rounded-lg bg-slate-950/70 border border-slate-800/80 space-y-1.5">
                    <div className="font-semibold text-slate-200">Scene Economy & Blocking</div>
                    <p className="text-slate-400 whitespace-pre-line leading-relaxed">
                      {blueprint.sceneEconomy}
                    </p>
                  </div>
                </div>
              </div>
            </div>
          )}

          {/* Sub-Tab 2: Manuscript & Prose Polish Studio */}
          {subTab === "manuscript" && (
            <div className="space-y-5">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <input
                  type="text"
                  value={manuscriptTitle}
                  onChange={(e) => setManuscriptTitle(e.target.value)}
                  placeholder="Chapter or Scene Title..."
                  className="flex-1 min-w-[240px] px-3.5 py-2 rounded-lg bg-slate-950 border border-slate-800 text-sm font-semibold text-slate-100 outline-none focus:border-violet-500"
                />

                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={handleLoadFromAdventureLog}
                    className="px-3 py-2 rounded-lg bg-slate-900 hover:bg-slate-800 border border-slate-800 text-xs text-slate-200 cursor-pointer whitespace-nowrap"
                  >
                    Pull Recent Log Turns
                  </button>
                  <button
                    type="button"
                    onClick={handleSaveManuscriptAsLoreSource}
                    className="px-3 py-2 rounded-lg bg-slate-900 hover:bg-slate-800 border border-slate-800 text-xs text-slate-200 cursor-pointer whitespace-nowrap"
                  >
                    Save as Lore Source
                  </button>
                  <button
                    type="button"
                    onClick={handleAppendManuscriptToLog}
                    className="px-3.5 py-2 rounded-lg bg-violet-600 hover:bg-violet-500 text-white text-xs font-semibold cursor-pointer whitespace-nowrap"
                  >
                    Append to Adventure Log
                  </button>
                </div>
              </div>

              {/* Quick Rewrite Preset Directives */}
              <div className="p-4 rounded-xl bg-[#0f172a]/70 border border-slate-800 space-y-3">
                <div className="flex flex-wrap items-center gap-1.5">
                  {[
                    `Rewrite strictly in the voice of ${activeProject.creatorNames || "our campaign authors"}`,
                    "Deepen tactile sensory details and environmental physics",
                    "Tighten dialogue subtext and remove generic exposition",
                    "Format as a seamless novel chapter while preserving all plot beats"
                  ].map((preset) => (
                    <button
                      key={preset}
                      type="button"
                      disabled={isPolishing || !manuscriptText.trim()}
                      onClick={() => handleRunNarrativePolish(preset)}
                      className="px-2.5 py-1 rounded-md bg-slate-950 hover:bg-slate-800 border border-slate-800 text-xs text-slate-300 disabled:opacity-40 cursor-pointer"
                    >
                      {preset}
                    </button>
                  ))}
                </div>

                <div className="flex items-center gap-2">
                  <input
                    type="text"
                    value={rewriteCommand}
                    onChange={(e) => setRewriteCommand(e.target.value)}
                    placeholder="Enter custom editorial instruction (e.g. 'Rewrite from third-person limited focusing on tension')..."
                    className="flex-1 px-3.5 py-2 rounded-lg bg-slate-950 border border-slate-800 text-xs text-slate-100 outline-none focus:border-violet-500"
                  />
                  <button
                    type="button"
                    disabled={isPolishing || !rewriteCommand.trim() || !manuscriptText.trim()}
                    onClick={() => handleRunNarrativePolish()}
                    className="px-4 py-2 rounded-lg bg-violet-600 hover:bg-violet-500 disabled:opacity-40 text-white text-xs font-semibold flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
                  >
                    <RefreshCw size={13} className={isPolishing ? "animate-spin" : ""} />
                    <span>{isPolishing ? "Polishing..." : "Run Polish"}</span>
                  </button>
                </div>
              </div>

              <textarea
                rows={18}
                value={manuscriptText}
                onChange={(e) => setManuscriptText(e.target.value)}
                placeholder="Write or paste narrative scenes here, or click 'Pull Recent Log Turns' to edit your ongoing adventure chronicle..."
                className="w-full p-5 rounded-xl bg-slate-950 border border-slate-800 text-base text-slate-100 font-serif-prose leading-relaxed outline-none focus:border-violet-500 resize-y"
              />
            </div>
          )}

          {/* Sub-Tab 3: Campaign & World Directives */}
          {subTab === "world_directives" && (
            <div className="p-6 rounded-xl bg-[#0f172a]/70 border border-slate-800 space-y-5">
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div>
                  <h2 className="text-lg font-bold text-slate-100 font-display">
                    Campaign Architecture & World Directives
                  </h2>
                  <p className="text-xs text-slate-400 mt-0.5">
                    Configure core world parameters, memory retention windows, and separate immediate scene state from silent background trivia.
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

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div className="space-y-1.5">
                  <label className="text-xs font-medium text-slate-300">Campaign Title</label>
                  <input
                    type="text"
                    value={activeProject.name}
                    onChange={(e) => updateActiveProject({ name: e.target.value })}
                    className="w-full px-3 py-2 rounded-lg bg-slate-950 border border-slate-800 text-xs text-slate-100 outline-none focus:border-violet-500"
                  />
                </div>

                <div className="space-y-1.5">
                  <label className="text-xs font-medium text-slate-300">World Setting / Universe</label>
                  <input
                    type="text"
                    value={activeProject.setting}
                    onChange={(e) => updateActiveProject({ setting: e.target.value })}
                    placeholder="e.g. Star Wars: Old Republic, Cyberpunk 2077, Custom Fantasy"
                    className="w-full px-3 py-2 rounded-lg bg-slate-950 border border-slate-800 text-xs text-slate-100 outline-none focus:border-violet-500"
                  />
                </div>

                <div className="space-y-1.5">
                  <label className="text-xs font-medium text-slate-300">Narrative Perspective</label>
                  <select
                    value={activeProject.narrativePerspective || "third_person"}
                    onChange={(e) =>
                      updateActiveProject({
                        narrativePerspective: e.target.value as "third_person" | "second_person"
                      })
                    }
                    className="w-full px-3 py-2 rounded-lg bg-slate-950 border border-slate-800 text-xs text-slate-100 outline-none focus:border-violet-500"
                  >
                    <option value="third_person">Third Person ("Shima draws her blade...")</option>
                    <option value="second_person">Second Person ("You draw your blade...")</option>
                  </select>
                </div>

                <div className="space-y-1.5">
                  <label className="text-xs font-medium text-slate-300">
                    Sliding Memory Window ({activeProject.slidingContextTurns || 12} turns)
                  </label>
                  <input
                    type="range"
                    min={4}
                    max={30}
                    value={activeProject.slidingContextTurns || 12}
                    onChange={(e) =>
                      updateActiveProject({ slidingContextTurns: parseInt(e.target.value, 10) })
                    }
                    className="w-full accent-violet-500 cursor-pointer"
                  />
                </div>

                <div className="space-y-1.5">
                  <label className="text-xs font-medium text-slate-300">
                    Turn / Episode Header Template
                  </label>
                  <input
                    type="text"
                    value={activeProject.turnHeader || ""}
                    onChange={(e) => updateActiveProject({ turnHeader: e.target.value })}
                    placeholder="e.g. Act I · The Lower Wards"
                    className="w-full px-3 py-2 rounded-lg bg-slate-950 border border-slate-800 text-xs text-slate-100 outline-none focus:border-violet-500"
                  />
                </div>

                <div className="space-y-1.5">
                  <label className="text-xs font-medium text-slate-300">Visual Theme</label>
                  <select
                    value={activeProject.themeId || "slate"}
                    onChange={(e) => updateActiveProject({ themeId: e.target.value })}
                    className="w-full px-3 py-2 rounded-lg bg-slate-950 border border-slate-800 text-xs text-slate-100 outline-none focus:border-violet-500"
                  >
                    {Object.values(THEME_PRESETS).map((t) => (
                      <option key={t.id} value={t.id}>
                        {t.name}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div className="space-y-1.5">
                <label className="text-xs font-medium text-slate-300">
                  Immediate Scene State & Grounding (Pinned to Active Scene)
                </label>
                <textarea
                  rows={4}
                  value={activeProject.persistentContext || ""}
                  onChange={(e) => updateActiveProject({ persistentContext: e.target.value })}
                  placeholder="Immediate location, current date/time, active party inventory, or ongoing crisis..."
                  className="w-full p-3 rounded-lg bg-slate-950 border border-slate-800 text-xs text-slate-100 leading-relaxed outline-none focus:border-violet-500 resize-y"
                />
              </div>

              <div className="space-y-1.5">
                <label className="text-xs font-medium text-slate-300">
                  Past Session Trivia & Episodic Archive (Silent Background Truth — Only Retrieved When Referenced)
                </label>
                <textarea
                  rows={3}
                  value={activeProject.pastSessionTrivia || ""}
                  onChange={(e) => updateActiveProject({ pastSessionTrivia: e.target.value })}
                  placeholder="Past conversation topics, minor medical/domestic details, or earlier session banter held silently in reserve unless triggered by the current turn..."
                  className="w-full p-3 rounded-lg bg-slate-950 border border-slate-800 text-xs text-slate-300 leading-relaxed outline-none focus:border-violet-500 resize-y"
                />
              </div>

              <div className="space-y-1.5">
                <label className="text-xs font-medium text-slate-300">
                  Campaign Plot Overview & Story Arcs
                </label>
                <textarea
                  rows={4}
                  value={activeProject.plotOverview || ""}
                  onChange={(e) => updateActiveProject({ plotOverview: e.target.value })}
                  placeholder="Major story arcs, faction conflicts, and long-term campaign hooks..."
                  className="w-full p-3 rounded-lg bg-slate-950 border border-slate-800 text-xs text-slate-100 leading-relaxed outline-none focus:border-violet-500 resize-y"
                />
              </div>

              <div className="space-y-1.5">
                <label className="text-xs font-medium text-slate-300">
                  Custom Storyteller Directives & Rules
                </label>
                <textarea
                  rows={4}
                  value={activeProject.customInstructions || ""}
                  onChange={(e) => updateActiveProject({ customInstructions: e.target.value })}
                  placeholder="Specific rules, combat lethality preferences, or tone guardrails..."
                  className="w-full p-3 rounded-lg bg-slate-950 border border-slate-800 text-xs text-slate-100 leading-relaxed outline-none focus:border-violet-500 resize-y"
                />
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
