import { generateAuthorStyleBlueprint } from "./authorStyles.ts";
import { isPacingCustomAdjusted, isMoodCustomAdjusted } from "../types.ts";

export interface PromptSectionBreakdown {
  id: string;
  title: string;
  tag: string;
  tokenCount: number;
  content: string;
}

export interface CompiledNarratorPromptResult {
  systemPrompt: string;
  frontierAnchor: string;
  activeAuthorString: string;
  extraSpicyMode: boolean;
  narrativePerspective: "second_person" | "third_person";
  activeCastVoiceLocksCount: number;
  totalEstimatedTokens: number;
  sectionsBreakdown: PromptSectionBreakdown[];
}

/**
 * Pass-through text normalizer with zero regex post-processing so the model's
 * natural literary output is preserved untouched.
 */
export function sanitizeLazyTrailingQuestionsAndSlop(rawProse: string): string {
  if (!rawProse || typeof rawProse !== "string") return "";
  return rawProse.trim();
}

/**
 * Splits a raw Storyteller response into In-Character prose and Nyx's OOC director commentary
 * using direct tag boundary slicing with zero regular expressions.
 */
export function splitNarrativeAndNyxCommentary(rawText: string): {
  icProse: string;
  nyxCommentary: string;
} {
  if (!rawText || typeof rawText !== "string") {
    return { icProse: "", nyxCommentary: "" };
  }

  const trimmedInput = rawText.trim();
  const lowerInput = trimmedInput.toLowerCase();
  const openTagIdx = lowerInput.indexOf("<nyx_commentary");

  if (openTagIdx !== -1) {
    const tagCloseBracketIdx = trimmedInput.indexOf(">", openTagIdx);
    const closeTagIdx = lowerInput.indexOf("</nyx_commentary>", openTagIdx);

    if (tagCloseBracketIdx !== -1) {
      const beforeTag = trimmedInput.slice(0, openTagIdx).trim();
      const innerStart = tagCloseBracketIdx + 1;
      const innerEnd = closeTagIdx !== -1 ? closeTagIdx : trimmedInput.length;
      const commentary = trimmedInput.slice(innerStart, innerEnd).trim();
      const afterClose =
        closeTagIdx !== -1
          ? trimmedInput.slice(closeTagIdx + "</nyx_commentary>".length).trim()
          : "";
      const combinedIc = [beforeTag, afterClose].filter(Boolean).join("\n\n").trim();
      return {
        icProse: combinedIc || trimmedInput,
        nyxCommentary: commentary
      };
    }
  }

  return {
    icProse: trimmedInput,
    nyxCommentary: ""
  };
}

/**
 * Synthesizes a brief fallback OOC note when the model response does not include an explicit <nyx_commentary> block.
 */
export function synthesizeContextualNyxCommentary(params: {
  icProse: string;
  latestUserText?: string;
  userNickname?: string;
  extraSpicyMode?: boolean;
  activeAuthorString?: string;
  activeCastNames?: string[];
  isRegeneration?: boolean;
  turnIndex?: number;
}): string {
  const {
    userNickname = "Adventurer",
    activeAuthorString = "Natural Literary Fiction",
    activeCastNames = [],
    isRegeneration = false
  } = params;

  const castLabel = activeCastNames.length > 0 ? ` with ${activeCastNames.slice(0, 2).join(" & ")}` : "";
  if (isRegeneration) {
    return `Fresh take rolled in the voice of ${activeAuthorString}${castLabel}, ${userNickname}.`;
  }
  return `Scene flowing in the voice of ${activeAuthorString}${castLabel}, ${userNickname}.`;
}

/**
 * Natural-language character profile formatter that emits populated fields cleanly as reference context.
 */
export function synthesizeCharacterPersonaParagraph(c: any): string {
  if (!c) return "";

  const segments: string[] = [];

  if (c.canonDelta || c.timelineStage) {
    const stagePart = c.timelineStage ? ` (${c.timelineStage.trim()})` : "";
    const deltaPart = c.canonDelta ? c.canonDelta.trim() : "";
    segments.push(`Continuity${stagePart}: ${deltaPart}`.trim());
  }

  const coreEssence =
    c.personaSynthesis ||
    c.description ||
    c.customFields?.["Behavioral Framework & Personality Protocols"] ||
    "";
  if (coreEssence && String(coreEssence).trim()) {
    segments.push(String(coreEssence).trim());
  }

  if (c.coreContradiction) {
    segments.push(`Inner dynamic: ${String(c.coreContradiction).trim()}`);
  }
  if (c.temperament && c.temperament !== coreEssence) {
    segments.push(`Temperament: ${String(c.temperament).trim()}`);
  }
  if (c.motivationsSecrets) {
    segments.push(`Motivations: ${String(c.motivationsSecrets).trim()}`);
  }

  const voice =
    c.voiceCadence ||
    c.customFields?.["Linguistic Patterns & Dialogue Samples"] ||
    c.personality;
  if (voice) {
    segments.push(`Voice & cadence: ${String(voice).trim()}`);
  }

  const mannerisms =
    c.mannerisms ||
    c.customFields?.["Physical Profile & Manifestation"];
  if (mannerisms) {
    segments.push(`Mannerisms: ${String(mannerisms).trim()}`);
  }

  if (c.ensembleDynamic) {
    segments.push(`Ensemble rapport: ${String(c.ensembleDynamic).trim()}`);
  }

  const physicalParts = [c.appearanceBuild, c.distinguishingMarks, c.appearance]
    .filter(Boolean)
    .map((s: string) => String(s).trim());
  if (physicalParts.length > 0) {
    segments.push(`Physical details: ${physicalParts.join("; ")}`);
  }

  if (c.signatureItems && String(c.signatureItems).trim()) {
    segments.push(`Gear & items: ${String(c.signatureItems).trim()}`);
  }

  if (c.attireWardrobe && String(c.attireWardrobe).trim()) {
    segments.push(`Wardrobe & style: ${String(c.attireWardrobe).trim()}`);
  }

  if (c.backstory && String(c.backstory).trim()) {
    segments.push(`History & background: ${String(c.backstory).trim()}`);
  }

  if (c.relationships && String(c.relationships).trim()) {
    segments.push(`Relationships: ${String(c.relationships).trim()}`);
  }

  if (c.tacticalStyle && String(c.tacticalStyle).trim()) {
    segments.push(`Action style: ${String(c.tacticalStyle).trim()}`);
  }

  if (c.customFields && typeof c.customFields === "object") {
    const extraEntries = Object.entries(c.customFields)
      .filter(
        ([k, v]) =>
          Boolean(v) &&
          k !== "Behavioral Framework & Personality Protocols" &&
          k !== "Linguistic Patterns & Dialogue Samples" &&
          k !== "Physical Profile & Manifestation"
      )
      .map(([k, v]) => `${k}: ${String(v).trim()}`);
    if (extraEntries.length > 0) {
      segments.push(extraEntries.join(" | "));
    }
  }

  if (c.aiNarratorDirective && String(c.aiNarratorDirective).trim()) {
    segments.push(`Notes: ${String(c.aiNarratorDirective).trim()}`);
  }

  return segments.join(" | ").trim();
}

const PLACEHOLDER_CODEX_NAMES = new Set([
  "new codex entry",
  "new entry",
  "new character",
  "new npc",
  "new companion",
  "unnamed",
  "unnamed entry",
  "unnamed character",
  "unnamed npc",
  "untitled",
  "untitled entry",
  "untitled character",
  "placeholder"
]);

function isPlaceholderCodexName(name?: string): boolean {
  if (!name || typeof name !== "string") return true;
  const trimmed = name.trim().toLowerCase();
  if (!trimmed) return true;
  return PLACEHOLDER_CODEX_NAMES.has(trimmed);
}

/**
 * Formats active Scene cast profiles cleanly as reference context.
 */
export function buildActiveCastVoiceAndCanonLocks(
  characters: any[] = [],
  activeEntities: any[] = []
): { xmlContent: string; lockedCount: number; summaryNames: string[]; frontierProtocolCue: string } {
  const sourceList = activeEntities.length > 0 ? activeEntities : characters;
  const rawCast = sourceList.filter(
    (c: any) =>
      c &&
      c.name &&
      !isPlaceholderCodexName(c.name) &&
      !c.isPlayerCharacter &&
      c.type !== "pc" &&
      (!c.type || c.type === "npc" || c.type === "companion")
  );

  const seenCastNames = new Set<string>();
  const cast: any[] = [];
  for (const c of rawCast) {
    const key = String(c.name || "").trim().toLowerCase();
    if (!key || seenCastNames.has(key)) continue;
    seenCastNames.add(key);
    cast.push(c);
  }

  if (cast.length === 0) {
    return {
      xmlContent: "No specific companion or NPC profiles active in the current scene.",
      lockedCount: 0,
      summaryNames: [],
      frontierProtocolCue: ""
    };
  }

  const lines: string[] = [];
  const summaryNames: string[] = [];

  for (const c of cast.slice(0, 8)) {
    summaryNames.push(c.name);
    const paragraph = synthesizeCharacterPersonaParagraph(c);
    lines.push(`- ${c.name} (${c.role || c.type || "Character"}): ${paragraph}`);
  }

  return {
    xmlContent: lines.join("\n\n"),
    lockedCount: lines.length,
    summaryNames,
    frontierProtocolCue: `Active Scene Cast: ${summaryNames.join(", ")}.`
  };
}

/**
 * Clean, regex-free setting pass-through.
 */
export function separateTriviaFromWorldSetting(
  settingText?: string,
  persistentContextText?: string,
  existingPastTrivia?: string
): {
  cleanSetting: string;
  cleanPersistentContext: string;
  pastSessionTrivia: string;
  extractedCount: number;
} {
  return {
    cleanSetting: (settingText || "").trim() || "Custom World",
    cleanPersistentContext: (persistentContextText || "").trim(),
    pastSessionTrivia: (existingPastTrivia || "").trim(),
    extractedCount: 0
  };
}

export function filterTriggeredPastTrivia(
  pastSessionTrivia: string,
  _latestUserText: string,
  _characterNames: string[] = []
): string {
  return (pastSessionTrivia || "").trim();
}

/**
 * Compiles a minimal, natural-language narrator prompt that provides world context,
 * active scene cast profiles, and retrieved reference documents without tying the model's hands.
 */
export function buildNarratorSystemPrompt(params: {
  project?: any;
  characters?: any[];
  activeEntities?: any[];
  messages?: any[];
  loreDatabaseSection?: string;
  inContextSourcesPrompt?: string;
  availableDocsPrompt?: string;
  notes?: any[];
  tasks?: any[];
  pcLabel?: string;
  pcNames?: string[];
  isRegeneration?: boolean;
}): CompiledNarratorPromptResult {
  const proj = params.project || {};
  const characters = Array.isArray(params.characters)
    ? params.characters.filter((c: any) => c && !isPlaceholderCodexName(c.name))
    : [];
  const activeEntities = Array.isArray(params.activeEntities)
    ? params.activeEntities.filter((c: any) => c && !isPlaceholderCodexName(c.name))
    : characters;
  const notes = Array.isArray(params.notes) ? params.notes : Array.isArray(proj.keepNotes) ? proj.keepNotes : [];
  const tasks = Array.isArray(params.tasks) ? params.tasks : Array.isArray(proj.keepTasks) ? proj.keepTasks : [];

  const userNickname = proj.userNickname || "Adventurer";
  const narrativePerspective: "second_person" | "third_person" =
    proj.narrativePerspective === "second_person" ? "second_person" : "third_person";
  const extraSpicyMode = Boolean(proj.extraSpicyMode);

  const pcNames =
    params.pcNames && params.pcNames.length > 0
      ? params.pcNames.filter((n) => !isPlaceholderCodexName(n))
      : characters
          .filter((c: any) => c.isPlayerCharacter || c.type === "pc")
          .map((c: any) => c.name)
          .filter((n: any) => !isPlaceholderCodexName(n));

  const pcLabel =
    params.pcLabel ||
    (pcNames.length > 0
      ? `${pcNames.join(" / ")} (the Player Character)`
      : `the Player Character (${userNickname})`);

  const rawCreatorInput = proj.creatorNames || proj.stAuthorsMix || proj.styleGuide || "";
  const bp = generateAuthorStyleBlueprint(rawCreatorInput);
  const activeAuthorString = bp.targetAuthors;

  const effectivePacing = isPacingCustomAdjusted(proj.pacing)
    ? proj.pacing.trim()
    : bp.sceneEconomy;

  const effectiveMood = isMoodCustomAdjusted(proj.emotionalTone)
    ? proj.emotionalTone.trim()
    : `Natural atmosphere of ${activeAuthorString}`;

  const perspectiveNote =
    narrativePerspective === "second_person"
      ? `Write in second-person perspective ("you") for ${pcLabel}, portraying the world and cast around them while leaving ${pcLabel}'s own spoken dialogue and choices to ${userNickname}.`
      : `Write in third-person perspective for ${pcLabel}, portraying the world and cast around them while leaving ${pcLabel}'s own spoken dialogue and choices to ${userNickname}.`;

  const identityAndStyleContent = [
    `You are the Storyteller running an interactive narrative for ${userNickname}.`,
    `Literary Voice: ${activeAuthorString} — ${bp.proseArchitecture}`,
    `Perspective & Role: ${perspectiveNote}`,
    extraSpicyMode
      ? `Tone Calibration: Extra Spicy mode is active; embrace mature romantic and physical chemistry naturally when the scene calls for it.`
      : ""
  ]
    .filter(Boolean)
    .join("\n");

  const formattedNotes =
    notes.length > 0
      ? notes
          .slice(0, 8)
          .map((n: any) => `${n.title || "Note"}: ${n.content || ""}`)
          .join(" | ")
      : "";
  const formattedTasks =
    tasks.length > 0
      ? tasks
          .filter((t: any) => !t.completed)
          .slice(0, 8)
          .map((t: any) => t.text)
          .join(" | ")
      : "";

  const worldContextLines = [
    proj.setting ? `Setting: ${proj.setting.trim()}` : "",
    `Atmosphere: ${effectiveMood}`,
    `Pacing: ${effectivePacing}`,
    proj.plotOverview ? `Plot Overview: ${proj.plotOverview.trim()}` : "",
    proj.persistentContext ? `Scene Context: ${proj.persistentContext.trim()}` : "",
    proj.customInstructions ? `Campaign Notes: ${proj.customInstructions.trim()}` : "",
    formattedNotes ? `Scratchpad: ${formattedNotes}` : "",
    formattedTasks ? `Active Objectives: ${formattedTasks}` : "",
    proj.ragSummary ? `Story Summary So Far: ${proj.ragSummary.trim()}` : ""
  ].filter(Boolean);

  const worldStateContent = worldContextLines.join("\n");
  const voiceLocks = buildActiveCastVoiceAndCanonLocks(characters, activeEntities);

  const loreAndRagContent = [
    params.loreDatabaseSection || "",
    params.inContextSourcesPrompt || "",
    params.availableDocsPrompt || ""
  ]
    .filter(Boolean)
    .join("\n\n");

  const outputProtocolContent = [
    `Write the story narration and dialogue naturally in the voice of ${activeAuthorString}.`,
    `At the end of your response, you may include a brief out-of-character reaction from Nyx to ${userNickname} wrapped in <nyx_commentary>...</nyx_commentary>.`
  ].join("\n");

  const rawSections: { id: string; title: string; tag: string; body: string }[] = [
    {
      id: "narrator_identity",
      title: `Storyteller Voice & Perspective (${activeAuthorString})`,
      tag: "narrator_voice_and_perspective",
      body: identityAndStyleContent
    },
    {
      id: "world_state",
      title: "Campaign World & Scene Context",
      tag: "campaign_world_context",
      body: worldStateContent
    },
    {
      id: "cast_voice_locks",
      title: `Active Scene Cast (${voiceLocks.lockedCount})`,
      tag: "active_scene_cast",
      body: voiceLocks.xmlContent
    },
    {
      id: "lore_rag",
      title: "Campaign Reference Documents & Lore",
      tag: "campaign_reference_lore",
      body: loreAndRagContent || "No additional reference documents."
    },
    {
      id: "output_protocol",
      title: "Output Format",
      tag: "output_format",
      body: outputProtocolContent
    }
  ];

  const sectionsBreakdown: PromptSectionBreakdown[] = rawSections.map((s) => {
    const xmlBlock = `<${s.tag}>\n${s.body}\n</${s.tag}>`;
    return {
      id: s.id,
      title: s.title,
      tag: s.tag,
      tokenCount: Math.max(1, Math.round(xmlBlock.length / 3.8)),
      content: xmlBlock
    };
  });

  const systemPrompt = sectionsBreakdown.map((s) => s.content).join("\n\n");

  const frontierAnchor = `\n\n<turn_frontier_anchor>
Continue the current scene naturally in the voice of ${activeAuthorString} (${
    narrativePerspective === "second_person" ? "second-person" : "third-person"
  }). ${voiceLocks.frontierProtocolCue} Conclude with a brief note inside <nyx_commentary>...</nyx_commentary>.
</turn_frontier_anchor>`;

  const totalEstimatedTokens =
    sectionsBreakdown.reduce((acc, s) => acc + s.tokenCount, 0) +
    Math.round(frontierAnchor.length / 3.8);

  return {
    systemPrompt,
    frontierAnchor,
    activeAuthorString,
    extraSpicyMode,
    narrativePerspective,
    activeCastVoiceLocksCount: voiceLocks.lockedCount,
    totalEstimatedTokens,
    sectionsBreakdown
  };
}
