// Nyx Engine - Universal Project-Agnostic Scene & Dual-Horizon Context Engine
// Immediate Scene Frontier: 0 to 40,000 chars (~10,000 tokens), bounded by Scene Transitions
// Warm Post-Transition Horizon: 40,000 to 100,000 chars (~10,000–25,000 tokens)
// Reads persisted narrative snapshots directly from Firestore turns with zero regular expressions.

import { CharacterProfile, Message } from "../types";

export const SCENE_FRONTIER_MAX_CHARS = 40000;
export const WARM_HORIZON_MAX_CHARS = 100000;

export interface GranularLoreEntity {
  entity: CharacterProfile;
  weight: number;
  weightPercent: number;
  turnDistance: number;
  mentionCount: number;
  isProtagonist: boolean;
}

export interface LoreContextResult {
  pcEntities: CharacterProfile[];
  granularEntities: GranularLoreEntity[];
  activeLoreEntities: CharacterProfile[];
  allActiveContextLore: CharacterProfile[];
  inSceneEntities: CharacterProfile[];
  remainingBackgroundLore: CharacterProfile[];
  estimatedTokens: {
    tier1Protagonist: number;
    tier2DynamicContext: number;
    tier4BackgroundIndex: number;
    slidingHistory: number;
    total: number;
  };
}

function normalizePlainText(text: string): string {
  if (!text || typeof text !== "string") return "";
  const lower = text.toLowerCase();
  const out: string[] = [];
  let prevSpace = true;

  for (let i = 0; i < lower.length; i++) {
    const code = lower.charCodeAt(i);
    const isAlpha = code >= 97 && code <= 122;
    const isDigit = code >= 48 && code <= 57;
    if (isAlpha || isDigit) {
      out.push(lower[i]);
      prevSpace = false;
    } else if (!prevSpace) {
      out.push(" ");
      prevSpace = true;
    }
  }

  return out.join("").trim();
}

function stripBracketedNotes(raw: string): string {
  if (!raw || typeof raw !== "string") return "";
  let depth = 0;
  const chars: string[] = [];
  for (let i = 0; i < raw.length; i++) {
    const ch = raw[i];
    if (ch === "(" || ch === "[") {
      depth++;
    } else if (ch === ")" || ch === "]") {
      if (depth > 0) depth--;
    } else if (depth === 0) {
      chars.push(ch);
    }
  }
  return chars.join("").trim();
}

const PLACEHOLDER_NAMES = new Set([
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

export function isPlaceholderEntityName(name?: string): boolean {
  if (!name || typeof name !== "string") return true;
  const trimmed = normalizePlainText(name);
  if (!trimmed) return true;
  return PLACEHOLDER_NAMES.has(trimmed);
}

export function normalizeCharacterName(name: string): string {
  if (!name || typeof name !== "string") return "";
  return normalizePlainText(stripBracketedNotes(name));
}

export interface ParsedContextBadge {
  name: string;
  badge: string;
  isPc: boolean;
  weightPct: number;
}

/**
 * Parses context entity string (e.g. "Character (PC)", "Scene (100%)", "Character (Companion)") into a structured badge
 * using direct string inspection with zero regular expressions.
 */
export function parseContextEntityEntry(
  entry: any,
  characters: CharacterProfile[] = []
): ParsedContextBadge {
  if (!entry) {
    return { name: "Entity", badge: "100%", isPc: false, weightPct: 100 };
  }
  const str =
    typeof entry === "string"
      ? entry
      : entry && typeof entry.name === "string"
        ? entry.name
        : String(entry?.name || entry || "Entity");
  const clean = str.trim();

  const lastOpenParen = clean.lastIndexOf("(");
  const endsWithParen = clean.endsWith(")") && lastOpenParen > 0;

  if (endsWithParen) {
    const baseName = clean.slice(0, lastOpenParen).trim();
    const parenInner = clean.slice(lastOpenParen + 1, -1).trim();
    const innerLower = parenInner.toLowerCase();

    if (innerLower === "pc") {
      return { name: baseName, badge: "PC", isPc: true, weightPct: 100 };
    }
    if (innerLower === "companion" || innerLower === "ally") {
      return { name: baseName, badge: "Companion", isPc: false, weightPct: 100 };
    }
    if (parenInner.endsWith("%")) {
      const numVal = parseInt(parenInner.slice(0, -1), 10);
      const weightPct = Number.isNaN(numVal) ? 100 : numVal;
      const norm = normalizeCharacterName(baseName);
      const char = (characters || []).find((c) => {
        if (!c || !c.name) return false;
        return c.name.toLowerCase() === baseName.toLowerCase() || (norm && normalizeCharacterName(c.name) === norm);
      });
      if (char) {
        if (char.isPlayerCharacter || char.type === "pc") {
          return { name: char.name, badge: "PC", isPc: true, weightPct: 100 };
        }
        if (char.type === "companion" || String(char.role || "").toLowerCase().includes("companion")) {
          return { name: char.name, badge: "Companion", isPc: false, weightPct };
        }
      }
      return { name: baseName, badge: `${weightPct}%`, isPc: false, weightPct };
    }
  }

  const norm = normalizeCharacterName(clean);
  const char = (characters || []).find((c) => {
    if (!c || !c.name) return false;
    return c.name.toLowerCase() === clean.toLowerCase() || (norm && normalizeCharacterName(c.name) === norm);
  });
  const isPc = Boolean(char?.isPlayerCharacter || char?.type === "pc");
  const isCompanion = Boolean(
    char?.type === "companion" ||
      String(char?.role || "").toLowerCase().includes("companion") ||
      clean.toLowerCase().includes("companion")
  );
  const preferredName = char?.name || clean || "Entity";
  return {
    name: preferredName,
    badge: isPc ? "PC" : isCompanion ? "Companion" : "100%",
    isPc,
    weightPct: 100
  };
}

/**
 * Resolves the active Scene & Dual-Horizon Lore Context.
 * When messages carry a stored `contextEntities` snapshot in Firestore,
 * this reads directly from that persisted narrative snapshot without recomputing on campaign switch.
 */
export function computeGranularLoreContext(
  characters: CharacterProfile[] = [],
  messages: Message[] = [],
  slidingTurnsLimit: number = 12
): LoreContextResult {
  const safeChars = Array.isArray(characters)
    ? characters.filter((c) => c && !isPlaceholderEntityName(c.name))
    : [];
  const safeMessages = Array.isArray(messages) ? messages.filter(Boolean) : [];

  const pcEntities = safeChars.filter((c) => c && (c.isPlayerCharacter || c.type === "pc"));
  const nonPcEntities = safeChars.filter((c) => c && !c.isPlayerCharacter && c.type !== "pc");

  const granularEntities: GranularLoreEntity[] = [];

  const latestSnapshotMsg = [...safeMessages]
    .reverse()
    .find((m) => m && Array.isArray(m.contextEntities) && m.contextEntities.length > 0);

  if (latestSnapshotMsg && Array.isArray(latestSnapshotMsg.contextEntities)) {
    const seenIds = new Set<string>();
    for (const rawEntry of latestSnapshotMsg.contextEntities) {
      const parsed = parseContextEntityEntry(rawEntry, safeChars);
      if (parsed.isPc || isPlaceholderEntityName(parsed.name)) continue;

      const norm = normalizeCharacterName(parsed.name);
      const matchedEnt = nonPcEntities.find((c) => {
        if (!c || !c.name) return false;
        const cNorm = normalizeCharacterName(c.name);
        return (
          c.name.toLowerCase() === parsed.name.toLowerCase() ||
          (norm && cNorm === norm) ||
          (norm.length >= 3 && cNorm.split(" ")[0] === norm.split(" ")[0])
        );
      });

      if (matchedEnt && !seenIds.has(matchedEnt.id)) {
        seenIds.add(matchedEnt.id);
        const weightPct = Math.max(5, Math.min(100, parsed.weightPct || 100));
        granularEntities.push({
          entity: matchedEnt,
          weight: weightPct / 100,
          weightPercent: weightPct,
          turnDistance: weightPct >= 70 ? 0 : 1,
          mentionCount: 1,
          isProtagonist: false
        });
      }
    }
  } else if (safeMessages.length > 0) {
    // Fallback for turns created before snapshot persistence: Dual-Horizon Character Window (40k / 100k chars)
    let accumulatedChars = 0;
    const turnSpans: { textNorm: string; startChar: number; endChar: number; turnDistance: number }[] = [];

    for (let i = safeMessages.length - 1, d = 0; i >= 0; i--, d++) {
      const content = typeof safeMessages[i]?.content === "string" ? safeMessages[i].content : "";
      if (!content) continue;
      const startChar = accumulatedChars;
      const endChar = accumulatedChars + content.length;
      if (startChar >= WARM_HORIZON_MAX_CHARS) break;

      turnSpans.push({
        textNorm: normalizePlainText(content),
        startChar,
        endChar: Math.min(endChar, WARM_HORIZON_MAX_CHARS),
        turnDistance: d
      });
      accumulatedChars = endChar + 2;
    }

    for (const ent of nonPcEntities) {
      if (!ent || !ent.name || typeof ent.name !== "string") continue;
      const normName = normalizeCharacterName(ent.name);
      if (!normName || normName.length < 2) continue;

      let minCharDistance = Infinity;
      let minTurnDistance = -1;
      let mentionCount = 0;

      for (const span of turnSpans) {
        if (span.textNorm.includes(normName)) {
          if (span.startChar < minCharDistance) {
            minCharDistance = span.startChar;
            minTurnDistance = span.turnDistance;
          }
          mentionCount++;
        }
      }

      if (minCharDistance < WARM_HORIZON_MAX_CHARS && minTurnDistance !== -1) {
        let finalWeight = 0;
        if (minCharDistance <= SCENE_FRONTIER_MAX_CHARS) {
          const progress = minCharDistance / SCENE_FRONTIER_MAX_CHARS;
          finalWeight = 1.0 - 0.3 * progress;
        } else {
          const warmProgress =
            (minCharDistance - SCENE_FRONTIER_MAX_CHARS) /
            (WARM_HORIZON_MAX_CHARS - SCENE_FRONTIER_MAX_CHARS);
          finalWeight = 0.65 * Math.exp(-1.4 * warmProgress);
        }
        finalWeight = Math.min(1.0, Math.max(0.2, finalWeight));
        const weightPercent = Math.round(finalWeight * 100);

        granularEntities.push({
          entity: ent,
          weight: finalWeight,
          weightPercent,
          turnDistance: minTurnDistance,
          mentionCount,
          isProtagonist: false
        });
      }
    }
  }

  granularEntities.sort((a, b) => b.weight - a.weight);

  const activeLoreEntities = granularEntities.map((g) => g.entity).filter(Boolean);
  const allActiveContextLore = [...pcEntities, ...activeLoreEntities];
  const inSceneEntities = [
    ...pcEntities,
    ...granularEntities
      .filter((g) => g && g.weight >= 0.7 && g.entity)
      .map((g) => g.entity)
  ];
  const remainingBackgroundLore = nonPcEntities.filter(
    (c) => c && !activeLoreEntities.some((t) => t && t.id === c.id)
  );

  const estTier1 = pcEntities.length * 350;
  const estTier2 = granularEntities.reduce((acc, g) => {
    if (!g) return acc;
    if (g.weight >= 0.7) return acc + 300;
    if (g.weight >= 0.45) return acc + 160;
    return acc + 80;
  }, 0);
  const estTier4 = remainingBackgroundLore.length * 25;
  const estHistory = safeMessages
    .slice(-slidingTurnsLimit)
    .reduce((acc, m) => acc + Math.round((m && typeof m.content === "string" ? m.content.length : 0) / 4), 0);

  return {
    pcEntities,
    granularEntities,
    activeLoreEntities,
    allActiveContextLore,
    inSceneEntities,
    remainingBackgroundLore,
    estimatedTokens: {
      tier1Protagonist: estTier1,
      tier2DynamicContext: estTier2,
      tier4BackgroundIndex: estTier4,
      slidingHistory: estHistory,
      total: estTier1 + estTier2 + estTier4 + estHistory
    }
  };
}

/**
 * Returns the exact context entities snapshot for a given message turn,
 * reading directly from the persisted narrative snapshot on the message.
 */
export function getTurnContextSnapshot(
  msg: Message,
  allMessages: Message[] = [],
  characters: CharacterProfile[] = [],
  msgIdx: number = -1
): string[] {
  if (!msg) return [];
  let rawList: string[] = [];

  if (msg.contextEntities && Array.isArray(msg.contextEntities) && msg.contextEntities.length > 0) {
    rawList = (msg.contextEntities as any[])
      .map((e: any) => (typeof e === "string" ? e : e && typeof e.name === "string" ? e.name : String(e || "")))
      .filter(Boolean);
  } else {
    const safeAll = Array.isArray(allMessages) && allMessages.length > 0 ? allMessages.filter(Boolean) : [msg];
    const effectiveIndex = msgIdx >= 0 && safeAll.length > 1 ? msgIdx : safeAll.findIndex((m) => m && m.id === msg.id);
    const messagesSlice = effectiveIndex >= 0 ? safeAll.slice(0, effectiveIndex + 1) : safeAll;
    const result = computeGranularLoreContext(characters || [], messagesSlice);

    rawList = [
      ...(result.pcEntities || [])
        .filter((c) => c && typeof c.name === "string")
        .map((c) => `${c.name} (PC)`),
      ...(result.granularEntities || [])
        .filter((w) => w && w.entity && typeof w.entity.name === "string")
        .map((w) => {
          const isComp =
            w.entity.type === "companion" ||
            String(w.entity.role || "").toLowerCase().includes("companion") ||
            w.entity.name.toLowerCase().includes("companion");
          return isComp
            ? w.entity.name.toLowerCase().includes("companion")
              ? w.entity.name
              : `${w.entity.name} (Companion)`
            : `${w.entity.name} (${w.weightPercent || 100}%)`;
        })
    ];
  }

  const seenNorms = new Set<string>();
  const deduplicated: string[] = [];

  for (const item of rawList) {
    const parsed = parseContextEntityEntry(item, characters);
    if (isPlaceholderEntityName(parsed.name)) {
      continue;
    }
    const norm = normalizeCharacterName(parsed.name);
    if (!norm) {
      deduplicated.push(item);
      continue;
    }
    const words = norm.split(" ").filter(Boolean);
    const matchingChar = (characters || []).find(
      (c) => c && c.name && normalizeCharacterName(c.name).split(" ")[0] === words[0]
    );
    const isPerson =
      parsed.isPc ||
      parsed.badge === "Companion" ||
      (matchingChar && (!matchingChar.type || ["pc", "companion", "npc"].includes(matchingChar.type)));
    const firstToken = isPerson ? (words[0] === "the" ? words[1] : words[0]) || "" : "";

    if (!seenNorms.has(norm) && !(firstToken && firstToken.length >= 3 && seenNorms.has(`person:${firstToken}`))) {
      seenNorms.add(norm);
      if (firstToken && firstToken.length >= 3) {
        seenNorms.add(`person:${firstToken}`);
      }
      deduplicated.push(item);
    }
  }

  return deduplicated;
}
