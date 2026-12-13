import React, { useState, useRef, useEffect, useMemo } from "react";
import { useCampaignStore } from "../../store/CampaignStore";
import { Message, MessageVersion, CharacterProfile, LoreSource } from "../../types";
import { ChatMessageMarkdown } from "../ChatMessageMarkdown";
import { computeGranularLoreContext, getTurnContextSnapshot, parseContextEntityEntry, isPlaceholderEntityName } from "../../lib/nyxLoreEngine";
import { resolveTokenBreakdown, formatTokens } from "../../utils/tokenCounter";
import { parseExternalChatFile } from "../../utils/domParser";
import { safeFetchJson } from "../../utils/apiClient";
import { splitNarrativeAndNyxCommentary, synthesizeContextualNyxCommentary } from "../../lib/narratorPromptEngine";
import {
  Send,
  Square,
  RotateCcw,
  Edit3,
  Trash2,
  Copy,
  Check,
  ChevronLeft,
  ChevronRight,
  ChevronDown,
  ChevronUp,
  Search,
  Download,
  Upload,
  PanelRightOpen,
  PanelRightClose,
  BookOpen,
  FileText,
  Flame,
  MessageSquare,
  SlidersHorizontal,
  X,
  Paperclip,
  Play,
  Sparkles,
  Compass,
  Clock,
  MapPin,
  Users,
  Loader2
} from "lucide-react";
import { GooglePickerButton, PickedGoogleFile } from "../GooglePickerButton";
import { fetchGoogleFile } from "../../utils/googleWorkspace";

export interface ComposerAttachment {
  id: string;
  name: string;
  type: "image" | "document";
  url?: string;
  content?: string;
  size?: string;
  mimeType?: string;
}

export interface OpeningSceneHook {
  id: string;
  title: string;
  location: string;
  timeOfDay: string;
  situation: string;
  presentCharacterNames: string[];
  sourceCitation: string;
}

const FONT_SIZE_MAP: Record<string, string> = {
  sm: "text-sm leading-relaxed",
  base: "text-base leading-[1.7]",
  lg: "text-lg leading-[1.75]",
  xl: "text-xl leading-[1.8]"
};

export const AdventureWorkspace: React.FC = () => {
  const {
    activeProject,
    updateActiveProject,
    messages,
    setMessages,
    appendMessage,
    updateMessageById,
    deleteMessageById,
    switchMessageVersion,
    clearAdventureLog,
    characters,
    setCharacters,
    upsertCharacter,
    bulkUpsertCharacters,
    toggleEntityInScene,
    loreSources,
    upsertLoreSource,
    notes,
    tasks,
    isRightDrawerOpen,
    setIsRightDrawerOpen,
    openRightDrawerWithTab,
    inspectEntityInCodex,
    setActiveView,
    addSyncLog,
    showToast,
    googleAccessToken,
    connectGoogleWorkspace,
    pendingAssistantAdjustment,
    setPendingAssistantAdjustment
  } = useCampaignStore();

  const [promptInput, setPromptInput] = useState("");
  const [isGenerating, setIsGenerating] = useState(false);
  const [generationElapsedMs, setGenerationElapsedMs] = useState(0);
  const [regeneratingId, setRegeneratingId] = useState<string | null>(null);
  const [extractingTurnId, setExtractingTurnId] = useState<string | null>(null);
  const [searchQuery, setSearchQuery] = useState("");
  const [isSearchOpen, setIsSearchOpen] = useState(false);
  const [editingMsgId, setEditingMsgId] = useState<string | null>(null);
  const [editingContent, setEditingContent] = useState("");
  const [editingTurnHeader, setEditingTurnHeader] = useState("");
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [expandedCoTIds, setExpandedCoTIds] = useState<Record<string, boolean>>({});
  const [confirmClearLog, setConfirmClearLog] = useState(false);
  const [isMobileTuneOpen, setIsMobileTuneOpen] = useState(false);
  const [highlightedTurnId, setHighlightedTurnId] = useState<string | null>(null);

  useEffect(() => {
    if (!isGenerating) {
      setGenerationElapsedMs(0);
      return;
    }
    const startMs = Date.now();
    setGenerationElapsedMs(0);
    const interval = window.setInterval(() => {
      setGenerationElapsedMs(Date.now() - startMs);
    }, 100);
    return () => window.clearInterval(interval);
  }, [isGenerating]);

  // Opening Scene Studio State (Turn 0)
  const [openingStudioTab, setOpeningStudioTab] = useState<"director" | "hooks" | "continue">("director");
  const [sceneLocation, setSceneLocation] = useState<string>("");
  const [sceneTimeOfDay, setSceneTimeOfDay] = useState<string>("Early Morning");
  const [sceneSituation, setSceneSituation] = useState<string>("");
  const [openingHooks, setOpeningHooks] = useState<OpeningSceneHook[]>([]);
  const [isGeneratingHooks, setIsGeneratingHooks] = useState(false);
  const [selectedNarrativeSourceId, setSelectedNarrativeSourceId] = useState<string>("");
  const [isUploadingSceneFile, setIsUploadingSceneFile] = useState(false);
  const sceneFileInputRef = useRef<HTMLInputElement>(null);

  // Attachments State & Refs
  const [attachments, setAttachments] = useState<ComposerAttachment[]>([]);
  const [previewImageModal, setPreviewImageModal] = useState<{ url: string; name: string } | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);

  const abortControllerRef = useRef<AbortController | null>(null);
  const messagesEndRef = useRef<HTMLDivElement | null>(null);
  const narrativeScrollContainerRef = useRef<HTMLDivElement | null>(null);
  const initialScrolledProjectIdRef = useRef<string | null>(null);
  const textareaRef = useRef<HTMLTextAreaElement | null>(null);

  const [unavailableModels, setUnavailableModels] = useState<
    Record<string, { model: string; reason: string; until?: number; retryLabel?: string }>
  >({});

  useEffect(() => {
    let mounted = true;
    fetch("/api/models/status")
      .then((r) => (r.ok ? r.json() : null))
      .then((data) => {
        if (mounted && data?.unavailableModels) {
          setUnavailableModels(data.unavailableModels);
        }
      })
      .catch(() => {});
    return () => {
      mounted = false;
    };
  }, []);

  useEffect(() => {
    const handleJumpToTurn = (ev: Event) => {
      const customEv = ev as CustomEvent<{ turnNumber?: number; messageId?: string }>;
      const detail = customEv.detail || {};
      let targetMsg: Message | undefined;
      if (detail.messageId) {
        targetMsg = messages.find((m) => m.id === detail.messageId);
      }
      if (!targetMsg && typeof detail.turnNumber === "number" && detail.turnNumber >= 1) {
        targetMsg = messages[detail.turnNumber - 1];
      }
      if (targetMsg) {
        setSearchQuery("");
        setIsSearchOpen(false);
        setHighlightedTurnId(targetMsg.id);
        setTimeout(() => {
          const el = document.getElementById(`turn-msg-${targetMsg!.id}`);
          if (el) {
            el.scrollIntoView({ behavior: "smooth", block: "center" });
          }
        }, 60);
        setTimeout(() => {
          setHighlightedTurnId((prev) => (prev === targetMsg!.id ? null : prev));
        }, 3200);
      }
    };
    window.addEventListener("nyx_jump_to_turn", handleJumpToTurn);
    return () => window.removeEventListener("nyx_jump_to_turn", handleJumpToTurn);
  }, [messages]);

  // Handlers for Local & Google Drive Attachments
  const handleLocalFileSelect = (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = e.target.files;
    if (!files || files.length === 0) return;

    Array.from(files).forEach((file) => {
      const isImg = file.type.startsWith("image/");
      const reader = new FileReader();

      if (isImg) {
        reader.onload = () => {
          const dataUrl = String(reader.result || "");
          setAttachments((prev) => [
            ...prev,
            {
              id: `att-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
              name: file.name,
              type: "image",
              url: dataUrl,
              size: `${(file.size / 1024).toFixed(1)} KB`,
              mimeType: file.type
            }
          ]);
        };
        reader.readAsDataURL(file);
      } else {
        reader.onload = async () => {
          const content = String(reader.result || "");

          // Smart check: is this a .gdoc file or Google Doc URL pointer?
          const docMatch = content.match(/docs\.google\.com\/document\/d\/([a-zA-Z0-9_-]+)/);
          if (docMatch && docMatch[1] && googleAccessToken) {
            const docId = docMatch[1];
            try {
              const fetched = await fetchGoogleFile(googleAccessToken, docId, "application/vnd.google-apps.document");
              if (fetched?.text && !fetched.text.startsWith("[Mock Mode")) {
                setAttachments((prev) => [
                  ...prev,
                  {
                    id: `att-drive-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
                    name: file.name.replace(/\.gdoc$/i, ""),
                    type: "document",
                    content: fetched.text,
                    size: `${(fetched.text.length / 1024).toFixed(1)} KB`,
                    mimeType: "text/plain"
                  }
                ]);
                showToast("Google Doc Attached", `Attached live text from "${file.name}"!`, "success");
                return;
              }
            } catch (err) {
              console.warn("Could not auto-fetch Google Doc content:", err);
            }
          }

          setAttachments((prev) => [
            ...prev,
            {
              id: `att-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
              name: file.name,
              type: "document",
              content,
              size: `${(file.size / 1024).toFixed(1)} KB`,
              mimeType: file.type || "text/plain"
            }
          ]);
        };
        reader.readAsText(file);
      }
    });

    e.target.value = "";
  };

  const handleGoogleDriveFilesPicked = (pickedFiles: PickedGoogleFile[]) => {
    if (!pickedFiles || pickedFiles.length === 0) return;
    const newAttachments: ComposerAttachment[] = pickedFiles.map((file) => {
      const isImg = file.mimeType.startsWith("image/");
      return {
        id: `att-drive-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
        name: file.name,
        type: isImg ? "image" : "document",
        url: isImg
          ? file.data.startsWith("data:")
            ? file.data
            : `data:${file.mimeType};base64,${file.data}`
          : undefined,
        content: !isImg ? file.text || file.data : undefined,
        size: file.size || "Drive",
        mimeType: file.mimeType
      };
    });
    setAttachments((prev) => [...prev, ...newAttachments]);
    showToast("Drive Files Attached", `Attached ${pickedFiles.length} file(s) from Google Drive.`, "success");
  };

  const handleRemoveAttachment = (attId: string) => {
    setAttachments((prev) => prev.filter((a) => a.id !== attId));
  };

  // Player Characters for "Speaking As" selector
  const playerCharacters = useMemo(() => {
    return characters.filter((c) => c && !isPlaceholderEntityName(c.name) && (c.isPlayerCharacter || c.type === "pc"));
  }, [characters]);

  const activeSpeaker = useMemo(() => {
    if (activeProject.activeCharacterId) {
      const found = characters.find((c) => c.id === activeProject.activeCharacterId);
      if (found) return found;
    }
    return playerCharacters[0] || null;
  }, [activeProject.activeCharacterId, characters, playerCharacters]);

  // Compute live granular lore context for the active turn frontier
  const liveLoreContext = useMemo(() => {
    return computeGranularLoreContext(
      characters,
      messages,
      activeProject.slidingContextTurns || 12
    );
  }, [characters, messages, activeProject.slidingContextTurns]);

  const filteredMessages = useMemo(() => {
    if (!searchQuery.trim()) return messages;
    const q = searchQuery.toLowerCase().trim();
    return messages.filter(
      (m) =>
        (m.content || "").toLowerCase().includes(q) ||
        (m.turnHeader || "").toLowerCase().includes(q)
    );
  }, [messages, searchQuery]);

  // Scroll once on initial campaign load without re-scrolling or bouncing on background snapshots or regenerations
  useEffect(() => {
    if (searchQuery || messages.length === 0) return;
    if (initialScrolledProjectIdRef.current !== activeProject.id) {
      initialScrolledProjectIdRef.current = activeProject.id;
      requestAnimationFrame(() => {
        const container = narrativeScrollContainerRef.current;
        if (container) {
          container.scrollTop = container.scrollHeight;
        }
      });
    }
  }, [activeProject.id, messages.length, searchQuery]);

  // Never lock out or disable model buttons (H, 3.8, 3.5, Ar) based on historical turn fallbacks or expired quotas.
  const effectiveUnavailableModels = useMemo(() => {
    return {} as Record<string, { model: string; reason: string; retryLabel?: string }>;
  }, []);

  const rawSelectedModel = activeProject.selectedModel || "gemini-4-hydrogen";
  const normalizedSelectedModel =
    rawSelectedModel.includes("hydrogen")
      ? "gemini-4-hydrogen"
      : rawSelectedModel.includes("neon") || rawSelectedModel.includes("argon")
        ? "gemini-4-neon"
        : rawSelectedModel.includes("3.5")
          ? "gemini-3.5-flash"
          : rawSelectedModel.includes("3.8") || rawSelectedModel.includes("3-flash") || rawSelectedModel.includes("3.0")
            ? "gemini-3.8-flash"
            : "gemini-4-hydrogen";

  const STORYTELLER_MODEL_OPTIONS = useMemo(
    () => [
      { id: "gemini-3.5-flash", label: "3.5", fullName: "Gemini 3.5 Flash", sub: "3.5 Flash" },
      { id: "gemini-3.8-flash", label: "3.8", fullName: "Gemini 3.8 Flash", sub: "3.8 Flash" },
      { id: "gemini-4-hydrogen", label: "H", fullName: "Gemini 4.0 Hydrogen", sub: "4.0 Hydrogen" },
      { id: "gemini-4-neon", label: "Ne", fullName: "Gemini 4.0 Neon", sub: "4.0 Neon" }
    ],
    []
  );

  const selectedModel = normalizedSelectedModel;

  const thinkingLevel = activeProject.thinkingLevel || "Low";
  const fontSizeKey = activeProject.narrativeFontSize || "base";
  const proseFontClass = FONT_SIZE_MAP[fontSizeKey] || FONT_SIZE_MAP.base;

  const stopGeneration = () => {
    if (abortControllerRef.current) {
      try {
        abortControllerRef.current.abort(new Error("Generation stopped by user"));
      } catch {
        abortControllerRef.current.abort();
      }
      abortControllerRef.current = null;
    }
    setIsGenerating(false);
    setRegeneratingId(null);
  };

  const syncIndexedSourcesFromTurn = (indexedList?: any[]) => {
    if (!Array.isArray(indexedList) || indexedList.length === 0) return;
    const indexMap = new Map<string, any>();
    for (const item of indexedList) {
      if (item && item.id && item.semanticIndex) {
        indexMap.set(item.id, item.semanticIndex);
      }
    }
    if (indexMap.size === 0) return;
    let changed = false;
    const nextSources = loreSources.map((s) => {
      const nextIdx = indexMap.get(s.id);
      if (nextIdx && s.semanticIndex?.contentHash !== nextIdx.contentHash) {
        changed = true;
        return { ...s, semanticIndex: nextIdx };
      }
      return s;
    });
    if (changed) {
      updateActiveProject({ sources: nextSources });
    }
  };

  const activeAssistantAdjustment = useMemo(() => {
    if (!pendingAssistantAdjustment) return null;
    if (pendingAssistantAdjustment.projectId !== activeProject.id) return null;
    if (messages.length > pendingAssistantAdjustment.turnCountAtCreation + 2) return null;
    return pendingAssistantAdjustment;
  }, [pendingAssistantAdjustment, activeProject.id, messages.length]);

  const buildChatPayload = (historyMessages: Message[]) => {
    const activeSources = loreSources
      .filter((s) => s && s.isActive !== false)
      .map((s) => {
        const mime = (s.fileMimeType || s.mimeType || "").toLowerCase();
        const isImage = mime.startsWith("image/");
        const cleanIndex = s.semanticIndex
          ? (() => {
              const { embedding: _e, sectionEmbeddings: _se, ...light } = s.semanticIndex as any;
              return light;
            })()
          : undefined;
        if (!isImage && s.content && s.content.trim().length > 0 && s.fileBase64) {
          const { fileBase64: _fb, ...rest } = s;
          return { ...rest, semanticIndex: cleanIndex };
        }
        return { ...s, semanticIndex: cleanIndex };
      });

    const { sources: _omitSources, ...projectMetadata } = activeProject;
    const recentHistory = historyMessages.slice(-60);

    return {
      ...projectMetadata,
      extraSpicyMode: Boolean(activeProject.extraSpicyMode),
      messages: recentHistory.map((m) => {
        const activeVer =
          Array.isArray(m.versions) &&
          typeof m.activeVersionIndex === "number" &&
          m.versions[m.activeVersionIndex]
            ? m.versions[m.activeVersionIndex]
            : null;
        return {
          id: m.id,
          role: m.role,
          content: activeVer?.content || m.content,
          timestamp: m.timestamp,
          turnHeader: m.turnHeader,
          attachments: m.attachments
        };
      }),
      project: {
        ...projectMetadata,
        extraSpicyMode: Boolean(activeProject.extraSpicyMode)
      },
      characters: characters.filter((c) => c && !isPlaceholderEntityName(c.name)),
      activeSources,
      notes,
      tasks,
      selectedModel,
      thinkingLevel,
      googleToken: googleAccessToken || undefined,
      speakingAs: activeSpeaker ? activeSpeaker.name : activeProject.userNickname || "Player",
      assistantNarrativeAdjustment: activeAssistantAdjustment || undefined
    };
  };

  const handleSendTurn = async (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    const trimmed = promptInput.trim();
    if ((!trimmed && attachments.length === 0) || isGenerating) return;

    const currentAttachments = [...attachments];

    const userMsg: Message = {
      id: `msg-${Date.now()}-user`,
      role: "user",
      content: trimmed || (currentAttachments.length > 0 ? `[Attached ${currentAttachments.length} file(s): ${currentAttachments.map((a) => a.name).join(", ")}]` : ""),
      timestamp: new Date().toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" }),
      projectId: activeProject.id,
      speakerIds: activeSpeaker ? [activeSpeaker.id] : [],
      attachments: currentAttachments.length > 0 ? currentAttachments : undefined,
      tokensUsed: Math.max(1, Math.round((trimmed.length || 20) / 3.8))
    };

    const nextHistory = [...messages, userMsg];
    appendMessage(userMsg);
    setPromptInput("");
    setAttachments([]);
    setIsGenerating(true);

    // Scroll once to show the newly submitted player turn and the waiting indicator
    requestAnimationFrame(() => {
      const container = narrativeScrollContainerRef.current;
      if (container) {
        container.scrollTo({ top: container.scrollHeight, behavior: "smooth" });
      }
    });

    const controller = new AbortController();
    abortControllerRef.current = controller;
    const reqStartMs = Date.now();

    try {
      const data = await safeFetchJson<any>("/api/chat", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(buildChatPayload(nextHistory)),
        signal: controller.signal
      });
      const turnDurationMs = typeof data.durationMs === "number" ? data.durationMs : Date.now() - reqStartMs;

      const rawReplyContent = data.reply || data.text || data.content || "";
      const splitResult = splitNarrativeAndNyxCommentary(rawReplyContent);
      const replyContent = splitResult.icProse || rawReplyContent;
      const nyxCommentary =
        (typeof data.nyxCommentary === "string" && data.nyxCommentary.trim()) ||
        (splitResult.nyxCommentary && splitResult.nyxCommentary.trim()) ||
        synthesizeContextualNyxCommentary({
          icProse: replyContent,
          latestUserText: trimmed,
          userNickname: activeProject.userNickname || "Adventurer",
          extraSpicyMode: Boolean(activeProject.extraSpicyMode),
          activeAuthorString: activeProject.creatorNames || "Master Literary",
          turnIndex: nextHistory.length
        });

      const chainOfThought = data.chainOfThought || data.thinking || "";
      const tokenBreakdown = data.tokenBreakdown || undefined;
      const tokensUsed =
        data.tokensUsed ||
        tokenBreakdown?.totalTokens ||
        Math.round(replyContent.length / 3.8) + 450;

      const contextSnapshot: string[] = Array.isArray(data.contextEntities)
        ? data.contextEntities
        : [
            ...liveLoreContext.pcEntities.map((c) => `${c.name} (PC)`),
            ...liveLoreContext.granularEntities.map((g) => `${g.entity.name} (${g.weightPercent}%)`)
          ];

      const groundedSources = Array.isArray(data.groundedSources) ? data.groundedSources : undefined;

      const initialVersion: MessageVersion = {
        id: `ver-${Date.now()}`,
        content: replyContent,
        nyxCommentary,
        timestamp: new Date().toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" }),
        chainOfThought,
        tokensUsed,
        tokenBreakdown,
        contextEntities: contextSnapshot,
        groundedSources,
        modelUsed: data.modelUsed || selectedModel,
        requestedModel: data.requestedModel || selectedModel,
        wasModelFallback: Boolean(data.wasModelFallback),
        fallbackReason: data.fallbackReason,
        thinkingLevel: data.thinkingLevel || thinkingLevel,
        durationMs: turnDurationMs
      };

      const nyxMsg: Message = {
        id: `msg-${Date.now()}-nyx`,
        role: "nyx",
        content: replyContent,
        nyxCommentary,
        timestamp: initialVersion.timestamp,
        chainOfThought,
        tokensUsed,
        tokenBreakdown,
        contextEntities: contextSnapshot,
        groundedSources,
        projectId: activeProject.id,
        versions: [initialVersion],
        activeVersionIndex: 0,
        turnHeader: data.turnHeader || activeProject.turnHeader || undefined,
        modelUsed: data.modelUsed || selectedModel,
        requestedModel: data.requestedModel || selectedModel,
        wasModelFallback: Boolean(data.wasModelFallback),
        fallbackReason: data.fallbackReason,
        thinkingLevel: data.thinkingLevel || thinkingLevel,
        durationMs: turnDurationMs
      };

      appendMessage(nyxMsg);

      if (activeAssistantAdjustment) {
        setPendingAssistantAdjustment(null);
      }

      // Anchor the viewport to the start of the newly arrived Storyteller turn so the reader never has to scroll up and back down
      requestAnimationFrame(() => {
        const container = narrativeScrollContainerRef.current;
        const turnEl = document.getElementById(`turn-msg-${nyxMsg.id}`);
        if (container && turnEl) {
          const containerRect = container.getBoundingClientRect();
          const turnRect = turnEl.getBoundingClientRect();
          const offsetFromContainerTop = turnRect.top - containerRect.top;
          if (offsetFromContainerTop > containerRect.height * 0.45 || offsetFromContainerTop < 0) {
            container.scrollTo({
              top: Math.max(0, container.scrollTop + offsetFromContainerTop - 24),
              behavior: "smooth"
            });
          }
        }
      });

      if (data.unavailableModels && typeof data.unavailableModels === "object") {
        setUnavailableModels(data.unavailableModels);
      }

      syncIndexedSourcesFromTurn(data.indexedSources);

      if (data.updatedRagSummary && typeof data.updatedRagSummary === "string") {
        updateActiveProject({ ragSummary: data.updatedRagSummary });
      }

      if (Array.isArray(data.loreActions) && data.loreActions.length > 0) {
        for (const action of data.loreActions) {
          if (action.action === "setting" && action.args?.key) {
            updateActiveProject({ [action.args.key]: action.args.value });
          } else if (action.action === "context_add" && action.args?.entry) {
            const cur = (activeProject.persistentContext || "").trim();
            updateActiveProject({
              persistentContext: cur ? `${cur}\n• ${action.args.entry}` : `• ${action.args.entry}`
            });
          } else if ((action.action === "create" || action.action === "update") && action.args) {
            upsertCharacter({
              id: action.args.id || `char-${Date.now()}`,
              name: action.args.name || "Discovered Entity",
              role: action.args.role || "NPC",
              type: (action.args.type || "npc") as any,
              portraitUrl: action.args.portraitUrl || "",
              description: action.args.description || "",
              backstory: action.args.backstory || "",
              relationships: action.args.relationships || "",
              factionName: action.args.factionName || "",
              signatureItems: action.args.signatureItems || "",
              projectId: activeProject.id,
              isInScene: true
            });
          }
        }
      }
    } catch (err: any) {
      if (err?.message !== "Operation cancelled by user") {
        showToast("Storyteller Error", err?.message || "Failed to generate turn.", "error");
      }
    } finally {
      setIsGenerating(false);
      abortControllerRef.current = null;
    }
  };

  const handleRegenerateTurn = async (targetMsgId: string) => {
    if (isGenerating) return;
    const msgIdx = messages.findIndex((m) => m.id === targetMsgId);
    if (msgIdx < 0) return;

    const clickedMsg = messages[msgIdx];
    const isClickedUser = clickedMsg.role === "user";

    // If user clicked Regenerate on a User turn:
    // - If the next message is a Storyteller turn, regenerate that Storyteller turn (adding a version).
    // - Otherwise, generate a new Storyteller reply for this User turn and insert it right after.
    const nextMsg = messages[msgIdx + 1];
    const hasFollowingAssistant = isClickedUser && nextMsg && nextMsg.role !== "user";
    const assistantTargetMsg = isClickedUser
      ? hasFollowingAssistant
        ? nextMsg
        : null
      : clickedMsg;

    const historySlice = isClickedUser
      ? messages.slice(0, msgIdx + 1)
      : messages.slice(0, msgIdx);

    const isRegenOpeningScene = historySlice.length === 0;
    const effectiveHistory: Message[] =
      historySlice.length > 0
        ? historySlice
        : [
            {
              id: "msg-opening-seed",
              role: "user",
              content: `Establish the opening scene for ${activeProject.name} in ${
                activeProject.setting || "our world"
              }. Introduce the atmosphere and immediate hook without acting for the Player Character.`,
              timestamp: clickedMsg.timestamp || "",
              projectId: activeProject.id
            }
          ];

    const activeRegenId = assistantTargetMsg ? assistantTargetMsg.id : targetMsgId;
    setIsGenerating(true);
    setRegeneratingId(activeRegenId);
    const controller = new AbortController();
    abortControllerRef.current = controller;
    const reqStartMs = Date.now();

    const prevDraftRaw = assistantTargetMsg
      ? ((Array.isArray(assistantTargetMsg.versions) &&
          typeof assistantTargetMsg.activeVersionIndex === "number" &&
          assistantTargetMsg.versions[assistantTargetMsg.activeVersionIndex]?.content) ||
          assistantTargetMsg.content ||
          "")
      : "";

    try {
      const data = await safeFetchJson<any>("/api/chat", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          ...buildChatPayload(effectiveHistory),
          isOpeningScene: isRegenOpeningScene,
          isRegeneration: true,
          regeneratingTargetId: activeRegenId,
          previousTurnDraft: prevDraftRaw ? String(prevDraftRaw).slice(0, 3500) : undefined
        }),
        signal: controller.signal
      });
      const turnDurationMs = typeof data.durationMs === "number" ? data.durationMs : Date.now() - reqStartMs;

      const rawReplyContent = data.reply || data.text || data.content || "";
      const splitResult = splitNarrativeAndNyxCommentary(rawReplyContent);
      const replyContent = splitResult.icProse || rawReplyContent;
      const isNewResponseOfflineFallback =
        String(data.modelUsed || "").includes("offline") ||
        replyContent.includes("*[Nyx — Upstream Gemini API Temporarily Busy");

      const existingIsOfflineFallback =
        assistantTargetMsg &&
        (String(assistantTargetMsg.modelUsed || "").includes("offline") ||
          String(assistantTargetMsg.content || "").includes("*[Nyx — Upstream Gemini API Temporarily Busy"));

      if (isNewResponseOfflineFallback && assistantTargetMsg && !existingIsOfflineFallback) {
        showToast(
          "Upstream Models Busy (503)",
          "Gemini models experienced a temporary demand spike. Kept your current turn prose intact — try regenerating again in a few seconds.",
          "error"
        );
        return;
      }

      const nyxCommentary =
        (typeof data.nyxCommentary === "string" && data.nyxCommentary.trim()) ||
        (splitResult.nyxCommentary && splitResult.nyxCommentary.trim()) ||
        synthesizeContextualNyxCommentary({
          icProse: replyContent,
          latestUserText: effectiveHistory[effectiveHistory.length - 1]?.content || "",
          userNickname: activeProject.userNickname || "Adventurer",
          extraSpicyMode: Boolean(activeProject.extraSpicyMode),
          activeAuthorString: activeProject.creatorNames || "Master Literary",
          isRegeneration: true,
          turnIndex: msgIdx + 1
        });

      const chainOfThought = data.chainOfThought || data.thinking || "";
      const tokenBreakdown = data.tokenBreakdown || undefined;
      const tokensUsed =
        data.tokensUsed ||
        tokenBreakdown?.totalTokens ||
        Math.round(replyContent.length / 3.8) + 450;

      const contextSnapshot: string[] = Array.isArray(data.contextEntities)
        ? data.contextEntities
        : getTurnContextSnapshot(
            assistantTargetMsg || clickedMsg,
            messages,
            characters,
            assistantTargetMsg ? msgIdx + 1 : msgIdx
          );

      const groundedSources = Array.isArray(data.groundedSources) ? data.groundedSources : undefined;

      const newVer: MessageVersion = {
        id: `ver-${Date.now()}`,
        content: replyContent,
        nyxCommentary,
        timestamp: new Date().toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" }),
        chainOfThought,
        tokensUsed,
        tokenBreakdown,
        contextEntities: contextSnapshot,
        groundedSources,
        modelUsed: data.modelUsed || selectedModel,
        requestedModel: data.requestedModel || selectedModel,
        wasModelFallback: Boolean(data.wasModelFallback),
        fallbackReason: data.fallbackReason,
        thinkingLevel: data.thinkingLevel || thinkingLevel,
        durationMs: turnDurationMs
      };

      if (assistantTargetMsg) {
        let nextVerCount = 1;
        updateMessageById(assistantTargetMsg.id, (prev) => {
          const rawExistingVersions: MessageVersion[] =
            Array.isArray(prev.versions) && prev.versions.length > 0
              ? prev.versions
              : [
                  {
                    id: `ver-orig-${prev.id}`,
                    content: prev.content,
                    nyxCommentary: prev.nyxCommentary,
                    timestamp: prev.timestamp,
                    chainOfThought: prev.chainOfThought,
                    tokensUsed: prev.tokensUsed,
                    tokenBreakdown: prev.tokenBreakdown,
                    contextEntities: prev.contextEntities,
                    groundedSources: prev.groundedSources,
                    modelUsed: prev.modelUsed,
                    requestedModel: prev.requestedModel,
                    wasModelFallback: prev.wasModelFallback,
                    fallbackReason: prev.fallbackReason,
                    thinkingLevel: prev.thinkingLevel,
                    durationMs: prev.durationMs
                  }
                ];
          // Remove any placeholder offline-storyteller-fallback versions when a real model version succeeds
          const cleanedExistingVersions = !isNewResponseOfflineFallback
            ? rawExistingVersions.filter(
                (v) =>
                  !String(v.modelUsed || "").includes("offline") &&
                  !String(v.content || "").includes("*[Nyx — Upstream Gemini API Temporarily Busy")
              )
            : rawExistingVersions;
          const nextVersions = [...cleanedExistingVersions, newVer];
          nextVerCount = nextVersions.length;
          return {
            ...prev,
            content: newVer.content,
            nyxCommentary: newVer.nyxCommentary,
            timestamp: newVer.timestamp,
            chainOfThought: newVer.chainOfThought,
            tokensUsed: newVer.tokensUsed,
            tokenBreakdown: newVer.tokenBreakdown,
            contextEntities: newVer.contextEntities,
            groundedSources: newVer.groundedSources,
            modelUsed: newVer.modelUsed,
            requestedModel: newVer.requestedModel,
            wasModelFallback: newVer.wasModelFallback,
            fallbackReason: newVer.fallbackReason,
            thinkingLevel: newVer.thinkingLevel,
            durationMs: newVer.durationMs,
            versions: nextVersions,
            activeVersionIndex: nextVersions.length - 1
          };
        });

        showToast(
          isNewResponseOfflineFallback ? "Upstream Temporarily Busy" : "Turn Regenerated",
          isNewResponseOfflineFallback
            ? "All upstream Gemini stages timed out or returned 503. Try regenerating again shortly."
            : `Saved version ${nextVerCount} using ${data.modelUsed || selectedModel} (${(turnDurationMs / 1000).toFixed(1)}s).`,
          isNewResponseOfflineFallback ? "error" : data.wasModelFallback ? "info" : "success"
        );
      } else {
        // Insert new Storyteller reply right after the User turn
        const nyxMsg: Message = {
          id: `msg-${Date.now()}-nyx`,
          role: "nyx",
          content: replyContent,
          nyxCommentary,
          timestamp: newVer.timestamp,
          chainOfThought,
          tokensUsed,
          tokenBreakdown,
          contextEntities: contextSnapshot,
          groundedSources,
          projectId: activeProject.id,
          versions: [newVer],
          activeVersionIndex: 0,
          turnHeader: data.turnHeader || activeProject.turnHeader || undefined,
          modelUsed: data.modelUsed || selectedModel,
          requestedModel: data.requestedModel || selectedModel,
          wasModelFallback: Boolean(data.wasModelFallback),
          fallbackReason: data.fallbackReason,
          thinkingLevel: data.thinkingLevel || thinkingLevel,
          durationMs: turnDurationMs
        };

        setMessages((prev) => {
          const idx = prev.findIndex((m) => m.id === targetMsgId);
          if (idx < 0) return [...prev, nyxMsg];
          const copy = [...prev];
          copy.splice(idx + 1, 0, nyxMsg);
          return copy;
        });

        showToast(
          "Storyteller Reply Generated",
          `Generated response using ${data.modelUsed || selectedModel} (${(turnDurationMs / 1000).toFixed(1)}s).`,
          "success"
        );
      }

      if (data.unavailableModels && typeof data.unavailableModels === "object") {
        setUnavailableModels(data.unavailableModels);
      }
      syncIndexedSourcesFromTurn(data.indexedSources);
    } catch (err: any) {
      if (err?.message !== "Operation cancelled by user") {
        showToast("Regeneration Failed", err?.message || "Could not regenerate turn.", "error");
      }
    } finally {
      setIsGenerating(false);
      setRegeneratingId(null);
      abortControllerRef.current = null;
    }
  };

  const handleRegenerateLastTurn = () => {
    if (isGenerating || messages.length === 0) return;
    const lastMsg = messages[messages.length - 1];
    handleRegenerateTurn(lastMsg.id);
  };

  const handleExtractLoreFromTurn = async (msg: Message) => {
    if (extractingTurnId) return;
    setExtractingTurnId(msg.id);
    try {
      const data = await safeFetchJson<any>("/api/canon/extract-from-logs", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          messages: [msg],
          existingCharacters: characters,
          setting: activeProject.setting
        })
      });

      const extractedList: CharacterProfile[] = Array.isArray(data.characters)
        ? data.characters
        : Array.isArray(data.entities)
        ? data.entities
        : [];

      if (extractedList.length > 0) {
        bulkUpsertCharacters(extractedList);
        addSyncLog("Lore Extractor", `Extracted ${extractedList.length} codex entries from turn`, "success");
        showToast(
          "Lore Codex Updated",
          `Extracted ${extractedList.length} character/lore entities into your Codex.`,
          "success"
        );
      } else {
        showToast("Scan Complete", "No new distinct lore entities detected in this turn.", "info");
      }
    } catch (err: any) {
      showToast("Lore Scan Notice", err?.message || "Could not extract lore from turn.", "error");
    } finally {
      setExtractingTurnId(null);
    }
  };

  const handleSaveEditedMessage = (msgId: string) => {
    if (!editingContent.trim()) return;
    updateMessageById(msgId, (prev) => {
      const newVer: MessageVersion = {
        id: `ver-edit-${Date.now()}`,
        content: editingContent,
        timestamp: new Date().toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" }),
        chainOfThought: prev.chainOfThought,
        tokensUsed: Math.max(1, Math.round(editingContent.length / 3.8)),
        tokenBreakdown: prev.tokenBreakdown,
        contextEntities: prev.contextEntities,
        modelUsed: prev.modelUsed,
        thinkingLevel: prev.thinkingLevel
      };
      const existingVersions =
        Array.isArray(prev.versions) && prev.versions.length > 0
          ? prev.versions
          : [
              {
                id: `ver-orig-${prev.id}`,
                content: prev.content,
                timestamp: prev.timestamp,
                chainOfThought: prev.chainOfThought,
                tokensUsed: prev.tokensUsed,
                tokenBreakdown: prev.tokenBreakdown,
                contextEntities: prev.contextEntities
              }
            ];
      const nextVersions = [...existingVersions, newVer];
      return {
        ...prev,
        content: editingContent,
        turnHeader: editingTurnHeader.trim() || undefined,
        versions: nextVersions,
        activeVersionIndex: nextVersions.length - 1
      };
    });
    setEditingMsgId(null);
    setEditingContent("");
    setEditingTurnHeader("");
    showToast("Turn Saved", "Updated turn prose and saved a version snapshot.", "success");
  };

  const handleCopyTurn = async (msg: Message) => {
    try {
      await navigator.clipboard.writeText(msg.content);
      setCopiedId(msg.id);
      setTimeout(() => setCopiedId(null), 2000);
    } catch {}
  };

  const handleImportTranscriptFile = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      const rawText = String(reader.result || "");
      const { messages: parsed } = parseExternalChatFile(file.name, rawText);
      if (parsed.length > 0) {
        const importedMsgs: Message[] = parsed.map((pm, idx) => ({
          id: `msg-imp-${Date.now()}-${idx}`,
          role:
            pm.speaker.toLowerCase().includes("user") ||
            pm.speaker.toLowerCase().includes("player")
              ? "user"
              : "nyx",
          content: pm.content,
          timestamp: pm.timestamp || new Date().toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" }),
          projectId: activeProject.id,
          tokensUsed: Math.max(1, Math.round(pm.content.length / 3.8))
        }));
        setMessages((prev) => [...prev, ...importedMsgs]);
        showToast("Transcript Imported", `Appended ${importedMsgs.length} turns from ${file.name}.`, "success");
      }
    };
    reader.readAsText(file);
    e.target.value = "";
  };

  const handleExportMarkdown = () => {
    if (messages.length === 0) return;
    const md = messages
      .map((m, idx) => {
        const speakerLabel =
          m.role === "user"
            ? activeSpeaker?.name || activeProject.userNickname || "Player"
            : "Storyteller";
        const header = m.turnHeader ? `### ${m.turnHeader}\n` : `### Turn ${idx + 1} · ${speakerLabel}\n`;
        return `${header}\n${m.content}\n`;
      })
      .join("\n---\n\n");

    const blob = new Blob([`# ${activeProject.name} — Adventure Chronicle\n\n${md}`], {
      type: "text/markdown"
    });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `${activeProject.name.toLowerCase().replace(/[^a-z0-9]+/g, "_")}_chronicle.md`;
    a.click();
    URL.revokeObjectURL(url);
    showToast("Chronicle Exported", "Downloaded Markdown transcript.", "success");
  };

  // Non-PC companions & NPCs for Scene Director
  const nonPcCompanions = useMemo(() => {
    return characters.filter((c) => c && !isPlaceholderEntityName(c.name) && !c.isPlayerCharacter && c.type !== "pc");
  }, [characters]);

  // Narrative & Reference Sources available for Scene Continuation / Import
  const availableSceneSources = useMemo(() => {
    return [...loreSources].sort((a, b) => {
      const aIsNarr = a.category === "narrative" ? 0 : 1;
      const bIsNarr = b.category === "narrative" ? 0 : 1;
      return aIsNarr - bIsNarr;
    });
  }, [loreSources]);

  const activeNarrativeSource = useMemo(() => {
    if (selectedNarrativeSourceId) {
      const found = availableSceneSources.find((s) => s.id === selectedNarrativeSourceId);
      if (found) return found;
    }
    return availableSceneSources[0] || null;
  }, [availableSceneSources, selectedNarrativeSourceId]);

  const syncCompanionsMentionedInText = (rawText: string) => {
    if (!rawText) return;
    const lower = rawText.slice(-3500).toLowerCase();
    const matchedIds = new Set<string>();
    for (const comp of nonPcCompanions) {
      const firstToken = comp.name.trim().split(/\s+/)[0]?.toLowerCase();
      if (
        (comp.name && lower.includes(comp.name.toLowerCase())) ||
        (firstToken && firstToken.length >= 3 && lower.includes(firstToken))
      ) {
        matchedIds.add(comp.id);
      }
    }
    if (matchedIds.size > 0) {
      setCharacters((prev) =>
        prev.map((c) => (matchedIds.has(c.id) ? { ...c, isInScene: true } : c))
      );
    }
  };

  const handleSceneDriveFilesPicked = async (pickedFiles: PickedGoogleFile[]) => {
    if (!pickedFiles || pickedFiles.length === 0) return;
    setIsUploadingSceneFile(true);
    try {
      let lastCreatedId = "";
      for (const file of pickedFiles) {
        let extractedText = file.text || file.data || "";
        if (
          (!extractedText || extractedText.startsWith("data:")) &&
          (file.mimeType.includes("pdf") || file.mimeType.includes("word") || file.name.match(/\.(pdf|docx)$/i))
        ) {
          try {
            const parsed = await safeFetchJson<any>("/api/parse-document", {
              method: "POST",
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify({
                fileName: file.name,
                mimeType: file.mimeType,
                base64Data: file.data.replace(/^data:[^;]+;base64,/, "")
              })
            });
            if (parsed?.text) extractedText = parsed.text;
          } catch {}
        }

        const newSource: LoreSource = {
          id: `src-scene-drive-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
          name: file.name,
          type: "gdoc",
          category: "narrative",
          content: extractedText,
          isActive: true,
          addedAt: new Date().toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })
        };
        upsertLoreSource(newSource);
        lastCreatedId = newSource.id;
        syncCompanionsMentionedInText(extractedText);
      }
      if (lastCreatedId) {
        setSelectedNarrativeSourceId(lastCreatedId);
        setOpeningStudioTab("continue");
      }
      showToast(
        "Scene Imported from Drive",
        `Loaded "${pickedFiles[0].name}" into Scene Continuation & Attached Narratives.`,
        "success"
      );
    } finally {
      setIsUploadingSceneFile(false);
    }
  };

  const handleSceneLocalFileUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = e.target.files;
    if (!files || files.length === 0) return;
    setIsUploadingSceneFile(true);

    try {
      let lastCreatedId = "";
      for (const file of Array.from(files)) {
        const isBinaryDoc = /\.(pdf|docx)$/i.test(file.name) || file.type.includes("pdf") || file.type.includes("word");
        let extractedText = "";

        if (isBinaryDoc) {
          const base64Data = await new Promise<string>((resolve) => {
            const reader = new FileReader();
            reader.onload = () => {
              const res = String(reader.result || "");
              resolve(res.replace(/^data:[^;]+;base64,/, ""));
            };
            reader.readAsDataURL(file);
          });
          try {
            const parsed = await safeFetchJson<any>("/api/parse-document", {
              method: "POST",
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify({
                fileName: file.name,
                mimeType: file.type,
                base64Data
              })
            });
            extractedText = parsed?.text || "";
          } catch {
            extractedText = "";
          }
        } else {
          extractedText = await new Promise<string>((resolve) => {
            const reader = new FileReader();
            reader.onload = () => resolve(String(reader.result || ""));
            reader.readAsText(file);
          });
        }

        if (extractedText.trim()) {
          const newSource: LoreSource = {
            id: `src-scene-file-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
            name: file.name,
            type: "local_file",
            category: "narrative",
            content: extractedText,
            isActive: true,
            addedAt: new Date().toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })
          };
          upsertLoreSource(newSource);
          lastCreatedId = newSource.id;
          syncCompanionsMentionedInText(extractedText);
        }
      }

      if (lastCreatedId) {
        setSelectedNarrativeSourceId(lastCreatedId);
        setOpeningStudioTab("continue");
        showToast(
          "Scene File Uploaded",
          "Added scene file to Attached Narratives and selected it for launch.",
          "success"
        );
      }
    } finally {
      setIsUploadingSceneFile(false);
      e.target.value = "";
    }
  };

  const handleGenerateOpeningHooks = async (overrideModel?: string) => {
    if (isGeneratingHooks) return;
    setIsGeneratingHooks(true);
    const modelToUse = overrideModel || selectedModel;
    try {
      const data = await safeFetchJson<any>("/api/scene/opening-hooks", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          project: activeProject,
          selectedModel: modelToUse,
          thinkingLevel,
          extraSpicyMode: Boolean(activeProject.extraSpicyMode),
          setting: activeProject.setting,
          plotOverview: activeProject.plotOverview,
          persistentContext: activeProject.persistentContext,
          userNickname: activeSpeaker?.name || activeProject.userNickname || "Protagonist",
          characters,
          sources: loreSources.filter((s) => s.isActive !== false)
        })
      });
      if (data?.unavailableModels && typeof data.unavailableModels === "object") {
        setUnavailableModels(data.unavailableModels);
      }
      if (Array.isArray(data?.hooks) && data.hooks.length > 0) {
        setOpeningHooks(data.hooks);
      }
    } catch (err: any) {
      showToast("Hook Builder Notice", err?.message || "Could not synthesize hooks.", "error");
    } finally {
      setIsGeneratingHooks(false);
    }
  };

  const handleApplyHookToDirector = (hook: OpeningSceneHook, launchImmediately = false) => {
    setSceneLocation(hook.location || activeProject.setting || "");
    setSceneTimeOfDay(hook.timeOfDay || "Early Morning");
    setSceneSituation(hook.situation || "");

    const matchedIds = new Set<string>();
    for (const name of hook.presentCharacterNames || []) {
      const lowerName = name.toLowerCase().trim();
      const found = nonPcCompanions.find(
        (c) =>
          c.name.toLowerCase() === lowerName ||
          c.name.toLowerCase().includes(lowerName) ||
          lowerName.includes(c.name.toLowerCase())
      );
      if (found) matchedIds.add(found.id);
    }

    const updatedChars =
      matchedIds.size > 0
        ? characters.map((c) =>
            c.isPlayerCharacter || c.type === "pc"
              ? c
              : { ...c, isInScene: matchedIds.has(c.id) }
          )
        : characters;

    if (matchedIds.size > 0) {
      setCharacters(updatedChars);
    }

    if (launchImmediately) {
      handleLaunchOpeningScene({
        mode: "hook",
        location: hook.location,
        timeOfDay: hook.timeOfDay,
        situation: hook.situation,
        overrideCharacters: updatedChars,
        headerTitle: hook.title
      });
    } else {
      setOpeningStudioTab("director");
      showToast("Hook Loaded into Scene Director", `Applied "${hook.title}" — review or launch whenever ready.`, "info");
    }
  };

  const handleLaunchOpeningScene = async (options?: {
    mode?: "instant" | "director" | "hook" | "continue_narrative" | "import_narrative";
    location?: string;
    timeOfDay?: string;
    situation?: string;
    sourceDoc?: LoreSource | null;
    overrideCharacters?: CharacterProfile[];
    headerTitle?: string;
  }) => {
    if (isGenerating) return;
    const mode = options?.mode || "instant";
    const effectiveChars = options?.overrideCharacters || characters;
    const presentCompanions = effectiveChars.filter(
      (c) => !c.isPlayerCharacter && c.type !== "pc" && c.isInScene
    );
    const presentNames = presentCompanions.map((c) => c.name);
    const pcName = activeSpeaker?.name || activeProject.userNickname || "Protagonist";
    const loc = (options?.location ?? sceneLocation).trim() || activeProject.setting || "Main Scene";
    const tod = (options?.timeOfDay ?? sceneTimeOfDay).trim() || "Early Morning";
    const sit = (options?.situation ?? sceneSituation).trim();
    const targetSource = options?.sourceDoc ?? activeNarrativeSource;

    // Direct Import Mode: Import selected scene document directly as Turn 1 (or multi-turn transcript) without calling AI
    if (mode === "import_narrative" && targetSource && targetSource.content.trim()) {
      const rawContent = targetSource.content.trim();
      syncCompanionsMentionedInText(rawContent);
      const { messages: parsedTurns } = parseExternalChatFile(targetSource.name, rawContent);

      if (parsedTurns.length > 1) {
        const importedMsgs: Message[] = parsedTurns.map((pm, idx) => {
          const isUserRole =
            pm.speaker.toLowerCase().includes("user") ||
            pm.speaker.toLowerCase().includes("player");
          const turnProse = pm.content.trim();
          const nyxComm = !isUserRole
            ? synthesizeContextualNyxCommentary({
                icProse: turnProse,
                latestUserText: "",
                userNickname: pcName,
                extraSpicyMode: Boolean(activeProject.extraSpicyMode),
                activeAuthorString: activeProject.creatorNames || "Master Literary",
                turnIndex: idx + 1
              })
            : undefined;
          return {
            id: `msg-imp-${Date.now()}-${idx}`,
            role: isUserRole ? "user" : "nyx",
            content: turnProse,
            nyxCommentary: nyxComm,
            timestamp: pm.timestamp || new Date().toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" }),
            projectId: activeProject.id,
            turnHeader: idx === 0 ? `Imported Chronicle · ${targetSource.name}` : undefined,
            tokensUsed: Math.max(1, Math.round(turnProse.length / 3.8))
          };
        });
        setMessages(importedMsgs);
        showToast("Chronicle Scene Imported", `Imported ${importedMsgs.length} turns from "${targetSource.name}".`, "success");
        return;
      }

      // Import as single Storyteller Opening Turn 1
      const passage = rawContent.length > 6000 ? rawContent.slice(-6000) : rawContent;
      const nyxCommentary = synthesizeContextualNyxCommentary({
        icProse: passage,
        latestUserText: `Imported opening scene from ${targetSource.name}`,
        userNickname: pcName,
        extraSpicyMode: Boolean(activeProject.extraSpicyMode),
        activeAuthorString: activeProject.creatorNames || "Master Literary",
        turnIndex: 1
      });
      const timestamp = new Date().toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
      const tokensUsed = Math.max(1, Math.round(passage.length / 3.8));
      const initialVersion: MessageVersion = {
        id: `ver-${Date.now()}`,
        content: passage,
        nyxCommentary,
        timestamp,
        tokensUsed,
        modelUsed: selectedModel,
        thinkingLevel
      };
      const nyxMsg: Message = {
        id: `msg-${Date.now()}-nyx`,
        role: "nyx",
        content: passage,
        nyxCommentary,
        timestamp,
        tokensUsed,
        projectId: activeProject.id,
        versions: [initialVersion],
        activeVersionIndex: 0,
        turnHeader: `Opening Scene · ${targetSource.name.replace(/\.[^/.]+$/, "")}`,
        modelUsed: selectedModel,
        thinkingLevel
      };
      appendMessage(nyxMsg);
      showToast("Scene Imported as Turn 1", `Established Turn 1 directly from "${targetSource.name}".`, "success");
      return;
    }

    // Build synthetic seed prompt for the Storyteller (NEVER persisted as a user message in the log)
    let seedInstruction = "";
    let computedTurnHeader = options?.headerTitle
      ? `Turn 1 · ${options.headerTitle} (${loc})`
      : `Opening Scene · ${loc} (${tod})`;

    if (mode === "continue_narrative" && targetSource && targetSource.content.trim()) {
      const tailExcerpt = targetSource.content.trim().slice(-3500);
      syncCompanionsMentionedInText(tailExcerpt);
      computedTurnHeader = `Scene Continuation · From "${targetSource.name.replace(/\.[^/.]+$/, "")}"`;
      seedInstruction = `Establish Turn 1 of "${activeProject.name}" as a seamless, direct in-character narrative continuation picking up immediately where the attached narrative document "${targetSource.name}" leaves off.\n\nFINAL PASSAGE OF "${targetSource.name}" TO CONTINUE FROM:\n"""\n${tailExcerpt}\n"""\n\nPresent Characters in Scene: ${
        presentNames.length > 0 ? presentNames.join(", ") : "Characters present in the passage above"
      }.\n${sit ? `Additional Directorial Note: ${sit}\n` : ""}Advance the scene naturally in-character while preserving 100% strict player agency for ${pcName}.`;
    } else if (mode === "director" || mode === "hook") {
      seedInstruction = `Establish Turn 1 (the opening in-character scene) for "${activeProject.name}".\n- Location: ${loc}\n- Time of Day: ${tod}\n- Present Companions / NPCs in Scene: ${
        presentNames.length > 0 ? presentNames.join(", ") : "None specified (focus on environment and active lore cast)"
      }\n- Opening Situation & Atmosphere: ${
        sit || `Introduce the immediate atmosphere, sensory details, and opening interaction around ${pcName}.`
      }\nWrite rich, in-character narrative prose and natural companion dialogue while preserving 100% strict player agency for ${pcName}.`;
    } else {
      seedInstruction = `Establish Turn 1 (the opening in-character scene) for "${activeProject.name}" set in ${
        activeProject.setting || "our world"
      }. Present Companions in Scene: ${
        presentNames.length > 0 ? presentNames.join(", ") : "Active campaign cast"
      }. Introduce the immediate sensory atmosphere, setting grounding, and initial character dynamics around ${pcName} without speaking or acting for ${pcName}.`;
    }

    const ephemeralSeedMsg: Message = {
      id: "msg-opening-seed-ephemeral",
      role: "user",
      content: seedInstruction,
      timestamp: new Date().toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" }),
      projectId: activeProject.id
    };

    setIsGenerating(true);
    const controller = new AbortController();
    abortControllerRef.current = controller;
    const reqStartMs = Date.now();

    try {
      const payload = {
        ...buildChatPayload([ephemeralSeedMsg]),
        characters: effectiveChars,
        isOpeningScene: true,
        openingSceneDirective: {
          mode,
          location: loc,
          timeOfDay: tod,
          situation: sit,
          presentCharacterNames: presentNames,
          sourceDocumentId: targetSource?.id,
          sourceDocumentTitle: targetSource?.name
        }
      };

      const data = await safeFetchJson<any>("/api/chat", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
        signal: controller.signal
      });
      const turnDurationMs = typeof data.durationMs === "number" ? data.durationMs : Date.now() - reqStartMs;

      const rawReplyContent = data.reply || data.text || data.content || "";
      const splitResult = splitNarrativeAndNyxCommentary(rawReplyContent);
      const replyContent = splitResult.icProse || rawReplyContent;
      const nyxCommentary =
        (typeof data.nyxCommentary === "string" && data.nyxCommentary.trim()) ||
        (splitResult.nyxCommentary && splitResult.nyxCommentary.trim()) ||
        synthesizeContextualNyxCommentary({
          icProse: replyContent,
          latestUserText: seedInstruction,
          userNickname: pcName,
          extraSpicyMode: Boolean(activeProject.extraSpicyMode),
          activeAuthorString: activeProject.creatorNames || "Master Literary",
          turnIndex: 1
        });

      const chainOfThought = data.chainOfThought || data.thinking || "";
      const tokenBreakdown = data.tokenBreakdown || undefined;
      const tokensUsed =
        data.tokensUsed ||
        tokenBreakdown?.totalTokens ||
        Math.round(replyContent.length / 3.8) + 450;

      const contextSnapshot: string[] = Array.isArray(data.contextEntities)
        ? data.contextEntities
        : [
            ...liveLoreContext.pcEntities.map((c) => `${c.name} (PC)`),
            ...presentCompanions.map((c) => `${c.name} (100%)`)
          ];

      const groundedSources = Array.isArray(data.groundedSources) ? data.groundedSources : undefined;

      const timestamp = new Date().toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
      const initialVersion: MessageVersion = {
        id: `ver-${Date.now()}`,
        content: replyContent,
        nyxCommentary,
        timestamp,
        chainOfThought,
        tokensUsed,
        tokenBreakdown,
        contextEntities: contextSnapshot,
        groundedSources,
        modelUsed: data.modelUsed || selectedModel,
        thinkingLevel,
        durationMs: turnDurationMs
      };

      const nyxMsg: Message = {
        id: `msg-${Date.now()}-nyx`,
        role: "nyx",
        content: replyContent,
        nyxCommentary,
        timestamp,
        chainOfThought,
        tokensUsed,
        tokenBreakdown,
        contextEntities: contextSnapshot,
        groundedSources,
        projectId: activeProject.id,
        versions: [initialVersion],
        activeVersionIndex: 0,
        turnHeader: data.turnHeader || computedTurnHeader,
        modelUsed: data.modelUsed || selectedModel,
        thinkingLevel,
        durationMs: turnDurationMs
      };

      appendMessage(nyxMsg);
      if (data.unavailableModels && typeof data.unavailableModels === "object") {
        setUnavailableModels(data.unavailableModels);
      }
      syncIndexedSourcesFromTurn(data.indexedSources);
      updateActiveProject({ turnHeader: computedTurnHeader });
    } catch (err: any) {
      if (err?.message !== "Operation cancelled by user") {
        showToast("Opening Scene Error", err?.message || "Failed to generate opening scene.", "error");
      }
    } finally {
      setIsGenerating(false);
      abortControllerRef.current = null;
    }
  };

  return (
    <div className="flex-1 w-full min-w-0 flex flex-col h-full bg-[#090d16] overflow-hidden">
      {/* Desktop Sub-header Workspace Toolbar */}
      <div className="w-full hidden md:flex flex-wrap items-center justify-between gap-4 px-6 py-2.5 border-b border-slate-800/80 bg-[#0f172a]/70 shrink-0">
        {/* Left: Campaign Breadcrumb & Author Voice Metadata */}
        <div className="flex items-center gap-2 text-xs text-slate-400 min-w-0">
          <span className="font-semibold text-slate-100 truncate">{activeProject.name}</span>
          <span aria-hidden="true">·</span>
          <span className="truncate">{activeProject.setting || "Custom World"}</span>
          <span aria-hidden="true">·</span>
          <button
            type="button"
            onClick={() => setActiveView("narrative")}
            className="text-violet-400 hover:text-violet-300 truncate cursor-pointer"
            title="Configure Author Voice & Narrative Directives"
          >
            Voice: {activeProject.creatorNames || "Master Literary"}
          </button>
          <span aria-hidden="true">·</span>
          <button
            type="button"
            onClick={() => openRightDrawerWithTab("context")}
            className="font-mono-tabular text-slate-300 hover:text-violet-300 cursor-pointer"
            title="Inspect Active Context Window & RAG Anchors"
          >
            {liveLoreContext.allActiveContextLore.length} active lore · ~{formatTokens(liveLoreContext.estimatedTokens.total)} ctx tokens
          </button>
        </div>

        {/* Right: Single-line Utility Actions */}
        <div className="flex items-center gap-2 shrink-0">
          {/* Extra Spicy Toggle */}
          <button
            type="button"
            onClick={() => {
              const nextVal = !activeProject.extraSpicyMode;
              updateActiveProject({ extraSpicyMode: nextVal });
              showToast(
                nextVal ? "Extra Spicy Mode: ON" : "Extra Spicy Mode: OFF",
                nextVal
                  ? "Unlocks bold romantic & sensual tension in IC prose and dials up Nyx's unfiltered Live OOC commentary."
                  : "Returned to standard campaign romance & heat calibration.",
                "info"
              );
            }}
            className={`px-2.5 py-1.5 rounded-lg border text-xs font-medium flex items-center gap-1.5 transition-colors cursor-pointer whitespace-nowrap ${
              activeProject.extraSpicyMode
                ? "bg-rose-600/20 border-rose-500/50 text-rose-200"
                : "bg-slate-900 border-slate-800 text-slate-400 hover:text-slate-200"
            }`}
            title="Toggle Extra Spicy Mode (Controls romantic/sensual heat in IC story prose and Nyx's Live OOC commentary)"
          >
            <Flame size={13} className={activeProject.extraSpicyMode ? "text-rose-400" : "text-slate-500"} />
            <span>Extra Spicy: {activeProject.extraSpicyMode ? "ON" : "OFF"}</span>
          </button>

          {/* Font Scale Selector */}
          <div className="flex items-center gap-0.5 p-0.5 bg-slate-900 border border-slate-800 rounded-lg">
            {(["sm", "base", "lg", "xl"] as const).map((sz) => (
              <button
                key={sz}
                type="button"
                onClick={() => updateActiveProject({ narrativeFontSize: sz })}
                className={`px-2 py-1 text-[11px] rounded font-medium transition-colors cursor-pointer ${
                  fontSizeKey === sz
                    ? "bg-slate-800 text-slate-100"
                    : "text-slate-400 hover:text-slate-200"
                }`}
              >
                {sz.toUpperCase()}
              </button>
            ))}
          </div>

          <button
            type="button"
            onClick={() => setIsSearchOpen((prev) => !prev)}
            className={`px-2.5 py-1.5 rounded-lg border text-xs flex items-center gap-1.5 transition-colors cursor-pointer whitespace-nowrap ${
              isSearchOpen || searchQuery
                ? "bg-violet-600/20 border-violet-500/40 text-violet-200"
                : "bg-slate-900 border-slate-800 text-slate-300 hover:text-white"
            }`}
          >
            <Search size={13} />
            <span>Search</span>
          </button>

          <label className="px-2.5 py-1.5 rounded-lg bg-slate-900 hover:bg-slate-800 border border-slate-800 text-xs text-slate-300 flex items-center gap-1.5 transition-colors cursor-pointer whitespace-nowrap">
            <Upload size={13} />
            <span>Import Log</span>
            <input
              type="file"
              accept=".json,.txt,.md,.html,.htm"
              onChange={handleImportTranscriptFile}
              className="hidden"
            />
          </label>

          {messages.length > 0 && (
            <button
              type="button"
              onClick={handleExportMarkdown}
              className="px-2.5 py-1.5 rounded-lg bg-slate-900 hover:bg-slate-800 border border-slate-800 text-xs text-slate-300 flex items-center gap-1.5 transition-colors cursor-pointer whitespace-nowrap"
            >
              <Download size={13} />
              <span>Export MD</span>
            </button>
          )}

          {messages.length > 0 && (
            <button
              type="button"
              onClick={() =>
                confirmClearLog
                  ? (clearAdventureLog(), setConfirmClearLog(false))
                  : setConfirmClearLog(true)
              }
              onMouseLeave={() => setConfirmClearLog(false)}
              className={`px-2.5 py-1.5 rounded-lg border text-xs transition-colors cursor-pointer whitespace-nowrap ${
                confirmClearLog
                  ? "bg-red-600 border-red-500 text-white"
                  : "bg-slate-900 border-slate-800 text-slate-400 hover:text-red-400"
              }`}
            >
              {confirmClearLog ? "Confirm Clear?" : "Clear"}
            </button>
          )}

          <button
            type="button"
            onClick={() => setIsRightDrawerOpen((prev) => !prev)}
            className={`px-2.5 py-1.5 rounded-lg border text-xs flex items-center gap-1.5 transition-colors cursor-pointer whitespace-nowrap ${
              isRightDrawerOpen
                ? "bg-violet-600/20 border-violet-500/40 text-violet-200"
                : "bg-slate-900 border-slate-800 text-slate-300 hover:text-white"
            }`}
            title="Toggle Right Context Drawer (Nyx OOC, Scene Roster, Token HUD)"
          >
            {isRightDrawerOpen ? <PanelRightClose size={14} /> : <PanelRightOpen size={14} />}
            <span>Studio Drawer</span>
          </button>
        </div>
      </div>

      {/* Mobile-Only Clean 1-Row Sub-header */}
      <div className="w-full flex md:hidden items-center justify-between px-3 py-2 border-b border-slate-800/80 bg-[#0f172a]/95 shrink-0 gap-2">
        <div className="flex items-center gap-1.5 min-w-0">
          <span className="font-semibold text-slate-100 text-xs truncate max-w-[140px]">
            {activeProject.name}
          </span>
          <span className="text-slate-600">·</span>
          <span className="text-[11px] text-slate-400 font-mono-tabular shrink-0">
            Turn {messages.length}
          </span>
        </div>

        <div className="flex items-center gap-1.5 shrink-0">
          {/* Mobile Extra Spicy Button */}
          <button
            type="button"
            onClick={() => {
              const nextVal = !activeProject.extraSpicyMode;
              updateActiveProject({ extraSpicyMode: nextVal });
              showToast(
                nextVal ? "Extra Spicy: ON" : "Extra Spicy: OFF",
                nextVal ? "Romantic & sensual heat enabled." : "Standard calibration.",
                "info"
              );
            }}
            className={`px-2 py-1 rounded-lg border text-[11px] font-semibold flex items-center gap-1 transition-colors cursor-pointer ${
              activeProject.extraSpicyMode
                ? "bg-rose-600/20 border-rose-500/60 text-rose-300"
                : "bg-slate-900 border-slate-800 text-slate-400"
            }`}
            title="Toggle Extra Spicy Mode"
          >
            <Flame
              size={12}
              className={activeProject.extraSpicyMode ? "text-rose-400 fill-rose-500/30" : "text-slate-500"}
            />
            <span>{activeProject.extraSpicyMode ? "Spicy ON" : "Spicy OFF"}</span>
          </button>

          {/* Mobile Search Button */}
          <button
            type="button"
            onClick={() => setIsSearchOpen((prev) => !prev)}
            className={`p-1.5 rounded-lg border text-xs transition-colors cursor-pointer ${
              isSearchOpen || searchQuery
                ? "bg-violet-600/20 border-violet-500/50 text-violet-200"
                : "bg-slate-900 border-slate-800 text-slate-400"
            }`}
            title="Search Chronicle"
          >
            <Search size={13} />
          </button>

          {/* Mobile Quick Tune Sheet Opener */}
          <button
            type="button"
            onClick={() => setIsMobileTuneOpen(true)}
            className="px-2 py-1 rounded-lg bg-slate-900 hover:bg-slate-800 border border-slate-800 text-slate-300 flex items-center gap-1 text-[11px] cursor-pointer"
            title="Quick Tune & Settings"
          >
            <SlidersHorizontal size={13} className="text-violet-400" />
            <span className="font-medium">Tune</span>
          </button>
        </div>
      </div>

      {/* Collapsible Search Bar */}
      {isSearchOpen && (
        <div className="px-6 py-2.5 bg-slate-900/90 border-b border-slate-800 flex items-center gap-3">
          <Search size={14} className="text-slate-400 shrink-0" />
          <input
            type="text"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Filter narrative turns by keyword, character name, or episode header..."
            className="flex-1 bg-transparent text-xs text-slate-100 placeholder-slate-500 outline-none"
            autoFocus
          />
          {searchQuery && (
            <span className="text-xs text-slate-400 font-mono-tabular">
              {filteredMessages.length} of {messages.length} turns
            </span>
          )}
          <button
            type="button"
            onClick={() => {
              setSearchQuery("");
              setIsSearchOpen(false);
            }}
            className="text-xs text-slate-400 hover:text-slate-200 cursor-pointer"
          >
            Close
          </button>
        </div>
      )}

      {/* Main Narrative Turn Stream */}
      <div
        ref={narrativeScrollContainerRef}
        className="flex-1 w-full overflow-y-auto [overflow-anchor:none] px-2.5 sm:px-6 lg:px-8 py-3.5 sm:py-6"
      >
        <div className="w-full max-w-none space-y-4 sm:space-y-6">
          {filteredMessages.length === 0 ? (
            <div className="my-6 sm:my-10 p-5 sm:p-7 rounded-2xl border border-slate-800/90 bg-[#0f172a]/70 space-y-6 max-w-4xl mx-auto">
              {/* Header & Instant 1-Click Launch Bar */}
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pb-4 border-b border-slate-800/80">
                <div className="space-y-1 text-left">
                  <h2 className="text-lg sm:text-xl font-bold text-slate-100 font-display">
                    {searchQuery ? "No Matching Turns Found" : `Start Scene — "${activeProject.name}"`}
                  </h2>
                  <p className="text-xs sm:text-sm text-slate-400 leading-relaxed">
                    {searchQuery
                      ? `No turns matched "${searchQuery}". Clear the search filter to view the full adventure chronicle.`
                      : `${activeProject.setting || "Custom World"} · ${
                          selectedModel === "gemini-4-hydrogen"
                            ? "Gemini 4.0 Hydrogen"
                            : selectedModel === "gemini-4-neon"
                              ? "Gemini 4.0 Neon"
                              : selectedModel === "gemini-3.5-flash"
                                ? "Gemini 3.5 Flash"
                                : "Gemini 3.8 Flash"
                        } (${thinkingLevel} reasoning) · Generates Turn 1 directly as a Storyteller narrative turn.`}
                  </p>
                </div>

                {!searchQuery && (
                  <div className="flex flex-wrap items-center gap-2 shrink-0">
                    <button
                      type="button"
                      disabled={isGenerating}
                      onClick={() => handleLaunchOpeningScene({ mode: "instant" })}
                      className="px-4 py-2.5 rounded-xl bg-violet-600 hover:bg-violet-500 disabled:opacity-50 text-white text-xs font-semibold flex items-center gap-1.5 transition-colors cursor-pointer whitespace-nowrap shadow-sm"
                    >
                      {isGenerating ? (
                        <Loader2 size={14} className="animate-spin" />
                      ) : (
                        <Play size={14} className="fill-current" />
                      )}
                      <span>Instant 1-Click Start</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => setActiveView("codex")}
                      className="px-3.5 py-2.5 rounded-xl bg-slate-900 hover:bg-slate-800 border border-slate-800 text-slate-200 text-xs font-medium flex items-center gap-1.5 transition-colors cursor-pointer whitespace-nowrap"
                    >
                      <BookOpen size={13} className="text-violet-400" />
                      <span>Lore Codex ({characters.length})</span>
                    </button>
                  </div>
                )}
              </div>

              {!searchQuery && (
                <>
                  {/* Opening Studio AI Model & Reasoning Bar (Shared by Scene Director, AI Opening Hooks & Import/Continue) */}
                  <div className="p-2.5 sm:p-3 rounded-xl bg-slate-950/90 border border-slate-800/90 flex flex-wrap items-center justify-between gap-2.5">
                    <div className="flex flex-wrap items-center gap-2">
                      {/* Sleek Segmented Pill: Model | 3.5 | 3.8 | H | Ar */}
                      <div className="flex items-center gap-0.5 p-0.5 bg-slate-900 border border-slate-800 rounded-lg">
                        <span className="px-2.5 py-1 text-xs font-semibold text-slate-400 border-r border-slate-800/80 select-none">
                          Model
                        </span>
                        {STORYTELLER_MODEL_OPTIONS.map((opt) => {
                          const unavail = effectiveUnavailableModels[opt.id];
                          const isDisabled = Boolean(unavail);
                          const isSelected = !isDisabled && selectedModel === opt.id;
                          return (
                            <button
                              key={opt.id}
                              type="button"
                              disabled={isDisabled}
                              onClick={() => {
                                if (!isDisabled) {
                                  updateActiveProject({ selectedModel: opt.id });
                                }
                              }}
                              className={`px-2.5 py-1 rounded-md text-xs font-semibold transition-colors whitespace-nowrap ${
                                isDisabled
                                  ? "opacity-35 text-slate-600 bg-slate-900/30 line-through decoration-slate-600 cursor-not-allowed"
                                  : isSelected
                                    ? "bg-violet-600 text-white cursor-pointer"
                                    : "text-slate-400 hover:text-slate-200 cursor-pointer"
                              }`}
                              title={
                                isDisabled
                                  ? `Unavailable — ${unavail.reason}`
                                  : `${opt.fullName} (${opt.id}) — Used for Scene Director, AI Opening Hooks & Scene Continuation`
                              }
                            >
                              {opt.label}
                            </button>
                          );
                        })}
                      </div>

                      {/* Reasoning Depth Segmented Control */}
                      <div className="flex items-center gap-0.5 p-0.5 bg-slate-900 border border-slate-800 rounded-lg">
                        {(["Low", "Medium", "High"] as const).map((lvl) => (
                          <button
                            key={lvl}
                            type="button"
                            onClick={() => updateActiveProject({ thinkingLevel: lvl })}
                            className={`px-2 py-1 rounded-md text-xs font-medium transition-colors cursor-pointer whitespace-nowrap ${
                              thinkingLevel === lvl
                                ? "bg-slate-800 text-slate-100"
                                : "text-slate-400 hover:text-slate-200"
                            }`}
                          >
                            {lvl}
                          </button>
                        ))}
                      </div>

                      {/* Extra Spicy Toggle for Scene Director, AI Opening Hooks & Import/Continue */}
                      <button
                        type="button"
                        onClick={() => {
                          const nextVal = !activeProject.extraSpicyMode;
                          updateActiveProject({ extraSpicyMode: nextVal });
                          showToast(
                            nextVal ? "Extra Spicy Mode: ON" : "Extra Spicy Mode: OFF",
                            nextVal
                              ? "Bold romance, heat & unfiltered Nyx spice unlocked for Scene Director, AI Hooks, and Storyteller."
                              : "Standard campaign heat calibration restored.",
                            "info"
                          );
                        }}
                        className={`px-2.5 py-1.5 rounded-lg border text-xs font-semibold flex items-center gap-1.5 transition-colors cursor-pointer whitespace-nowrap ${
                          activeProject.extraSpicyMode
                            ? "bg-rose-600/25 border-rose-500/60 text-rose-200"
                            : "bg-slate-900 border-slate-800 text-slate-400 hover:text-slate-200"
                        }`}
                        title="Toggle Extra Spicy Mode for Scene Director, AI Opening Hooks & Import/Continue"
                      >
                        <Flame
                          size={13}
                          className={activeProject.extraSpicyMode ? "text-rose-400" : "text-slate-500"}
                        />
                        <span>Extra Spicy: {activeProject.extraSpicyMode ? "ON" : "OFF"}</span>
                      </button>
                    </div>
                  </div>

                  {/* Mode Selector Tabs */}
                  <div className="flex flex-wrap items-center gap-1.5 p-1 bg-slate-950/90 border border-slate-800/90 rounded-xl">
                    <button
                      type="button"
                      onClick={() => setOpeningStudioTab("director")}
                      className={`flex-1 min-w-[130px] px-3 py-2 rounded-lg text-xs font-semibold flex items-center justify-center gap-1.5 transition-colors cursor-pointer whitespace-nowrap ${
                        openingStudioTab === "director"
                          ? "bg-violet-600 text-white"
                          : "text-slate-400 hover:text-slate-200"
                      }`}
                    >
                      <Compass size={13} />
                      <span>Scene Director</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setOpeningStudioTab("hooks");
                        if (openingHooks.length === 0 && !isGeneratingHooks) {
                          handleGenerateOpeningHooks();
                        }
                      }}
                      className={`flex-1 min-w-[130px] px-3 py-2 rounded-lg text-xs font-semibold flex items-center justify-center gap-1.5 transition-colors cursor-pointer whitespace-nowrap ${
                        openingStudioTab === "hooks"
                          ? "bg-violet-600 text-white"
                          : "text-slate-400 hover:text-slate-200"
                      }`}
                    >
                      <Sparkles size={13} />
                      <span>AI Opening Hooks</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => setOpeningStudioTab("continue")}
                      className={`flex-1 min-w-[150px] px-3 py-2 rounded-lg text-xs font-semibold flex items-center justify-center gap-1.5 transition-colors cursor-pointer whitespace-nowrap ${
                        openingStudioTab === "continue"
                          ? "bg-violet-600 text-white"
                          : "text-slate-400 hover:text-slate-200"
                      }`}
                    >
                      <FileText size={13} />
                      <span>Import / Continue Scene ({availableSceneSources.length})</span>
                    </button>
                  </div>

                  {/* TAB 1: INTERACTIVE SCENE DIRECTOR */}
                  {openingStudioTab === "director" && (
                    <div className="space-y-4 text-left bg-slate-950/60 border border-slate-800/80 rounded-xl p-4 sm:p-5">
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                        <div className="space-y-1.5">
                          <label className="text-[11px] font-semibold text-slate-300 flex items-center gap-1.5">
                            <MapPin size={12} className="text-violet-400" />
                            <span>Opening Location</span>
                          </label>
                          <input
                            type="text"
                            value={sceneLocation}
                            onChange={(e) => setSceneLocation(e.target.value)}
                            placeholder={activeProject.setting || "e.g., Main Common Room, Private Study, Downtown..."}
                            className="w-full bg-slate-900 border border-slate-800 rounded-lg px-3 py-2 text-xs text-slate-100 placeholder-slate-500 outline-none focus:border-violet-500"
                          />
                        </div>

                        <div className="space-y-1.5">
                          <label className="text-[11px] font-semibold text-slate-300 flex items-center gap-1.5">
                            <Clock size={12} className="text-violet-400" />
                            <span>Time of Day</span>
                          </label>
                          <div className="grid grid-cols-4 gap-1.5">
                            {["Early Morning", "Midday", "Dusk", "Late Night"].map((tod) => (
                              <button
                                key={tod}
                                type="button"
                                onClick={() => setSceneTimeOfDay(tod)}
                                className={`px-2 py-2 rounded-lg text-[11px] font-medium border transition-colors cursor-pointer truncate ${
                                  sceneTimeOfDay === tod
                                    ? "bg-violet-600/25 border-violet-500 text-violet-100"
                                    : "bg-slate-900 border-slate-800 text-slate-400 hover:text-slate-200"
                                }`}
                              >
                                {tod}
                              </button>
                            ))}
                          </div>
                        </div>
                      </div>

                      {/* Companion / NPC Quick Mention for Opening Scene */}
                      {nonPcCompanions.length > 0 && (
                        <div className="space-y-2">
                          <div className="flex items-center justify-between gap-2">
                            <label className="text-[11px] font-semibold text-slate-300 flex items-center gap-1.5">
                              <Users size={12} className="text-violet-400" />
                              <span>Include Cast in Opening Scene Direction</span>
                            </label>
                          </div>

                          <div className="flex flex-wrap gap-1.5">
                            {nonPcCompanions.map((comp) => {
                              const mentioned = sceneSituation
                                .toLowerCase()
                                .includes(comp.name.toLowerCase());
                              return (
                                <button
                                  key={comp.id}
                                  type="button"
                                  onClick={() => {
                                    setSceneSituation((prev) => {
                                      if (prev.toLowerCase().includes(comp.name.toLowerCase())) {
                                        return prev;
                                      }
                                      return prev.trim()
                                        ? `${prev.trim()} (${comp.name} present in Scene)`
                                        : `${comp.name} is present in the Scene.`;
                                    });
                                  }}
                                  className={`px-2.5 py-1.5 rounded-lg text-xs font-medium border flex items-center gap-1.5 transition-colors cursor-pointer ${
                                    mentioned
                                      ? "bg-violet-600/25 border-violet-500 text-violet-100"
                                      : "bg-slate-900/90 border-slate-800 text-slate-400 hover:text-slate-200"
                                  }`}
                                >
                                  <span>{comp.name}</span>
                                  {comp.role && (
                                    <span className="text-[10px] text-slate-400">· {comp.role}</span>
                                  )}
                                </button>
                              );
                            })}
                          </div>
                        </div>
                      )}

                      {/* Initial Situation / Mood Input */}
                      <div className="space-y-1.5">
                        <label className="text-[11px] font-semibold text-slate-300">
                          Initial Situation, Mood, or Opening Direction (Optional)
                        </label>
                        <textarea
                          rows={2}
                          value={sceneSituation}
                          onChange={(e) => setSceneSituation(e.target.value)}
                          placeholder="Describe the starting atmosphere, activity, or tension you want the Storyteller to establish in Turn 1..."
                          className="w-full bg-slate-900 border border-slate-800 rounded-lg px-3 py-2 text-xs text-slate-100 placeholder-slate-500 outline-none focus:border-violet-500 resize-y"
                        />
                      </div>

                      <div className="flex items-center justify-end pt-1">
                        <button
                          type="button"
                          disabled={isGenerating}
                          onClick={() => handleLaunchOpeningScene({ mode: "director" })}
                          className="px-4 py-2.5 rounded-xl bg-violet-600 hover:bg-violet-500 disabled:opacity-50 text-white text-xs font-semibold flex items-center gap-1.5 transition-colors cursor-pointer"
                        >
                          {isGenerating ? (
                            <Loader2 size={14} className="animate-spin" />
                          ) : (
                            <Play size={14} className="fill-current" />
                          )}
                          <span>Generate Directed Opening Scene (Turn 1)</span>
                        </button>
                      </div>
                    </div>
                  )}

                  {/* TAB 2: GUIDED AI HOOK BUILDER */}
                  {openingStudioTab === "hooks" && (
                    <div className="space-y-3.5 text-left bg-slate-950/60 border border-slate-800/80 rounded-xl p-4 sm:p-5">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div>
                          <h3 className="text-xs font-semibold text-slate-200">
                            Lore-Grounded Opening Scene Hooks
                          </h3>
                          <p className="text-[11px] text-slate-400">
                            Synthesized from your campaign Lore, Attached Profiles, and Attached Narratives.
                          </p>
                        </div>
                        <button
                          type="button"
                          disabled={isGeneratingHooks}
                          onClick={() => handleGenerateOpeningHooks()}
                          className="px-3 py-1.5 rounded-lg bg-slate-900 hover:bg-slate-800 border border-slate-700 text-xs text-violet-300 font-medium flex items-center gap-1.5 transition-colors cursor-pointer disabled:opacity-50"
                        >
                          <RotateCcw size={12} className={isGeneratingHooks ? "animate-spin" : ""} />
                          <span>
                            {isGeneratingHooks
                              ? "Synthesizing..."
                              : `Refresh 3 Hooks (${
                                  STORYTELLER_MODEL_OPTIONS.find((m) => m.id === selectedModel)?.label || "AI"
                                })`}
                          </span>
                        </button>
                      </div>

                      {isGeneratingHooks ? (
                        <div className="py-8 text-center text-xs text-slate-400 flex items-center justify-center gap-2">
                          <Loader2 size={15} className="animate-spin text-violet-400" />
                          <span>Synthesizing 3 grounded opening hooks from your campaign lore...</span>
                        </div>
                      ) : (
                        <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
                          {openingHooks.map((hook) => (
                            <div
                              key={hook.id}
                              className="p-3.5 rounded-xl bg-slate-900/90 border border-slate-800 flex flex-col justify-between gap-3"
                            >
                              <div className="space-y-2">
                                <div className="text-xs font-bold text-slate-100">{hook.title}</div>
                                <div className="text-[11px] text-violet-300 font-mono">
                                  {hook.location} · {hook.timeOfDay}
                                </div>
                                <p className="text-xs text-slate-300 leading-relaxed">{hook.situation}</p>
                                {hook.presentCharacterNames.length > 0 && (
                                  <div className="text-[11px] text-slate-400">
                                    <span className="text-slate-500">Present:</span>{" "}
                                    {hook.presentCharacterNames.join(", ")}
                                  </div>
                                )}
                                <div className="text-[10px] text-slate-500 truncate">
                                  Source: {hook.sourceCitation}
                                </div>
                              </div>

                              <div className="flex items-center gap-1.5 pt-2 border-t border-slate-800/80">
                                <button
                                  type="button"
                                  disabled={isGenerating}
                                  onClick={() => handleApplyHookToDirector(hook, false)}
                                  className="flex-1 px-2.5 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-200 text-[11px] font-medium transition-colors cursor-pointer text-center"
                                >
                                  Customize
                                </button>
                                <button
                                  type="button"
                                  disabled={isGenerating}
                                  onClick={() => handleApplyHookToDirector(hook, true)}
                                  className="flex-1 px-2.5 py-1.5 rounded-lg bg-violet-600 hover:bg-violet-500 text-white text-[11px] font-semibold transition-colors cursor-pointer text-center"
                                >
                                  Launch Turn 1
                                </button>
                              </div>
                            </div>
                          ))}
                        </div>
                      )}
                    </div>
                  )}

                  {/* TAB 3: IMPORT / CONTINUE FROM ATTACHED NARRATIVE OR NEW FILE / DRIVE PICKER */}
                  {openingStudioTab === "continue" && (
                    <div className="space-y-4 text-left bg-slate-950/60 border border-slate-800/80 rounded-xl p-4 sm:p-5">
                      {/* Direct Scene File Importer (Google Drive Picker + Local Uploader) */}
                      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-3.5 border-b border-slate-800/80">
                        <div>
                          <h3 className="text-xs font-semibold text-slate-200">
                            Import or Continue from a Scene Document
                          </h3>
                          <p className="text-[11px] text-slate-400">
                            Pick a Google Doc or upload a scene file (.txt, .md, .docx, .pdf, .json) to directly import or continue from where it leaves off.
                          </p>
                        </div>

                        <div className="flex flex-wrap items-center gap-2 shrink-0">
                          <GooglePickerButton
                            googleToken={googleAccessToken}
                            onGoogleSignIn={connectGoogleWorkspace}
                            onFilesPicked={handleSceneDriveFilesPicked}
                            onShowToast={showToast}
                            mode="all"
                            label="Pick Scene from Drive"
                            buttonSize="sm"
                          />
                          <button
                            type="button"
                            disabled={isUploadingSceneFile}
                            onClick={() => sceneFileInputRef.current?.click()}
                            className="px-3 py-1.5 rounded-lg bg-slate-900 hover:bg-slate-800 border border-slate-700 text-xs text-slate-200 font-medium flex items-center gap-1.5 transition-colors cursor-pointer whitespace-nowrap disabled:opacity-50"
                          >
                            {isUploadingSceneFile ? (
                              <Loader2 size={13} className="animate-spin text-violet-400" />
                            ) : (
                              <Upload size={13} className="text-violet-400" />
                            )}
                            <span>Upload Scene File</span>
                          </button>
                          <input
                            ref={sceneFileInputRef}
                            type="file"
                            accept=".txt,.md,.json,.pdf,.docx,.doc,.csv,*/*"
                            onChange={handleSceneLocalFileUpload}
                            className="hidden"
                          />
                        </div>
                      </div>

                      {availableSceneSources.length === 0 ? (
                        <div className="py-6 text-center text-xs text-slate-400">
                          No scene documents attached yet. Use <strong>Pick Scene from Drive</strong> or <strong>Upload Scene File</strong> above to import a scene directly.
                        </div>
                      ) : (
                        <div className="space-y-3">
                          <div className="space-y-1.5">
                            <label className="text-[11px] font-semibold text-slate-300">
                              Select Attached Narrative or Imported Scene ({availableSceneSources.length} available)
                            </label>
                            <select
                              value={activeNarrativeSource?.id || ""}
                              onChange={(e) => setSelectedNarrativeSourceId(e.target.value)}
                              className="w-full bg-slate-900 border border-slate-800 rounded-lg px-3 py-2 text-xs text-slate-100 outline-none focus:border-violet-500"
                            >
                              {availableSceneSources.map((src) => (
                                <option key={src.id} value={src.id}>
                                  {src.name} ({src.category === "narrative" ? "Narrative Scene" : "Campaign Doc"} · {formatTokens(Math.round((src.content?.length || 0) / 3.8))} tok)
                                </option>
                              ))}
                            </select>
                          </div>

                          {activeNarrativeSource && (
                            <div className="p-3 rounded-lg bg-slate-900/90 border border-slate-800 space-y-1.5">
                              <div className="flex items-center justify-between text-[11px] text-slate-400">
                                <span className="font-semibold text-slate-300 truncate">
                                  Ending Excerpt Preview — {activeNarrativeSource.name}
                                </span>
                                <span className="font-mono-tabular shrink-0">
                                  {formatTokens(Math.round((activeNarrativeSource.content?.length || 0) / 3.8))} tokens
                                </span>
                              </div>
                              <p className="text-xs text-slate-400 font-serif-prose line-clamp-4 whitespace-pre-wrap">
                                {activeNarrativeSource.content
                                  ? `…${activeNarrativeSource.content.trim().slice(-600)}`
                                  : "(Document content ready for dynamic retrieval)"}
                              </p>
                            </div>
                          )}

                          <div className="flex flex-wrap items-center justify-end gap-2.5 pt-1">
                            <button
                              type="button"
                              disabled={isGenerating || !activeNarrativeSource}
                              onClick={() =>
                                handleLaunchOpeningScene({
                                  mode: "import_narrative",
                                  sourceDoc: activeNarrativeSource
                                })
                              }
                              className="px-3.5 py-2 rounded-xl bg-slate-900 hover:bg-slate-800 border border-slate-700 text-slate-200 text-xs font-medium flex items-center gap-1.5 transition-colors cursor-pointer disabled:opacity-50"
                            >
                              <FileText size={13} className="text-violet-400" />
                              <span>Import Scene Directly as Turn 1</span>
                            </button>
                            <button
                              type="button"
                              disabled={isGenerating || !activeNarrativeSource}
                              onClick={() =>
                                handleLaunchOpeningScene({
                                  mode: "continue_narrative",
                                  sourceDoc: activeNarrativeSource
                                })
                              }
                              className="px-4 py-2 rounded-xl bg-violet-600 hover:bg-violet-500 text-white text-xs font-semibold flex items-center gap-1.5 transition-colors cursor-pointer disabled:opacity-50"
                            >
                              {isGenerating ? (
                                <Loader2 size={13} className="animate-spin" />
                              ) : (
                                <Play size={13} className="fill-current" />
                              )}
                              <span>Continue Story from End of Scene</span>
                            </button>
                          </div>
                        </div>
                      )}
                    </div>
                  )}
                </>
              )}
            </div>
          ) : (
            filteredMessages.map((msg, idx) => {
              const isUser = msg.role === "user";
              const breakdown = resolveTokenBreakdown(msg, characters);
              const contextSnapshot = getTurnContextSnapshot(msg, messages, characters, idx);
              const versions = Array.isArray(msg.versions) ? msg.versions : [];
              const activeVerIdx =
                typeof msg.activeVersionIndex === "number"
                  ? msg.activeVersionIndex
                  : Math.max(0, versions.length - 1);

              const speakerChar = isUser
                ? activeSpeaker
                : characters.find((c) => msg.speakerIds?.includes(c.id));

              const speakerName = isUser
                ? speakerChar?.name || activeProject.userNickname || "Player"
                : "Storyteller";

              const isCoTExpanded = Boolean(expandedCoTIds[msg.id]);

              // Enforce 100% pure IC story prose in the main Adventure Log (all Nyx OOC goes to Live OOC Scroll Bar)
              const activeVer =
                Array.isArray(msg.versions) &&
                typeof msg.activeVersionIndex === "number" &&
                msg.versions[msg.activeVersionIndex]
                  ? msg.versions[msg.activeVersionIndex]
                  : null;
              const rawTurnContent = activeVer?.content || msg.content || "";
              const splitTurn = isUser
                ? { icProse: msg.content, nyxCommentary: "" }
                : splitNarrativeAndNyxCommentary(rawTurnContent);
              const pureIcProse = isUser ? msg.content : splitTurn.icProse || rawTurnContent;
              const turnNyxCommentary = !isUser
                ? (activeVer?.nyxCommentary && activeVer.nyxCommentary.trim()) ||
                  (msg.nyxCommentary && msg.nyxCommentary.trim()) ||
                  (splitTurn.nyxCommentary && splitTurn.nyxCommentary.trim()) ||
                  synthesizeContextualNyxCommentary({
                    icProse: pureIcProse,
                    userNickname: activeProject.userNickname || "Adventurer",
                    extraSpicyMode: Boolean(activeProject.extraSpicyMode),
                    activeAuthorString: activeProject.creatorNames || "Master Literary",
                    turnIndex: idx + 1
                  })
                : "";

              return (
                <article
                  key={msg.id}
                  id={`turn-msg-${msg.id}`}
                  data-turn-number={idx + 1}
                  className={`w-full max-w-none group rounded-xl border transition-all duration-300 ${
                    highlightedTurnId === msg.id
                      ? "bg-violet-950/35 border-violet-400 ring-2 ring-violet-500/40"
                      : isUser
                      ? "bg-[#0f172a]/70 border-slate-800/90"
                      : "bg-[#0f172a]/35 border-slate-800/60"
                  }`}
                >
                  {/* Turn Header Bar: Speaker + Unboxed Metadata + Version Switcher */}
                  <div className="flex flex-wrap items-center justify-between gap-2 px-3 sm:px-5 py-2.5 sm:py-3 border-b border-slate-800/60 text-xs">
                    <div className="flex items-center gap-2.5 min-w-0">
                      {/* Avatar or Monogram */}
                      {speakerChar?.portraitUrl &&
                      (speakerChar.portraitUrl.startsWith("http") ||
                        speakerChar.portraitUrl.startsWith("data:") ||
                        speakerChar.portraitUrl.startsWith("/")) ? (
                        <img
                          src={speakerChar.portraitUrl}
                          alt={speakerName}
                          referrerPolicy="no-referrer"
                          className="w-6 h-6 rounded-md object-cover border border-slate-700 shrink-0"
                        />
                      ) : (
                        <div
                          className={`w-6 h-6 rounded-md flex items-center justify-center text-[11px] font-bold shrink-0 ${
                            isUser
                              ? "bg-violet-600/20 text-violet-300 border border-violet-500/30"
                              : "bg-slate-800 text-slate-300 border border-slate-700"
                          }`}
                        >
                          {speakerName.slice(0, 1).toUpperCase()}
                        </div>
                      )}

                      {/* Unboxed Metadata with Middot Separators */}
                      <div className="flex flex-wrap items-center gap-1.5 text-slate-400 truncate">
                        <span className="font-semibold text-slate-100">{speakerName}</span>
                        <span aria-hidden="true">·</span>
                        <span className="font-mono-tabular">Turn {idx + 1}</span>
                        {msg.turnHeader && (
                          <>
                            <span aria-hidden="true">·</span>
                            <span className="text-violet-300 font-medium">{msg.turnHeader}</span>
                          </>
                        )}
                        {msg.timestamp && (
                          <>
                            <span aria-hidden="true">·</span>
                            <span className="font-mono-tabular">{msg.timestamp}</span>
                          </>
                        )}
                        {!isUser && (() => {
                          const mUsed = String(msg.modelUsed || "");
                          const isFallback =
                            Boolean(msg.wasModelFallback) ||
                            mUsed.includes("lite") ||
                            mUsed.includes("offline");
                          const modelLabel = mUsed.includes("offline")
                            ? "⚠️ Offline Fallback"
                            : mUsed.includes("lite")
                              ? "⚠️ 3.1 Flash-Lite (Fallback)"
                              : mUsed.includes("hydrogen")
                                ? isFallback ? "⚠️ 4.0 Hydrogen (Fallback)" : "4.0 Hydrogen"
                                : mUsed.includes("3.5")
                                  ? isFallback ? "⚠️ 3.5 Flash (Fallback)" : "3.5 Flash"
                                  : mUsed.includes("3.7")
                                    ? isFallback ? "⚠️ 3.7 Flash (Fallback)" : "3.7 Flash"
                                    : mUsed.includes("3.6")
                                      ? isFallback ? "⚠️ 3.6 Flash (Fallback)" : "3.6 Flash"
                                      : mUsed.includes("3-flash") || mUsed.includes("3.0")
                                        ? isFallback ? "⚠️ 3.0 Flash (Fallback)" : "3.0 Flash"
                                        : mUsed.includes("neon") || mUsed.includes("argon")
                                          ? isFallback ? "⚠️ 4.0 Neon (Fallback)" : "4.0 Neon"
                                          : isFallback ? `⚠️ ${mUsed} (Fallback)` : "3.8 Flash";
                          return (
                            <>
                              <span aria-hidden="true">·</span>
                              <span
                                className={`font-mono-tabular ${
                                  isFallback
                                    ? "px-1.5 py-0.5 rounded bg-amber-950/80 border border-amber-500/60 text-amber-300 font-semibold"
                                    : ""
                                }`}
                                title={
                                  msg.fallbackReason ||
                                  (isFallback
                                    ? `Fallback model used: ${mUsed} (Requested: ${msg.requestedModel || "gemini-3.8-flash"})`
                                    : `Model: ${mUsed}`)
                                }
                              >
                                {modelLabel}
                              </span>
                              {msg.thinkingLevel && (
                                <>
                                  <span aria-hidden="true">·</span>
                                  <span>{msg.thinkingLevel}</span>
                                </>
                              )}
                            </>
                          );
                        })()}
                        <span aria-hidden="true">·</span>
                        <span
                          className="font-mono-tabular text-slate-400"
                          title={`Input: ${formatTokens(breakdown.inputTokens)} | RAG: ${formatTokens(
                            breakdown.retrievalTokens
                          )} | Thinking: ${formatTokens(breakdown.thinkingTokens)} | Output: ${formatTokens(
                            breakdown.outputTokens
                          )}`}
                        >
                          {formatTokens(breakdown.totalTokens)} tok
                        </span>
                        {!isUser && (() => {
                          const turnDurationMs = activeVer?.durationMs ?? msg.durationMs;
                          if (typeof turnDurationMs !== "number" || turnDurationMs <= 0) return null;
                          return (
                            <>
                              <span aria-hidden="true">·</span>
                              <span
                                className="inline-flex items-center gap-1 font-mono-tabular text-cyan-300/90"
                                title={`Turn generation time: ${(turnDurationMs / 1000).toFixed(2)}s (${turnDurationMs}ms)`}
                              >
                                <Clock size={11} className="text-cyan-400/80" />
                                {(turnDurationMs / 1000).toFixed(1)}s
                              </span>
                            </>
                          );
                        })()}
                      </div>
                    </div>

                    {/* Right: Version Pagination & Turn Actions */}
                    <div className="flex items-center gap-2 shrink-0">
                      {versions.length > 1 && (
                        <div className="flex items-center gap-1 text-[11px] font-mono-tabular text-slate-300 bg-slate-950/80 px-2 py-0.5 rounded border border-slate-800">
                          <button
                            type="button"
                            disabled={activeVerIdx <= 0}
                            onClick={() => switchMessageVersion(msg.id, activeVerIdx - 1)}
                            className="disabled:opacity-30 hover:text-white cursor-pointer"
                            title="Previous Version"
                          >
                            <ChevronLeft size={12} />
                          </button>
                          <span>
                            {activeVerIdx + 1} / {versions.length}
                          </span>
                          <button
                            type="button"
                            disabled={activeVerIdx >= versions.length - 1}
                            onClick={() => switchMessageVersion(msg.id, activeVerIdx + 1)}
                            className="disabled:opacity-30 hover:text-white cursor-pointer"
                            title="Next Version"
                          >
                            <ChevronRight size={12} />
                          </button>
                        </div>
                      )}

                      <div className="flex flex-wrap items-center gap-1.5">
                        {!isUser && turnNyxCommentary && (
                          <button
                            type="button"
                            onClick={() => openRightDrawerWithTab("live_ooc")}
                            className="px-2 py-1 rounded text-[11px] text-violet-300 hover:text-white bg-violet-950/50 hover:bg-violet-900/60 border border-violet-700/40 flex items-center gap-1 cursor-pointer"
                            title={`Nyx Live OOC Commentary: "${turnNyxCommentary.slice(0, 120)}..." — Click to view in Live OOC Scroll Bar`}
                          >
                            <MessageSquare size={11} />
                            <span>Nyx OOC</span>
                          </button>
                        )}
                        {msg.chainOfThought && (
                          <button
                            type="button"
                            onClick={() =>
                              setExpandedCoTIds((prev) => ({ ...prev, [msg.id]: !prev[msg.id] }))
                            }
                            className="px-2 py-1 rounded text-[11px] text-slate-400 hover:text-slate-100 hover:bg-slate-800/70 flex items-center gap-1 cursor-pointer"
                            title="Toggle Director Reasoning / Chain-of-Thought"
                          >
                            <span>Reasoning</span>
                            {isCoTExpanded ? <ChevronUp size={11} /> : <ChevronDown size={11} />}
                          </button>
                        )}

                        <button
                          type="button"
                          disabled={isGenerating}
                          onClick={() => handleRegenerateTurn(msg.id)}
                          className="px-2 py-1 rounded-md text-[11px] font-medium text-violet-200 hover:text-white bg-violet-600/20 hover:bg-violet-600/35 border border-violet-500/40 disabled:opacity-40 flex items-center gap-1 cursor-pointer transition-colors"
                          title={
                            isUser
                              ? "Regenerate or generate Storyteller reply for this turn"
                              : "Regenerate Turn (Creates New Version)"
                          }
                        >
                          <RotateCcw
                            size={12}
                            className={regeneratingId === msg.id ? "animate-spin text-violet-300" : "text-violet-300"}
                          />
                          <span>
                            {regeneratingId === msg.id
                              ? `Regenerating (${(generationElapsedMs / 1000).toFixed(1)}s)...`
                              : isUser && (!messages[idx + 1] || messages[idx + 1].role === "user")
                              ? "Generate Reply"
                              : "Regenerate"}
                          </span>
                        </button>

                        <button
                          type="button"
                          onClick={() => {
                            setEditingMsgId(msg.id);
                            setEditingContent(msg.content);
                            setEditingTurnHeader(msg.turnHeader || "");
                          }}
                          className="p-1.5 rounded text-slate-400 hover:text-slate-100 hover:bg-slate-800/70 cursor-pointer"
                          title="Edit Turn Prose"
                        >
                          <Edit3 size={13} />
                        </button>

                        {!isUser && (
                          <button
                            type="button"
                            disabled={Boolean(extractingTurnId)}
                            onClick={() => handleExtractLoreFromTurn(msg)}
                            className="p-1.5 rounded text-slate-400 hover:text-emerald-300 hover:bg-slate-800/70 disabled:opacity-40 cursor-pointer"
                            title="Extract Lore & Canon Deltas from this Turn into Codex"
                          >
                            <BookOpen
                              size={13}
                              className={extractingTurnId === msg.id ? "animate-pulse text-emerald-400" : ""}
                            />
                          </button>
                        )}

                        <button
                          type="button"
                          onClick={() => handleCopyTurn(msg)}
                          className="p-1.5 rounded text-slate-400 hover:text-slate-100 hover:bg-slate-800/70 cursor-pointer"
                          title="Copy Turn Text"
                        >
                          {copiedId === msg.id ? (
                            <Check size={13} className="text-emerald-400" />
                          ) : (
                            <Copy size={13} />
                          )}
                        </button>

                        <button
                          type="button"
                          onClick={() => deleteMessageById(msg.id)}
                          className="p-1.5 rounded text-slate-400 hover:text-red-400 hover:bg-slate-800/70 cursor-pointer"
                          title="Delete Turn"
                        >
                          <Trash2 size={13} />
                        </button>
                      </div>
                    </div>
                  </div>

                  {/* Collapsible Chain of Thought */}
                  {isCoTExpanded && msg.chainOfThought && (
                    <div className="px-5 py-3 bg-slate-950/80 border-b border-slate-800/60 text-xs text-slate-400 font-mono leading-relaxed whitespace-pre-wrap">
                      <div className="text-[11px] font-semibold text-slate-300 mb-1">
                        Storyteller Internal Reasoning ({formatTokens(breakdown.thinkingTokens)} tokens)
                      </div>
                      {msg.chainOfThought}
                    </div>
                  )}

                  {/* Turn Body: Inline Editor or Literary Prose */}
                  <div className="w-full max-w-none px-3 sm:px-6 py-3 sm:py-4">
                    {editingMsgId === msg.id ? (
                      <div className="w-full space-y-3">
                        <input
                          type="text"
                          value={editingTurnHeader}
                          onChange={(e) => setEditingTurnHeader(e.target.value)}
                          placeholder="Optional Turn / Episode Header (e.g. Episode 2: The Foundry)"
                          className="w-full px-3 py-1.5 rounded-lg bg-slate-950 border border-slate-800 text-xs text-slate-200 outline-none focus:border-violet-500"
                        />
                        <textarea
                          value={editingContent}
                          onChange={(e) => setEditingContent(e.target.value)}
                          rows={8}
                          className="w-full p-3 rounded-lg bg-slate-950 border border-slate-800 text-sm text-slate-100 font-serif-prose leading-relaxed outline-none focus:border-violet-500 resize-y"
                        />
                        <div className="flex items-center justify-end gap-2">
                          <button
                            type="button"
                            onClick={() => setEditingMsgId(null)}
                            className="px-3 py-1.5 rounded-lg text-xs text-slate-400 hover:text-slate-200 cursor-pointer"
                          >
                            Cancel
                          </button>
                          <button
                            type="button"
                            onClick={() => handleSaveEditedMessage(msg.id)}
                            className="px-4 py-1.5 rounded-lg bg-violet-600 hover:bg-violet-500 text-white text-xs font-medium cursor-pointer"
                          >
                            Save Version
                          </button>
                        </div>
                      </div>
                    ) : (
                      <div className={`font-serif-prose text-slate-100 w-full max-w-none ${proseFontClass}`}>
                        <ChatMessageMarkdown
                          content={pureIcProse}
                          isUser={isUser}
                          themeId={activeProject.themeId}
                          className="w-full max-w-none"
                        />

                        {/* Inline Nyx Director's Commentary Callout (Guaranteed Every Turn & Refreshed on Regenerate) */}
                        {!isUser && turnNyxCommentary && (
                          <div className="mt-4 pt-3 border-t border-violet-900/30">
                            <div className="p-3 rounded-lg bg-violet-950/20 border border-violet-700/30 space-y-1.5 font-sans">
                              <div className="flex items-center justify-between text-[11px] font-medium text-violet-300">
                                <span className="flex items-center gap-1.5">
                                  <MessageSquare size={12} className="text-violet-400" />
                                  <span className="font-semibold">Nyx Director's Commentary</span>
                                </span>
                                {versions.length > 1 && (
                                  <span className="text-[10px] font-mono-tabular text-violet-400/80 bg-violet-950/60 px-1.5 py-0.5 rounded border border-violet-800/40">
                                    Take {activeVerIdx + 1} of {versions.length}
                                  </span>
                                )}
                              </div>
                              <div className="text-slate-200 text-xs leading-relaxed select-text">
                                {turnNyxCommentary}
                              </div>
                            </div>
                          </div>
                        )}
                      </div>
                    )}

                    {/* Turn Attachments Gallery & Chips */}
                    {Array.isArray(msg.attachments) && msg.attachments.length > 0 && (
                      <div className="mt-3.5 pt-3 border-t border-slate-800/60 space-y-2">
                        <div className="text-[11px] font-semibold text-slate-400 uppercase tracking-wider flex items-center gap-1.5">
                          <Paperclip size={12} className="text-violet-400" />
                          <span>Attachments ({msg.attachments.length})</span>
                        </div>
                        <div className="flex flex-wrap gap-2.5">
                          {msg.attachments.map((att: any, aIdx: number) => {
                            if (att.type === "image" && att.url) {
                              return (
                                <div
                                  key={att.id || aIdx}
                                  onClick={() => setPreviewImageModal({ url: att.url, name: att.name || "Attachment" })}
                                  className="group relative rounded-xl overflow-hidden border border-slate-800 bg-slate-950 cursor-pointer max-w-[200px] hover:border-violet-500/70 transition-all shadow-md"
                                  title={`View full size: ${att.name || "Image"}`}
                                >
                                  <img
                                    src={att.url}
                                    alt={att.name || "Attachment"}
                                    className="w-full h-24 object-cover group-hover:scale-105 transition-transform duration-200"
                                  />
                                  <div className="p-1.5 bg-slate-950/90 text-[10px] text-slate-300 truncate">
                                    {att.name || "Image"}
                                  </div>
                                </div>
                              );
                            }
                            return (
                              <div
                                key={att.id || aIdx}
                                className="flex items-center gap-2 px-3 py-2 rounded-xl bg-slate-950 border border-slate-800 text-xs text-slate-200 max-w-xs shadow-sm"
                              >
                                <FileText size={15} className="text-violet-400 shrink-0" />
                                <div className="min-w-0 flex-1 truncate">
                                  <span className="font-medium truncate block text-slate-200">{att.name}</span>
                                  {att.size && <span className="text-[10px] text-slate-500 block">{att.size}</span>}
                                </div>
                              </div>
                            );
                          })}
                        </div>
                      </div>
                    )}
                  </div>

                  {/* Turn Footer: Context Anchors + Grounded Sources + Bottom Regenerate & Version Controls */}
                  <div className="px-3 sm:px-5 py-2 border-t border-slate-800/40 flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-500">
                    <div className="flex flex-wrap items-center gap-1.5 min-w-0">
                      {!isUser && contextSnapshot.length > 0 ? (
                        <>
                          <span>Context Anchors:</span>
                          {contextSnapshot.slice(0, 8).map((entry, eIdx) => {
                            const parsed = parseContextEntityEntry(entry, characters);
                            const matchingChar = characters.find(
                              (c) => c.name.toLowerCase() === parsed.name.toLowerCase()
                            );
                            return (
                              <React.Fragment key={`${msg.id}-ctx-${eIdx}`}>
                                {eIdx > 0 && <span aria-hidden="true">·</span>}
                                <button
                                  type="button"
                                  onClick={() =>
                                    matchingChar
                                      ? inspectEntityInCodex(matchingChar.id)
                                      : setActiveView("codex")
                                  }
                                  className="text-slate-400 hover:text-violet-300 transition-colors cursor-pointer"
                                >
                                  {parsed.name} ({parsed.badge})
                                </button>
                              </React.Fragment>
                            );
                          })}
                        </>
                      ) : (
                        <span className="text-slate-500">
                          {isUser && (!messages[idx + 1] || messages[idx + 1].role === "user")
                            ? "Awaiting Storyteller response — click Generate Reply to continue"
                            : `Turn ${idx + 1} · ${speakerName}`}
                        </span>
                      )}
                      {!isUser && (() => {
                        const rawTurnGrounded = activeVer?.groundedSources || msg.groundedSources || [];
                        if (!Array.isArray(rawTurnGrounded) || rawTurnGrounded.length === 0) return null;

                        // Deduplicate grounded sources by normalized title & supersede older versions (e.g. v1.1 vs v1.3)
                        const parseFam = (n: string) => {
                          const lower = String(n || "")
                            .toLowerCase()
                            .replace(/\((?:converted|imported)[^)]*\)/gi, "")
                            .replace(/\.(?:docx|pdf|md|txt|gdoc)$/gi, "")
                            .trim();
                          const exact = lower.replace(/[^a-z0-9]+/g, " ").trim();
                          const verM = lower.match(/\bv(\d+(?:\.\d+)?)\b/i);
                          const ver = verM ? parseFloat(verM[1]) : 0;
                          const fam = lower
                            .replace(/\bv\d+(?:\.\d+)?\b/gi, "")
                            .replace(/\([^)]*\)\s*$/g, "")
                            .replace(/[^a-z0-9]+/g, " ")
                            .replace(/\s+/g, " ")
                            .trim();
                          return { exact, fam: fam || exact, ver };
                        };

                        const maxVerByFam = new Map<string, number>();
                        for (const gs of rawTurnGrounded) {
                          if (!gs?.name) continue;
                          const { fam, ver } = parseFam(gs.name);
                          if (fam && ver > 0 && ver > (maxVerByFam.get(fam) || 0)) {
                            maxVerByFam.set(fam, ver);
                          }
                        }

                        const seenTitles = new Set<string>();
                        const turnGrounded = rawTurnGrounded.filter((gs) => {
                          if (!gs?.name) return false;
                          const { exact, fam, ver } = parseFam(gs.name);
                          const maxV = maxVerByFam.get(fam) || 0;
                          if (maxV > 0 && ver > 0 && ver < maxV) return false;
                          const key = maxV > 0 && fam ? `${fam}@${maxV}` : exact;
                          if (!key || seenTitles.has(key) || seenTitles.has(exact)) return false;
                          seenTitles.add(key);
                          seenTitles.add(exact);
                          return true;
                        });

                        if (turnGrounded.length === 0) return null;
                        return (
                          <>
                            <span aria-hidden="true">·</span>
                            <span>Grounded in:</span>
                            {turnGrounded.map((gs, gIdx) => (
                              <React.Fragment key={`${msg.id}-gs-${gs.id || gIdx}`}>
                                {gIdx > 0 && <span aria-hidden="true">·</span>}
                                <button
                                  type="button"
                                  onClick={() => setActiveView("workspace")}
                                  className="text-slate-400 hover:text-violet-300 transition-colors cursor-pointer"
                                  title={`${gs.categoryLabel || "Canon Document"} — ${
                                    gs.deliveryMode === "full_document"
                                      ? "Injected Intact (Full Document)"
                                      : `${gs.sectionCount || 1} Semantic Section(s)`
                                  }${gs.subjects?.length ? ` · Subjects: ${gs.subjects.join(", ")}` : ""}`}
                                >
                                  {gs.name} ({gs.deliveryMode === "full_document" ? "Full Doc" : `${gs.sectionCount || 1} sec`})
                                </button>
                              </React.Fragment>
                            ))}
                          </>
                        );
                      })()}
                    </div>

                    <div className="flex items-center gap-2 shrink-0 ml-auto">
                      {versions.length > 1 && (
                        <div className="flex items-center gap-1 text-[11px] font-mono-tabular text-slate-300 bg-slate-950/80 px-2 py-0.5 rounded border border-slate-800">
                          <button
                            type="button"
                            disabled={activeVerIdx <= 0}
                            onClick={() => switchMessageVersion(msg.id, activeVerIdx - 1)}
                            className="disabled:opacity-30 hover:text-white cursor-pointer"
                            title="Previous Version"
                          >
                            <ChevronLeft size={12} />
                          </button>
                          <span>
                            v{activeVerIdx + 1}/{versions.length}
                          </span>
                          <button
                            type="button"
                            disabled={activeVerIdx >= versions.length - 1}
                            onClick={() => switchMessageVersion(msg.id, activeVerIdx + 1)}
                            className="disabled:opacity-30 hover:text-white cursor-pointer"
                            title="Next Version"
                          >
                            <ChevronRight size={12} />
                          </button>
                        </div>
                      )}

                      <button
                        type="button"
                        onClick={() => {
                          setEditingMsgId(msg.id);
                          setEditingContent(msg.content);
                          setEditingTurnHeader(msg.turnHeader || "");
                        }}
                        className="px-2 py-1 rounded text-[11px] text-slate-400 hover:text-slate-100 hover:bg-slate-800/70 flex items-center gap-1 cursor-pointer transition-colors"
                      >
                        <Edit3 size={11} />
                        <span>Edit</span>
                      </button>

                      <button
                        type="button"
                        disabled={isGenerating}
                        onClick={() => handleRegenerateTurn(msg.id)}
                        className="px-2.5 py-1 rounded-md text-[11px] font-medium text-violet-200 hover:text-white bg-violet-600/20 hover:bg-violet-600/35 border border-violet-500/40 disabled:opacity-40 flex items-center gap-1 cursor-pointer transition-colors"
                      >
                        <RotateCcw
                          size={11}
                          className={regeneratingId === msg.id ? "animate-spin text-violet-300" : "text-violet-300"}
                        />
                        <span>
                          {regeneratingId === msg.id
                            ? `Regenerating (${(generationElapsedMs / 1000).toFixed(1)}s)...`
                            : isUser && (!messages[idx + 1] || messages[idx + 1].role === "user")
                            ? "Generate Reply"
                            : "Regenerate"}
                        </span>
                      </button>
                    </div>
                  </div>
                </article>
              );
            })
          )}

          {isGenerating && !regeneratingId && (
            <div className="p-5 rounded-xl border border-violet-500/30 bg-[#0f172a]/60 flex items-center justify-between gap-4">
              <div className="space-y-1">
                <div className="flex items-center gap-2 text-xs font-semibold text-slate-200 font-display">
                  <span>Storyteller is weaving the next scene...</span>
                  <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-cyan-950/70 border border-cyan-500/30 text-[11px] font-mono-tabular text-cyan-300">
                    <Clock size={11} className="animate-pulse text-cyan-400" />
                    {(generationElapsedMs / 1000).toFixed(1)}s
                  </span>
                </div>
                <div className="text-[11px] text-slate-400 font-mono-tabular">
                  Model:{" "}
                  {selectedModel === "gemini-4-hydrogen"
                    ? "Gemini 4.0 Hydrogen"
                    : selectedModel === "gemini-4-neon"
                      ? "Gemini 4.0 Neon"
                      : selectedModel === "gemini-3.5-flash"
                        ? "Gemini 3.5 Flash"
                        : "Gemini 3.8 Flash"}{" "}
                  · Reasoning: {thinkingLevel} · Grounded Entities: {liveLoreContext.allActiveContextLore.length}
                </div>
              </div>
              <button
                type="button"
                onClick={stopGeneration}
                className="px-3 py-1.5 rounded-lg bg-red-600/20 hover:bg-red-600/30 border border-red-500/40 text-red-200 text-xs font-medium flex items-center gap-1.5 cursor-pointer shrink-0"
              >
                <Square size={12} />
                <span>Stop</span>
              </button>
            </div>
          )}

          <div ref={messagesEndRef} />
        </div>
      </div>

      {/* Desktop Adventure Composer */}
      <div className="w-full border-t border-slate-800/80 bg-[#0f172a] px-4 sm:px-6 lg:px-8 py-3.5 shrink-0 hidden md:block">
        <div className="w-full max-w-none space-y-2.5">
          {activeAssistantAdjustment && (
            <div className="flex items-center justify-between gap-2 px-3 py-1.5 rounded-lg bg-violet-950/60 border border-violet-500/40 text-xs text-violet-200">
              <div className="flex items-center gap-2 min-w-0">
                <Sparkles size={13} className="text-violet-400 shrink-0" />
                <span className="font-semibold text-violet-100 shrink-0">
                  Assistant adjustment active for Regenerate:
                </span>
                <span className="truncate text-violet-200/90">
                  {activeAssistantAdjustment.userRequest}
                </span>
              </div>
              <button
                type="button"
                onClick={() => setPendingAssistantAdjustment(null)}
                className="p-0.5 rounded hover:bg-violet-800/60 text-violet-300 hover:text-white cursor-pointer shrink-0"
                title="Clear Assistant narrative adjustment"
              >
                <X size={13} />
              </button>
            </div>
          )}

          {/* Single-Line Composer Controls Row */}
          <div className="flex flex-wrap items-center justify-between gap-3 text-xs">
            <div className="flex flex-wrap items-center gap-2">
              {/* Sleek Storyteller Model Segmented Control: Model | 3.5 | 3.8 | H | Ar */}
              <div className="flex items-center gap-0.5 p-0.5 bg-slate-950 border border-slate-800 rounded-lg">
                <span className="px-2.5 py-1 text-xs font-semibold text-slate-400 border-r border-slate-800/80 select-none">
                  Model
                </span>
                {STORYTELLER_MODEL_OPTIONS.map((opt) => {
                  const unavail = effectiveUnavailableModels[opt.id];
                  const isDisabled = Boolean(unavail);
                  const isSelected = !isDisabled && selectedModel === opt.id;
                  return (
                    <button
                      key={opt.id}
                      type="button"
                      disabled={isDisabled}
                      onClick={() => {
                        if (!isDisabled) {
                          updateActiveProject({ selectedModel: opt.id });
                        }
                      }}
                      className={`px-2.5 py-1 rounded-md text-xs font-semibold transition-colors whitespace-nowrap ${
                        isDisabled
                          ? "opacity-35 text-slate-600 bg-slate-900/30 line-through decoration-slate-600 cursor-not-allowed"
                          : isSelected
                            ? "bg-violet-600 text-white cursor-pointer"
                            : "text-slate-400 hover:text-slate-200 cursor-pointer"
                      }`}
                      title={
                        isDisabled
                          ? `Unavailable — ${unavail.reason}`
                          : `${opt.fullName} (${opt.id}) with Thinking`
                      }
                    >
                      {opt.label}
                    </button>
                  );
                })}
              </div>

              {/* Thinking Depth Segmented Control */}
              <div className="flex items-center gap-1 p-0.5 bg-slate-950 border border-slate-800 rounded-lg">
                {(["Low", "Medium", "High"] as const).map((lvl) => (
                  <button
                    key={lvl}
                    type="button"
                    onClick={() => updateActiveProject({ thinkingLevel: lvl })}
                    className={`px-2 py-1 rounded-md text-xs font-medium transition-colors cursor-pointer whitespace-nowrap ${
                      thinkingLevel === lvl
                        ? "bg-slate-800 text-slate-100"
                        : "text-slate-400 hover:text-slate-200"
                    }`}
                  >
                    {lvl}
                  </button>
                ))}
              </div>
            </div>

            {/* Right Composer Toggles */}
            <div className="flex items-center gap-2">
              {messages.length > 0 && (
                <button
                  type="button"
                  disabled={isGenerating}
                  onClick={handleRegenerateLastTurn}
                  className="px-2.5 py-1 rounded-lg bg-violet-600/20 hover:bg-violet-600/30 border border-violet-500/40 text-xs text-violet-200 font-medium flex items-center gap-1.5 transition-colors cursor-pointer whitespace-nowrap disabled:opacity-40"
                  title="Regenerate the latest turn (or generate Storyteller reply if last turn was a Player turn)"
                >
                  <RotateCcw size={12} className={isGenerating ? "animate-spin" : ""} />
                  <span>Regenerate Last Turn</span>
                </button>
              )}

              {/* Attach local file button */}
              <button
                type="button"
                onClick={() => fileInputRef.current?.click()}
                className="px-2.5 py-1 rounded-lg bg-slate-950 hover:bg-slate-900 border border-slate-800 text-xs text-slate-300 hover:text-white flex items-center gap-1.5 transition-colors cursor-pointer whitespace-nowrap"
                title="Attach images or documents from your device"
              >
                <Paperclip size={13} className="text-violet-400" />
                <span>Attach File</span>
              </button>

              {/* Attach Google Drive file button */}
              <GooglePickerButton
                googleToken={googleAccessToken}
                onGoogleSignIn={connectGoogleWorkspace}
                onFilesPicked={handleGoogleDriveFilesPicked}
                onShowToast={showToast}
                mode="all"
                label="Drive"
                buttonSize="sm"
                className="whitespace-nowrap"
              />
            </div>
          </div>

          {/* Desktop Attachment Preview Bar */}
          {attachments.length > 0 && (
            <div className="flex flex-wrap items-center gap-2 p-2 bg-slate-950/80 border border-violet-500/30 rounded-xl">
              <div className="text-[11px] font-medium text-violet-300 flex items-center gap-1 shrink-0">
                <Paperclip size={12} />
                <span>{attachments.length} attached:</span>
              </div>
              <div className="flex flex-wrap items-center gap-1.5 flex-1 min-w-0">
                {attachments.map((att) => (
                  <div
                    key={att.id}
                    className="flex items-center gap-1.5 pl-2 pr-1 py-1 rounded-lg bg-slate-900 border border-slate-700 text-xs text-slate-200"
                  >
                    {att.type === "image" && att.url ? (
                      <img
                        src={att.url}
                        alt={att.name}
                        onClick={() => setPreviewImageModal({ url: att.url!, name: att.name })}
                        className="w-4 h-4 rounded object-cover cursor-pointer hover:opacity-80"
                        title="Click to preview"
                      />
                    ) : (
                      <FileText size={13} className="text-violet-400 shrink-0" />
                    )}
                    <span className="truncate max-w-[130px] text-[11px]">{att.name}</span>
                    <button
                      type="button"
                      onClick={() => handleRemoveAttachment(att.id)}
                      className="p-0.5 text-slate-400 hover:text-red-400 cursor-pointer"
                      title="Remove attachment"
                    >
                      <X size={12} />
                    </button>
                  </div>
                ))}
              </div>
              <button
                type="button"
                onClick={() => setAttachments([])}
                className="text-[10px] text-slate-400 hover:text-slate-200 px-1.5 py-0.5 cursor-pointer underline shrink-0"
              >
                Clear all
              </button>
            </div>
          )}

          {/* Hidden File Input for Local Attachments */}
          <input
            ref={fileInputRef}
            type="file"
            multiple
            accept="image/*,.txt,.md,.json,.pdf,.csv,.doc,.docx,.gdoc,*/*"
            onChange={handleLocalFileSelect}
            className="hidden"
          />

          {/* Prompt Textarea + Regenerate & Send Buttons */}
          <form onSubmit={handleSendTurn} className="flex items-end gap-2.5">
            <textarea
              ref={textareaRef}
              value={promptInput}
              onChange={(e) => setPromptInput(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) {
                  e.preventDefault();
                  handleSendTurn();
                }
              }}
              rows={3}
              placeholder={`Write ${
                activeSpeaker?.name || activeProject.userNickname || "your character"
              }'s actions and dialogue... (Ctrl+Enter to send)`}
              className="flex-1 bg-slate-950 border border-slate-800 rounded-xl px-4 py-2.5 text-sm text-slate-100 placeholder-slate-500 font-serif-prose leading-relaxed outline-none focus:border-violet-500 resize-y min-h-[68px] max-h-60"
            />

            {isGenerating ? (
              <button
                type="button"
                onClick={stopGeneration}
                className="h-[44px] px-4 rounded-xl bg-red-600 hover:bg-red-500 text-white text-xs font-semibold flex items-center gap-1.5 transition-colors cursor-pointer shrink-0 whitespace-nowrap"
              >
                <Square size={14} />
                <span>Stop</span>
              </button>
            ) : (
              <div className="flex items-center gap-2 shrink-0">
                {messages.length > 0 && (
                  <button
                    type="button"
                    onClick={handleRegenerateLastTurn}
                    className="h-[44px] px-3.5 rounded-xl bg-slate-900 hover:bg-slate-800 border border-slate-700 text-slate-200 hover:text-white text-xs font-semibold flex items-center gap-1.5 transition-colors cursor-pointer shrink-0 whitespace-nowrap"
                    title="Regenerate Last Turn"
                  >
                    <RotateCcw size={14} className="text-violet-400" />
                    <span>Regenerate</span>
                  </button>
                )}
                <button
                  type="submit"
                  disabled={!promptInput.trim() && attachments.length === 0}
                  className="h-[44px] px-5 rounded-xl bg-violet-600 hover:bg-violet-500 disabled:opacity-40 text-white text-xs font-semibold flex items-center gap-1.5 transition-colors cursor-pointer shrink-0 whitespace-nowrap"
                >
                  <Send size={14} />
                  <span>Send Turn</span>
                </button>
              </div>
            )}
          </form>
        </div>
      </div>

      {/* Mobile Ergonomic Composer */}
      <div className="w-full border-t border-slate-800/80 bg-[#0f172a] px-3 py-2.5 shrink-0 block md:hidden">
        <div className="space-y-2">
          {/* Mobile Single-Row Toolstrip */}
          <div className="flex items-center justify-between gap-2 text-xs">
            <div className="flex items-center gap-1.5 min-w-0">
              {/* Mobile Attachment Buttons */}
              <button
                type="button"
                onClick={() => fileInputRef.current?.click()}
                className="p-2 rounded-lg bg-slate-950 hover:bg-slate-900 border border-slate-800 text-slate-300 hover:text-white cursor-pointer h-8 w-8 flex items-center justify-center"
                title="Attach File / Photo"
              >
                <Paperclip size={14} className="text-violet-400" />
              </button>
              <GooglePickerButton
                googleToken={googleAccessToken}
                onGoogleSignIn={connectGoogleWorkspace}
                onFilesPicked={handleGoogleDriveFilesPicked}
                onShowToast={showToast}
                mode="all"
                buttonSize="icon"
              />

              {/* Mobile Quick Regenerate Button */}
              {messages.length > 0 && (
                <button
                  type="button"
                  disabled={isGenerating}
                  onClick={handleRegenerateLastTurn}
                  className="px-2.5 py-1 rounded-lg bg-violet-600/20 hover:bg-violet-600/35 border border-violet-500/40 text-[11px] text-violet-200 font-medium flex items-center gap-1 transition-colors cursor-pointer whitespace-nowrap disabled:opacity-40"
                  title="Regenerate Last Turn"
                >
                  <RotateCcw size={11} className={isGenerating ? "animate-spin text-violet-300" : "text-violet-300"} />
                  <span>Regenerate</span>
                </button>
              )}
            </div>

            {/* Model & Tuning summary chip */}
            <button
              type="button"
              onClick={() => setIsMobileTuneOpen(true)}
              className="px-2.5 py-1.5 rounded-lg bg-slate-950 hover:bg-slate-900 border border-slate-800 text-[11px] text-violet-300 flex items-center gap-1.5 transition-colors cursor-pointer shrink-0"
              title="Open Adventure Tuning"
            >
              <SlidersHorizontal size={12} className="text-violet-400" />
              <span className="font-mono font-semibold">
                Model:{" "}
                {selectedModel === "gemini-4-hydrogen"
                  ? "H"
                  : selectedModel === "gemini-4-neon"
                    ? "Ne"
                    : selectedModel === "gemini-3.5-flash"
                      ? "3.5"
                      : "3.8"}
              </span>
            </button>
          </div>

          {/* Mobile Attachment Preview Chips */}
          {attachments.length > 0 && (
            <div className="flex flex-wrap items-center gap-1.5 p-1.5 bg-slate-950/80 border border-violet-500/30 rounded-lg">
              {attachments.map((att) => (
                <div
                  key={att.id}
                  className="flex items-center gap-1 pl-1.5 pr-1 py-0.5 rounded bg-slate-900 border border-slate-700 text-[11px] text-slate-200"
                >
                  {att.type === "image" && att.url ? (
                    <img
                      src={att.url}
                      alt={att.name}
                      onClick={() => setPreviewImageModal({ url: att.url!, name: att.name })}
                      className="w-3.5 h-3.5 rounded object-cover cursor-pointer"
                    />
                  ) : (
                    <FileText size={11} className="text-violet-400 shrink-0" />
                  )}
                  <span className="truncate max-w-[100px]">{att.name}</span>
                  <button
                    type="button"
                    onClick={() => handleRemoveAttachment(att.id)}
                    className="p-0.5 text-slate-400 hover:text-red-400 cursor-pointer"
                  >
                    <X size={10} />
                  </button>
                </div>
              ))}
              <button
                type="button"
                onClick={() => setAttachments([])}
                className="text-[10px] text-slate-400 hover:text-slate-200 px-1 cursor-pointer underline ml-auto"
              >
                Clear
              </button>
            </div>
          )}

          {/* Mobile Full-Width Form */}
          <form onSubmit={handleSendTurn} className="relative w-full">
            <textarea
              ref={textareaRef}
              value={promptInput}
              onChange={(e) => setPromptInput(e.target.value)}
              rows={2}
              placeholder={`Write ${activeSpeaker?.name || "your character"}'s actions and dialogue...`}
              className="w-full bg-slate-950 border border-slate-800 rounded-xl pl-3 pr-24 py-2 text-sm text-slate-100 placeholder-slate-500 font-serif-prose leading-relaxed outline-none focus:border-violet-500 min-h-[58px] max-h-40 resize-y"
            />
              <div className="absolute right-1.5 bottom-2 flex items-center gap-1">
                {isGenerating ? (
                  <button
                    type="button"
                    onClick={stopGeneration}
                    className="h-9 px-3 rounded-lg bg-red-600 hover:bg-red-500 text-white text-xs font-semibold flex items-center gap-1 transition-colors cursor-pointer"
                  >
                    <Square size={12} />
                    <span>Stop</span>
                  </button>
                ) : (
                  <button
                    type="submit"
                    disabled={!promptInput.trim() && attachments.length === 0}
                    className="h-9 px-3.5 rounded-lg bg-violet-600 hover:bg-violet-500 disabled:opacity-40 text-white text-xs font-semibold flex items-center gap-1 transition-colors cursor-pointer shadow-md shadow-violet-950"
                  >
                    <Send size={12} />
                    <span>Send</span>
                  </button>
                )}
              </div>
            </form>
        </div>
      </div>

      {/* Mobile Quick Tune Modal Sheet */}
      {isMobileTuneOpen && (
        <div className="fixed inset-0 z-50 flex flex-col justify-end bg-black/80 backdrop-blur-sm md:hidden animate-fade-in select-none">
          <div
            className="fixed inset-0 -z-10"
            onClick={() => setIsMobileTuneOpen(false)}
          />
          <div className="w-full bg-slate-900 border-t border-slate-700/80 rounded-t-2xl p-4 max-h-[85vh] overflow-y-auto space-y-4 shadow-2xl">
            <div className="flex items-center justify-between pb-2 border-b border-slate-800">
              <div className="flex items-center gap-2">
                <SlidersHorizontal size={16} className="text-violet-400" />
                <h3 className="text-sm font-bold text-slate-100 font-display">Adventure Tuning</h3>
              </div>
              <button
                type="button"
                onClick={() => setIsMobileTuneOpen(false)}
                className="p-1.5 rounded-lg text-slate-400 hover:text-slate-100 bg-slate-800/60 cursor-pointer"
              >
                <X size={16} />
              </button>
            </div>

            {/* Model Selection */}
            <div className="space-y-1.5">
              <label className="text-xs font-medium text-slate-300">Storyteller AI Model</label>
              <div className="grid grid-cols-4 gap-2">
                {STORYTELLER_MODEL_OPTIONS.map((opt) => {
                  const unavail = effectiveUnavailableModels[opt.id];
                  const isDisabled = Boolean(unavail);
                  const isSelected = !isDisabled && selectedModel === opt.id;
                  return (
                    <button
                      key={opt.id}
                      type="button"
                      disabled={isDisabled}
                      onClick={() => {
                        if (!isDisabled) {
                          updateActiveProject({ selectedModel: opt.id });
                        }
                      }}
                      title={isDisabled ? `Unavailable — ${unavail.reason}` : `${opt.fullName} (${opt.id})`}
                      className={`p-2 rounded-xl border text-xs font-semibold text-center transition-colors ${
                        isDisabled
                          ? "opacity-35 bg-slate-950/40 border-slate-800/50 text-slate-600 cursor-not-allowed"
                          : isSelected
                            ? "bg-violet-600/30 border-violet-500 text-white cursor-pointer"
                            : "bg-slate-950 border-slate-800 text-slate-400 cursor-pointer"
                      }`}
                    >
                      <div className={`text-sm font-bold ${isDisabled ? "line-through" : ""}`}>{opt.label}</div>
                      <div className="text-[10px] text-slate-500 font-normal truncate">
                        {isDisabled ? unavail.retryLabel || "Unavailable" : opt.sub}
                      </div>
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Thinking Level */}
            <div className="space-y-1.5">
              <label className="text-xs font-medium text-slate-300">Reasoning Depth (Thinking)</label>
              <div className="grid grid-cols-3 gap-2">
                {(["Low", "Medium", "High"] as const).map((lvl) => (
                  <button
                    key={lvl}
                    type="button"
                    onClick={() => updateActiveProject({ thinkingLevel: lvl })}
                    className={`py-2 rounded-xl border text-xs font-medium text-center transition-colors cursor-pointer ${
                      thinkingLevel === lvl
                        ? "bg-slate-800 border-violet-500/60 text-slate-100"
                        : "bg-slate-950 border-slate-800 text-slate-400"
                    }`}
                  >
                    {lvl}
                  </button>
                ))}
              </div>
            </div>

            {/* Toggles */}
            <div className="space-y-2 pt-1">
              <label className="text-xs font-medium text-slate-300">Playstyle Directives</label>
              <button
                type="button"
                onClick={() => {
                  const nextVal = !activeProject.extraSpicyMode;
                  updateActiveProject({ extraSpicyMode: nextVal });
                }}
                className={`w-full p-2.5 rounded-xl border flex items-center justify-between text-xs font-medium transition-colors cursor-pointer ${
                  activeProject.extraSpicyMode
                    ? "bg-rose-950/40 border-rose-500/50 text-rose-200"
                    : "bg-slate-950 border-slate-800 text-slate-300"
                }`}
              >
                <div className="flex items-center gap-2">
                  <Flame size={15} className={activeProject.extraSpicyMode ? "text-rose-400 fill-rose-500/30" : "text-slate-500"} />
                  <span>Extra Spicy Mode</span>
                </div>
                <span className={`px-2 py-0.5 rounded text-[10px] font-bold ${activeProject.extraSpicyMode ? "bg-rose-600 text-white" : "bg-slate-800 text-slate-400"}`}>
                  {activeProject.extraSpicyMode ? "ACTIVE" : "OFF"}
                </span>
              </button>
            </div>

            {/* Reading Text Size */}
            <div className="space-y-1.5">
              <label className="text-xs font-medium text-slate-300">Story Text Size</label>
              <div className="grid grid-cols-4 gap-1.5">
                {(["sm", "base", "lg", "xl"] as const).map((sz) => (
                  <button
                    key={sz}
                    type="button"
                    onClick={() => updateActiveProject({ narrativeFontSize: sz })}
                    className={`py-2 text-xs rounded-lg font-medium border text-center transition-colors cursor-pointer ${
                      fontSizeKey === sz
                        ? "bg-violet-600 border-violet-500 text-white"
                        : "bg-slate-950 border-slate-800 text-slate-400"
                    }`}
                  >
                    {sz.toUpperCase()}
                  </button>
                ))}
              </div>
            </div>

            {/* Author Voice Quick Access */}
            <div className="p-3 rounded-xl bg-slate-950/60 border border-slate-800/80 flex items-center justify-between">
              <div className="space-y-0.5">
                <div className="text-[11px] text-slate-400">Author Voice & Directives</div>
                <div className="text-xs font-semibold text-violet-300">
                  {activeProject.creatorNames || "Master Literary"}
                </div>
              </div>
              <button
                type="button"
                onClick={() => {
                  setIsMobileTuneOpen(false);
                  setActiveView("narrative");
                }}
                className="px-2.5 py-1 rounded-lg bg-violet-600/20 hover:bg-violet-600/30 border border-violet-500/40 text-violet-200 text-xs font-medium cursor-pointer"
              >
                Configure
              </button>
            </div>

            {/* Chronicle Actions */}
            <div className="pt-2 border-t border-slate-800 grid grid-cols-2 gap-2">
              {messages.length > 0 && (
                <button
                  type="button"
                  onClick={handleExportMarkdown}
                  className="p-2.5 rounded-xl bg-slate-950 border border-slate-800 text-xs text-slate-300 flex items-center justify-center gap-2 hover:bg-slate-800 cursor-pointer"
                >
                  <Download size={14} />
                  <span>Export MD</span>
                </button>
              )}
              <label className="p-2.5 rounded-xl bg-slate-950 border border-slate-800 text-xs text-slate-300 flex items-center justify-center gap-2 hover:bg-slate-800 cursor-pointer">
                <Upload size={14} />
                <span>Import Log</span>
                <input
                  type="file"
                  accept=".json,.txt,.md,.html,.htm"
                  onChange={handleImportTranscriptFile}
                  className="hidden"
                />
              </label>
            </div>

            <button
              type="button"
              onClick={() => setIsMobileTuneOpen(false)}
              className="w-full py-2.5 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-200 text-xs font-semibold text-center cursor-pointer"
            >
              Close
            </button>
          </div>
        </div>
      )}
      {/* Lightbox Modal for Attached Images */}
      {previewImageModal && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/85 backdrop-blur-sm animate-fade-in"
          onClick={() => setPreviewImageModal(null)}
        >
          <div
            className="relative max-w-4xl max-h-[90vh] bg-slate-900 border border-slate-800 rounded-2xl overflow-hidden shadow-2xl flex flex-col"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between px-4 py-2.5 bg-slate-950 border-b border-slate-800 text-xs text-slate-300">
              <span className="font-medium truncate">{previewImageModal.name}</span>
              <button
                type="button"
                onClick={() => setPreviewImageModal(null)}
                className="p-1 rounded-md text-slate-400 hover:text-white hover:bg-slate-800 cursor-pointer"
              >
                <X size={16} />
              </button>
            </div>
            <div className="p-2 overflow-auto flex items-center justify-center bg-black/50">
              <img
                src={previewImageModal.url}
                alt={previewImageModal.name}
                className="max-h-[80vh] max-w-full object-contain rounded-lg"
              />
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
