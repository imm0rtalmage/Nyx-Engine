export interface TokenBreakdown {
  inputTokens: number;      // System directives, base prompt, and conversation history
  retrievalTokens: number;  // Dynamic lorebook entities, semantic RAG sources, and persistent memory
  thinkingTokens: number;   // Model chain-of-thought and internal reasoning budget
  outputTokens: number;     // Generated narrative scene prose and dialogue
  totalTokens: number;      // Total tokens consumed for this turn
}

export interface GroundedSourceAttribution {
  id: string;
  name: string;
  categoryLabel: string;
  subjects: string[];
  deliveryMode: "full_document" | "semantic_sections";
  similarityScore: number;
  sectionCount?: number;
}

export interface MessageVersion {
  id: string;
  content: string;
  timestamp: string;
  chainOfThought?: string;
  tokensUsed?: number;
  tokenBreakdown?: TokenBreakdown;
  speakerIds?: string[];
  contextEntities?: string[];
  groundedSources?: GroundedSourceAttribution[];
  modelUsed?: string;
  requestedModel?: string;
  wasModelFallback?: boolean;
  fallbackReason?: string;
  thinkingLevel?: string;
  nyxCommentary?: string;
  durationMs?: number;
}

export interface Message {
  id: string;
  role: "user" | "nyx" | "assistant";
  content: string;
  timestamp: string;
  chainOfThought?: string;
  tokensUsed?: number;
  tokenBreakdown?: TokenBreakdown;
  speakerIds?: string[]; // IDs of CharacterProfiles speaking/mentioned in this dialogue box
  contextEntities?: string[]; // Snapshot of Lore Database entities injected into context during this turn
  groundedSources?: GroundedSourceAttribution[]; // Workspace Sync documents semantically resolved for this turn
  projectId?: string;
  versions?: MessageVersion[];
  activeVersionIndex?: number;
  attachments?: any[];
  turnHeader?: string;
  isTimelineAnomaly?: boolean;
  retrySeconds?: number;
  modelUsed?: string;
  requestedModel?: string;
  wasModelFallback?: boolean;
  fallbackReason?: string;
  thinkingLevel?: string;
  nyxCommentary?: string;
  durationMs?: number;
}

export interface RelationshipTrack {
  id: string;
  npcName: string;
  relationshipStatus: string; // e.g. "Comfortable in his presence, slowly beginning to trust..."
  milestones: string; // e.g. "First love making - Episode 2, Life saved by PC - Episode 4"
  openness: string; // e.g. "Lingering looks and smiles, light flirting, Kisses on the cheek"
}

export interface CharacterProfile {
  id: string;
  name: string;
  role: string; // Subclass/category, e.g. "Companion", "Protagonist", "Heavy Cruiser", "lightsaber", "Red Claws", etc.
  portraitUrl: string; // image source, generated illustration, or preset name
  description?: string; // main description, specs, logs, biography
  backstory?: string; // dedicated long-form backstory block
  projectId: string;
  type?: "pc" | "npc" | "companion" | "chronicle" | "location" | "vehicle" | "equipment" | "faction"; // Unified lore database categories
  isPlayerCharacter?: boolean; // PC vs NPC fallback flag
  isInScene?: boolean; // 2.0 Lorebook: Explicitly present in the active scene / party
  activationKeys?: string[]; // 2.0 Lorebook: Trigger keywords for selective context injection
  keywords?: string[]; // Compatibility alias for activation keys
  relationships?: string; // Relationships, key figures, or item owner
  factionName?: string; // Faction/Affiliation name
  isMook?: boolean; // Mook identifier for NPC grunts
  portraitHistory?: string[]; // history of past portraits
  customFields?: Record<string, string>; // Category-specific key-value pairs
  signatureItems?: string; // Signature items or equipment (e.g. custom blaster, lucky coin, spellbook)
  romanceTracks?: RelationshipTrack[]; // Romance and relationship tracker
  linkedLoreIds?: string[]; // Links to other lore entries (e.g. ship, companion, faction, etc.)

  // Living Persona Synthesis (Whole-Character Portrait)
  personaSynthesis?: string; // Holistic Persona & Worldview: how history, humor, outlook, and presence fuse into a living person
  coreContradiction?: string; // Inner Contradiction (Mask vs. Truth / Want vs. Need): what they project vs. what makes them vulnerable underneath
  ensembleDynamic?: string; // Ensemble Chemistry & Social Energy: how they interact in a group and talk/banter with other NPCs

  // Flexible Character Ingredients
  appearanceBuild?: string; // Physical build, height, silhouette, posture
  distinguishingMarks?: string; // Facial features, scars, eyes, hair, tattoos
  attireWardrobe?: string; // Everyday attire, armor layers, clothing style, colors
  wardrobeMode?: "style_varied" | "fixed_costume"; // Whether attireWardrobe is a general clothing style to vary naturally across scenes (default) or a fixed iconic costume/uniform
  voiceCadence?: string; // Pitch, speed, accent, speech habits, dialogue tone
  mannerisms?: string; // Body language, nervous tics, physical habits, posture
  temperament?: string; // Temperament, emotional triggers, flaws, moral lines
  motivationsSecrets?: string; // Core drives, personal goals, vulnerabilities, secrets
  tacticalStyle?: string; // Combat tactics, fighting style, abilities under fire

  // Canon & Delta Tracking (Online Lore vs. Campaign Reality)
  canonSource?: string; // e.g. "Online Wiki / Official Canon", "Campaign Original", "Adapted / Prequel"
  timelineStage?: string; // e.g. "Prequel (Before Official Events)", "Mid-Canon", "Sequel", "Alternate Timeline", "Campaign Original"
  canonDelta?: string; // The delta: differences between online canon and this campaign's reality
}

export interface KeepNote {
  id: string;
  title: string;
  content: string;
  updatedAt: string;
}

export interface KeepTask {
  id: string;
  text: string;
  completed: boolean;
  dueDate?: string;
}

export interface SyncActivityLog {
  id: string;
  timestamp: string;
  sourceName: string;
  type: "success" | "info" | "warning";
  message: string;
}

export type AssistantSourceType =
  | "narrative_turn"
  | "codex_profile"
  | "assistant_upload"
  | "campaign_doc"
  | "google_drive"
  | "keep_note"
  | "campaign_setting"
  | "web_canon";

export interface AssistantCitation {
  id: string; // Display index e.g. "1", "2"
  sourceId: string; // Addressable corpus ID e.g. "TURN-14", "CODEX-char-1", "DOC-src-1", "DRIVE-1a2b", "WEB-1"
  sourceType: AssistantSourceType;
  sourceTitle: string; // Human-readable title
  verbatimQuote: string; // Exact verbatim quote or passage from the source
  deepLink: string; // External URL or internal workspace jump URI (internal://turn/14, internal://codex/id, etc.)
  turnNumber?: number;
  messageId?: string;
  entityId?: string;
  docId?: string;
  driveFileId?: string;
  driveMimeType?: string;
  isSingleSourceUnique?: boolean; // True when fact uniquely exists in 1 narrative turn / note / doc
}

export interface AssistantClaimSegment {
  text: string;
  citationIds: string[]; // References AssistantCitation.id ("1", "2", etc.)
  isSynthesized?: boolean; // Renders unobtrusive '✦' marker when synthesized across sources
  synthesisRationale?: string; // Tooltip note explaining the cross-source synthesis
}

export type StagedProposalActionType =
  | "update_project_value"
  | "add_to_grounding_context"
  | "add_character_or_lore"
  | "update_character_or_lore"
  | "delete_character_or_lore"
  | "toggle_entity_in_scene"
  | "add_lore_source"
  | "update_lore_source"
  | "delete_lore_source"
  | "import_drive_file_to_lore"
  | "sync_to_google_doc"
  | "create_google_doc"
  | "add_keep_note"
  | "update_keep_note"
  | "delete_keep_note"
  | "add_task"
  | "toggle_task"
  | "delete_task"
  | "edit_storyteller_turn"
  | "delete_storyteller_turn"
  | "append_storyteller_turn"
  | "update_adventure_log_title"
  | "stage_manuscript_draft";

export interface StagedActionProposal {
  id: string;
  actionType: StagedProposalActionType;
  badgeLabel:
    | "CREATE"
    | "UPDATE"
    | "DELETE"
    | "IMPORT FROM DRIVE"
    | "SYNC TO DRIVE"
    | "SCENE ROSTER"
    | "MANUSCRIPT";
  targetModule: string;
  targetEntityName: string;
  summary: string;
  beforeVerbatim: string;
  afterVerbatim: string;
  args: Record<string, any>;
  citationIds?: string[];
  status: "pending" | "approved" | "rejected";
  appliedTimestamp?: string;
}


export interface SemanticSectionEmbedding {
  header: string;
  text: string;
  embedding: number[];
}

export interface SemanticIndexCard {
  contentHash: string;
  categoryLabel: string; // Open-ended AI descriptor: e.g., "Shared Story & Backstory", "Spaceship", "Location", "Character", "Vehicle", "World Lore"
  subjects: string[]; // Open-ended entities covered: people, places, ships, vehicles, organizations, items, concepts
  synopsis: string; // Dense 2-3 sentence canonical summary
  semanticHooks: string[]; // Natural-language scene situations where this document matters
  embedding?: number[]; // gemini-embedding-2 vector of the index card
  sectionEmbeddings?: SemanticSectionEmbedding[]; // Context-enriched section embeddings for large (>18k char) documents
  indexedAt?: string;
}

export interface LoreSource {
  id: string;
  name: string;
  type: "gdoc" | "local_file" | "url" | "text_snippet" | "photo";
  category?: "narrative" | "character" | "world_lore" | "rules" | "module" | "other" | string; // Lore organization category
  categories?: string[]; // Supporting multi-category classification
  content: string; // The parsed text/lore content
  summary?: string; // AI generated study guide summary
  url?: string;     // URL or base64 or link
  topics?: string[];   // Grounded topics and tags from document
  mimeType?: string;
  fileBase64?: string;
  fileMimeType?: string;
  size?: string;
  addedAt: string;
  isActive: boolean; // toggle whether this source is actively used in grounding
  gdocId?: string;  // Google Drive fileId for auto-syncing
  isIngesting?: boolean; // Indicates background ingestion is running
  semanticIndex?: SemanticIndexCard; // AI-Native Semantic Index Card & Vector Embedding
  extra?: Record<string, any>;
}

export interface Project {
  id: string;
  name: string;
  description: string;
  setting: string; // Star Wars, Cyberpunk, Original, etc.
  creatorNames: string; // comma-separated authors/DMs to mix
  customInstructions: string;
  attachedDocId?: string;
  narrationStyle: string; // e.g., Immersive, Fast-paced, Gritty
  narrativePerspective?: "third_person" | "second_person"; // Third Person (Sena does...) vs Second Person (You do...)
  pacing: string;
  emotionalTone: string;
  mood?: string;
  canonSource: string;
  styleGuide: string;
  storyModules: string;
  userNickname: string; // what Nyx calls the user
  activeChatId: string;
  ragSummary: string; // rolling updated summary
  themeId?: string; // e.g., 'slate', 'cyberpunk', 'emerald', 'noir', 'crimson', 'twilight'
  chatBgPreset?: string; // e.g. 'none', 'stars', 'grid', 'stone', 'mist', 'custom'
  chatBgUrl?: string; // custom image url or local preset path
  chatBubbleStyle?: string; // e.g. 'glass', 'classic', 'parchment', 'terminal'
  activeCharacterId?: string; // Default character portrait for the prompt box
  portraitPosition?: "left" | "right" | "alternating"; // Where portraits show up inside chat bubbles
  persistentContext?: string; // Editable context box that remains in context during every response
  persistentContextDocId?: string; // GDoc ID attached to persistent context
  pastSessionTrivia?: string; // Silent background archive of past session conversation topics and episodic trivia (never injected as active scene prompts unless explicitly triggered)
  plotOverview?: string; // Place for storyteller plot overview
  linkedGDocs?: string[]; // Attached GDocs list
  stAuthorsMix?: string; // Mix of authors (e.g. Matt Mercer + Stephen King)
  stAdventureModule?: string; // Markdown structured Adventure Module (Chronicles, Chapters, Episodes)
  sources?: LoreSource[]; // Dynamic active/inactive lore sources for campaign grounding
  syncedToCloud?: boolean; // Indicates the local guest project has been synced to the cloud
  icMinTokens?: number; // Minimum length for IC (In-Character) response
  icMaxTokens?: number; // Maximum length for IC (In-Character) response
  oocMinTokens?: number; // Minimum length for OOC (Out-Of-Character) response
  oocMaxTokens?: number; // Maximum length for OOC (Out-Of-Character) response
  narrativeFontSize?: "xs" | "sm" | "base" | "lg" | "xl" | "2xl" | string; // Font size of narrative and assistant text
  adventureLogTitle?: string; // Custom editable adventure log header title
  turnHeader?: string; // Custom editable turn header / episode template (e.g. 'The Mortician - S01E11' or '{turn}. The Household')
  slidingContextTurns?: number; // 2.0 Dynamic sliding memory window (4-30 turns)
  activeFactIndexes?: string[]; // Selected Lore Codex fact index/universe IDs to draw trivia & context from for this campaign
  sparkRawThreadsFolderId?: string;
  sparkCodexFolderId?: string;
  lastSparkSyncTimestamp?: string;
  strictPlayerAgency?: boolean; // When true (default), prevents AI from speaking for or controlling the player character
  extraSpicyMode?: boolean; // When true, unlocks heightened romantic/sensual heat in IC prose and spicy Nyx OOC commentary
  selectedModel?: "gemini-4-hydrogen" | "gemini-3.8-flash" | "gemini-4-neon" | string; // Active storyteller model
  thinkingLevel?: "Low" | "Medium" | "High" | string; // Active reasoning budget (Low, Med, High)
  scene3DConfig?: Scene3DConfig; // 3D Narrative Diorama and Stage configuration
  show3DStage?: boolean; // When true, renders side-by-side split 3D diorama canvas
  updatedAt?: number; // Millisecond timestamp of latest message or update for cross-device sync
}

export interface Prop3DItem {
  id: string;
  type: string; // "stone_arch" | "pillar_column" | "tavern_table" | "fire_brazier" | "cyber_terminal" | "ancient_monolith" | "chest_crate" | "character_token" | "banner_sigil" | "crystal_spire"
  name?: string;
  position: [number, number, number];
  rotation: [number, number, number];
  scale: [number, number, number];
  tint?: string;
}

export interface Scene3DConfig {
  preset: "tavern" | "dungeon" | "cyberpunk" | "forest" | "ruins" | "sanctum" | "custom";
  groundTexture: "stone" | "wood" | "grid" | "dirt" | "metal";
  ambientColor: string;
  ambientIntensity: number;
  keyLightColor: string;
  keyLightIntensity: number;
  fogColor: string;
  fogDensity: number;
  particles: "none" | "dust" | "embers" | "rain" | "spores";
  props: Prop3DItem[];
  cameraPreset?: "isometric" | "cinematic" | "topdown" | "orbit";
  sceneTitle?: string;
}

export const DEFAULT_SCENE_3D_CONFIG: Scene3DConfig = {
  preset: "tavern",
  groundTexture: "wood",
  ambientColor: "#2a2238",
  ambientIntensity: 0.9,
  keyLightColor: "#ff9944",
  keyLightIntensity: 2.2,
  fogColor: "#0f0c18",
  fogDensity: 0.025,
  particles: "embers",
  props: [
    {
      id: "prop-arch-1",
      type: "stone_arch",
      name: "Tavern Entrance Arch",
      position: [0, 0, -4.5],
      rotation: [0, 0, 0],
      scale: [1, 1, 1]
    },
    {
      id: "prop-table-1",
      type: "tavern_table",
      name: "Adventurer's Table",
      position: [0, 0, 0],
      rotation: [0, 0.2, 0],
      scale: [1.1, 1.1, 1.1]
    },
    {
      id: "prop-brazier-1",
      type: "fire_brazier",
      name: "Hearth Brazier",
      position: [-3.5, 0, -2.5],
      rotation: [0, 0, 0],
      scale: [1, 1, 1]
    },
    {
      id: "prop-token-1",
      type: "character_token",
      name: "Protagonist Pawn",
      position: [0, 0, 1.8],
      rotation: [0, 0, 0],
      scale: [1, 1, 1],
      tint: "#a855f7"
    }
  ],
  cameraPreset: "isometric",
  sceneTitle: "Cozy Hearthside Sanctuary"
};

export const DEFAULT_INITIAL_PROJECT: Project = {
  id: "proj-default-nyx",
  name: "Nyx Roleplay Campaign",
  description: "Primary creative storytelling & roleplay campaign",
  setting: "Custom World",
  creatorNames: "Custom Authors",
  customInstructions: "",
  narrationStyle: "Vivid novel-grade detail",
  narrativePerspective: "third_person",
  strictPlayerAgency: true,
  extraSpicyMode: false,
  pacing: "Default to Author(s)",
  emotionalTone: "Default to Author(s)",
  canonSource: "Custom Core",
  styleGuide: "",
  storyModules: "",
  userNickname: "Adventurer",
  activeChatId: "chat-default",
  ragSummary: "",
  themeId: "slate",
  chatBgPreset: "none",
  chatBubbleStyle: "glass",
  sources: [],
  persistentContext: "",
  pastSessionTrivia: "",
  plotOverview: "",
  turnHeader: "",
  selectedModel: "gemini-4-hydrogen",
  thinkingLevel: "Low",
  scene3DConfig: DEFAULT_SCENE_3D_CONFIG,
  show3DStage: false
};

/**
 * Checks if the pacing has been explicitly customized/adjusted by the user.
 * Returns false when unset, empty, or set to author defaults, meaning pacing should naturally default to the author(s) in the style.
 */
export function isPacingCustomAdjusted(val?: string): boolean {
  if (!val || typeof val !== "string") return false;
  const t = val.trim().toLowerCase();
  if (!t) return false;
  const unadjusted = [
    "default",
    "default to author",
    "default to author(s)",
    "default to authors",
    "author default",
    "author style",
    "author style default",
    "author signature",
    "adaptive",
    "balanced",
    "none"
  ];
  return !unadjusted.some(p => t === p || t.startsWith("default to author"));
}

/**
 * Checks if the emotional tone / mood has been explicitly customized/adjusted by the user.
 * Returns false when unset, empty, or set to author defaults, meaning mood should naturally default to the author(s) in the style.
 */
export function isMoodCustomAdjusted(val?: string): boolean {
  if (!val || typeof val !== "string") return false;
  const t = val.trim().toLowerCase();
  if (!t) return false;
  const unadjusted = [
    "default",
    "default to author",
    "default to author(s)",
    "default to authors",
    "author default",
    "author style",
    "author style default",
    "author signature",
    "adaptive",
    "dramatic / atmospheric",
    "dramatic & atmospheric",
    "dramatic",
    "atmospheric",
    "none"
  ];
  return !unadjusted.some(p => t === p || t.startsWith("default to author"));
}
