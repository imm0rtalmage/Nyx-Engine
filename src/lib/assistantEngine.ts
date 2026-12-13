import {
  AssistantCitation,
  AssistantClaimSegment,
  AssistantSourceType,
  CharacterProfile,
  KeepNote,
  KeepTask,
  LoreSource,
  Message,
  Project,
  StagedActionProposal,
  StagedProposalActionType
} from "../types";

export interface DriveCorpusFile {
  id: string;
  name: string;
  mimeType: string;
  content: string;
  webViewLink?: string;
  modifiedTime?: string;
}

export type SourceOfTruthTier = 1 | 2 | 3 | 4 | 5;

export const SOURCE_OF_TRUTH_TIER_LABELS: Record<SourceOfTruthTier, string> = {
  1: "Tier 1: Lore Codex & Campaign Config (Supreme Delta)",
  2: "Tier 2: Assistant-Uploaded Files (Session Delta)",
  3: "Tier 3: Campaign Attached Files & Adventure Log",
  4: "Tier 4: Google Drive & External Archives",
  5: "Tier 5: Online / Base Setting Canon"
};

export interface AssistantUploadedAttachment {
  id?: string;
  name: string;
  content: string;
  mimeType?: string;
}

export interface UniversalCorpusItem {
  sourceId: string; // e.g. "CODEX-katara", "ATTACH-file-1", "DOC-src-1", "TURN-4", "DRIVE-1a2b", "NOTE-1", "CONFIG-CAMPAIGN"
  sourceType: AssistantSourceType;
  sourceOfTruthTier: SourceOfTruthTier;
  tierLabel: string;
  title: string;
  fullText: string;
  deepLink: string;
  turnNumber?: number;
  messageId?: string;
  messageRole?: "user" | "nyx" | "assistant";
  isEditableStorytellerTurn?: boolean;
  entityId?: string;
  docId?: string;
  driveFileId?: string;
  driveMimeType?: string;
  keywords: string[];
  isSparseDelta?: boolean;
}

export interface UniversalCorpus {
  items: UniversalCorpusItem[];
  bySourceId: Map<string, UniversalCorpusItem>;
}

export interface TieredSearchEvaluation {
  citationsSatisfied: boolean;
  stoppedAtTier: SourceOfTruthTier | null;
  stoppedAtTierLabel: string | null;
  matchedItems: { item: UniversalCorpusItem; score: number; matchedPrimaryCount: number }[];
  tierCounts: Record<SourceOfTruthTier, number>;
}

function cleanStoryText(raw: string): string {
  if (!raw) return "";
  const commStart = raw.indexOf("<nyx_commentary>");
  if (commStart !== -1) {
    const commEnd = raw.indexOf("</nyx_commentary>", commStart);
    if (commEnd !== -1) {
      return (raw.slice(0, commStart) + raw.slice(commEnd + "</nyx_commentary>".length)).trim();
    }
    return raw.slice(0, commStart).trim();
  }
  return raw.trim();
}

function toCleanSourceSlug(raw: string, fallback: string): string {
  const lower = (raw || fallback).toLowerCase().trim();
  let out = "";
  let prevDash = false;
  for (let i = 0; i < lower.length; i++) {
    const ch = lower[i];
    const isAlnum = (ch >= "a" && ch <= "z") || (ch >= "0" && ch <= "9");
    if (isAlnum) {
      out += ch;
      prevDash = false;
    } else if (!prevDash && out.length > 0) {
      out += "-";
      prevDash = true;
    }
  }
  if (out.endsWith("-")) {
    out = out.slice(0, -1);
  }
  return out.slice(0, 28) || fallback;
}

export function formatCharacterVerbatimBlock(c: CharacterProfile): string {
  const lines: string[] = [
    `Name: ${c.name}`,
    `Category: ${(c.type || (c.isPlayerCharacter ? "pc" : "npc")).toUpperCase()}`
  ];
  if (c.role && c.role.trim() && c.role.trim().toLowerCase() !== "unspecified") {
    lines.push(`Role / Archetype: ${c.role.trim()}`);
  }
  if (c.factionName && c.factionName.trim()) {
    lines.push(`Faction: ${c.factionName.trim()}`);
  }
  if (c.isInScene || c.isPlayerCharacter || c.type === "pc") {
    lines.push(`Scene Status: Active in Scene`);
  }

  const traitLines: string[] = [];
  if (c.canonDelta) traitLines.push(`Canon Delta (Supreme Tier 1 Override): ${c.canonDelta}`);
  if (c.timelineStage) traitLines.push(`Timeline Stage: ${c.timelineStage}`);
  if (c.personaSynthesis) traitLines.push(`Living Persona Synthesis: ${c.personaSynthesis}`);
  if (c.coreContradiction) traitLines.push(`Core Contradiction: ${c.coreContradiction}`);
  if (c.ensembleDynamic) traitLines.push(`Ensemble Chemistry: ${c.ensembleDynamic}`);
  if (c.description) traitLines.push(`Description / Overview: ${c.description}`);
  if (c.backstory) traitLines.push(`Backstory: ${c.backstory}`);
  if (c.appearanceBuild) traitLines.push(`Permanent Physiology & Build: ${c.appearanceBuild}`);
  if (c.distinguishingMarks) traitLines.push(`Permanent Features, Marks & Cyberware: ${c.distinguishingMarks}`);
  if (c.attireWardrobe) traitLines.push(`Context-Aware Attire, Suits & Wardrobe Aesthetic: ${c.attireWardrobe}`);
  if (c.voiceCadence) traitLines.push(`Voice & Dialogue Cadence: ${c.voiceCadence}`);
  if (c.mannerisms) traitLines.push(`Mannerisms & Body Language: ${c.mannerisms}`);
  if (c.temperament) traitLines.push(`Temperament & Triggers: ${c.temperament}`);
  if (c.motivationsSecrets) traitLines.push(`Motivations & Secrets: ${c.motivationsSecrets}`);
  if (c.tacticalStyle) traitLines.push(`Tactical Style & Doctrine: ${c.tacticalStyle}`);
  if (c.signatureItems) traitLines.push(`Signature Gear & Loadout: ${c.signatureItems}`);
  if (c.relationships) traitLines.push(`Relationships: ${c.relationships}`);
  if (Array.isArray(c.romanceTracks) && c.romanceTracks.length > 0) {
    traitLines.push(
      `Relationship Tracks: ${c.romanceTracks
        .map((r) => `${r.npcName} (${r.relationshipStatus} | Milestones: ${r.milestones} | Openness: ${r.openness})`)
        .join("; ")}`
    );
  }
  if (c.customFields && Object.keys(c.customFields).length > 0) {
    for (const [k, v] of Object.entries(c.customFields)) {
      if (v) traitLines.push(`${k}: ${v}`);
    }
  }

  lines.push(...traitLines);
  const totalTraitChars = traitLines.join(" ").length;
  if (traitLines.length <= 3 && totalTraitChars < 300) {
    lines.push(
      `Delta Inheritance Rule: Sparse Tier 1 Override — overrides ONLY the trait(s) explicitly stated above; all other physical, vocal, historical, and ability attributes inherit from Tiers 2–5.`
    );
  }

  return lines.join("\n");
}

export function buildUniversalCorpus(params: {
  project?: Partial<Project>;
  characters?: CharacterProfile[];
  messages?: Message[];
  sources?: LoreSource[];
  notes?: KeepNote[];
  tasks?: KeepTask[];
  driveFiles?: DriveCorpusFile[];
  assistantAttachments?: AssistantUploadedAttachment[];
}): UniversalCorpus {
  const items: UniversalCorpusItem[] = [];
  const bySourceId = new Map<string, UniversalCorpusItem>();

  const register = (item: UniversalCorpusItem) => {
    items.push(item);
    bySourceId.set(item.sourceId.toUpperCase(), item);
    bySourceId.set(item.sourceId, item);
  };

  const project = params.project || {};
  const characters = Array.isArray(params.characters) ? params.characters : [];
  const messages = Array.isArray(params.messages) ? params.messages : [];
  const sources = Array.isArray(params.sources) ? params.sources : [];
  const notes = Array.isArray(params.notes) ? params.notes : [];
  const tasks = Array.isArray(params.tasks) ? params.tasks : [];
  const driveFiles = Array.isArray(params.driveFiles) ? params.driveFiles : [];
  const assistantAttachments = Array.isArray(params.assistantAttachments) ? params.assistantAttachments : [];

  // 1. Campaign Settings & Directives -> Tier 1: Lore Codex & Campaign Config (Supreme Delta)
  const configText = [
    `Campaign Name: ${project.name || "Untitled Campaign"}`,
    `World Setting: ${project.setting || "Custom World"}`,
    `Author Voice / Style Mix: ${project.creatorNames || project.stAuthorsMix || "Master Literary"}`,
    `Narrative Perspective: ${project.narrativePerspective === "second_person" ? "Second Person" : "Third Person"}`,
    `Pacing: ${project.pacing || "Default to Author(s)"}`,
    `Emotional Tone: ${project.emotionalTone || "Default to Author(s)"}`,
    project.persistentContext ? `Persistent Scene Context: ${project.persistentContext}` : "",
    project.plotOverview ? `Plot Overview: ${project.plotOverview}` : "",
    project.customInstructions ? `Custom Directives: ${project.customInstructions}` : "",
    project.ragSummary ? `Rolling Memory Summary: ${project.ragSummary}` : ""
  ]
    .filter(Boolean)
    .join("\n");

  register({
    sourceId: "CONFIG-CAMPAIGN",
    sourceType: "campaign_setting",
    sourceOfTruthTier: 1,
    tierLabel: SOURCE_OF_TRUTH_TIER_LABELS[1],
    title: `Campaign Settings & Directives (${project.name || "Active Campaign"})`,
    fullText: configText,
    deepLink: "internal://settings/campaign",
    keywords: ["setting", "voice", "author", "style", "context", "plot", "rules", (project.setting || "").toLowerCase()]
  });

  // Helper to ensure unique sourceIds even when two documents share the first 28 characters
  const makeUniqueSourceId = (prefix: string, rawSlug: string, fallbackIdx: number): string => {
    const base = `${prefix}-${rawSlug || fallbackIdx}`;
    if (!bySourceId.has(base.toUpperCase())) return base;
    let suffix = 2;
    while (bySourceId.has(`${base}-${suffix}`.toUpperCase())) {
      suffix++;
    }
    return `${base}-${suffix}`;
  };

  const decodeBase64Utf8 = (rawBase64: string): string => {
    try {
      const clean = rawBase64.includes(",") ? rawBase64.split(",")[1] : rawBase64;
      const trimmed = (clean || "").replace(/\s/g, "");
      if (!trimmed) return "";
      if (typeof Buffer !== "undefined") {
        return Buffer.from(trimmed, "base64").toString("utf-8");
      }
      if (typeof atob === "function") {
        const binary = atob(trimmed);
        const bytes = Uint8Array.from(binary, (c) => c.charCodeAt(0));
        return new TextDecoder("utf-8").decode(bytes);
      }
    } catch {
      // ignore invalid base64
    }
    return "";
  };

  const resolveLoreSourceText = (s: LoreSource): string => {
    const rawContent = (s.content || "").trim();
    const isPlaceholder =
      !rawContent ||
      rawContent === "Attached binary asset." ||
      rawContent === "Attached reference document." ||
      rawContent === "[Pending Dynamic Read]" ||
      rawContent === "[Image File Attached]";

    const b64Candidate =
      s.fileBase64 ||
      (s.url && s.url.startsWith("data:") ? s.url : "") ||
      (s.extra && typeof s.extra.fileBase64 === "string" ? s.extra.fileBase64 : "");

    if (b64Candidate) {
      const mime = (s.fileMimeType || s.mimeType || "").toLowerCase();
      const isBinaryMedia =
        mime.startsWith("image/") ||
        mime.startsWith("audio/") ||
        mime.startsWith("video/") ||
        mime === "application/pdf";
      if (!isBinaryMedia) {
        const decoded = decodeBase64Utf8(b64Candidate).trim();
        if (decoded && (isPlaceholder || decoded.length > rawContent.length)) {
          return decoded;
        }
      }
    }
    return isPlaceholder ? "" : rawContent;
  };

  // 2. Character & Lore Codex Profiles -> ALL in Tier 1 (Supreme Delta Override)
  characters.forEach((c, idx) => {
    const cleanSlug = toCleanSourceSlug(c.name || "", `entity-${idx + 1}`);
    const sourceId = makeUniqueSourceId("CODEX", cleanSlug || c.id, idx + 1);
    const fullText = formatCharacterVerbatimBlock(c);
    const isSparseDelta = fullText.includes("Delta Inheritance Rule: Sparse Tier 1 Override");
    const keys = [
      (c.name || "").toLowerCase(),
      (c.role || "").toLowerCase(),
      (c.factionName || "").toLowerCase(),
      ...(Array.isArray(c.activationKeys) ? c.activationKeys.map((k) => k.toLowerCase()) : [])
    ].filter(Boolean);

    register({
      sourceId,
      sourceType: "codex_profile",
      sourceOfTruthTier: 1,
      tierLabel: SOURCE_OF_TRUTH_TIER_LABELS[1],
      title: `Codex: ${c.name} (${c.role || c.type || "NPC"})`,
      fullText,
      deepLink: `internal://codex/${c.id}`,
      entityId: c.id,
      keywords: keys,
      isSparseDelta
    });
  });

  // 3. Keep Notes & Tasks -> Tier 1: Lore Codex & Campaign Config
  notes.forEach((n, idx) => {
    const sourceId = `NOTE-${idx + 1}`;
    register({
      sourceId,
      sourceType: "keep_note",
      sourceOfTruthTier: 1,
      tierLabel: SOURCE_OF_TRUTH_TIER_LABELS[1],
      title: `Campaign Note: ${n.title || `Note #${idx + 1}`}`,
      fullText: `${n.title}: ${n.content || ""}`,
      deepLink: `internal://note/${n.id}`,
      keywords: [(n.title || "").toLowerCase()]
    });
  });

  if (tasks.length > 0) {
    register({
      sourceId: "NOTE-TASKS",
      sourceType: "keep_note",
      sourceOfTruthTier: 1,
      tierLabel: SOURCE_OF_TRUTH_TIER_LABELS[1],
      title: "Campaign Objectives & Checklist",
      fullText: tasks.map((t) => `[${t.completed ? "Completed" : "Active"}] ${t.text}`).join("\n"),
      deepLink: "internal://settings/tasks",
      keywords: ["task", "tasks", "objective", "objectives", "quest", "checklist"]
    });
  }

  // 4. Assistant-Uploaded Files (Session Delta) -> Tier 2 (ATTACH-...)
  assistantAttachments.forEach((att, idx) => {
    const rawContent = (att.content || "").trim();
    if (!rawContent) return;
    const cleanSlug = toCleanSourceSlug(att.name || "", `upload-${idx + 1}`);
    const sourceId = makeUniqueSourceId("ATTACH", cleanSlug || att.id || String(idx + 1), idx + 1);
    const body = [
      `Assistant Uploaded File: ${att.name}`,
      `Source-of-Truth Tier: ${SOURCE_OF_TRUTH_TIER_LABELS[2]}`,
      `Content:\n${rawContent}`
    ].join("\n");

    register({
      sourceId,
      sourceType: "assistant_upload",
      sourceOfTruthTier: 2,
      tierLabel: SOURCE_OF_TRUTH_TIER_LABELS[2],
      title: `Assistant Upload: ${att.name}`,
      fullText: body,
      deepLink: `internal://assistant-upload/${att.id || idx + 1}`,
      keywords: [(att.name || "").toLowerCase()]
    });
  });

  // 5. Attached Campaign Grounding Documents -> Tier 3: Campaign Attached Files & Adventure Log
  sources.forEach((s, idx) => {
    const cleanSlug = toCleanSourceSlug(s.name || "", `doc-${idx + 1}`);
    const sourceId = makeUniqueSourceId("DOC", cleanSlug || s.id, idx + 1);
    const resolvedContent = resolveLoreSourceText(s);
    const tier: SourceOfTruthTier = 3;
    const sem = s.semanticIndex;
    const body = [
      `Document Title: ${s.name}`,
      `Source-of-Truth Tier: ${SOURCE_OF_TRUTH_TIER_LABELS[tier]}`,
      `Type: ${s.type || "document"} (${s.isActive !== false ? "Active Grounding" : "Inactive"})`,
      sem?.categoryLabel ? `Semantic Category: ${sem.categoryLabel}` : "",
      sem?.subjects && sem.subjects.length > 0 ? `Subjects & Entities: ${sem.subjects.join(", ")}` : "",
      sem?.synopsis ? `Canonical Synopsis: ${sem.synopsis}` : s.summary ? `Summary: ${s.summary}` : "",
      sem?.semanticHooks && sem.semanticHooks.length > 0 ? `Scene Relevance Hooks: ${sem.semanticHooks.join(" | ")}` : "",
      resolvedContent ? `Content:\n${resolvedContent}` : ""
    ]
      .filter(Boolean)
      .join("\n");

    const deepLink = s.gdocId
      ? `https://docs.google.com/document/d/${s.gdocId}/edit`
      : `internal://doc/${s.id}`;

    const semanticKeywords = [
      (s.name || "").toLowerCase(),
      ...(sem?.categoryLabel ? [sem.categoryLabel.toLowerCase()] : []),
      ...(Array.isArray(sem?.subjects) ? sem.subjects.map((subj) => subj.toLowerCase()) : []),
      ...(Array.isArray(sem?.semanticHooks) ? sem.semanticHooks.map((h) => h.toLowerCase()) : []),
      ...(Array.isArray(s.topics) ? s.topics.map((t) => t.toLowerCase()) : [])
    ];

    register({
      sourceId,
      sourceType: "campaign_doc",
      sourceOfTruthTier: tier,
      tierLabel: SOURCE_OF_TRUTH_TIER_LABELS[tier],
      title: `Campaign Doc: ${s.name}${sem?.categoryLabel ? ` (${sem.categoryLabel})` : ""}`,
      fullText: body,
      deepLink,
      docId: s.id,
      driveFileId: s.gdocId,
      keywords: semanticKeywords
    });
  });

  // 6. Full Narrative Adventure Log Turns (TURN-1 .. TURN-N) -> Tier 3: Campaign Attached Files & Adventure Log
  messages.forEach((m, idx) => {
    const turnNumber = idx + 1;
    const sourceId = `TURN-${turnNumber}`;
    const activeVer =
      Array.isArray(m.versions) &&
      typeof m.activeVersionIndex === "number" &&
      m.versions[m.activeVersionIndex]
        ? m.versions[m.activeVersionIndex]
        : null;
    const rawContent = activeVer?.content || m.content || "";
    const cleanProse = cleanStoryText(rawContent);
    const isUser = m.role === "user";
    const speakerLabel = isUser ? `Player (${project.userNickname || "Protagonist"})` : "Storyteller";

    register({
      sourceId,
      sourceType: "narrative_turn",
      sourceOfTruthTier: 3,
      tierLabel: SOURCE_OF_TRUTH_TIER_LABELS[3],
      title: `Narrative Turn #${turnNumber} (${speakerLabel})${m.turnHeader ? ` · ${m.turnHeader}` : ""}`,
      fullText: cleanProse,
      deepLink: `internal://turn/${turnNumber}`,
      turnNumber,
      messageId: m.id,
      messageRole: m.role,
      isEditableStorytellerTurn: !isUser,
      keywords: m.turnHeader ? [m.turnHeader.toLowerCase()] : []
    });
  });

  // 7. Live Google Drive Search Files -> Tier 4: Google Drive & External Archives
  driveFiles.forEach((df, idx) => {
    const sourceId = makeUniqueSourceId("DRIVE", df.id.slice(0, 16), idx + 1);
    const link =
      df.webViewLink ||
      (df.mimeType?.includes("document")
        ? `https://docs.google.com/document/d/${df.id}/edit`
        : `https://drive.google.com/file/d/${df.id}/view`);

    register({
      sourceId,
      sourceType: "google_drive",
      sourceOfTruthTier: 4,
      tierLabel: SOURCE_OF_TRUTH_TIER_LABELS[4],
      title: `Google Drive: ${df.name}`,
      fullText: `Google Drive File: ${df.name}\n${df.content || ""}`,
      deepLink: link,
      driveFileId: df.id,
      driveMimeType: df.mimeType,
      keywords: [(df.name || "").toLowerCase()]
    });
  });

  items.sort((a, b) => a.sourceOfTruthTier - b.sourceOfTruthTier);

  return { items, bySourceId };
}

/**
 * Evaluates the 4-Tier Cascading Canon Delta corpus directly without keyword or regex filtering.
 */
export function evaluateTieredSourceOfTruth(
  corpus: UniversalCorpus,
  _query: string = "",
  minCitations: number = 2
): TieredSearchEvaluation {
  const tierCounts: Record<SourceOfTruthTier, number> = { 1: 0, 2: 0, 3: 0, 4: 0, 5: 0 };
  const matchedItems: { item: UniversalCorpusItem; score: number; matchedPrimaryCount: number }[] = [];

  for (const item of corpus.items) {
    if (!item.fullText || !item.fullText.trim()) continue;
    tierCounts[item.sourceOfTruthTier] = (tierCounts[item.sourceOfTruthTier] || 0) + 1;
    matchedItems.push({ item, score: 1, matchedPrimaryCount: 1 });
  }

  return {
    citationsSatisfied: matchedItems.length >= minCitations,
    stoppedAtTier: matchedItems.length >= minCitations ? 3 : null,
    stoppedAtTierLabel: matchedItems.length >= minCitations ? SOURCE_OF_TRUTH_TIER_LABELS[3] : null,
    matchedItems,
    tierCounts
  };
}

/**
 * Formats the Universal Corpus in 4-Tier Cascading Canon Delta order so the LLM reads the natural-language
 * sources and narrative turns directly without keyword scoring, stop-word lists, or regex filtering:
 *   1. Tier 1: Lore Codex & Campaign Config (Supreme Delta Override — [CODEX-...], [CONFIG-CAMPAIGN], [NOTE-...])
 *   2. Tier 2: Assistant-Uploaded Files (Session Delta — [ATTACH-...])
 *   3. Tier 3: Campaign Attached Files & Adventure Log ([DOC-...], [TURN-...])
 *   4. Tier 4: Google Drive ([DRIVE-...])
 */
export function buildPromptCorpusWindow(
  corpus: UniversalCorpus,
  _query: string = "",
  _recentConversationText: string = ""
): string {
  const sections: string[] = [];

  sections.push(
    `=== 4-TIER CASCADING CANON DELTA HIERARCHY ===\nHigher tiers (Tier 1 > Tier 2 > Tier 3 > Tier 4 > Tier 5) act as SPARSE DELTA OVERRIDES over lower tiers. When a higher tier specifies an attribute, it overrides contradicting baseline details in lower tiers while inheriting all unmentioned traits from lower tiers. Always cite the relevant Source IDs in brackets (e.g. [CONFIG-CAMPAIGN], [CODEX-...], [DOC-...], [TURN-1]).`
  );

  // TIER 1: LORE CODEX & CAMPAIGN CONFIG (Supreme Delta)
  const tier1Items = corpus.items.filter((i) => i.sourceOfTruthTier === 1);
  if (tier1Items.length > 0) {
    const tier1Blocks = tier1Items.map(
      (item) => `=== [${item.sourceId}] ${item.title} (${item.tierLabel}) ===\n${item.fullText.slice(0, 8000)}`
    );
    sections.push(
      `--- TIER 1: LORE CODEX & CAMPAIGN CONFIG — SUPREME DELTA (${tier1Items.length} sources) ---\n${tier1Blocks.join("\n\n")}`
    );
  }

  // TIER 2: ASSISTANT-UPLOADED FILES (Session Delta)
  const tier2Items = corpus.items.filter((i) => i.sourceOfTruthTier === 2);
  if (tier2Items.length > 0) {
    const tier2Blocks = tier2Items.map(
      (item) => `=== [${item.sourceId}] ${item.title} (${item.tierLabel}) ===\n${item.fullText.slice(0, 12000)}`
    );
    sections.push(
      `--- TIER 2: ASSISTANT-UPLOADED FILES — SESSION DELTA (${tier2Blocks.length} sources) ---\n${tier2Blocks.join("\n\n")}`
    );
  }

  // TIER 3A: CAMPAIGN ATTACHED FILES (DOC-...)
  const tier3Docs = corpus.items.filter((i) => i.sourceOfTruthTier === 3 && i.sourceType === "campaign_doc");
  if (tier3Docs.length > 0) {
    const docBlocks = tier3Docs.map(
      (item) => `=== [${item.sourceId}] ${item.title} (${item.tierLabel}) ===\n${item.fullText.slice(0, 12000)}`
    );
    sections.push(
      `--- TIER 3A: CAMPAIGN ATTACHED REFERENCE FILES (${tier3Docs.length} sources) ---\n${docBlocks.join("\n\n")}`
    );
  }

  // TIER 3B: NARRATIVE ADVENTURE LOG TURNS (TURN-...)
  const tier3Turns = corpus.items.filter((i) => i.sourceOfTruthTier === 3 && i.sourceType === "narrative_turn");
  if (tier3Turns.length > 0) {
    const orderedTurns = [...tier3Turns].sort((a, b) => (a.turnNumber || 0) - (b.turnNumber || 0));
    const turnBlocks = orderedTurns.map((t) => {
      const editabilityTag = t.isEditableStorytellerTurn
        ? `Editable Storyteller Turn · MessageID: ${t.messageId}`
        : `Read-Only Player Turn (SACROSANCT — cite only, never edit)`;
      return `=== [${t.sourceId}] ${t.title} [${editabilityTag}] ===\n${t.fullText}`;
    });

    sections.push(
      `--- TIER 3B: ADVENTURE LOG TURNS (${orderedTurns.length} turns) ---\n${turnBlocks.join("\n\n")}`
    );
  }

  // TIER 4: LIVE GOOGLE DRIVE SEARCH MATCHES
  const driveItems = corpus.items.filter((i) => i.sourceOfTruthTier === 4);
  if (driveItems.length > 0) {
    const driveBlocks = driveItems.map(
      (item) =>
        `=== [${item.sourceId}] ${item.title} (${item.tierLabel} · Link: ${item.deepLink}) ===\n${item.fullText.slice(0, 10000)}`
    );
    sections.push(`--- TIER 4: GOOGLE DRIVE FILES (${driveItems.length}) ---\n${driveBlocks.join("\n\n")}`);
  }

  return sections.join("\n\n");
}

/**
 * Fallback summary when running in offline mock mode without an API key.
 */
export function synthesizeGroundedCorpusAnswer(corpus: UniversalCorpus, _query: string = ""): string {
  if (corpus.items.length === 0) {
    return `I indexed your campaign workspace [CONFIG-CAMPAIGN]. Ask me any question or request an update in natural language!`;
  }
  const topItems = corpus.items.slice(0, 4);
  const bulletLines = topItems.map((item) => {
    const preview = item.fullText.trim().slice(0, 220);
    return `• **${item.title}** (${item.tierLabel}): "${preview}${item.fullText.length > 220 ? "..." : ""}" [${item.sourceId}]`;
  });
  return `Here are the active sources in your campaign workspace:\n\n${bulletLines.join("\n")}`;
}

/**
 * Extracts a clean verbatim quote snippet from a corpus item.
 */
export function extractBestVerbatimQuote(
  item: UniversalCorpusItem,
  proposedQuote?: string,
  _claimContext?: string
): string {
  const full = (item.fullText || "").trim();
  if (!full) return "Source record verified in workspace.";

  if (proposedQuote && proposedQuote.trim().length >= 12) {
    const cleanProp = proposedQuote.trim();
    const probeSlice = cleanProp.slice(0, Math.min(32, cleanProp.length)).toLowerCase();
    if (full.toLowerCase().includes(probeSlice)) {
      return cleanProp.length > 260 ? `${cleanProp.slice(0, 257)}...` : cleanProp;
    }
  }

  const lines = full
    .split("\n")
    .map((s) => s.trim())
    .filter(
      (s) =>
        s.length >= 10 &&
        !s.startsWith("Document Title:") &&
        !s.startsWith("Source-of-Truth Tier:") &&
        !s.startsWith("Type: ")
    );

  if (lines.length === 0) {
    return full.slice(0, 220);
  }

  const snippet = lines.slice(0, 3).join(" · ");
  return snippet.length > 260 ? `${snippet.slice(0, 257)}...` : snippet;
}

/**
 * Resolves all citations emitted by the LLM against the Universal Corpus.
 */
export function verifyAndNormalizeCitations(params: {
  rawCitations?: any[];
  replyText: string;
  corpus: UniversalCorpus;
  webGroundingChunks?: { title: string; uri: string; snippet?: string }[];
  latestQuery?: string;
}): {
  citations: AssistantCitation[];
  annotatedText: string;
} {
  const { rawCitations = [], replyText, corpus, webGroundingChunks = [] } = params;
  const verifiedCitations: AssistantCitation[] = [];
  const seenSourceIds = new Map<string, AssistantCitation>();

  const registerCitation = (c: Omit<AssistantCitation, "id">): AssistantCitation => {
    if (seenSourceIds.has(c.sourceId)) {
      return seenSourceIds.get(c.sourceId)!;
    }
    const nextId = String(verifiedCitations.length + 1);
    const fullCitation: AssistantCitation = { ...c, id: nextId };
    verifiedCitations.push(fullCitation);
    seenSourceIds.set(c.sourceId, fullCitation);
    return fullCitation;
  };

  // 1. Resolve structured citations returned by the model
  for (const rc of rawCitations) {
    if (!rc) continue;
    const rawId = String(rc.sourceId || rc.id || "").trim();
    const upperId = rawId.toUpperCase();
    const corpusItem =
      corpus.bySourceId.get(upperId) ||
      corpus.bySourceId.get(rawId) ||
      corpus.items.find(
        (it) =>
          it.sourceId.toLowerCase() === rawId.toLowerCase() ||
          (rc.sourceTitle && it.title.toLowerCase().includes(String(rc.sourceTitle).toLowerCase()))
      );

    if (corpusItem) {
      const quote = extractBestVerbatimQuote(corpusItem, rc.verbatimQuote || rc.quote);
      registerCitation({
        sourceId: corpusItem.sourceId,
        sourceType: corpusItem.sourceType,
        sourceTitle: corpusItem.title,
        verbatimQuote: quote,
        deepLink: corpusItem.deepLink,
        turnNumber: corpusItem.turnNumber,
        messageId: corpusItem.messageId,
        entityId: corpusItem.entityId,
        docId: corpusItem.docId,
        driveFileId: corpusItem.driveFileId,
        driveMimeType: corpusItem.driveMimeType,
        isSingleSourceUnique: Boolean(rc.isSingleSourceUnique)
      });
      continue;
    }

    if (rc.deepLink?.startsWith("http") || rc.url?.startsWith("http") || upperId.startsWith("WEB")) {
      const url = rc.deepLink || rc.url || webGroundingChunks[0]?.uri || "";
      if (url) {
        registerCitation({
          sourceId: upperId.startsWith("WEB") ? upperId : `WEB-${verifiedCitations.length + 1}`,
          sourceType: "web_canon",
          sourceTitle: rc.sourceTitle || rc.title || "Official Canon Web Source",
          verbatimQuote: rc.verbatimQuote || rc.quote || "Verified via live Google Search canon grounding.",
          deepLink: url
        });
      }
    }
  }

  // 2. Resolve bracketed Source IDs emitted by the LLM in replyText (e.g. [CODEX-...], [DOC-...], [TURN-1], [CONFIG-CAMPAIGN])
  let annotatedText = replyText;
  for (const item of corpus.items) {
    const tokenBracket = `[${item.sourceId}]`;
    if (annotatedText.toUpperCase().includes(tokenBracket.toUpperCase())) {
      const cit = registerCitation({
        sourceId: item.sourceId,
        sourceType: item.sourceType,
        sourceTitle: item.title,
        verbatimQuote: extractBestVerbatimQuote(item),
        deepLink: item.deepLink,
        turnNumber: item.turnNumber,
        messageId: item.messageId,
        entityId: item.entityId,
        docId: item.docId,
        driveFileId: item.driveFileId,
        driveMimeType: item.driveMimeType
      });
      // Case-insensitive literal replacement of [SOURCE-ID] -> [1]
      const upperTarget = tokenBracket.toUpperCase();
      let idx = annotatedText.toUpperCase().indexOf(upperTarget);
      while (idx !== -1) {
        annotatedText =
          annotatedText.slice(0, idx) + `[${cit.id}]` + annotatedText.slice(idx + tokenBracket.length);
        idx = annotatedText.toUpperCase().indexOf(upperTarget, idx + `[${cit.id}]`.length);
      }
    }
  }

  // 3. Attach any web grounding chunks if present
  for (let i = 0; i < webGroundingChunks.length; i++) {
    const chunk = webGroundingChunks[i];
    if (!chunk?.uri) continue;
    const alreadyHasUri = verifiedCitations.some((c) => c.deepLink === chunk.uri);
    if (!alreadyHasUri) {
      registerCitation({
        sourceId: `WEB-${i + 1}`,
        sourceType: "web_canon",
        sourceTitle: `Web Canon: ${chunk.title || "Official Wiki / Reference"}`,
        verbatimQuote: chunk.snippet || "Official web canon reference.",
        deepLink: chunk.uri
      });
    }
  }

  if (verifiedCitations.length === 1) {
    verifiedCitations[0].isSingleSourceUnique = true;
  }

  return {
    citations: verifiedCitations,
    annotatedText
  };
}

/**
 * Pure Proposal Constructor (Invariant II & III).
 * Converts Assistant tool invocations into immutable StagedActionProposals with exact Before & After verbatim text.
 * Never mutates store state. Structurally blocks editing or deleting User turns (role === 'user').
 */
export function buildStagedActionProposals(params: {
  rawFunctionCalls: any[];
  project: Partial<Project>;
  characters: CharacterProfile[];
  messages: Message[];
  sources: LoreSource[];
  notes: KeepNote[];
  tasks: KeepTask[];
  driveFiles?: DriveCorpusFile[];
}): StagedActionProposal[] {
  const {
    rawFunctionCalls = [],
    project = {},
    characters = [],
    messages = [],
    sources = [],
    notes = [],
    tasks = [],
    driveFiles = []
  } = params;

  const proposals: StagedActionProposal[] = [];

  for (let i = 0; i < rawFunctionCalls.length; i++) {
    const call = rawFunctionCalls[i];
    if (!call || !call.name) continue;
    const name = call.name;
    const args = call.args || {};
    const propId = `prop-${Date.now()}-${i}-${Math.random().toString(36).slice(2, 6)}`;

    // Ignore read-only search tool invocations
    if (name === "search_google_drive" || name === "read_google_drive_file") {
      continue;
    }

    if (name === "update_project_value" || name === "update_workspace_setting") {
      const key = String(args.key || "").trim();
      const newVal = String(args.value ?? "");
      if (!key) continue;
      // Block any legacy attempt to toggle strictPlayerAgency
      if (key === "strictPlayerAgency") continue;

      const currentVal = String((project as any)[key] ?? "");
      proposals.push({
        id: propId,
        actionType: "update_project_value",
        badgeLabel: "UPDATE",
        targetModule: "Campaign Settings",
        targetEntityName: key,
        summary: `Update campaign setting "${key}"`,
        beforeVerbatim: currentVal || "(Currently empty)",
        afterVerbatim: newVal,
        args: { key, value: newVal },
        status: "pending"
      });
    } else if (name === "update_adventure_log_title") {
      const newTitle = String(args.title || "").trim();
      if (!newTitle) continue;
      const currentTitle = String(project.adventureLogTitle || project.name || "");
      proposals.push({
        id: propId,
        actionType: "update_adventure_log_title",
        badgeLabel: "UPDATE",
        targetModule: "Adventure Log Header",
        targetEntityName: "Adventure Log Title",
        summary: `Rename Adventure Log header to "${newTitle}"`,
        beforeVerbatim: currentTitle,
        afterVerbatim: newTitle,
        args: { title: newTitle },
        status: "pending"
      });
    } else if (name === "add_to_grounding_context") {
      const entry = String(args.entry || args.text || args.value || "").trim();
      if (!entry) continue;
      const before = (project.persistentContext || "").trim();
      const after = before ? `${before}\n• ${entry}` : `• ${entry}`;
      proposals.push({
        id: propId,
        actionType: "add_to_grounding_context",
        badgeLabel: "UPDATE",
        targetModule: "Persistent Scene Context",
        targetEntityName: args.category ? `Grounding (${args.category})` : "Active Scene Context",
        summary: `Pin "${entry}" into persistent grounding context`,
        beforeVerbatim: before || "(Empty persistent context)",
        afterVerbatim: after,
        args: { entry, category: args.category || "scene", fullUpdatedContext: after },
        status: "pending"
      });
    } else if (name === "add_character_or_lore" || name === "create_campaign_lore_entity") {
      let parsedCustom: Record<string, string> = {};
      if (typeof args.customFields === "string") {
        try {
          parsedCustom = JSON.parse(args.customFields);
        } catch {}
      } else if (args.customFields && typeof args.customFields === "object") {
        parsedCustom = args.customFields;
      }

      const candidateChar: CharacterProfile = {
        id: args.id || `char-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        name: args.name || "New Codex Entity",
        role: args.role || "NPC",
        type: (args.type || (args.isPlayerCharacter ? "pc" : "npc")) as any,
        portraitUrl: args.portraitUrl || "",
        description: args.description || "",
        backstory: args.backstory || "",
        personaSynthesis: args.personaSynthesis || "",
        coreContradiction: args.coreContradiction || "",
        ensembleDynamic: args.ensembleDynamic || "",
        appearanceBuild: args.appearanceBuild || "",
        distinguishingMarks: args.distinguishingMarks || "",
        attireWardrobe: args.attireWardrobe || "",
        voiceCadence: args.voiceCadence || "",
        mannerisms: args.mannerisms || "",
        temperament: args.temperament || "",
        motivationsSecrets: args.motivationsSecrets || "",
        tacticalStyle: args.tacticalStyle || "",
        relationships: args.relationships || "",
        factionName: args.factionName || "",
        signatureItems: args.signatureItems || "",
        canonDelta: args.canonDelta || "",
        timelineStage: args.timelineStage || "",
        isPlayerCharacter: Boolean(args.isPlayerCharacter || args.type === "pc"),
        isInScene: args.isInScene ?? true,
        projectId: project.id || "proj-default",
        customFields: parsedCustom
      };

      proposals.push({
        id: propId,
        actionType: "add_character_or_lore",
        badgeLabel: "CREATE",
        targetModule: "Lore Codex",
        targetEntityName: `${candidateChar.name} (${(candidateChar.type || "npc").toUpperCase()})`,
        summary: `Create new ${(candidateChar.type || "npc").toUpperCase()} profile for "${candidateChar.name}"`,
        beforeVerbatim: "(New Codex Entry — does not exist yet)",
        afterVerbatim: formatCharacterVerbatimBlock(candidateChar),
        args: { character: candidateChar },
        status: "pending"
      });
    } else if (name === "update_character_or_lore" || name === "update_campaign_lore_entity") {
      const targetKey = String(args.id || args.name || "").toLowerCase().trim();
      const existing = characters.find(
        (c) =>
          c.id.toLowerCase() === targetKey ||
          c.name.toLowerCase() === targetKey ||
          (args.name && c.name.toLowerCase() === String(args.name).toLowerCase().trim())
      );

      let parsedCustom: Record<string, string> = {};
      if (typeof args.customFields === "string") {
        try {
          parsedCustom = JSON.parse(args.customFields);
        } catch {}
      } else if (args.customFields && typeof args.customFields === "object") {
        parsedCustom = args.customFields;
      }

      const merged: CharacterProfile = existing
        ? {
            ...existing,
            name: args.name || existing.name,
            role: args.role ?? existing.role,
            type: (args.type || existing.type) as any,
            description: args.description ?? existing.description,
            backstory: args.backstory ?? existing.backstory,
            personaSynthesis: args.personaSynthesis ?? existing.personaSynthesis,
            coreContradiction: args.coreContradiction ?? existing.coreContradiction,
            ensembleDynamic: args.ensembleDynamic ?? existing.ensembleDynamic,
            appearanceBuild: args.appearanceBuild ?? existing.appearanceBuild,
            distinguishingMarks: args.distinguishingMarks ?? existing.distinguishingMarks,
            attireWardrobe: args.attireWardrobe ?? existing.attireWardrobe,
            voiceCadence: args.voiceCadence ?? existing.voiceCadence,
            mannerisms: args.mannerisms ?? existing.mannerisms,
            temperament: args.temperament ?? existing.temperament,
            motivationsSecrets: args.motivationsSecrets ?? existing.motivationsSecrets,
            tacticalStyle: args.tacticalStyle ?? existing.tacticalStyle,
            relationships: args.relationships ?? existing.relationships,
            factionName: args.factionName ?? existing.factionName,
            signatureItems: args.signatureItems ?? existing.signatureItems,
            canonDelta: args.canonDelta ?? existing.canonDelta,
            timelineStage: args.timelineStage ?? existing.timelineStage,
            customFields: { ...(existing.customFields || {}), ...parsedCustom }
          }
        : {
            id: `char-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
            name: args.name || args.id || "Updated Entity",
            role: args.role || "NPC",
            type: (args.type || "npc") as any,
            portraitUrl: "",
            description: args.description || "",
            backstory: args.backstory || "",
            personaSynthesis: args.personaSynthesis || "",
            coreContradiction: args.coreContradiction || "",
            ensembleDynamic: args.ensembleDynamic || "",
            appearanceBuild: args.appearanceBuild || "",
            distinguishingMarks: args.distinguishingMarks || "",
            attireWardrobe: args.attireWardrobe || "",
            voiceCadence: args.voiceCadence || "",
            mannerisms: args.mannerisms || "",
            temperament: args.temperament || "",
            motivationsSecrets: args.motivationsSecrets || "",
            tacticalStyle: args.tacticalStyle || "",
            relationships: args.relationships || "",
            factionName: args.factionName || "",
            signatureItems: args.signatureItems || "",
            canonDelta: args.canonDelta || "",
            timelineStage: args.timelineStage || "",
            projectId: project.id || "proj-default",
            customFields: parsedCustom
          };

      proposals.push({
        id: propId,
        actionType: "update_character_or_lore",
        badgeLabel: existing ? "UPDATE" : "CREATE",
        targetModule: "Lore Codex",
        targetEntityName: merged.name,
        summary: existing
          ? `Update Codex profile for "${merged.name}"`
          : `Create Codex profile for "${merged.name}"`,
        beforeVerbatim: existing ? formatCharacterVerbatimBlock(existing) : "(Profile does not exist yet)",
        afterVerbatim: formatCharacterVerbatimBlock(merged),
        args: { character: merged },
        status: "pending"
      });
    } else if (name === "delete_character_or_lore") {
      const targetKey = String(args.id || args.name || "").toLowerCase().trim();
      const existing = characters.find(
        (c) => c.id.toLowerCase() === targetKey || c.name.toLowerCase() === targetKey
      );
      if (!existing) continue;
      proposals.push({
        id: propId,
        actionType: "delete_character_or_lore",
        badgeLabel: "DELETE",
        targetModule: "Lore Codex",
        targetEntityName: existing.name,
        summary: `Delete "${existing.name}" from Lore Codex`,
        beforeVerbatim: formatCharacterVerbatimBlock(existing),
        afterVerbatim: "(Deleted from Lore Codex)",
        args: { id: existing.id, name: existing.name },
        status: "pending"
      });
    } else if (name === "toggle_entity_in_scene") {
      const targetKey = String(args.id || args.name || "").toLowerCase().trim();
      const existing = characters.find(
        (c) => c.id.toLowerCase() === targetKey || c.name.toLowerCase() === targetKey
      );
      if (!existing) continue;
      const nextState = args.isInScene !== undefined ? Boolean(args.isInScene) : !existing.isInScene;
      proposals.push({
        id: propId,
        actionType: "toggle_entity_in_scene",
        badgeLabel: "SCENE ROSTER",
        targetModule: "Active Scene Roster",
        targetEntityName: existing.name,
        summary: `${nextState ? "Pin" : "Unpin"} "${existing.name}" ${nextState ? "into" : "from"} the active scene cast`,
        beforeVerbatim: `Scene Status: ${existing.isInScene ? "In Scene (100% Pinned)" : "Keyword Weighted"}`,
        afterVerbatim: `Scene Status: ${nextState ? "In Scene (100% Pinned)" : "Keyword Weighted"}`,
        args: { id: existing.id, isInScene: nextState },
        status: "pending"
      });
    } else if (name === "import_drive_file_to_lore") {
      const driveId = String(args.driveFileId || args.id || "").trim();
      const matchedDrive = driveFiles.find(
        (df) => df.id === driveId || df.name.toLowerCase() === String(args.name || "").toLowerCase()
      );
      const docName = args.name || matchedDrive?.name || "Imported Google Drive Doc";
      const docContent = args.content || matchedDrive?.content || "";
      proposals.push({
        id: propId,
        actionType: "import_drive_file_to_lore",
        badgeLabel: "IMPORT FROM DRIVE",
        targetModule: "Grounding Sources",
        targetEntityName: docName,
        summary: `Import Google Drive document "${docName}" into campaign Grounding Sources`,
        beforeVerbatim: "(Not currently attached to campaign Grounding Sources)",
        afterVerbatim: `Title: ${docName}\nGoogle Doc ID: ${driveId || matchedDrive?.id || "linked"}\nContent:\n${docContent}`,
        args: {
          driveFileId: driveId || matchedDrive?.id,
          name: docName,
          content: docContent,
          category: args.category || "character"
        },
        status: "pending"
      });
    } else if (name === "add_lore_source" || name === "update_lore_source") {
      const existing = sources.find(
        (s) => s.id === args.id || (args.name && s.name.toLowerCase() === String(args.name).toLowerCase())
      );
      const nextName = args.name || existing?.name || "Campaign Lore Document";
      const nextContent = args.content ?? existing?.content ?? "";
      const nextSummary = args.summary ?? existing?.summary ?? "";
      proposals.push({
        id: propId,
        actionType: existing ? "update_lore_source" : "add_lore_source",
        badgeLabel: existing ? "UPDATE" : "CREATE",
        targetModule: "Grounding Sources",
        targetEntityName: nextName,
        summary: existing
          ? `Update Grounding Document "${nextName}"`
          : `Create new Grounding Document "${nextName}"`,
        beforeVerbatim: existing
          ? `Title: ${existing.name}\nSummary: ${existing.summary || ""}\n\n${existing.content || ""}`
          : "(New Grounding Document)",
        afterVerbatim: `Title: ${nextName}\nSummary: ${nextSummary}\n\n${nextContent}`,
        args: {
          id: existing?.id || `src-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
          name: nextName,
          content: nextContent,
          summary: nextSummary,
          category: args.category || existing?.category || "world_lore",
          type: args.type || existing?.type || "text_snippet"
        },
        status: "pending"
      });
    } else if (name === "delete_lore_source") {
      const targetKey = String(args.id || args.name || "").toLowerCase().trim();
      const existing = sources.find(
        (s) => s.id.toLowerCase() === targetKey || s.name.toLowerCase() === targetKey
      );
      if (!existing) continue;
      proposals.push({
        id: propId,
        actionType: "delete_lore_source",
        badgeLabel: "DELETE",
        targetModule: "Grounding Sources",
        targetEntityName: existing.name,
        summary: `Remove Grounding Document "${existing.name}"`,
        beforeVerbatim: `Title: ${existing.name}\n\n${existing.content || ""}`,
        afterVerbatim: "(Removed from Grounding Sources)",
        args: { id: existing.id, name: existing.name },
        status: "pending"
      });
    } else if (name === "add_keep_note" || name === "update_keep_note") {
      const existing = notes.find(
        (n) => n.id === args.id || (args.title && n.title.toLowerCase() === String(args.title).toLowerCase())
      );
      const nextTitle = args.title || existing?.title || "Campaign Note";
      const nextContent = args.content ?? existing?.content ?? "";
      proposals.push({
        id: propId,
        actionType: existing ? "update_keep_note" : "add_keep_note",
        badgeLabel: existing ? "UPDATE" : "CREATE",
        targetModule: "Campaign Notes",
        targetEntityName: nextTitle,
        summary: existing ? `Update note "${nextTitle}"` : `Create note "${nextTitle}"`,
        beforeVerbatim: existing ? `${existing.title}\n${existing.content}` : "(New Note)",
        afterVerbatim: `${nextTitle}\n${nextContent}`,
        args: { id: existing?.id, title: nextTitle, content: nextContent },
        status: "pending"
      });
    } else if (name === "delete_keep_note") {
      const targetKey = String(args.id || args.title || "").toLowerCase().trim();
      const existing = notes.find(
        (n) => n.id.toLowerCase() === targetKey || (n.title || "").toLowerCase() === targetKey
      );
      if (!existing) continue;
      proposals.push({
        id: propId,
        actionType: "delete_keep_note",
        badgeLabel: "DELETE",
        targetModule: "Campaign Notes",
        targetEntityName: existing.title,
        summary: `Delete note "${existing.title}"`,
        beforeVerbatim: `${existing.title}\n${existing.content}`,
        afterVerbatim: "(Deleted)",
        args: { id: existing.id, title: existing.title },
        status: "pending"
      });
    } else if (name === "add_task") {
      const text = String(args.text || "").trim();
      if (!text) continue;
      proposals.push({
        id: propId,
        actionType: "add_task",
        badgeLabel: "CREATE",
        targetModule: "Campaign Objectives",
        targetEntityName: text,
        summary: `Add objective "${text}"`,
        beforeVerbatim: "(New Objective)",
        afterVerbatim: `[ ] ${text}`,
        args: { text },
        status: "pending"
      });
    } else if (name === "toggle_task") {
      const targetKey = String(args.id || args.text || "").toLowerCase().trim();
      const existing = tasks.find(
        (t) => t.id.toLowerCase() === targetKey || (t.text || "").toLowerCase().includes(targetKey)
      );
      if (!existing) continue;
      proposals.push({
        id: propId,
        actionType: "toggle_task",
        badgeLabel: "UPDATE",
        targetModule: "Campaign Objectives",
        targetEntityName: existing.text,
        summary: `Mark objective "${existing.text}" as ${!existing.completed ? "Completed" : "Active"}`,
        beforeVerbatim: `[${existing.completed ? "x" : " "}] ${existing.text}`,
        afterVerbatim: `[${!existing.completed ? "x" : " "}] ${existing.text}`,
        args: { id: existing.id, text: existing.text },
        status: "pending"
      });
    } else if (name === "delete_task") {
      const targetKey = String(args.id || args.text || "").toLowerCase().trim();
      const existing = tasks.find(
        (t) => t.id.toLowerCase() === targetKey || (t.text || "").toLowerCase().includes(targetKey)
      );
      if (!existing) continue;
      proposals.push({
        id: propId,
        actionType: "delete_task",
        badgeLabel: "DELETE",
        targetModule: "Campaign Objectives",
        targetEntityName: existing.text,
        summary: `Remove objective "${existing.text}"`,
        beforeVerbatim: `[${existing.completed ? "x" : " "}] ${existing.text}`,
        afterVerbatim: "(Removed)",
        args: { id: existing.id, text: existing.text },
        status: "pending"
      });
    } else if (name === "edit_narrative_log" || name === "edit_storyteller_turn") {
      // INVARIANT III: Only Storyteller turns (role !== 'user') can ever be edited by the Assistant.
      const newContent = String(args.newContent || args.content || "").trim();
      if (!newContent || messages.length === 0) continue;

      let targetMsg: Message | undefined;
      let targetTurnNumber = -1;

      if (args.turnNumber) {
        const idx = Number(args.turnNumber) - 1;
        if (messages[idx]) {
          targetMsg = messages[idx];
          targetTurnNumber = idx + 1;
        }
      } else if (args.id && args.id !== "latest") {
        const rawIdStr = String(args.id).trim().toUpperCase().split("[").join("").split("]").join("");
        const parsedTurnNum = rawIdStr.startsWith("TURN-")
          ? Number(rawIdStr.slice(5).trim())
          : rawIdStr.startsWith("#")
            ? Number(rawIdStr.slice(1).trim())
            : Number(rawIdStr);
        if (parsedTurnNum > 0 && messages[parsedTurnNum - 1]) {
          targetMsg = messages[parsedTurnNum - 1];
          targetTurnNumber = parsedTurnNum;
        } else {
          const idx = messages.findIndex((m) => m.id === args.id);
          if (idx !== -1) {
            targetMsg = messages[idx];
            targetTurnNumber = idx + 1;
          }
        }
      } else if (args.searchSnippet) {
        const snippetLower = String(args.searchSnippet).toLowerCase();
        for (let idx = messages.length - 1; idx >= 0; idx--) {
          if (messages[idx].role !== "user" && (messages[idx].content || "").toLowerCase().includes(snippetLower)) {
            targetMsg = messages[idx];
            targetTurnNumber = idx + 1;
            break;
          }
        }
      }

      // Default to most recent Storyteller turn if "latest" or unspecified
      if (!targetMsg) {
        for (let idx = messages.length - 1; idx >= 0; idx--) {
          if (messages[idx].role !== "user") {
            targetMsg = messages[idx];
            targetTurnNumber = idx + 1;
            break;
          }
        }
      }

      // Hard Type Gate: Never allow editing a User message
      if (!targetMsg || targetMsg.role === "user") {
        continue;
      }

      const activeVer =
        Array.isArray(targetMsg.versions) &&
        typeof targetMsg.activeVersionIndex === "number" &&
        targetMsg.versions[targetMsg.activeVersionIndex]
          ? targetMsg.versions[targetMsg.activeVersionIndex]
          : null;
      const beforeProse = cleanStoryText(activeVer?.content || targetMsg.content);

      proposals.push({
        id: propId,
        actionType: "edit_storyteller_turn",
        badgeLabel: "UPDATE",
        targetModule: "Adventure Log",
        targetEntityName: `Turn #${targetTurnNumber} (Storyteller)`,
        summary: `Revise Storyteller prose in Turn #${targetTurnNumber}`,
        beforeVerbatim: beforeProse,
        afterVerbatim: newContent,
        args: { id: targetMsg.id, turnNumber: targetTurnNumber, newContent },
        status: "pending"
      });
    } else if (name === "delete_narrative_entry" || name === "delete_storyteller_turn") {
      // INVARIANT III: Only Storyteller turns can be deleted by the Assistant.
      let targetMsg: Message | undefined;
      let targetTurnNumber = -1;

      if (args.turnNumber) {
        const idx = Number(args.turnNumber) - 1;
        if (idx >= 0 && messages[idx]) {
          targetMsg = messages[idx];
          targetTurnNumber = idx + 1;
        }
      } else if (args.id && args.id !== "latest") {
        const rawIdStr = String(args.id).trim().toUpperCase().split("[").join("").split("]").join("");
        const parsedTurnNum = rawIdStr.startsWith("TURN-")
          ? Number(rawIdStr.slice(5).trim())
          : rawIdStr.startsWith("#")
            ? Number(rawIdStr.slice(1).trim())
            : Number(rawIdStr);
        const idx = parsedTurnNum > 0 ? parsedTurnNum - 1 : messages.findIndex((m) => m.id === args.id);
        if (idx >= 0 && messages[idx]) {
          targetMsg = messages[idx];
          targetTurnNumber = idx + 1;
        }
      } else {
        for (let idx = messages.length - 1; idx >= 0; idx--) {
          if (messages[idx].role !== "user") {
            targetMsg = messages[idx];
            targetTurnNumber = idx + 1;
            break;
          }
        }
      }

      if (!targetMsg || targetMsg.role === "user") continue;

      const activeVer =
        Array.isArray(targetMsg.versions) &&
        typeof targetMsg.activeVersionIndex === "number" &&
        targetMsg.versions[targetMsg.activeVersionIndex]
          ? targetMsg.versions[targetMsg.activeVersionIndex]
          : null;

      proposals.push({
        id: propId,
        actionType: "delete_storyteller_turn",
        badgeLabel: "DELETE",
        targetModule: "Adventure Log",
        targetEntityName: `Turn #${targetTurnNumber} (Storyteller)`,
        summary: `Delete Storyteller Turn #${targetTurnNumber} from Adventure Log`,
        beforeVerbatim: cleanStoryText(activeVer?.content || targetMsg.content),
        afterVerbatim: "(Turn deleted from Adventure Log)",
        args: { id: targetMsg.id, turnNumber: targetTurnNumber },
        status: "pending"
      });
    } else if (name === "feed_context_to_main_chat" || name === "append_storyteller_turn") {
      const text = String(args.text || args.content || "").trim();
      if (!text) continue;
      proposals.push({
        id: propId,
        actionType: "append_storyteller_turn",
        badgeLabel: "CREATE",
        targetModule: "Adventure Log",
        targetEntityName: `New Storyteller Turn #${messages.length + 1}`,
        summary: `Append new Storyteller scene turn to the Adventure Log`,
        beforeVerbatim: "(Appends after Turn #" + messages.length + ")",
        afterVerbatim: text,
        args: { text, role: "nyx", speakerIds: args.speakerIds },
        status: "pending"
      });
    }
  }

  return proposals;
}

export interface DiffLine {
  type: "unchanged" | "removed" | "added";
  text: string;
}

function splitForDiff(text: string): string[] {
  const raw = (text || "").trim();
  if (!raw) return [];
  const rawLines = raw.split("\n").map((l) => l.replace("\r", ""));
  const isNarrativeProse = rawLines.some((l) => l.length > 140 && l.includes(". "));
  if (!isNarrativeProse) {
    return rawLines;
  }
  const segments: string[] = [];
  for (const line of rawLines) {
    const trimmed = line.trim();
    if (!trimmed) continue;
    let current = "";
    for (let i = 0; i < trimmed.length; i++) {
      const ch = trimmed[i];
      current += ch;
      if ((ch === "." || ch === "!" || ch === "?") && i + 1 < trimmed.length) {
        const next = trimmed[i + 1];
        if (next === " ") {
          segments.push(current.trim());
          current = "";
        } else if ((next === '"' || next === "”" || next === "'") && trimmed[i + 2] === " ") {
          current += next;
          i++;
          segments.push(current.trim());
          current = "";
        }
      }
    }
    if (current.trim()) {
      segments.push(current.trim());
    }
  }
  return segments;
}

/**
 * Computes a clean, readable line/sentence-level verbatim diff between beforeVerbatim and afterVerbatim.
 */
export function computeVerbatimLineDiff(beforeText: string, afterText: string): DiffLine[] {
  const beforeLines = splitForDiff(beforeText);
  const afterLines = splitForDiff(afterText);

  // Simple LCS-based line diff for crisp readability
  const m = beforeLines.length;
  const n = afterLines.length;

  // Guard for very large documents: compare line sets
  if (m * n > 250000) {
    const beforeSet = new Set(beforeLines);
    const afterSet = new Set(afterLines);
    const result: DiffLine[] = [];
    for (const line of beforeLines) {
      if (!afterSet.has(line)) result.push({ type: "removed", text: line });
    }
    for (const line of afterLines) {
      if (beforeSet.has(line)) result.push({ type: "unchanged", text: line });
      else result.push({ type: "added", text: line });
    }
    return result;
  }

  const dp: number[][] = Array.from({ length: m + 1 }, () => Array(n + 1).fill(0));
  for (let i = m - 1; i >= 0; i--) {
    for (let j = n - 1; j >= 0; j--) {
      if (beforeLines[i] === afterLines[j]) {
        dp[i][j] = 1 + dp[i + 1][j + 1];
      } else {
        dp[i][j] = Math.max(dp[i + 1][j], dp[i][j + 1]);
      }
    }
  }

  const diff: DiffLine[] = [];
  let i = 0;
  let j = 0;
  while (i < m && j < n) {
    if (beforeLines[i] === afterLines[j]) {
      diff.push({ type: "unchanged", text: beforeLines[i] });
      i++;
      j++;
    } else if (dp[i + 1][j] >= dp[i][j + 1]) {
      diff.push({ type: "removed", text: beforeLines[i] });
      i++;
    } else {
      diff.push({ type: "added", text: afterLines[j] });
      j++;
    }
  }
  while (i < m) {
    diff.push({ type: "removed", text: beforeLines[i++] });
  }
  while (j < n) {
    diff.push({ type: "added", text: afterLines[j++] });
  }

  return diff;
}
