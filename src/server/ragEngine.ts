import type { GroundedSourceAttribution, SemanticIndexCard, SemanticSectionEmbedding } from "../types.ts";
import {
  computeContentHash,
  cosineSimilarity,
  embedTextWithGemini,
  safeWarn
} from "./aiClient.ts";

// Dual-Horizon Graded Attention Window Constants (~10,000-token Scene Frontier + ~25,000-token Warm Horizon)
export const SCENE_FRONTIER_MAX_CHARS = 40000;
export const WARM_HORIZON_MAX_CHARS = 100000;
export const FOCUSED_DOCUMENT_MAX_CHARS = 18000;

const LOCAL_EMBEDDING_DIMS = 384;

const imagePartCache = new Map<string, { part: any; expiresAt: number }>();

export async function getImageUrlAsPart(url: string, label: string): Promise<any | null> {
  if (!url) return null;
  const cached = imagePartCache.get(url);
  if (cached && cached.expiresAt > Date.now()) {
    return cached.part;
  }
  try {
    if (url.startsWith("data:")) {
      const commaIdx = url.indexOf(",");
      const header = commaIdx !== -1 ? url.slice(5, commaIdx) : "";
      const mimeType = header.split(";")[0] || "image/png";
      const cleanData = commaIdx !== -1 ? url.slice(commaIdx + 1).trim() : "";
      if (cleanData && !cleanData.includes("...") && !cleanData.includes("truncated")) {
        const part = {
          inlineData: {
            mimeType,
            data: cleanData
          }
        };
        imagePartCache.set(url, { part, expiresAt: Date.now() + 3600000 });
        return part;
      }
    } else if (url.startsWith("http")) {
      const res = await fetch(url, { signal: AbortSignal.timeout(3500) });
      if (res.ok) {
        const contentType = res.headers.get("content-type") || "image/png";
        const arrayBuffer = await res.arrayBuffer();
        const buffer = Buffer.from(arrayBuffer);
        const base64 = buffer.toString("base64");
        const part = {
          inlineData: {
            mimeType: contentType,
            data: base64
          }
        };
        imagePartCache.set(url, { part, expiresAt: Date.now() + 3600000 });
        return part;
      }
    }
  } catch (err) {
    console.warn(`Failed to fetch image for ${label}:`, err);
  }
  return null;
}

export async function getMultimodalAsPart(dataOrUrl: string, mimeType?: string, label?: string): Promise<any | null> {
  if (!dataOrUrl) return null;
  try {
    if (dataOrUrl.startsWith("data:")) {
      const commaIdx = dataOrUrl.indexOf(",");
      const header = commaIdx !== -1 ? dataOrUrl.slice(5, commaIdx) : "";
      const resolvedMime = header.split(";")[0] || mimeType || "image/png";
      const cleanData = commaIdx !== -1 ? dataOrUrl.slice(commaIdx + 1).trim() : "";
      if (cleanData && !cleanData.includes("...") && !cleanData.includes("truncated")) {
        return {
          inlineData: {
            mimeType: resolvedMime,
            data: cleanData
          }
        };
      }
    } else if (dataOrUrl.startsWith("http://") || dataOrUrl.startsWith("https://")) {
      const res = await fetch(dataOrUrl, { signal: AbortSignal.timeout(5000) });
      if (res.ok) {
        const contentType = mimeType || res.headers.get("content-type") || "image/png";
        const arrayBuffer = await res.arrayBuffer();
        const buffer = Buffer.from(arrayBuffer);
        const base64 = buffer.toString("base64");
        return {
          inlineData: {
            mimeType: contentType,
            data: base64
          }
        };
      }
    } else if (dataOrUrl.length > 50) {
      const cleanMime = mimeType || "image/png";
      const commaIdx = dataOrUrl.indexOf(",");
      const cleanData = (commaIdx !== -1 ? dataOrUrl.slice(commaIdx + 1) : dataOrUrl).trim();
      if (cleanData && !cleanData.includes("...") && !cleanData.includes("truncated")) {
        return {
          inlineData: {
            mimeType: cleanMime,
            data: cleanData
          }
        };
      }
    }
  } catch (err) {
    safeWarn(`Failed to resolve multimodal part for ${label || "file"}:`, err);
  }
  return null;
}

const TEXT_EXTENSIONS = [
  ".txt", ".md", ".markdown", ".json", ".csv", ".xml", ".yaml", ".yml",
  ".html", ".htm", ".js", ".ts", ".jsx", ".tsx", ".py", ".log", ".ini",
  ".cfg", ".toml", ".rst", ".org", ".rtf", ".gdoc"
];

export function getResolvedSourceContent(src: any): { textContent: string; fileData?: string; mimeType?: string } {
  if (!src) return { textContent: "" };

  const mimeType =
    src.fileMimeType ||
    src.mimeType ||
    src.extra?.fileMimeType ||
    src.extra?.mimeType ||
    (src.type === "photo" || src.type === "image" ? "image/png" : undefined);
  const fileData = src.fileBase64 || src.url || src.extra?.fileBase64 || src.extra?.url;

  let textContent = src.content || src.rawText || src.text || src.summary || "";

  if (
    (!textContent ||
      textContent === "Attached binary asset." ||
      textContent === "Attached reference document." ||
      textContent === "[Pending Dynamic Read]" ||
      textContent === "[Image File Attached]") &&
    fileData
  ) {
    const cleanBase64 = fileData.includes(",") ? fileData.split(",")[1] : fileData;
    const isTextMime =
      mimeType &&
      (mimeType.startsWith("text/") ||
        mimeType.includes("json") ||
        mimeType.includes("xml") ||
        mimeType.includes("csv") ||
        mimeType.includes("yaml") ||
        mimeType.includes("javascript"));
    const lowerName = String(src.name || "").toLowerCase();
    const isTextExt = TEXT_EXTENSIONS.some((ext) => lowerName.endsWith(ext));

    if (isTextMime || isTextExt) {
      try {
        const decoded = Buffer.from(cleanBase64, "base64").toString("utf-8");
        if (decoded && decoded.trim().length > 0) {
          textContent = decoded;
        }
      } catch {
        // ignore
      }
    }
  }

  return { textContent, fileData, mimeType };
}

export interface ScoredSourceChunk {
  sourceId: string;
  sourceName: string;
  sourceType: string;
  chunkText: string;
  score: number;
  matchedKeywords: string[];
  categoryLabel?: string;
  subjects?: string[];
  deliveryMode?: "full_document" | "semantic_sections";
}

/**
 * Normalizes a text string into lowercase alphanumeric space-separated characters
 * using direct character code inspection with zero regular expressions.
 */
export function normalizePlainText(text: string): string {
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

/**
 * Strips parenthetical or bracketed annotations from a display name using character iteration
 * with zero regular expressions.
 */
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

export function normalizeCharacterName(name: string): string {
  if (!name || typeof name !== "string") return "";
  return normalizePlainText(stripBracketedNotes(name));
}

const PLACEHOLDER_ENTITY_NAMES = new Set([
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
  return PLACEHOLDER_ENTITY_NAMES.has(trimmed);
}

/**
 * Projects any text segment into a continuous L2-normalized dense semantic vector in R^384
 * using signed random projection of character n-grams and continuous subword spans.
 * Zero keyword lists, zero stopwords, zero regular expressions.
 */
const localVectorCache = new Map<string, number[]>();

export function computeSubwordSemanticVector(text: string, dims = LOCAL_EMBEDDING_DIMS): number[] {
  const norm = normalizePlainText(text);
  if (!norm) return new Array(dims).fill(0);

  const cacheKey = computeContentHash(norm);
  const cached = localVectorCache.get(cacheKey);
  if (cached) return cached;

  const vec = new Array<number>(dims).fill(0);
  const words = norm.split(" ").filter((w) => w.length >= 2);

  const projectFeature = (feat: string, weight: number) => {
    let h1 = 2166136261;
    let h2 = 16777619;
    for (let i = 0; i < feat.length; i++) {
      const c = feat.charCodeAt(i);
      h1 = Math.imul(h1 ^ c, 16777619);
      h2 = Math.imul(h2 ^ c, 2654435761);
    }
    const idx1 = Math.abs(h1) % dims;
    const sign1 = (h1 & 1) === 0 ? 1 : -1;
    vec[idx1] += sign1 * weight;

    const idx2 = Math.abs(h2) % dims;
    const sign2 = (h2 & 2) === 0 ? 1 : -1;
    vec[idx2] += sign2 * (weight * 0.75);
  };

  for (let i = 0; i < words.length; i++) {
    const w = words[i];
    projectFeature(`w:${w}`, 1.6);
    if (w.length >= 5) {
      projectFeature(`p5:${w.slice(0, 5)}`, 0.5);
    }
    if (i < words.length - 1) {
      projectFeature(`b2:${w}_${words[i + 1]}`, 2.8);
    }
    if (i < words.length - 2) {
      projectFeature(`b3:${w}_${words[i + 1]}_${words[i + 2]}`, 3.4);
    }
  }

  let normSq = 0;
  for (let d = 0; d < dims; d++) {
    normSq += vec[d] * vec[d];
  }
  const invNorm = normSq > 0 ? 1 / Math.sqrt(normSq) : 0;
  for (let d = 0; d < dims; d++) {
    vec[d] *= invNorm;
  }

  if (localVectorCache.size > 4000) {
    const firstKey = localVectorCache.keys().next().value;
    if (firstKey) localVectorCache.delete(firstKey);
  }
  localVectorCache.set(cacheKey, vec);
  return vec;
}

/**
 * Computes the centroid vector of a campaign's corpus in R^d so common campaign-wide
 * background directions can be subtracted out via pure linear algebra:
 *   v_centered = normalize(v - centroid)
 */
export function computeCampaignVectorCentroid(vectors: number[][]): number[] {
  if (!vectors || vectors.length === 0) return [];
  const dims = vectors[0]?.length || 0;
  if (dims === 0) return [];

  const centroid = new Array<number>(dims).fill(0);
  let validCount = 0;

  for (const vec of vectors) {
    if (!vec || vec.length !== dims) continue;
    validCount++;
    for (let d = 0; d < dims; d++) {
      centroid[d] += vec[d];
    }
  }

  if (validCount === 0) return centroid;
  const scale = 1 / validCount;
  for (let d = 0; d < dims; d++) {
    centroid[d] *= scale;
  }
  return centroid;
}

/**
 * Subtracts the campaign centroid from a vector and L2-normalizes the residual
 * so shared campaign background cancels out and entity-specific semantic directions stand out.
 */
export function centerAndNormalizeVector(vec: number[], centroid: number[], shrinkage = 0.85): number[] {
  if (!vec || vec.length === 0) return [];
  if (!centroid || centroid.length !== vec.length) return vec;

  const dims = vec.length;
  const out = new Array<number>(dims);
  let normSq = 0;
  for (let d = 0; d < dims; d++) {
    const val = vec[d] - shrinkage * centroid[d];
    out[d] = val;
    normSq += val * val;
  }
  if (normSq === 0) return vec;
  const inv = 1 / Math.sqrt(normSq);
  for (let d = 0; d < dims; d++) {
    out[d] *= inv;
  }
  return out;
}

export interface NarrativeWindowVectorSpan {
  startOffset: number;
  endOffset: number;
  turnDistance: number;
  centeredVector: number[];
  rawText: string;
}

/**
 * Slices the 100,000-character (~25,000-token) Dual-Horizon narrative stream into
 * overlapping semantic window vectors (mean-centered against the active campaign centroid)
 * so we can measure where in the stream any entity or document vector resonates via cosine similarity.
 */
export function buildSemanticNarrativeVectorStream(
  queryText: string,
  messages: any[] = [],
  campaignCentroid: number[],
  maxChars = WARM_HORIZON_MAX_CHARS
): {
  spans: NarrativeWindowVectorSpan[];
  frontierVector: number[];
  warmVector: number[];
  totalChars: number;
} {
  const rawTurns: { text: string; startOffset: number; endOffset: number; turnDistance: number }[] = [];
  let cursor = 0;
  let turnIdx = 0;

  const pushTurn = (raw: string) => {
    const clean = String(raw || "").trim();
    if (!clean || cursor >= maxChars) return;
    const slice = clean.slice(-Math.max(0, maxChars - cursor));
    const startOffset = cursor;
    const endOffset = cursor + slice.length;
    rawTurns.push({ text: slice, startOffset, endOffset, turnDistance: turnIdx });
    cursor = endOffset + 2;
    turnIdx++;
  };

  if (queryText && queryText.trim()) {
    pushTurn(queryText);
  }

  const reversedMsgs = (Array.isArray(messages) ? messages : []).slice().reverse();
  for (const m of reversedMsgs) {
    if (cursor >= maxChars) break;
    const content = typeof m?.content === "string" ? m.content : typeof m?.text === "string" ? m.text : "";
    if (content) {
      pushTurn(content);
    }
  }

  const spans: NarrativeWindowVectorSpan[] = [];
  const frontierTexts: string[] = [];
  const warmTexts: string[] = [];

  for (const turn of rawTurns) {
    if (turn.startOffset < SCENE_FRONTIER_MAX_CHARS) {
      frontierTexts.push(turn.text);
    } else {
      warmTexts.push(turn.text);
    }

    const words = normalizePlainText(turn.text).split(" ").filter(Boolean);
    if (words.length === 0) continue;

    const windowWordCount = 3;
    const stride = 1;
    const approxCharsPerWord = Math.max(4, turn.text.length / Math.max(1, words.length));

    for (let wIdx = 0; wIdx < words.length; wIdx += stride) {
      const sliceWords = words.slice(wIdx, wIdx + windowWordCount);
      if (sliceWords.length === 0) continue;
      const windowText = sliceWords.join(" ");
      const rawVec = computeSubwordSemanticVector(windowText);
      const centeredVector = centerAndNormalizeVector(rawVec, campaignCentroid, 0.85);
      const localCharOffset = Math.min(
        turn.endOffset,
        turn.startOffset + Math.round(wIdx * approxCharsPerWord)
      );

      spans.push({
        startOffset: localCharOffset,
        endOffset: Math.min(turn.endOffset, localCharOffset + windowText.length),
        turnDistance: turn.turnDistance,
        centeredVector,
        rawText: windowText
      });

      if (wIdx + windowWordCount >= words.length) break;
    }
  }

  const frontierRawVec = computeSubwordSemanticVector(frontierTexts.join("\n").slice(0, 12000));
  const warmRawVec = computeSubwordSemanticVector(warmTexts.join("\n").slice(0, 12000));

  return {
    spans,
    frontierVector: centerAndNormalizeVector(frontierRawVec, campaignCentroid, 0.85),
    warmVector: centerAndNormalizeVector(warmRawVec, campaignCentroid, 0.85),
    totalChars: cursor
  };
}

/**
 * Evaluates where a target's semantic vector(s) resonate across the 100,000-character
 * narrative stream purely via cosine similarity against the stream's window vectors.
 */
function measureSemanticStreamResonance(
  targetVectors: number[][],
  stream: { spans: NarrativeWindowVectorSpan[]; frontierVector: number[]; warmVector: number[]; totalChars: number },
  resonanceThreshold = 0.52
): {
  minCharDistance: number;
  minTurnDistance: number;
  peakSimilarity: number;
  resonantSpanCount: number;
} {
  if (!targetVectors || targetVectors.length === 0 || stream.spans.length === 0) {
    return {
      minCharDistance: -1,
      minTurnDistance: -1,
      peakSimilarity: 0,
      resonantSpanCount: 0
    };
  }

  let minCharDistance = -1;
  let minTurnDistance = -1;
  let peakSimilarity = 0;
  let resonantSpanCount = 0;

  for (const span of stream.spans) {
    let bestSpanSim = 0;
    for (const targetVec of targetVectors) {
      const sim = cosineSimilarity(targetVec, span.centeredVector);
      if (sim > bestSpanSim) {
        bestSpanSim = sim;
      }
    }

    if (bestSpanSim > peakSimilarity) {
      peakSimilarity = bestSpanSim;
    }

    if (bestSpanSim >= resonanceThreshold) {
      resonantSpanCount++;
      if (minCharDistance === -1 || span.startOffset < minCharDistance) {
        minCharDistance = span.startOffset;
        minTurnDistance = span.turnDistance;
      }
    }
  }

  return {
    minCharDistance,
    minTurnDistance,
    peakSimilarity,
    resonantSpanCount
  };
}

const semanticIndexMemoryCache = new Map<string, SemanticIndexCard>();

export function getCachedSemanticIndexCard(src: any): SemanticIndexCard | null {
  if (!src) return null;
  const { textContent } = getResolvedSourceContent(src);
  if (!textContent || textContent.trim().length < 10) return null;
  const contentHash = computeContentHash(textContent);

  const cached = semanticIndexMemoryCache.get(contentHash);
  if (cached && cached.embedding && cached.embedding.length > 0) {
    return cached;
  }

  if (src.semanticIndex && src.semanticIndex.contentHash === contentHash && src.semanticIndex.categoryLabel) {
    const merged: SemanticIndexCard = cached
      ? {
          ...cached,
          ...src.semanticIndex,
          embedding: src.semanticIndex.embedding || cached.embedding,
          sectionEmbeddings: src.semanticIndex.sectionEmbeddings || cached.sectionEmbeddings
        }
      : src.semanticIndex;
    semanticIndexMemoryCache.set(contentHash, merged);
    return merged;
  }

  if (cached) return cached;

  return null;
}

/**
 * Splits large documents into semantic sections by Markdown headings or paragraph boundaries
 * without any regular expressions.
 */
export function chunkSourceContent(text: string, maxChunkLength = 1600): string[] {
  if (!text || text.trim().length === 0) return [];

  const lines = text.split("\n");
  const sections: { header: string; body: string }[] = [];
  let currentHeader = "Opening Section";
  let currentLines: string[] = [];

  const stripHeadingHashes = (line: string): string => {
    let idx = 0;
    while (idx < line.length && line[idx] === "#") {
      idx++;
    }
    return line.slice(idx).trim() || "Section";
  };

  for (const rawLine of lines) {
    const trimmed = rawLine.trim();
    const isHeading =
      trimmed.startsWith("# ") ||
      trimmed.startsWith("## ") ||
      trimmed.startsWith("### ") ||
      trimmed.startsWith("#### ");

    if (isHeading && currentLines.length > 0) {
      sections.push({
        header: currentHeader,
        body: currentLines.join("\n").trim()
      });
      currentHeader = stripHeadingHashes(trimmed);
      currentLines = [rawLine];
    } else {
      if (isHeading && currentLines.length === 0) {
        currentHeader = stripHeadingHashes(trimmed);
      }
      currentLines.push(rawLine);
    }
  }

  if (currentLines.length > 0) {
    sections.push({
      header: currentHeader,
      body: currentLines.join("\n").trim()
    });
  }

  const chunks: string[] = [];
  for (const sec of sections) {
    if (!sec.body) continue;
    if (sec.body.length <= maxChunkLength) {
      chunks.push(sec.body);
    } else {
      const paragraphs = sec.body.split("\n\n");
      let buf = "";
      for (const p of paragraphs) {
        const pTrimmed = p.trim();
        if (!pTrimmed) continue;
        if (buf.length + pTrimmed.length + 2 <= maxChunkLength) {
          buf += (buf ? "\n\n" : "") + pTrimmed;
        } else {
          if (buf) chunks.push(buf);
          if (pTrimmed.length <= maxChunkLength) {
            buf = `[${sec.header}]\n${pTrimmed}`;
          } else {
            let offset = 0;
            while (offset < pTrimmed.length) {
              const slice = pTrimmed.slice(offset, offset + maxChunkLength);
              chunks.push(offset === 0 ? slice : `[${sec.header} cont.]\n${slice}`);
              offset += maxChunkLength;
            }
            buf = "";
          }
        }
      }
      if (buf) chunks.push(buf);
    }
  }

  return chunks.filter((c) => c.trim().length > 15);
}

function cleanDocumentExtension(rawName: string): string {
  let clean = (rawName || "Campaign Document").trim();
  for (const ext of [".gdoc", ".docx", ".pdf", ".md", ".txt"]) {
    if (clean.toLowerCase().endsWith(ext)) {
      clean = clean.slice(0, -ext.length).trim();
    }
  }
  return stripBracketedNotes(clean) || clean;
}

/**
 * Builds an immediate structural SemanticIndexCard anchored to the document's primary title
 * and top-level headings with zero regex heuristics.
 */
function buildStructuralFallbackIndexCard(
  srcName: string,
  textContent: string,
  contentHash: string,
  knownEntities: any[] = [],
  existingSummary?: string,
  existingTopics?: string[]
): SemanticIndexCard {
  const cleanTitle = cleanDocumentExtension(srcName);
  const normTitle = normalizePlainText(cleanTitle);

  const hooks: string[] = [];
  const lines = textContent.split("\n").slice(0, 140);
  for (const line of lines) {
    const t = line.trim();
    if (t.startsWith("#")) {
      let idx = 0;
      while (idx < t.length && t[idx] === "#") idx++;
      const h = stripBracketedNotes(t.slice(idx).trim());
      if (h && h.length > 2 && h.length < 100 && !hooks.includes(h)) {
        hooks.push(h);
      }
    }
    if (hooks.length >= 8) break;
  }

  const normHeaderSpace = normalizePlainText(`${cleanTitle} ${hooks.slice(0, 3).join(" ")}`);
  const subjects: string[] = [];

  for (const ent of knownEntities) {
    const name = String(ent?.name || "").trim();
    const normEnt = normalizeCharacterName(name);
    if (normEnt.length >= 3 && (normTitle.includes(normEnt) || normHeaderSpace.includes(normEnt))) {
      if (!subjects.includes(name)) {
        subjects.push(name);
      }
    }
  }

  if (subjects.length === 0 && cleanTitle && cleanTitle.length >= 2) {
    subjects.push(cleanTitle);
  }

  const firstParagraphs = textContent
    .split("\n\n")
    .map((p) => p.trim())
    .filter((p) => p.length > 25 && !p.startsWith("#"))
    .slice(0, 2)
    .join(" ");

  const synopsis = (existingSummary || firstParagraphs || textContent.slice(0, 320))
    .split("\n")
    .join(" ")
    .trim()
    .slice(0, 360);

  if (Array.isArray(existingTopics)) {
    for (const t of existingTopics) {
      if (t && typeof t === "string" && !subjects.includes(t.trim())) {
        subjects.push(t.trim());
      }
    }
  }

  return {
    contentHash,
    categoryLabel: cleanTitle,
    subjects: subjects.slice(0, 12),
    synopsis,
    semanticHooks: hooks,
    indexedAt: new Date().toISOString()
  };
}

const inFlightIndexingByHash = new Map<string, Promise<SemanticIndexCard | null>>();

/**
 * Generates and caches a SemanticIndexCard + `gemini-embedding-2` Vector Embedding
 * for a Workspace Sync document. Uses parallel section embedding batches and deduplicates
 * in-flight indexing requests by contentHash.
 */
export async function ensureSemanticIndexForSource(
  src: any,
  knownEntities: any[] = []
): Promise<SemanticIndexCard | null> {
  if (!src) return null;
  const { textContent } = getResolvedSourceContent(src);
  if (!textContent || textContent.trim().length < 10) return null;

  const contentHash = computeContentHash(textContent);
  const existing = getCachedSemanticIndexCard(src);
  if (existing && (existing.embedding || !process.env.GEMINI_API_KEY)) {
    src.semanticIndex = existing;
    return existing;
  }

  const inFlight = inFlightIndexingByHash.get(contentHash);
  if (inFlight) {
    const resolved = await inFlight;
    if (resolved) src.semanticIndex = resolved;
    return resolved;
  }

  const srcName = src.name || src.title || "Workspace Document";
  const card: SemanticIndexCard =
    existing ||
    buildStructuralFallbackIndexCard(
      srcName,
      textContent,
      contentHash,
      knownEntities,
      src.summary,
      src.topics
    );

  // Immediately register the structural index card in memory so synchronous turns have 0ms access
  semanticIndexMemoryCache.set(contentHash, card);
  src.semanticIndex = card;

  if (!process.env.GEMINI_API_KEY) {
    return card;
  }

  const indexPromise = (async (): Promise<SemanticIndexCard | null> => {
    try {
      const indexCardEmbeddingText = [
        `Document Title: ${srcName}`,
        `Subjects & Entities: ${card.subjects.join(", ")}`,
        `Synopsis: ${card.synopsis}`,
        `Sections: ${card.semanticHooks.join(" | ")}`,
        `Content:\n${textContent.slice(0, 2800)}`
      ].join("\n");

      const docVectorPromise = embedTextWithGemini(indexCardEmbeddingText);

      let sectionEmbeddingsPromise: Promise<SemanticSectionEmbedding[]> = Promise.resolve([]);
      if (textContent.length > FOCUSED_DOCUMENT_MAX_CHARS) {
        const rawSections = chunkSourceContent(textContent, 1800);
        const cappedSections = rawSections.slice(0, 12);
        sectionEmbeddingsPromise = Promise.all(
          cappedSections.map(async (secText) => {
            const firstLine = secText.split("\n")[0]?.trim().slice(0, 80) || "Section";
            const enrichedSectionInput = `Document: ${srcName} | Subjects: ${card.subjects.join(", ")}\n${secText}`;
            const vec = await embedTextWithGemini(enrichedSectionInput);
            if (!vec) return null;
            return {
              header: firstLine,
              text: secText,
              embedding: vec
            } as SemanticSectionEmbedding;
          })
        ).then((results) => results.filter((r): r is SemanticSectionEmbedding => r !== null));
      }

      const [docVector, sectionEmbeddings] = await Promise.all([
        docVectorPromise,
        sectionEmbeddingsPromise
      ]);

      if (docVector) {
        card.embedding = docVector;
      }
      if (sectionEmbeddings.length > 0) {
        card.sectionEmbeddings = sectionEmbeddings;
      }

      semanticIndexMemoryCache.set(contentHash, card);
      src.semanticIndex = card;
      return card;
    } catch (err) {
      safeWarn(`Background embedding index warning for "${srcName}":`, err);
      return card;
    } finally {
      inFlightIndexingByHash.delete(contentHash);
    }
  })();

  inFlightIndexingByHash.set(contentHash, indexPromise);
  return indexPromise;
}

/**
 * Deduplicates active Workspace Sync sources by content hash and normalized title
 * using zero regular expressions.
 */
export function deduplicateAndSupersedeSources(sources: any[]): any[] {
  if (!Array.isArray(sources) || sources.length === 0) return [];

  const parseSourceFamilyAndVersion = (rawName: string): { exactNorm: string; familyKey: string; versionNum: number } => {
    const clean = cleanDocumentExtension(rawName).toLowerCase();
    const tokens = normalizePlainText(clean).split(" ").filter(Boolean);
    let versionNum = 0;
    const familyTokens: string[] = [];

    for (let i = 0; i < tokens.length; i++) {
      const tok = tokens[i];
      if (tok.startsWith("v") && tok.length >= 2) {
        const numPart = Number(tok.slice(1));
        if (!Number.isNaN(numPart) && numPart > 0) {
          versionNum = numPart;
          continue;
        }
      }
      familyTokens.push(tok);
    }

    const exactNorm = tokens.join(" ");
    const familyKey = familyTokens.join(" ") || exactNorm;
    return { exactNorm, familyKey, versionNum };
  };

  const maxVersionByFamily = new Map<string, number>();
  for (const src of sources) {
    if (!src || src.isActive === false) continue;
    const name = src.name || src.title || "";
    const { familyKey, versionNum } = parseSourceFamilyAndVersion(name);
    if (familyKey && versionNum > 0) {
      const prevMax = maxVersionByFamily.get(familyKey) || 0;
      if (versionNum > prevMax) {
        maxVersionByFamily.set(familyKey, versionNum);
      }
    }
  }

  const seenContentHashes = new Set<string>();
  const seenExactTitles = new Set<string>();
  const seenVersionedFamilies = new Set<string>();
  const result: any[] = [];

  for (const src of sources) {
    if (!src || src.isActive === false) continue;
    const { textContent } = getResolvedSourceContent(src);
    if (!textContent || textContent.trim().length < 10) continue;

    const name = src.name || src.title || "Workspace Document";
    const { exactNorm, familyKey, versionNum } = parseSourceFamilyAndVersion(name);
    const maxVer = maxVersionByFamily.get(familyKey) || 0;

    if (maxVer > 0 && versionNum > 0 && versionNum < maxVer) {
      continue;
    }

    const contentHash = computeContentHash(textContent);
    if (seenContentHashes.has(contentHash)) continue;
    if (exactNorm && seenExactTitles.has(exactNorm)) continue;
    if (maxVer > 0 && familyKey && seenVersionedFamilies.has(`${familyKey}@${maxVer}`)) continue;

    seenContentHashes.add(contentHash);
    if (exactNorm) seenExactTitles.add(exactNorm);
    if (maxVer > 0 && familyKey) seenVersionedFamilies.add(`${familyKey}@${maxVer}`);
    result.push(src);
  }

  return result;
}

/**
 * Core Semantic Workspace Sync Resolver (Shared by both Storyteller and Campaign Assistant).
 * Synchronously hydrates structural index cards and warms `gemini-embedding-2` vectors in the background
 * if any document is not yet cached, preventing multi-second sequential embedding stalls on `/api/chat`.
 */
export async function extractRelevantSourceExcerptsAsync(
  sources: any[],
  queryText: string,
  recentMessages: any[] = [],
  contextEntities: any[] = [],
  maxExcerptsTotal = 12
): Promise<{
  promptText: string;
  matchedExcerpts: ScoredSourceChunk[];
  groundedSources: GroundedSourceAttribution[];
  indexedSources: any[];
  totalScanned: number;
}> {
  if (!sources || sources.length === 0) {
    return {
      promptText: "",
      matchedExcerpts: [],
      groundedSources: [],
      indexedSources: [],
      totalScanned: 0
    };
  }

  const activeSources = deduplicateAndSupersedeSources(sources);
  let hasAnyCachedGeminiEmbedding = false;
  const unindexedSources: any[] = [];

  for (const src of activeSources) {
    const cached = getCachedSemanticIndexCard(src);
    if (cached && cached.embedding && cached.embedding.length > 0) {
      src.semanticIndex = cached;
      hasAnyCachedGeminiEmbedding = true;
    } else {
      const { textContent } = getResolvedSourceContent(src);
      if (textContent && textContent.trim().length >= 10) {
        const contentHash = computeContentHash(textContent);
        const card =
          cached ||
          buildStructuralFallbackIndexCard(
            src.name || src.title || "Workspace Document",
            textContent,
            contentHash,
            contextEntities,
            src.summary,
            src.topics
          );
        semanticIndexMemoryCache.set(contentHash, card);
        src.semanticIndex = card;
        unindexedSources.push(src);
      }
    }
  }

  // Trigger non-blocking background Gemini embedding warmup for any newly added / uncached sources
  if (unindexedSources.length > 0 && process.env.GEMINI_API_KEY) {
    void Promise.all(
      unindexedSources.map((src) =>
        ensureSemanticIndexForSource(src, contextEntities).catch((err) => {
          safeWarn(`Failed background indexing for "${src?.name}":`, err);
        })
      )
    );
  }

  const sceneEmbedding = hasAnyCachedGeminiEmbedding
    ? await buildSceneContextEmbedding(queryText, recentMessages, contextEntities)
    : null;

  const syncResult = extractRelevantSourceExcerptsWithEmbeddings(
    activeSources,
    queryText,
    recentMessages,
    contextEntities,
    sceneEmbedding,
    maxExcerptsTotal
  );

  return {
    ...syncResult,
    indexedSources: activeSources
  };
}

async function buildSceneContextEmbedding(
  queryText: string,
  recentMessages: any[] = [],
  contextEntities: any[] = []
): Promise<number[] | null> {
  if (!process.env.GEMINI_API_KEY) return null;
  const recentText = (recentMessages || [])
    .slice(-8)
    .map((m: any) => String(m?.content || ""))
    .filter(Boolean)
    .join("\n");
  const activeEntitySummary = (contextEntities || [])
    .map((e: any) => `${e.name}${e.role ? ` (${e.role})` : ""}`)
    .filter(Boolean)
    .join(", ");

  const combinedSceneQuery = [
    queryText ? `Current Turn: ${queryText}` : "",
    recentText ? `Active Scene:\n${recentText.slice(-6000)}` : "",
    activeEntitySummary ? `Active Scene Cast & Settings: ${activeEntitySummary}` : ""
  ]
    .filter(Boolean)
    .join("\n\n");

  try {
    return await Promise.race([
      embedTextWithGemini(combinedSceneQuery),
      new Promise<null>((resolve) => setTimeout(() => resolve(null), 1200))
    ]);
  } catch {
    return null;
  }
}

/**
 * Synchronous / Pre-Indexed Semantic Resolver.
 */
export function extractRelevantSourceExcerpts(
  sources: any[],
  queryText: string,
  recentMessages: any[] = [],
  contextEntities: any[] = [],
  maxExcerptsTotal = 12
): {
  promptText: string;
  matchedExcerpts: ScoredSourceChunk[];
  groundedSources: GroundedSourceAttribution[];
  totalScanned: number;
} {
  return extractRelevantSourceExcerptsWithEmbeddings(
    sources,
    queryText,
    recentMessages,
    contextEntities,
    null,
    maxExcerptsTotal
  );
}

function extractRelevantSourceExcerptsWithEmbeddings(
  sources: any[],
  queryText: string,
  recentMessages: any[] = [],
  contextEntities: any[] = [],
  sceneEmbedding: number[] | null = null,
  maxExcerptsTotal = 12
): {
  promptText: string;
  matchedExcerpts: ScoredSourceChunk[];
  groundedSources: GroundedSourceAttribution[];
  totalScanned: number;
} {
  const uniqueSources = deduplicateAndSupersedeSources(sources);
  if (uniqueSources.length === 0) {
    return { promptText: "", matchedExcerpts: [], groundedSources: [], totalScanned: 0 };
  }

  // Compute the campaign centroid across all documents and codex entities in this isolated campaign
  const docRawVectors = uniqueSources.map((src) => {
    const { textContent } = getResolvedSourceContent(src);
    return computeSubwordSemanticVector(`${src?.name || ""}\n${textContent.slice(0, 4000)}`);
  });
  const entityRawVectors = (contextEntities || []).map((e: any) =>
    computeSubwordSemanticVector(`${e?.name || ""} ${e?.role || ""} ${e?.description || ""}`)
  );
  const campaignCentroid = computeCampaignVectorCentroid([...docRawVectors, ...entityRawVectors]);

  // Build the 100,000-character (~25,000-token) Dual-Horizon semantic vector stream
  const vectorStream = buildSemanticNarrativeVectorStream(
    queryText,
    recentMessages,
    campaignCentroid,
    WARM_HORIZON_MAX_CHARS
  );

  const frontierEntities = (contextEntities || []).filter(
    (e: any) => e && e.name && e._horizonZone !== "warm_horizon" && !e.isPlayerCharacter && e.type !== "pc"
  );
  const warmEntities = (contextEntities || []).filter(
    (e: any) => e && e.name && e._horizonZone === "warm_horizon"
  );

  const frontierEntityVectors = frontierEntities.map((e: any) =>
    centerAndNormalizeVector(computeSubwordSemanticVector(normalizeCharacterName(e.name)), campaignCentroid, 0.85)
  );
  const warmEntityVectors = warmEntities.map((e: any) =>
    centerAndNormalizeVector(computeSubwordSemanticVector(normalizeCharacterName(e.name)), campaignCentroid, 0.85)
  );

  const semanticCatalogLines: string[] = [];
  const candidateDocs: {
    src: any;
    srcId: string;
    srcName: string;
    srcType: string;
    textContent: string;
    card: SemanticIndexCard;
    isFocusedDoc: boolean;
    totalScore: number;
    similarityScore: number;
    matchedSignals: string[];
    horizonZone: "scene_frontier" | "warm_horizon" | "falloff";
    attentionWeight: number;
  }[] = [];

  let totalScanned = 0;

  for (let idx = 0; idx < uniqueSources.length; idx++) {
    const src = uniqueSources[idx];
    if (!src || src.isActive === false) continue;
    const { textContent } = getResolvedSourceContent(src);
    if (!textContent || textContent.trim().length < 10) continue;

    const srcId = src.id || src.name || "doc";
    const srcName = src.name || src.title || "Workspace Document";
    const srcType = src.type || "doc";
    const contentHash = computeContentHash(textContent);

    const card =
      getCachedSemanticIndexCard(src) ||
      buildStructuralFallbackIndexCard(
        srcName,
        textContent,
        contentHash,
        contextEntities,
        src.summary,
        src.topics
      );
    src.semanticIndex = card;

    const subjectsStr = card.subjects.length > 0 ? card.subjects.join(", ") : "General Campaign Canon";
    semanticCatalogLines.push(
      `- "${srcName}" [Category: ${card.categoryLabel} | Subjects: ${subjectsStr}]: ${card.synopsis}`
    );

    const docSubjectVectors: number[][] = [
      centerAndNormalizeVector(computeSubwordSemanticVector(cleanDocumentExtension(srcName)), campaignCentroid, 0.85),
      ...card.subjects.map((s) =>
        centerAndNormalizeVector(computeSubwordSemanticVector(normalizeCharacterName(s)), campaignCentroid, 0.85)
      )
    ];

    const resonance = measureSemanticStreamResonance(docSubjectVectors, vectorStream, 0.54);

    let geminiSim = 0;
    if (sceneEmbedding && card.embedding && card.embedding.length > 0) {
      geminiSim = Math.max(0, cosineSimilarity(sceneEmbedding, card.embedding));
    }

    let maxFrontierEntitySim = 0;
    for (const feVec of frontierEntityVectors) {
      for (const dsVec of docSubjectVectors) {
        const sim = cosineSimilarity(feVec, dsVec);
        if (sim > maxFrontierEntitySim) maxFrontierEntitySim = sim;
      }
    }

    let maxWarmEntitySim = 0;
    for (const weVec of warmEntityVectors) {
      for (const dsVec of docSubjectVectors) {
        const sim = cosineSimilarity(weVec, dsVec);
        if (sim > maxWarmEntitySim) maxWarmEntitySim = sim;
      }
    }

    const alignsWithActiveFrontierSubject = maxFrontierEntitySim >= 0.62;
    const alignsOnlyWithDepartedWarmSubject = !alignsWithActiveFrontierSubject && maxWarmEntitySim >= 0.62;

    const combinedSimilarity =
      geminiSim > 0
        ? Math.min(1.0, geminiSim * 0.55 + Math.max(resonance.peakSimilarity, maxFrontierEntitySim) * 0.45)
        : Math.min(1.0, Math.max(resonance.peakSimilarity, maxFrontierEntitySim, maxWarmEntitySim * 0.85));

    const effectiveDist = alignsWithActiveFrontierSubject
      ? resonance.minCharDistance === -1
        ? 0
        : Math.min(resonance.minCharDistance, 2500)
      : resonance.minCharDistance;

    let horizonZone: "scene_frontier" | "warm_horizon" | "falloff" = "falloff";
    let attentionWeight = 0;
    const matchedSignals: string[] = [];

    if (
      !alignsOnlyWithDepartedWarmSubject &&
      (alignsWithActiveFrontierSubject ||
        (effectiveDist !== -1 && effectiveDist <= SCENE_FRONTIER_MAX_CHARS && combinedSimilarity >= 0.54))
    ) {
      const distForMath = effectiveDist === -1 ? 0 : effectiveDist;
      horizonZone = "scene_frontier";
      attentionWeight = Math.min(
        1.0,
        Math.max(0.70, 0.70 * Math.exp(-distForMath / 55000) + 0.30 * Math.max(0.55, combinedSimilarity))
      );
      matchedSignals.push("Immediate Scene Frontier");
    } else if (
      alignsOnlyWithDepartedWarmSubject ||
      (effectiveDist !== -1 && effectiveDist <= WARM_HORIZON_MAX_CHARS && combinedSimilarity >= 0.50)
    ) {
      const distFromTransition =
        effectiveDist === -1
          ? 12000
          : Math.max(0, effectiveDist - (alignsOnlyWithDepartedWarmSubject ? 0 : SCENE_FRONTIER_MAX_CHARS));
      horizonZone = "warm_horizon";
      attentionWeight = Math.min(
        0.65,
        Math.max(0.20, 0.65 * Math.exp(-distFromTransition / 55000) * Math.max(0.65, combinedSimilarity))
      );
      matchedSignals.push("Warm Post-Transition Horizon");
    }

    const totalScore = Math.round(attentionWeight * 100 + combinedSimilarity * 35);

    candidateDocs.push({
      src,
      srcId,
      srcName,
      srcType,
      textContent,
      card,
      isFocusedDoc: textContent.length <= FOCUSED_DOCUMENT_MAX_CHARS,
      totalScore,
      similarityScore: Number(combinedSimilarity.toFixed(3)),
      matchedSignals,
      horizonZone,
      attentionWeight
    });
  }

  candidateDocs.sort((a, b) => b.totalScore - a.totalScore || b.similarityScore - a.similarityScore);

  const matchedExcerpts: ScoredSourceChunk[] = [];
  const groundedSources: GroundedSourceAttribution[] = [];
  const MAX_FULL_DOC_BUDGET_CHARS = 72000;
  let usedFullDocChars = 0;

  for (const doc of candidateDocs) {
    if (matchedExcerpts.length >= maxExcerptsTotal) break;
    if (doc.horizonZone === "falloff") continue;

    if (
      doc.horizonZone === "scene_frontier" &&
      doc.isFocusedDoc &&
      usedFullDocChars + doc.textContent.length <= MAX_FULL_DOC_BUDGET_CHARS
    ) {
      totalScanned += 1;
      usedFullDocChars += doc.textContent.length;

      matchedExcerpts.push({
        sourceId: doc.srcId,
        sourceName: doc.srcName,
        sourceType: doc.srcType,
        chunkText: doc.textContent,
        score: Math.max(doc.totalScore, 100),
        matchedKeywords: doc.matchedSignals,
        categoryLabel: doc.card.categoryLabel,
        subjects: doc.card.subjects,
        deliveryMode: "full_document"
      });

      groundedSources.push({
        id: doc.srcId,
        name: doc.srcName,
        categoryLabel: doc.card.categoryLabel,
        subjects: doc.card.subjects.slice(0, 6),
        deliveryMode: "full_document",
        similarityScore: doc.similarityScore
      });
      continue;
    }

    // Warm Post-Transition Horizon or large volumes: select top semantic sections by vector cosine similarity
    const sections =
      doc.card.sectionEmbeddings && doc.card.sectionEmbeddings.length > 0
        ? doc.card.sectionEmbeddings.map((se, sIdx) => ({
            idx: sIdx,
            header: se.header,
            text: se.text,
            embedding: se.embedding
          }))
        : chunkSourceContent(doc.textContent, 1600).map((text, sIdx) => ({
            idx: sIdx,
            header: "Section",
            text,
            embedding: undefined
          }));

    totalScanned += sections.length;

    const scoredSections = sections.map((sec) => {
      const localSecVec = centerAndNormalizeVector(
        computeSubwordSemanticVector(sec.text),
        campaignCentroid,
        0.85
      );
      let secSim = Math.max(
        cosineSimilarity(localSecVec, vectorStream.frontierVector),
        cosineSimilarity(localSecVec, vectorStream.warmVector) * 0.85,
        doc.similarityScore * 0.8
      );
      if (sceneEmbedding && sec.embedding && sec.embedding.length > 0) {
        secSim = Math.max(secSim, cosineSimilarity(sceneEmbedding, sec.embedding));
      }
      const secScore = Math.round(secSim * 100 + doc.totalScore * 0.35);
      return {
        ...sec,
        secScore,
        secSim
      };
    });

    scoredSections.sort((a, b) => b.secScore - a.secScore || a.idx - b.idx);
    const maxSectionsForZone = doc.horizonZone === "scene_frontier" ? 3 : 2;
    const selectedSections = scoredSections
      .slice(0, maxSectionsForZone)
      .sort((a, b) => a.idx - b.idx);

    if (selectedSections.length > 0) {
      const combinedSectionText = selectedSections.map((s) => s.text).join("\n\n---\n\n");
      const bestSectionScore = Math.max(...selectedSections.map((s) => s.secScore));
      const bestSim = Math.max(...selectedSections.map((s) => s.secSim));

      matchedExcerpts.push({
        sourceId: doc.srcId,
        sourceName: doc.srcName,
        sourceType: doc.srcType,
        chunkText: combinedSectionText,
        score: bestSectionScore,
        matchedKeywords: doc.matchedSignals,
        categoryLabel: doc.card.categoryLabel,
        subjects: doc.card.subjects,
        deliveryMode: "semantic_sections"
      });

      groundedSources.push({
        id: doc.srcId,
        name: doc.srcName,
        categoryLabel: doc.card.categoryLabel,
        subjects: doc.card.subjects.slice(0, 6),
        deliveryMode: "semantic_sections",
        similarityScore: Number(bestSim.toFixed(3)),
        sectionCount: selectedSections.length
      });
    }
  }

  let promptText = "";
  if (matchedExcerpts.length > 0 || semanticCatalogLines.length > 0) {
    promptText = `\n\n=== CAMPAIGN REFERENCE DOCUMENTS ===\n`;
    if (semanticCatalogLines.length > 0) {
      promptText += `Available Campaign Documents:\n${semanticCatalogLines.join("\n")}\n\n`;
    }
    matchedExcerpts.forEach((c) => {
      const modeLabel =
        c.deliveryMode === "full_document" ? "ACTIVE SCENE DOCUMENT" : "WARM HORIZON REFERENCE EXCERPT";
      promptText += `[${modeLabel} — "${c.sourceName}"]\n${c.chunkText}\n\n`;
    });
    promptText += `=== END CAMPAIGN REFERENCE DOCUMENTS ===\n`;
  }

  return {
    promptText,
    matchedExcerpts,
    groundedSources,
    totalScanned
  };
}

export interface GranularContextEntity {
  entity: any;
  weight: number;
  weightPercent: number;
  turnDistance: number;
  mentionCount: number;
  horizonZone?: "scene_frontier" | "warm_horizon";
}

export interface DynamicLoreResult {
  pcs: any[];
  activeEntities: any[];
  inContextEntities: string[];
  promptText: string;
  pcLabel: string;
  activeEntityCount: number;
}

export function formatGranularCharacterSpecs(c: any): string {
  if (!c) return "";
  const parts: string[] = [];

  if (c.personaSynthesis || c.coreContradiction || c.ensembleDynamic) {
    const synthesisLines: string[] = [];
    if (c.personaSynthesis) synthesisLines.push(`Persona: ${c.personaSynthesis}`);
    if (c.coreContradiction) synthesisLines.push(`Inner Dynamic: ${c.coreContradiction}`);
    if (c.ensembleDynamic) synthesisLines.push(`Ensemble Chemistry: ${c.ensembleDynamic}`);
    parts.push(synthesisLines.join(" | "));
  }

  if (c.timelineStage || c.canonDelta || c.canonSource) {
    let deltaStr = `Continuity: ${c.timelineStage || "Active Campaign"}`;
    if (c.canonSource) deltaStr += ` (${c.canonSource})`;
    if (c.canonDelta) deltaStr += ` — ${c.canonDelta}`;
    parts.push(deltaStr);
  }

  const visualParts: string[] = [];
  if (c.appearanceBuild) visualParts.push(`Build: ${c.appearanceBuild}`);
  if (c.distinguishingMarks) visualParts.push(`Features: ${c.distinguishingMarks}`);
  if (c.attireWardrobe) visualParts.push(`Wardrobe: ${c.attireWardrobe}`);
  if (c.appearance && !c.appearanceBuild && !c.distinguishingMarks) visualParts.push(`Appearance: ${c.appearance}`);
  if (visualParts.length > 0) {
    parts.push(visualParts.join(" | "));
  }

  const mannerParts: string[] = [];
  if (c.voiceCadence) mannerParts.push(`Voice: ${c.voiceCadence}`);
  if (c.mannerisms) mannerParts.push(`Mannerisms: ${c.mannerisms}`);
  if (c.personality && !c.voiceCadence && !c.mannerisms) mannerParts.push(`Demeanor: ${c.personality}`);
  if (mannerParts.length > 0) {
    parts.push(mannerParts.join(" | "));
  }

  if (c.temperament) parts.push(`Temperament: ${c.temperament}`);
  if (c.motivationsSecrets) parts.push(`Motivations: ${c.motivationsSecrets}`);
  if (c.tacticalStyle) parts.push(`Action Style: ${c.tacticalStyle}`);

  return parts.length > 0 ? "\n  " + parts.join("\n  ") : "";
}

function isPersonEntityType(ent: any): boolean {
  if (!ent) return false;
  if (ent.isPlayerCharacter) return true;
  const t = String(ent.type || "npc").toLowerCase().trim();
  return t === "pc" || t === "companion" || t === "npc" || t === "character" || t === "person";
}

function isSceneSettingEntityType(ent: any): boolean {
  if (!ent || isPersonEntityType(ent)) return false;
  const t = String(ent.type || "").toLowerCase().trim();
  return t === "location" || t === "vehicle" || t === "environment" || t === "scene";
}

function deduplicateRawLoreEntities(rawList: any[]): any[] {
  const byKey = new Map<string, any>();

  for (const ent of rawList) {
    if (!ent || isPlaceholderEntityName(ent.name)) continue;
    const norm = normalizeCharacterName(ent.name);
    if (!norm) continue;
    const isPerson = isPersonEntityType(ent);
    const words = norm.split(" ").filter(Boolean);
    const firstToken = (words[0] === "the" ? words[1] : words[0]) || norm;

    let matchKey: string | null = byKey.has(norm) ? norm : null;
    if (!matchKey && isPerson && firstToken.length >= 3) {
      for (const [k, existing] of byKey.entries()) {
        if (!isPersonEntityType(existing)) continue;
        const exWords = k.split(" ").filter(Boolean);
        const exFirst = (exWords[0] === "the" ? exWords[1] : exWords[0]) || k;
        if (exFirst === firstToken) {
          matchKey = k;
          break;
        }
      }
    }

    if (!matchKey) {
      byKey.set(norm, { ...ent });
    } else {
      const prev = byKey.get(matchKey)!;
      const mergedType =
        prev.type === "companion" || ent.type === "companion"
          ? "companion"
          : prev.type === "pc" || ent.type === "pc"
            ? "pc"
            : prev.type && prev.type !== "npc"
              ? prev.type
              : ent.type || prev.type || "npc";

      const pickLonger = (a?: string, b?: string) => {
        const sa = String(a || "").trim();
        const sb = String(b || "").trim();
        if (!sa) return sb;
        if (!sb) return sa;
        if (sa.toLowerCase().includes(sb.toLowerCase())) return sa;
        if (sb.toLowerCase().includes(sa.toLowerCase())) return sb;
        return `${sa}\n${sb}`;
      };

      const prevHasComp = prev.type === "companion";
      const entHasComp = ent.type === "companion";
      const preferredName =
        prevHasComp && !entHasComp
          ? prev.name
          : entHasComp && !prevHasComp
            ? ent.name
            : String(ent.name || "").length >= String(prev.name || "").length
              ? ent.name
              : prev.name;

      byKey.set(matchKey, {
        ...prev,
        ...ent,
        id: prev.id || ent.id,
        name: preferredName,
        type: mergedType,
        role: prev.role && prev.role !== "NPC" ? prev.role : ent.role || prev.role,
        isPlayerCharacter: Boolean(prev.isPlayerCharacter || ent.isPlayerCharacter || mergedType === "pc"),
        description: pickLonger(prev.description, ent.description),
        backstory: pickLonger(prev.backstory, ent.backstory),
        personaSynthesis: pickLonger(prev.personaSynthesis, ent.personaSynthesis),
        appearanceBuild: pickLonger(prev.appearanceBuild, ent.appearanceBuild),
        distinguishingMarks: pickLonger(prev.distinguishingMarks, ent.distinguishingMarks),
        attireWardrobe: pickLonger(prev.attireWardrobe, ent.attireWardrobe),
        voiceCadence: pickLonger(prev.voiceCadence, ent.voiceCadence),
        mannerisms: pickLonger(prev.mannerisms, ent.mannerisms),
        temperament: pickLonger(prev.temperament, ent.temperament),
        relationships: pickLonger(prev.relationships, ent.relationships),
        canonDelta: pickLonger(prev.canonDelta, ent.canonDelta)
      });
    }
  }

  return Array.from(byKey.values());
}

/**
 * Builds semantic probe vectors for an entity in R^384, mean-centered against the campaign centroid.
 * Zero keyword lists, zero title filters, zero regular expressions.
 */
function buildEntitySemanticProbeVectors(ent: any, campaignCentroid: number[]): number[][] {
  const rawName = String(ent?.name || "");
  const cleanName = normalizeCharacterName(rawName);
  if (!cleanName) return [];

  const probes: number[][] = [
    centerAndNormalizeVector(computeSubwordSemanticVector(cleanName), campaignCentroid, 0.85)
  ];

  const words = cleanName.split(" ").filter((w) => w.length >= 2);
  if (words.length >= 2) {
    for (let i = 0; i < words.length - 1; i++) {
      probes.push(
        centerAndNormalizeVector(
          computeSubwordSemanticVector(`${words[i]} ${words[i + 1]}`),
          campaignCentroid,
          0.85
        )
      );
    }
  }

  return probes;
}

/**
 * Resolves the active Scene Cast, Scene Settings, Warm Post-Transition Horizon, and Background Registry
 * using pure semantic embeddings and the 100,000-character (~25,000-token) Dual-Horizon window.
 * Zero regular expressions, zero keyword lists, zero manual pinning.
 */
export function buildDynamicLoreContext(
  rawEntities: any[] = [],
  messages: any[] = [],
  userNickname = "Adventurer",
  activeCharacterId?: string
): DynamicLoreResult {
  const entities = Array.isArray(rawEntities) ? deduplicateRawLoreEntities(rawEntities) : [];

  if (entities.length === 0) {
    const pcLabel =
      userNickname && userNickname !== "Adventurer"
        ? `${userNickname} (the Player Character)`
        : `the Player Character`;
    return {
      pcs: [],
      activeEntities: [],
      inContextEntities: [],
      promptText: "",
      pcLabel,
      activeEntityCount: 0
    };
  }

  // Compute the campaign's semantic centroid across all codex entities in this isolated campaign
  const entityCorpusVectors = entities.map((e: any) =>
    computeSubwordSemanticVector(`${e.name || ""} ${e.role || ""} ${e.factionName || ""} ${e.description || ""}`)
  );
  const campaignCentroid = computeCampaignVectorCentroid(entityCorpusVectors);

  // Build the 100,000-character (~25,000-token) Dual-Horizon semantic vector stream
  const vectorStream = buildSemanticNarrativeVectorStream("", messages, campaignCentroid, WARM_HORIZON_MAX_CHARS);

  const pcs: any[] = [];
  const chronicles: any[] = [];
  const candidateSceneEntities: {
    ent: any;
    isPerson: boolean;
    isSceneSetting: boolean;
    minCharDistance: number;
    minTurnDistance: number;
    peakSimilarity: number;
    resonantSpanCount: number;
  }[] = [];

  for (const ent of entities) {
    const type = String(ent.type || (ent.isPlayerCharacter ? "pc" : "npc")).toLowerCase().trim();
    const nameLower = String(ent.name || "").toLowerCase().trim();

    const isExplicitPc = type === "pc" || ent.isPlayerCharacter;
    const isIdPc = Boolean(activeCharacterId && ent.id === activeCharacterId);
    const isNickPc = Boolean(
      userNickname &&
      userNickname !== "Adventurer" &&
      userNickname.trim().length >= 2 &&
      nameLower === userNickname.toLowerCase().trim()
    );

    if (isExplicitPc || isIdPc || isNickPc) {
      pcs.push(ent);
      continue;
    }

    if (type === "chronicle") {
      chronicles.push(ent);
    }

    const isPerson = isPersonEntityType(ent);
    const isSceneSetting = isSceneSettingEntityType(ent);

    const probes = buildEntitySemanticProbeVectors(ent, campaignCentroid);
    const resonance = measureSemanticStreamResonance(probes, vectorStream, 0.56);

    candidateSceneEntities.push({
      ent,
      isPerson,
      isSceneSetting,
      minCharDistance: resonance.minCharDistance,
      minTurnDistance: resonance.minTurnDistance,
      peakSimilarity: resonance.peakSimilarity,
      resonantSpanCount: resonance.resonantSpanCount
    });
  }

  // Identify the active Scene frontier and Scene Transitions from the semantic resonance offsets
  const matchedSettings = candidateSceneEntities
    .filter((c) => c.isSceneSetting && c.minCharDistance !== -1)
    .sort((a, b) => a.minTurnDistance - b.minTurnDistance || a.minCharDistance - b.minCharDistance);

  const matchedPersons = candidateSceneEntities
    .filter((c) => c.isPerson && c.minCharDistance !== -1)
    .sort((a, b) => a.minTurnDistance - b.minTurnDistance || a.minCharDistance - b.minCharDistance);

  const newestSettingTurnDist = matchedSettings.length > 0 ? matchedSettings[0].minTurnDistance : -1;
  const newestPersonTurnDist = matchedPersons.length > 0 ? matchedPersons[0].minTurnDistance : -1;

  const sceneFrontierCompanions: any[] = [];
  const weightedEntities: GranularContextEntity[] = [];
  const backgroundEntities: any[] = [];

  const isEmptyNarrative = vectorStream.totalChars === 0;

  for (const item of candidateSceneEntities) {
    const { ent, isPerson, isSceneSetting, minCharDistance, minTurnDistance, peakSimilarity, resonantSpanCount } = item;
    const isCompanion = String(ent.type || "").toLowerCase().trim() === "companion";

    if (isEmptyNarrative) {
      if (isCompanion || isSceneSetting) {
        ent._horizonZone = "scene_frontier";
        if (isCompanion) {
          sceneFrontierCompanions.push(ent);
        } else {
          weightedEntities.push({
            entity: ent,
            weight: 1.0,
            weightPercent: 100,
            turnDistance: 0,
            mentionCount: 1,
            horizonZone: "scene_frontier"
          });
        }
      } else {
        backgroundEntities.push(ent);
      }
      continue;
    }

    if (minCharDistance === -1 || minCharDistance > WARM_HORIZON_MAX_CHARS) {
      backgroundEntities.push(ent);
      continue;
    }

    // A Scene Setting is superseded when a newer Scene Setting is established in a more recent exchange
    const isSupersededSetting =
      isSceneSetting &&
      newestSettingTurnDist !== -1 &&
      minTurnDistance > newestSettingTurnDist + 1;

    // A character transitions to the Warm Horizon when they were not present in the active Scene exchange
    const isDepartedPersonAfterTransition =
      isPerson &&
      ((newestSettingTurnDist !== -1 && minTurnDistance > newestSettingTurnDist + 2) ||
        (newestPersonTurnDist !== -1 && minTurnDistance > newestPersonTurnDist + 2));

    const isSustainedCurrentSceneSetting =
      isSceneSetting &&
      !isSupersededSetting &&
      newestSettingTurnDist !== -1 &&
      minTurnDistance <= newestSettingTurnDist + 1 &&
      minCharDistance <= WARM_HORIZON_MAX_CHARS;

    const effectiveDist = isSustainedCurrentSceneSetting ? Math.min(minCharDistance, 2500) : minCharDistance;

    if (
      effectiveDist <= SCENE_FRONTIER_MAX_CHARS &&
      !isSupersededSetting &&
      !isDepartedPersonAfterTransition
    ) {
      const weight = Math.min(
        1.0,
        Math.max(0.70, 0.70 * Math.exp(-effectiveDist / 55000) + 0.30 * Math.max(0.6, peakSimilarity))
      );
      const weightPercent = Math.round(weight * 100);
      ent._horizonZone = "scene_frontier";

      if (isCompanion) {
        sceneFrontierCompanions.push(ent);
      } else {
        weightedEntities.push({
          entity: ent,
          weight,
          weightPercent,
          turnDistance: Math.round(effectiveDist / 2500),
          mentionCount: Math.max(1, resonantSpanCount),
          horizonZone: "scene_frontier"
        });
      }
    } else if (effectiveDist <= WARM_HORIZON_MAX_CHARS) {
      const distFromTransition = Math.max(
        0,
        effectiveDist - (isSupersededSetting || isDepartedPersonAfterTransition ? 0 : SCENE_FRONTIER_MAX_CHARS)
      );
      const weight = Math.min(
        0.65,
        Math.max(0.20, 0.65 * Math.exp(-distFromTransition / 55000) * Math.max(0.65, peakSimilarity))
      );
      const weightPercent = Math.round(weight * 100);
      ent._horizonZone = "warm_horizon";

      weightedEntities.push({
        entity: ent,
        weight,
        weightPercent,
        turnDistance: Math.round(effectiveDist / 2500),
        mentionCount: Math.max(1, resonantSpanCount),
        horizonZone: "warm_horizon"
      });
    } else {
      backgroundEntities.push(ent);
    }
  }

  weightedEntities.sort((a, b) => b.weight - a.weight);

  const pcNames = pcs.map((c: any) => c.name).filter(Boolean);
  if (pcNames.length === 0 && userNickname && userNickname !== "Adventurer") {
    pcNames.push(userNickname);
  }
  const pcLabel =
    pcNames.length > 0
      ? `${pcNames.join(" / ")} (the Player Character)`
      : `the Player Character (${userNickname})`;

  const sections: string[] = [];

  if (pcs.length > 0) {
    const pcsBlock =
      `[PROTAGONIST]\n` +
      pcs
        .map((c: any) => {
          const lines: string[] = [`- ${c.name}${c.role ? ` (${c.role})` : ""}`];
          if (c.description) lines.push(`  Bio: ${c.description}`);
          if (c.factionName) lines.push(`  Affiliation: ${c.factionName}`);
          if (c.relationships) lines.push(`  Relationships: ${c.relationships}`);
          if (c.signatureItems) lines.push(`  Gear: ${c.signatureItems}`);
          if (c.backstory) lines.push(`  Backstory: ${c.backstory}`);
          const gran = formatGranularCharacterSpecs(c);
          if (gran) lines.push(gran);
          return lines.join("\n");
        })
        .join("\n\n");
    sections.push(pcsBlock);
  }

  const frontierSettingsAndLore = weightedEntities.filter((w) => w.horizonZone === "scene_frontier");
  const warmHorizonLore = weightedEntities.filter((w) => w.horizonZone === "warm_horizon");

  if (frontierSettingsAndLore.length > 0) {
    const activeBlocks = frontierSettingsAndLore.map(({ entity: c, weightPercent }) => {
      let str = `- ${c.name}${c.role ? ` (${c.role})` : ""} [${weightPercent}%]`;
      if (c.description) str += `: ${c.description}`;
      if (c.backstory) str += ` | History: ${c.backstory}`;
      str += formatGranularCharacterSpecs(c);
      return str;
    });

    sections.push(`[ACTIVE SCENE CONTEXT]\n` + activeBlocks.join("\n\n"));
  }

  if (warmHorizonLore.length > 0) {
    const warmBlocks = warmHorizonLore.map(({ entity: c, weightPercent }) => {
      const shortDesc = (c.description || c.personaSynthesis || "").slice(0, 220).split("\n").join(" ");
      return `- ${c.name}${c.role ? ` (${c.role})` : ""} [${weightPercent}% — Prior Scene Memory]${shortDesc ? `: ${shortDesc}` : ""}`;
    });

    sections.push(`[WARM POST-TRANSITION HORIZON (Prior Scenes & Recent Session Memory)]\n` + warmBlocks.join("\n"));
  }

  if (chronicles.length > 0) {
    const chronBlock =
      `[CAMPAIGN CHRONICLES]\n` +
      chronicles
        .map((ch: any) => `- ${ch.name || "Chronicle"}: ${(ch.description || ch.backstory || "").slice(0, 600)}`)
        .join("\n");
    sections.push(chronBlock);
  }

  if (backgroundEntities.length > 0) {
    const worldBlock =
      `[WORLD CODEX INDEX (Off-Screen)]\n` +
      backgroundEntities
        .map((e: any) => {
          const roleStr = e.role ? ` (${e.role})` : "";
          const desc = (e.description || e.backstory || "").slice(0, 120).split("\n").join(" ");
          return `- ${e.name}${roleStr}${desc ? `: ${desc}` : ""}`;
        })
        .join("\n");
    sections.push(worldBlock);
  }

  const promptText =
    sections.length > 0 ? `\n\n=== CAMPAIGN LOREBOOK ===\n${sections.join("\n\n")}\n=== END CAMPAIGN LOREBOOK ===` : "";

  const inContextEntities: string[] = [];
  const seenNorms = new Set<string>();

  const markAndCheckSeen = (ent: any): boolean => {
    const norm = normalizeCharacterName(ent?.name || "");
    if (!norm) return true;
    const isPerson = isPersonEntityType(ent);
    const words = norm.split(" ").filter(Boolean);
    const firstToken = isPerson ? (words[0] === "the" ? words[1] : words[0]) || "" : "";
    if (seenNorms.has(norm) || (firstToken && firstToken.length >= 3 && seenNorms.has(`person:${firstToken}`))) {
      return true;
    }
    seenNorms.add(norm);
    if (firstToken && firstToken.length >= 3) {
      seenNorms.add(`person:${firstToken}`);
    }
    return false;
  };

  for (const c of pcs) {
    if (!c || !c.name) continue;
    if (!markAndCheckSeen(c)) {
      inContextEntities.push(`${c.name} (PC)`);
    }
  }

  for (const c of sceneFrontierCompanions) {
    if (!c || !c.name) continue;
    if (!markAndCheckSeen(c)) {
      const label = c.name.toLowerCase().includes("companion") ? c.name : `${c.name} (Companion)`;
      inContextEntities.push(label);
    }
  }

  for (const w of weightedEntities) {
    if (!w || !w.entity || !w.entity.name) continue;
    if (!markAndCheckSeen(w.entity)) {
      inContextEntities.push(`${w.entity.name} (${w.weightPercent}%)`);
    }
  }

  return {
    pcs,
    activeEntities: [...pcs, ...sceneFrontierCompanions, ...weightedEntities.map((w) => w.entity)],
    inContextEntities,
    promptText,
    pcLabel,
    activeEntityCount: inContextEntities.length
  };
}
