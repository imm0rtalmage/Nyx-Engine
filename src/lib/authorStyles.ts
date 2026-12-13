// Free-Form Author & Stylistic Influence Engine
// Dynamically supports any author, show writing room, DM style, director, or multi-creator blend
// using natural language context with zero regular expressions.

export interface CreatorElement {
  name: string;
  category: "author" | "writing_room" | "dm_master" | "director" | "stylistic_concept" | "custom";
  signatureTraits: string;
  sensoryFocus: string;
  dialogueFocus: string;
}

export interface AuthorStyleBlueprint {
  targetAuthors: string;
  isMultiAuthor: boolean;
  isWritingRoom: boolean;
  isTTRPGMaster: boolean;
  synthesizedBlueprint: string;
  proseArchitecture: string;
  sensoryPalette: string;
  dialogueCadence: string;
  sceneEconomy: string;
  bannedHabits: string[];
  detectedElements: CreatorElement[];
}

function splitAuthorBlendInput(rawInput: string): string[] {
  if (!rawInput) return [];
  const working = rawInput
    .split("+")
    .join("|")
    .split("&")
    .join("|")
    .split(",")
    .join("|");
  return working
    .split("|")
    .map((part) => part.trim())
    .filter((part) => part.length > 0);
}

/**
 * Synthesizes any free-form author, show writing room, DM style, director, or blend
 * into a clean natural-language style description without rigid presets or regexes.
 */
export function generateAuthorStyleBlueprint(rawInput: string = ""): AuthorStyleBlueprint {
  const cleanInput = (rawInput || "").trim();
  const lowerInput = cleanInput.toLowerCase();

  if (
    !cleanInput ||
    lowerInput === "default" ||
    lowerInput === "none" ||
    lowerInput === "n/a" ||
    lowerInput === "standard" ||
    lowerInput === "original" ||
    lowerInput === "unspecified"
  ) {
    return {
      targetAuthors: "Natural Literary Fiction",
      isMultiAuthor: false,
      isWritingRoom: false,
      isTTRPGMaster: false,
      synthesizedBlueprint:
        "Clear, grounded literary storytelling with natural character dialogue and vivid scene continuity.",
      proseArchitecture:
        "Natural sentence flow balancing physical observation, character psychology, and conversational momentum.",
      sensoryPalette:
        "Grounded environmental detail, clear spatial awareness, and natural physical movement.",
      dialogueCadence:
        "Authentic, character-true speech where each person speaks in their own distinct voice.",
      sceneEconomy:
        "Let the pace follow the scene naturally across dialogue, exploration, and action.",
      bannedHabits: [],
      detectedElements: []
    };
  }

  const parts = splitAuthorBlendInput(cleanInput);
  const detectedElements: CreatorElement[] = (parts.length > 0 ? parts : [cleanInput]).map((part) => {
    const lower = part.toLowerCase();
    const isWritingRoom =
      lower.includes("writer") || lower.includes("writing room") || lower.includes("showrunner");
    const isDm =
      lower.includes("mercer") ||
      lower.includes("mulligan") ||
      lower.includes("dungeon master") ||
      lower.includes("game master");

    return {
      name: part,
      category: isWritingRoom ? "writing_room" : isDm ? "dm_master" : "author",
      signatureTraits: `Write in the authentic literary voice, rhythm, and narrative sensibility of ${part}.`,
      sensoryFocus: `Ground scenes in the atmosphere and observational texture characteristic of ${part}.`,
      dialogueFocus: `Channel the natural dialogue cadence, subtext, and character interplay of ${part}.`
    };
  });

  const isMulti = detectedElements.length > 1;
  const isWritingRoom = detectedElements.some((e) => e.category === "writing_room");
  const isTTRPGMaster = detectedElements.some((e) => e.category === "dm_master");
  const targetAuthors = detectedElements.map((e) => e.name).join(" + ");

  const proseArchitecture = isMulti
    ? `Blend the narrative voices and sentence rhythms of ${targetAuthors} into a cohesive storytelling style.`
    : `Write naturally in the literary style and narrative cadence of ${targetAuthors}.`;

  const sensoryPalette = `Ground the scene in the atmospheric and observational texture of ${targetAuthors}.`;
  const dialogueCadence = `Let dialogue flow naturally in the character-driven style of ${targetAuthors}.`;
  const sceneEconomy = `Let the scene's rhythm unfold organically in the spirit of ${targetAuthors}.`;
  const synthesizedBlueprint = `Natural stylistic voice of ${targetAuthors}.`;

  return {
    targetAuthors,
    isMultiAuthor: isMulti,
    isWritingRoom,
    isTTRPGMaster,
    synthesizedBlueprint,
    proseArchitecture,
    sensoryPalette,
    dialogueCadence,
    sceneEconomy,
    bannedHabits: [],
    detectedElements
  };
}

export function detectAuthorRemindersAndDrift(
  _messages: any[] = [],
  _configuredAuthor?: string
): {
  isDriftAlert: boolean;
  detectedAuthors: string | null;
  reminderSnippet: string | null;
  shouldUpdateProject: boolean;
} {
  return {
    isDriftAlert: false,
    detectedAuthors: null,
    reminderSnippet: null,
    shouldUpdateProject: false
  };
}

export function detectPlayerAgencyComplaints(_messages: any[] = []): {
  isAgencyAlert: boolean;
  complaintSnippet: string | null;
} {
  return {
    isAgencyAlert: false,
    complaintSnippet: null
  };
}

export function buildAuthorSystemInstruction(authorString: string, _isDriftAlert: boolean = false): string {
  const bp = generateAuthorStyleBlueprint(authorString);
  return `Write the story narration and dialogue naturally in the voice of ${bp.targetAuthors}.`;
}

export function buildContextFrontierAuthorAnchor(
  authorString: string,
  _isDriftAlert: boolean = false,
  pcLabel: string = "the Player Character",
  _isAgencyAlert: boolean = false
): string {
  const bp = generateAuthorStyleBlueprint(authorString);
  return `\n\n<turn_frontier_anchor>\nWrite in the natural voice of ${bp.targetAuthors}, portraying the world and cast around ${pcLabel}.\n</turn_frontier_anchor>`;
}

export function findAuthorProfile(authorName: string) {
  const clean = (authorName || "").trim();
  if (!clean) return null;
  const bp = generateAuthorStyleBlueprint(clean);
  return {
    id: clean.toLowerCase().split(" ").join("-"),
    name: bp.targetAuthors,
    aliases: [clean.toLowerCase()],
    genre: "custom",
    tagline: bp.synthesizedBlueprint,
    proseArchitecture: bp.proseArchitecture,
    sensoryPalette: bp.sensoryPalette,
    dialogueCadence: bp.dialogueCadence,
    sceneEconomy: bp.sceneEconomy,
    bannedHabits: []
  };
}
