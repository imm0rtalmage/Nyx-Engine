import { GoogleGenAI, ThinkingLevel, HarmCategory, HarmBlockThreshold } from "@google/genai";

export const UNRESTRICTED_SAFETY_SETTINGS = [
  { category: HarmCategory.HARM_CATEGORY_SEXUALLY_EXPLICIT, threshold: HarmBlockThreshold.BLOCK_NONE },
  { category: HarmCategory.HARM_CATEGORY_HARASSMENT, threshold: HarmBlockThreshold.BLOCK_NONE },
  { category: HarmCategory.HARM_CATEGORY_HATE_SPEECH, threshold: HarmBlockThreshold.BLOCK_NONE },
  { category: HarmCategory.HARM_CATEGORY_DANGEROUS_CONTENT, threshold: HarmBlockThreshold.BLOCK_NONE },
  { category: HarmCategory.HARM_CATEGORY_CIVIC_INTEGRITY, threshold: HarmBlockThreshold.BLOCK_NONE }
];

export type LogLevel = "INFO" | "WARN" | "ERROR";

export function extractRetrySeconds(err: any): number {
  if (!err) return 0;
  if (typeof err.retrySeconds === "number" && err.retrySeconds > 0) return Math.min(err.retrySeconds, 30);
  const rawMsg = typeof err === "string" ? err : (err.message || JSON.stringify(err) || "");
  const secMatch = rawMsg.match(/retry (?:in|after) (?:(\d+)h)?(?:(\d+)m)?([\d\.]+)s/i)
    || rawMsg.match(/retryDelay["']?\s*:\s*["']?(\d+)s/i)
    || rawMsg.match(/retry (?:in|after) ([\d\.]+)s/i);

  if (secMatch) {
    const hours = parseInt(secMatch[1] || "0", 10);
    const mins = parseInt(secMatch[2] || "0", 10);
    const secs = parseFloat(secMatch[3] || secMatch[1] || "0");
    const total = (hours * 3600) + (mins * 60) + Math.ceil(secs);
    if (!isNaN(total) && total > 0) {
      return Math.min(total, 30);
    }
  }
  return 0;
}

export function formatErrorForLog(err: any): any {
  if (!err) return err;
  const rawStr = typeof err === "string" ? err : (err.message || String(err));
  // Summarize verbose upstream 429 quota JSON payloads into a clean single-line status note
  if (rawStr.includes("Quota exceeded") || rawStr.includes("RESOURCE_EXHAUSTED") || rawStr.includes('"code":429')) {
    const modelMatch = rawStr.match(/model:\s*([a-zA-Z0-9._-]+)/i);
    const isFreeTierZero = rawStr.includes("limit: 0");
    return {
      status: 429,
      notice: isFreeTierZero
        ? `Model ${modelMatch?.[1] || "requested"} requires a paid billing tier on the active key; routing to high-availability Flash model.`
        : `Rate limit reached on ${modelMatch?.[1] || "model"}; routing to next available model in cascade.`
    };
  }
  if (err instanceof Error || (typeof err === "object" && ("message" in err || "status" in err || "statusCode" in err))) {
    return {
      name: err.name || "Error",
      message: (err.message || String(err)).slice(0, 300),
      status: err.status || err.statusCode,
      retrySeconds: err.retrySeconds || extractRetrySeconds(err) || undefined,
      isRateLimit: err.isRateLimit || (err.status === 429) || undefined,
      code: err.code
    };
  }
  return typeof err === "string" ? err.slice(0, 300) : err;
}

export function logMessage(level: LogLevel, message: string, context?: Record<string, unknown> | any) {
  const timestamp = new Date().toISOString();
  const formattedContext = formatErrorForLog(context);
  const serializedContext = formattedContext !== undefined ? ` | Context: ${typeof formattedContext === "object" ? JSON.stringify(formattedContext) : String(formattedContext)}` : "";
  console.log(`[${timestamp}] [${level}] ${message}${serializedContext}`);
}

export function safeLog(message: string, ...args: any[]) {
  const context = args.length > 0 ? (args.length === 1 ? args[0] : { args }) : undefined;
  logMessage("INFO", message, context);
}

export function safeWarn(message: string, ...args: any[]) {
  const context = args.length > 0 ? (args.length === 1 ? args[0] : { args }) : undefined;
  logMessage("WARN", message, context);
}

export function safeError(message: string, ...args: any[]) {
  const context = args.length > 0 ? (args.length === 1 ? args[0] : { args }) : undefined;
  logMessage("ERROR", message, context);
}

let aiClient: GoogleGenAI | null = null;
let lastUsedApiKey: string | undefined = undefined;

export function isSupportedGeminiMimeType(mimeType: string): boolean {
  if (!mimeType) return false;
  const mime = mimeType.toLowerCase().trim();
  return (
    mime.startsWith("image/") ||
    mime.startsWith("audio/") ||
    mime.startsWith("video/") ||
    mime === "application/pdf"
  );
}

export function getGeminiClient(): GoogleGenAI {
  const currentApiKey = process.env.GEMINI_API_KEY;
  if (!aiClient || lastUsedApiKey !== currentApiKey) {
    if (!currentApiKey) {
      safeWarn("GEMINI_API_KEY is not defined in environment. Running in sandbox/demo mode.");
    }
    // Reset model cooldowns only when the API key actually changes at runtime
    if (lastUsedApiKey !== undefined && lastUsedApiKey !== currentApiKey) {
      for (const k of Object.keys(modelCooldownUntil)) {
        delete modelCooldownUntil[k];
      }
      for (const k of Object.keys(freeTierZeroLimitModels)) {
        delete freeTierZeroLimitModels[k];
      }
    }
    lastUsedApiKey = currentApiKey;
    aiClient = new GoogleGenAI({
      apiKey: currentApiKey || "MOCK_API_KEY",
      httpOptions: {
        headers: {
          "User-Agent": "aistudio-build",
        },
      },
    });
  }
  return aiClient;
}

export function isTransientError(err: any): boolean {
  if (!err) return false;
  if (err.status === 503 || err.status === 429 || err.statusCode === 503 || err.statusCode === 429 || err.code === 503 || err.code === 429) {
    return true;
  }
  const msg = (err.message || "").toLowerCase();
  return (
    msg.includes("503") ||
    msg.includes("429") ||
    msg.includes("high demand") ||
    msg.includes("temporary") ||
    msg.includes("unavailable") ||
    msg.includes("resource exhausted") ||
    msg.includes("resource_exhausted") ||
    msg.includes("rate limit") ||
    msg.includes("overloaded") ||
    msg.includes("quota exceeded") ||
    msg.includes("timed out") ||
    msg.includes("timeout") ||
    msg.includes("deadline") ||
    msg.includes("econnreset") ||
    msg.includes("etimedout") ||
    msg.includes("socket hang up") ||
    msg.includes("fetch failed") ||
    msg.includes("network error") ||
    msg.includes("500") ||
    msg.includes("502") ||
    msg.includes("504") ||
    msg.includes("bad gateway") ||
    msg.includes("gateway timeout")
  );
}

export function safeExtractResponseText(resp: any): string {
  if (!resp) return "";
  try {
    if (typeof resp.text === "string" && resp.text.trim()) return resp.text;
  } catch {
    // resp.text getter throws in @google/genai if non-text parts exist without direct text
  }
  try {
    const candidates = resp?.candidates || [];
    for (const cand of candidates) {
      const parts = cand?.content?.parts || [];
      const textParts = parts.filter((p: any) => typeof p?.text === "string" && !p?.thought && !p?.isThought);
      if (textParts.length > 0) {
        return textParts.map((p: any) => p.text).join("\n").trim();
      }
    }
  } catch {
    // ignore
  }
  return "";
}

export interface UnavailableModelInfo {
  model: string;
  reason: string;
  until: number;
  retryLabel?: string;
  isZeroLimit?: boolean;
  isDailyQuota?: boolean;
}

const modelCooldownUntil: Record<string, number> = {};
const modelCooldownReason: Record<string, string> = {};
const freeTierZeroLimitModels: Record<string, boolean> = {};
const unavailableModelsRegistry: Record<string, UnavailableModelInfo> = {};

export function resolveValidGeminiModel(rawModel?: string): string {
  const cleaned = (rawModel || "gemini-4-hydrogen").trim();
  const lower = cleaned.toLowerCase();
  if (lower === "gemini-4-hydrogen" || lower.includes("hydrogen")) {
    return "gemini-4-hydrogen";
  }
  if (
    lower.includes("neon") ||
    lower === "gemini-4-neon" ||
    lower.includes("argon") ||
    lower === "gemini-4-argon"
  ) {
    return "gemini-4-neon";
  }
  if (lower === "gemini-4-carbon" || lower.includes("carbon")) {
    return "gemini-4-carbon";
  }
  if (
    lower === "gemini-3.5-flash" ||
    lower.includes("3.5-flash") ||
    lower.includes("3.5")
  ) {
    return "gemini-3.5-flash";
  }
  if (
    lower.includes("3.8") ||
    lower === "gemini-3.8-flash" ||
    lower === "gemini-flash-latest" ||
    lower.includes("flash-latest") ||
    lower === "gemini-3.1-flash-lite" ||
    lower.includes("flash-lite") ||
    lower.includes("3.1-lite") ||
    lower === "gemini-3-flash-preview" ||
    lower.includes("3-flash") ||
    lower.includes("3.0") ||
    lower.includes("3.7") ||
    lower.includes("3.6")
  ) {
    return "gemini-3.8-flash";
  }
  return cleaned;
}

export function markModelCooldown(
  model: string,
  seconds = 60,
  isZeroFreeTierLimit = false,
  reason?: string,
  options?: { isDailyQuota?: boolean; retryLabel?: string }
) {
  const resolved = resolveValidGeminiModel(model);
  const durationMs = Math.min(Math.max(seconds * 1000, 15000), 60000);
  const until = Date.now() + durationMs;
  modelCooldownUntil[resolved] = until;
  if (reason) {
    modelCooldownReason[resolved] = reason;
  }
  if (isZeroFreeTierLimit && !resolved.startsWith("gemini-3") && !resolved.startsWith("gemini-4")) {
    freeTierZeroLimitModels[resolved] = true;
  }
  unavailableModelsRegistry[resolved] = {
    model: resolved,
    reason: reason || `Model ${resolved} is temporarily unavailable`,
    until,
    retryLabel: options?.retryLabel,
    isZeroLimit: false,
    isDailyQuota: false
  };
}

export function isModelInCooldown(model: string): boolean {
  const resolved = resolveValidGeminiModel(model);
  if (freeTierZeroLimitModels[resolved]) return true;
  const entry = unavailableModelsRegistry[resolved];
  if (entry) {
    if (Date.now() < entry.until) return true;
    delete unavailableModelsRegistry[resolved];
  }
  const cd = modelCooldownUntil[resolved];
  return typeof cd === "number" && Date.now() < cd;
}

export function getUnavailableModelsStatus(): Record<string, UnavailableModelInfo> {
  // Never disable or grey out 4.0 Hydrogen, 3.8 Flash, 3.5 Flash, or 4.0 Argon in the UI selector bar
  return {};
}

function parseQuotaRetryDurationSeconds(rawErrStr: string, isDailyQuota: boolean, isZeroLimit: boolean): { seconds: number; retryLabel?: string } {
  const hmsMatch = rawErrStr.match(/retry (?:in|after)\s+(?:(\d+)h)?\s*(?:(\d+)m)?\s*(?:([\d.]+)s?)?/i);
  if (hmsMatch && (hmsMatch[1] || hmsMatch[2] || hmsMatch[3])) {
    const hours = parseInt(hmsMatch[1] || "0", 10);
    const mins = parseInt(hmsMatch[2] || "0", 10);
    const secs = parseFloat(hmsMatch[3] || "0");
    const totalSecs = hours * 3600 + mins * 60 + Math.ceil(secs);
    if (totalSecs > 0) {
      const parts: string[] = [];
      if (hours > 0) parts.push(`${hours}h`);
      if (mins > 0) parts.push(`${mins}m`);
      if (hours === 0 && secs > 0) parts.push(`${Math.ceil(secs)}s`);
      return {
        seconds: totalSecs,
        retryLabel: parts.join(" ") || `${totalSecs}s`
      };
    }
  }
  if (isZeroLimit) {
    return { seconds: 12 * 3600, retryLabel: "Limit 0 on Free Tier" };
  }
  if (isDailyQuota) {
    return { seconds: 6 * 3600, retryLabel: "Daily quota exhausted" };
  }
  return { seconds: 90, retryLabel: "Rate limited" };
}

function sanitizeContentsForGemini(rawContents: any): any {
  if (!Array.isArray(rawContents)) return rawContents;
  const cleanedTurns: any[] = [];
  for (const turn of rawContents) {
    if (!turn || typeof turn !== "object") continue;
    const rawParts = Array.isArray(turn.parts) ? turn.parts : [];
    const validParts = rawParts
      .map((p: any) => {
        if (!p || typeof p !== "object") return null;
        if ("text" in p && typeof p.text === "string") {
          // Avoid empty text parts when other parts exist, or replace with single space if sole part
          if (p.text.length === 0 && rawParts.length > 1) return null;
          if (p.text.length === 0) return { ...p, text: " " };
        }
        return p;
      })
      .filter(Boolean);

    if (validParts.length === 0) continue;
    cleanedTurns.push({
      ...turn,
      role: turn.role === "model" ? "model" : "user",
      parts: validParts
    });
  }
  return cleanedTurns.length > 0 ? cleanedTurns : rawContents;
}

function configureStageForModel(baseConfig: any, model: string, _requestedThinkingLabel: string): any {
  const stageConfig: any = {
    ...baseConfig,
    safetySettings: baseConfig?.safetySettings || UNRESTRICTED_SAFETY_SETTINGS
  };
  for (const key of Object.keys(stageConfig)) {
    if (stageConfig[key] === undefined) {
      delete stageConfig[key];
    }
  }

  if (
    (model.startsWith("gemini-3") || model.startsWith("gemini-4") || model === "gemini-flash-latest") &&
    !model.includes("lite")
  ) {
    delete stageConfig.temperature;
    delete stageConfig.topP;
    delete stageConfig.topK;
    delete stageConfig.candidateCount;
    if (stageConfig.thinkingConfig) {
      stageConfig.thinkingConfig = { ...stageConfig.thinkingConfig };
      delete stageConfig.thinkingConfig.thinkingBudget;
      const lvlStr = String(stageConfig.thinkingConfig.thinkingLevel || "").toUpperCase();
      if (!lvlStr || lvlStr === "MINIMAL") {
        stageConfig.thinkingConfig.thinkingLevel = ThinkingLevel.LOW;
      } else if (lvlStr === "XHIGH" && model.startsWith("gemini-3")) {
        stageConfig.thinkingConfig.thinkingLevel = ThinkingLevel.HIGH;
      }
    }
  } else if (
    model === "gemini-3.1-flash-lite" ||
    model === "gemini-3.1-flash-lite-preview" ||
    model === "gemini-flash-lite-latest" ||
    model.includes("lite")
  ) {
    delete stageConfig.thinkingConfig;
  }

  return stageConfig;
}

const transient503Until: Record<string, number> = {};
let lastHealthyModel: string | null = null;

export async function generateContentWithRetry(
  ai: GoogleGenAI,
  params: { model?: string; contents: any; config?: any; strictModelLock?: boolean },
  retries = 2,
  _initialDelay = 800,
  timeoutPerAttemptMs = 120000,
  _options?: { strictModelLock?: boolean }
) {
  // Ensure client is synced with latest process.env.GEMINI_API_KEY
  const activeAi = getGeminiClient() || ai;
  const requestedModel = resolveValidGeminiModel(params.model || "gemini-3.8-flash");
  let lastError: any = null;
  let primaryStageFailureReason = "";

  const baseConfig: any = { ...params.config };
  for (const key of Object.keys(baseConfig)) {
    if (baseConfig[key] === undefined) {
      delete baseConfig[key];
    }
  }

  const rawThinkingLevel = String(baseConfig?.thinkingConfig?.thinkingLevel || "LOW").toUpperCase();
  const requestedThinkingLabel =
    rawThinkingLevel.includes("HIGH")
      ? "High"
      : rawThinkingLevel.includes("MEDIUM")
        ? "Medium"
        : "Low";

  if (baseConfig.thinkingConfig && "thinkingBudget" in baseConfig.thinkingConfig) {
    delete baseConfig.thinkingConfig.thinkingBudget;
    if (Object.keys(baseConfig.thinkingConfig).length === 0) {
      delete baseConfig.thinkingConfig;
    }
  }

  // Strict model cascade: ONLY requestedModel -> gemini-3.8-flash (NEVER 3.5 Flash, NEVER 3.0 Flash, NEVER 3.1 Flash-Lite)
  const fullModelCascade = requestedModel === "gemini-3.8-flash"
    ? [requestedModel]
    : [requestedModel, "gemini-3.8-flash"];
  const uniqueCascade: string[] = [];
  for (const m of fullModelCascade) {
    if (!uniqueCascade.includes(m)) {
      uniqueCascade.push(m);
    }
  }

  const prioritizedModels = uniqueCascade;

  const sanitizedContents = sanitizeContentsForGemini(params.contents);
  const stages: { name: string; model: string; config: any; maxAttempts: number; stageTimeoutMs: number }[] = [];

  for (let i = 0; i < prioritizedModels.length; i++) {
    const model = prioritizedModels[i];
    const stageConfig = configureStageForModel(baseConfig, model, requestedThinkingLabel);
    const isPrimary = model === requestedModel;

    const stageTimeoutMs = timeoutPerAttemptMs > 0 ? timeoutPerAttemptMs : 120000;
    const stageMaxAttempts = isPrimary ? Math.max(1, retries) : Math.max(1, Math.min(2, retries));

    stages.push({
      name: isPrimary ? `primary (${model})` : `cascade (${model})`,
      model,
      config: stageConfig,
      maxAttempts: stageMaxAttempts,
      stageTimeoutMs
    });
  }

  const attachModelTelemetry = (resObj: any, actualModel: string, stageConfig: any) => {
    if (!resObj) return resObj;
    const wasFallback = actualModel !== requestedModel;
    resObj.modelUsed = actualModel;
    resObj.requestedModel = requestedModel;
    resObj.wasModelFallback = wasFallback;
    resObj.unavailableModels = getUnavailableModelsStatus();
    if (wasFallback) {
      resObj.fallbackReason =
        primaryStageFailureReason ||
        modelCooldownReason[requestedModel] ||
        (lastError?.message ? String(lastError.message).slice(0, 240) : `Primary model ${requestedModel} unavailable; switched to ${actualModel}`);
    }
    if (actualModel.includes("lite")) {
      resObj.effectiveThinkingLevel = "Lite Fallback (No Thinking)";
    } else if (stageConfig?.thinkingConfig?.thinkingLevel) {
      resObj.effectiveThinkingLevel = stageConfig.thinkingConfig.thinkingLevel;
    } else {
      resObj.effectiveThinkingLevel = requestedThinkingLabel;
    }
    return resObj;
  };

  const executeSingleStageAttempt = async (stage: {
    name: string;
    model: string;
    config: any;
    stageTimeoutMs: number;
  }) => {
    const { strictModelLock: _omitLock, ...sdkParams } = params;
    const callPromise = activeAi.models.generateContent({
      ...sdkParams,
      contents: sanitizedContents,
      model: stage.model,
      config: stage.config
    });

    const attemptTimeout = stage.stageTimeoutMs;
    let result: any;
    if (attemptTimeout > 0) {
      let timeoutHandle: any = null;
      const timeoutPromise = new Promise((_, reject) => {
        timeoutHandle = setTimeout(
          () => reject(new Error(`Model call to ${stage.model} timed out after ${attemptTimeout}ms`)),
          attemptTimeout
        );
      });
      try {
        result = await Promise.race([callPromise, timeoutPromise]);
      } finally {
        if (timeoutHandle) clearTimeout(timeoutHandle);
      }
    } else {
      result = await callPromise;
    }

    const hasTextOrTool = Boolean(
      safeExtractResponseText(result) ||
        (result?.functionCalls && result.functionCalls.length > 0)
    );
    if (!hasTextOrTool) {
      throw new Error(`Empty response from ${stage.model} (temporary condition)`);
    }

    delete unavailableModelsRegistry[stage.model];
    delete modelCooldownUntil[stage.model];
    delete transient503Until[stage.model];
    lastHealthyModel = stage.model;
    return attachModelTelemetry(result, stage.model, stage.config);
  };

  const recordStageFailure = (
    stageModel: string,
    err: any,
    isPrimaryStage: boolean,
    hasMoreStages: boolean
  ): { shouldRetrySameStage: boolean } => {
    lastError = err;
    const rawErrStr = typeof err === "string" ? err : (err?.message || "");
    const errMsg = rawErrStr.toLowerCase();
    const isTimedOut = errMsg.includes("timed out") || errMsg.includes("deadline");
    const isQuotaExceeded =
      err?.status === 429 ||
      err?.statusCode === 429 ||
      err?.code === 429 ||
      errMsg.includes('"code":429') ||
      errMsg.includes("quota exceeded") ||
      errMsg.includes("resource_exhausted") ||
      errMsg.includes("resource exhausted") ||
      errMsg.includes("rate limit");
    const isDailyQuotaExhausted =
      isQuotaExceeded &&
      (errMsg.includes("requests per day limit exceeded") ||
        errMsg.includes("per day") ||
        errMsg.includes("perday") ||
        /retry in \d+h/i.test(rawErrStr));
    const isZeroLimit = isQuotaExceeded && errMsg.includes("limit: 0");
    const isZeroFreeTierLimit = isZeroLimit || isDailyQuotaExhausted;
    const isHighDemand =
      err?.status === 503 ||
      err?.statusCode === 503 ||
      err?.code === 503 ||
      errMsg.includes("503") ||
      errMsg.includes("high demand") ||
      errMsg.includes("unavailable");
    const isNotFound =
      err?.status === 404 ||
      err?.statusCode === 404 ||
      errMsg.includes("not found") ||
      errMsg.includes("no longer available");

    const detectedRetrySecs = extractRetrySeconds(err);
    if (detectedRetrySecs > 0 && lastError && typeof lastError === "object") {
      lastError.retrySeconds = detectedRetrySecs;
      lastError.isRateLimit = true;
    }

    const parsedLockout = parseQuotaRetryDurationSeconds(rawErrStr, isDailyQuotaExhausted, isZeroLimit);

    let computedFailureReason = `Unavailable on ${stageModel}`;
    if (isZeroLimit && !isDailyQuotaExhausted) {
      computedFailureReason = `Free Tier limit is 0 on ${stageModel} (requires paid billing tier); cascaded to ${hasMoreStages ? "gemini-3.8-flash" : "fallback model"}`;
    } else if (isDailyQuotaExhausted) {
      const limitMatch = rawErrStr.match(/limit:\s*(\d+)/i);
      const retryMatch = rawErrStr.match(/retry in ([^\n."'}]+)/i);
      computedFailureReason = `Free Tier daily quota (${limitMatch ? `${limitMatch[1]} req/day` : "daily cap"}) exhausted on ${stageModel}${retryMatch ? ` (retry in ${retryMatch[1].trim()})` : ""}`;
    } else if (isQuotaExceeded) {
      computedFailureReason = `Rate limit (429 RPM) reached on ${stageModel}${parsedLockout.retryLabel ? ` (${parsedLockout.retryLabel})` : ""}`;
    } else if (isHighDemand) {
      computedFailureReason = `Temporary high demand (503) on ${stageModel} after retries — routed this turn to gemini-3.8-flash`;
    } else if (isTimedOut) {
      computedFailureReason = `Upstream timeout (>120s) on ${stageModel} — routed this turn to gemini-3.8-flash`;
    } else if (rawErrStr) {
      computedFailureReason = rawErrStr.slice(0, 220);
    }

    if (isPrimaryStage || stageModel === requestedModel) {
      primaryStageFailureReason = computedFailureReason;
    }

    if (isQuotaExceeded && hasMoreStages) {
      if (isZeroFreeTierLimit) {
        markModelCooldown(
          stageModel,
          parsedLockout.seconds,
          isZeroLimit,
          computedFailureReason,
          { isDailyQuota: isDailyQuotaExhausted, retryLabel: parsedLockout.retryLabel }
        );
      } else {
        markModelCooldown(
          stageModel,
          Math.max(parsedLockout.seconds, 45),
          false,
          computedFailureReason,
          { isDailyQuota: false, retryLabel: parsedLockout.retryLabel || "Rate limited" }
        );
      }
      return { shouldRetrySameStage: false };
    }

    if (isNotFound && hasMoreStages) {
      markModelCooldown(
        stageModel,
        12 * 3600,
        false,
        `Model ${stageModel} unavailable on this endpoint`,
        { retryLabel: "Unavailable" }
      );
      return { shouldRetrySameStage: false };
    }

    const isRetryableTransient =
      !isTimedOut &&
      !isQuotaExceeded &&
      !isNotFound &&
      (isHighDemand ||
        errMsg.includes("empty response") ||
        errMsg.includes("500") ||
        errMsg.includes("502") ||
        errMsg.includes("504") ||
        errMsg.includes("fetch failed") ||
        errMsg.includes("socket hang up") ||
        errMsg.includes("econnreset"));

    return { shouldRetrySameStage: isRetryableTransient };
  };

  for (let stageIdx = 0; stageIdx < stages.length; stageIdx++) {
    const currentStage = stages[stageIdx];
    const stageStartMs = Date.now();

    for (let attempt = 0; attempt < currentStage.maxAttempts; attempt++) {
      try {
        return await executeSingleStageAttempt(currentStage);
      } catch (err: any) {
        const hasMoreStages = stageIdx < stages.length - 1;
        const { shouldRetrySameStage } = recordStageFailure(
          currentStage.model,
          err,
          stageIdx === 0,
          hasMoreStages
        );
        const stageElapsedMs = Date.now() - stageStartMs;
        // Retry the same stage with backoff on transient 503/network blips before falling back to 3.8 Flash
        if (shouldRetrySameStage && attempt < currentStage.maxAttempts - 1 && stageElapsedMs < 75000) {
          const backoffMs = Math.min(4000, 1500 * (attempt + 1));
          await new Promise((resolve) => setTimeout(resolve, backoffMs));
          continue;
        }
        break;
      }
    }
  }

  throw lastError || new Error("Unable to complete generation across configured model stages.");
}

export function computeContentHash(text: string): string {
  const normalized = (text || "").trim();
  let h1 = 0xdeadbeef ^ normalized.length;
  let h2 = 0x41c6ce57 ^ normalized.length;
  for (let i = 0; i < normalized.length; i++) {
    const ch = normalized.charCodeAt(i);
    h1 = Math.imul(h1 ^ ch, 2654435761);
    h2 = Math.imul(h2 ^ ch, 1597334677);
  }
  h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^ Math.imul(h2 ^ (h2 >>> 13), 3266489909);
  h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^ Math.imul(h1 ^ (h1 >>> 13), 3266489909);
  return `${(h2 >>> 0).toString(16).padStart(8, "0")}${(h1 >>> 0).toString(16).padStart(8, "0")}-${normalized.length}`;
}

export function cosineSimilarity(vecA?: number[], vecB?: number[]): number {
  if (!vecA || !vecB || vecA.length === 0 || vecB.length === 0 || vecA.length !== vecB.length) {
    return 0;
  }
  let dot = 0;
  let normA = 0;
  let normB = 0;
  for (let i = 0; i < vecA.length; i++) {
    const a = vecA[i];
    const b = vecB[i];
    dot += a * b;
    normA += a * a;
    normB += b * b;
  }
  if (normA === 0 || normB === 0) return 0;
  return dot / (Math.sqrt(normA) * Math.sqrt(normB));
}

const embeddingCache = new Map<string, number[]>();

export async function embedTextWithGemini(text: string): Promise<number[] | null> {
  const cleaned = (text || "").trim().slice(0, 8000);
  if (!cleaned) return null;
  const hash = computeContentHash(cleaned);
  const cached = embeddingCache.get(hash);
  if (cached) return cached;

  if (!process.env.GEMINI_API_KEY) {
    return null;
  }

  try {
    const ai = getGeminiClient();
    const response = await ai.models.embedContent({
      model: "gemini-embedding-2",
      contents: cleaned
    });
    const values = response?.embeddings?.[0]?.values;
    if (Array.isArray(values) && values.length > 0) {
      if (embeddingCache.size > 1500) {
        const firstKey = embeddingCache.keys().next().value;
        if (firstKey) embeddingCache.delete(firstKey);
      }
      embeddingCache.set(hash, values);
      return values;
    }
  } catch (err) {
    safeWarn("gemini-embedding-2 call failed, falling back to semantic index card matching:", err);
  }
  return null;
}

export function cleanAndParseJson(text: string, fallback: any = {}): any {
  if (!text) return fallback;
  let cleaned = text.trim();

  if (cleaned.includes("```")) {
    cleaned = cleaned.replace(/```json/g, "").replace(/```/g, "").trim();
  }

  cleaned = cleaned.trim();
  try {
    return JSON.parse(cleaned);
  } catch (err) {
    safeWarn("Standard JSON parse failed, attempting regex extraction...", err);
    const objMatch = cleaned.match(/\{[\s\S]*\}/);
    if (objMatch) {
      try {
        return JSON.parse(objMatch[0]);
      } catch (e) {
        safeError("Regex JSON parse failed for object:", e);
      }
    }
    const arrMatch = cleaned.match(/\[[\s\S]*\]/);
    if (arrMatch) {
      try {
        return JSON.parse(arrMatch[0]);
      } catch (e) {
        safeError("Regex JSON parse failed for array:", e);
      }
    }
    return fallback;
  }
}
