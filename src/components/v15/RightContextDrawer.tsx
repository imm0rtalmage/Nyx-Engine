import React, { useState, useMemo, useRef, useEffect } from "react";
import { useCampaignStore, RightDrawerTab } from "../../store/CampaignStore";
import { db, isFirebaseConfigured, doc, setDoc, onSnapshot, stripUndefinedDeep } from "../../lib/firebase";
import { AssistantCitation, StagedActionProposal } from "../../types";
import { computeGranularLoreContext } from "../../lib/nyxLoreEngine";
import {
  buildNarratorSystemPrompt,
  splitNarrativeAndNyxCommentary,
  synthesizeContextualNyxCommentary
} from "../../lib/narratorPromptEngine";
import { computeVerbatimLineDiff } from "../../lib/assistantEngine";
import { resolveTokenBreakdown, formatTokens, calculateTokenPercentages } from "../../utils/tokenCounter";
import { ChatMessageMarkdown } from "../ChatMessageMarkdown";
import { safeFetchJson } from "../../utils/apiClient";
import {
  applyStagedActionProposal,
  runFullStudioDiagnostics,
  applyDiagnosticRemediation,
  VerifiedMutationReceipt,
  StudioDiagnosticReport,
  DiagnosticRemediationAction
} from "../../utils/diagnosticsRunner";
import {
  PanelRightClose,
  PanelRightOpen,
  Send,
  Users,
  MessageSquare,
  Cpu,
  Activity,
  CheckCircle2,
  AlertTriangle,
  Search,
  Wrench,
  ChevronDown,
  ChevronUp,
  Sparkles,
  Flame,
  Eye,
  Code2,
  BookOpen,
  ExternalLink,
  FileText,
  Globe,
  Check,
  X,
  HardDrive,
  GitCompare,
  Clock,
  Square
} from "lucide-react";

interface OocChatMessage {
  id: string;
  role: "user" | "nyx";
  content: string;
  timestamp: string;
  durationMs?: number;
  citations?: AssistantCitation[];
  stagedProposals?: StagedActionProposal[];
  driveFilesMatched?: { id: string; name: string; webViewLink?: string }[];
  appliedMutations?: VerifiedMutationReceipt[];
  diagnosticReport?: StudioDiagnosticReport | null;
}

const SOURCE_TYPE_META: Record<
  AssistantCitation["sourceType"],
  { label: string; colorClass: string }
> = {
  narrative_turn: {
    label: "Narrative Log",
    colorClass: "bg-violet-950/80 text-violet-300 border-violet-700/50"
  },
  codex_profile: {
    label: "Lore Codex",
    colorClass: "bg-emerald-950/80 text-emerald-300 border-emerald-700/50"
  },
  campaign_doc: {
    label: "Grounding Doc",
    colorClass: "bg-sky-950/80 text-sky-300 border-sky-700/50"
  },
  google_drive: {
    label: "Google Drive",
    colorClass: "bg-blue-950/80 text-blue-300 border-blue-700/50"
  },
  keep_note: {
    label: "Keep Note",
    colorClass: "bg-amber-950/80 text-amber-300 border-amber-700/50"
  },
  campaign_setting: {
    label: "Campaign Config",
    colorClass: "bg-slate-900 text-slate-300 border-slate-700"
  },
  web_canon: {
    label: "Web Canon",
    colorClass: "bg-indigo-950/80 text-indigo-300 border-indigo-700/50"
  },
  assistant_upload: {
    label: "Session Upload (Tier 2)",
    colorClass: "bg-cyan-950/80 text-cyan-300 border-cyan-700/50"
  }
};

export const RightContextDrawer: React.FC = () => {
  const {
    isRightDrawerOpen,
    setIsRightDrawerOpen,
    rightDrawerTab,
    setRightDrawerTab,
    setActiveView,
    activeProject,
    updateActiveProject,
    messages,
    appendMessage,
    updateMessageById,
    deleteMessageById,
    characters,
    upsertCharacter,
    deleteCharacterById,
    toggleEntityInScene,
    inspectEntityInCodex,
    loreSources,
    upsertLoreSource,
    removeLoreSource,
    notes,
    setNotes,
    tasks,
    setTasks,
    user,
    syncStatus,
    googleAccessToken,
    connectGoogleWorkspace,
    setPendingAssistantAdjustment,
    showToast
  } = useCampaignStore();

  const storeDispatcherSlice = useMemo(
    () => ({
      activeProject,
      updateActiveProject,
      characters,
      upsertCharacter,
      deleteCharacter: deleteCharacterById,
      messages,
      appendMessage,
      updateMessageById,
      deleteMessageById,
      loreSources,
      upsertLoreSource,
      deleteLoreSource: removeLoreSource,
      notes,
      setNotes,
      tasks,
      setTasks,
      user,
      syncStatus,
      workspaceAccessToken: googleAccessToken
    }),
    [
      activeProject,
      updateActiveProject,
      characters,
      upsertCharacter,
      deleteCharacterById,
      messages,
      appendMessage,
      updateMessageById,
      deleteMessageById,
      loreSources,
      upsertLoreSource,
      removeLoreSource,
      notes,
      setNotes,
      tasks,
      setTasks,
      user,
      syncStatus,
      googleAccessToken
    ]
  );

  // Studio Assistant State (persisted per project in Cloud Firestore)
  const [oocMessages, setOocMessages] = useState<OocChatMessage[]>([]);
  const [oocInput, setOocInput] = useState("");
  const [isOocLoading, setIsOocLoading] = useState(false);
  const [oocElapsedMs, setOocElapsedMs] = useState(0);
  const oocEndRef = useRef<HTMLDivElement | null>(null);
  const oocAbortControllerRef = useRef<AbortController | null>(null);
  const assistantCloudLoadedRef = useRef(false);

  const slimSourcesForAssistant = (rawSources: typeof loreSources) =>
    (rawSources || []).map((s: any) => {
      const { fileBase64, semanticIndex, ...rest } = s || {};
      const slimSemanticIndex = semanticIndex
        ? {
            ...semanticIndex,
            chunks: Array.isArray(semanticIndex.chunks)
              ? semanticIndex.chunks.map(({ embedding, ...cRest }: any) => cRest)
              : undefined
          }
        : undefined;
      return {
        ...rest,
        ...(slimSemanticIndex ? { semanticIndex: slimSemanticIndex } : {})
      };
    });

  const stopOocGeneration = () => {
    if (oocAbortControllerRef.current) {
      oocAbortControllerRef.current.abort();
      oocAbortControllerRef.current = null;
    }
    setIsOocLoading(false);
  };

  useEffect(() => {
    if (!isOocLoading) {
      setOocElapsedMs(0);
      return;
    }
    const startMs = Date.now();
    setOocElapsedMs(0);
    const interval = window.setInterval(() => {
      setOocElapsedMs(Date.now() - startMs);
    }, 100);
    return () => window.clearInterval(interval);
  }, [isOocLoading]);

  // Interactive Citation Popover state (hover or click)
  const [activeCitationKey, setActiveCitationKey] = useState<string | null>(null);
  // Expanded Verbatim Diff state per proposal ID
  const [expandedDiffIds, setExpandedDiffIds] = useState<Record<string, boolean>>({});

  // Live OOC Banter / Side-Channel Whisper State (separate from Assistant)
  const [liveWhispers, setLiveWhispers] = useState<
    { id: string; role: "user" | "nyx"; content: string; timestamp: string; turnRef?: number; durationMs?: number }[]
  >([]);
  const [whisperInput, setWhisperInput] = useState("");
  const [isWhisperLoading, setIsWhisperLoading] = useState(false);
  const liveOocEndRef = useRef<HTMLDivElement | null>(null);

  // Live Narrator Prompt Inspector state (Context & Roster tab)
  const [isPromptInspectorOpen, setIsPromptInspectorOpen] = useState(false);
  const [expandedXmlSectionIds, setExpandedXmlSectionIds] = useState<Record<string, boolean>>({
    romance_and_heat_calibration: true,
    active_cast_voice_and_canon_locks: true,
    turn_frontier_anchor: true
  });

  // Diagnostic Suite State
  const [diagnosticReport, setDiagnosticReport] = useState<StudioDiagnosticReport | null>(null);
  const [isRunningDiagnostics, setIsRunningDiagnostics] = useState(false);
  const [probeQueryInput, setProbeQueryInput] = useState("");
  const [expandedPillarIds, setExpandedPillarIds] = useState<Record<string, boolean>>({
    author_style_drift: true,
    character_voice_drift: true
  });
  const [appliedRemediationIds, setAppliedRemediationIds] = useState<Record<string, boolean>>({});

  // Subscribe to Cloud Firestore for Studio Assistant & Live OOC session per project
  const lastSyncedAssistantJsonRef = useRef<string>("");

  useEffect(() => {
    assistantCloudLoadedRef.current = false;
    lastSyncedAssistantJsonRef.current = JSON.stringify({ oocMessages: [], liveWhispers: [] });
    setOocMessages([]);
    setLiveWhispers([]);
    if (!isFirebaseConfigured || !db || !user?.uid || !activeProject?.id) {
      assistantCloudLoadedRef.current = true;
      return;
    }

    const sessionRef = doc(db, `users/${user.uid}/projects/${activeProject.id}/assistant`, "session");
    const unsub = onSnapshot(
      sessionRef,
      (snap) => {
        if (snap.exists()) {
          const data = snap.data();
          const nextOoc = Array.isArray(data.oocMessages) ? (data.oocMessages as OocChatMessage[]) : [];
          const nextWhispers = Array.isArray(data.liveWhispers) ? data.liveWhispers : [];
          lastSyncedAssistantJsonRef.current = JSON.stringify({
            oocMessages: nextOoc.slice(-30),
            liveWhispers: nextWhispers.slice(-30)
          });
          setOocMessages(nextOoc);
          setLiveWhispers(nextWhispers);
        }
        assistantCloudLoadedRef.current = true;
      },
      () => {
        assistantCloudLoadedRef.current = true;
      }
    );

    return () => unsub();
  }, [user?.uid, activeProject?.id]);

  // Persist Studio Assistant & Live OOC session changes directly to Cloud Firestore only when modified
  useEffect(() => {
    if (!assistantCloudLoadedRef.current || !isFirebaseConfigured || !db || !user?.uid || !activeProject?.id) {
      return;
    }
    const payloadObj = {
      oocMessages: oocMessages.slice(-30),
      liveWhispers: liveWhispers.slice(-30)
    };
    const serialized = JSON.stringify(payloadObj);
    if (serialized === lastSyncedAssistantJsonRef.current) {
      return;
    }
    const timer = window.setTimeout(() => {
      lastSyncedAssistantJsonRef.current = serialized;
      const sessionRef = doc(db, `users/${user.uid}/projects/${activeProject.id}/assistant`, "session");
      setDoc(
        sessionRef,
        stripUndefinedDeep({
          ...payloadObj,
          updatedAt: new Date().toISOString()
        }),
        { merge: true }
      ).catch(() => {});
    }, 350);
    return () => window.clearTimeout(timer);
  }, [oocMessages, liveWhispers, user?.uid, activeProject?.id]);

  // Aggregate Turn-by-Turn Nyx Live OOC Commentary Stream from Adventure Messages
  const turnCommentaryItems = useMemo(() => {
    const items: {
      id: string;
      turnNumber: number;
      turnHeader?: string;
      timestamp: string;
      commentary: string;
      icPreview: string;
      versionInfo?: string;
    }[] = [];

    messages.forEach((m, idx) => {
      if (m.role === "user") return;
      const activeVer =
        Array.isArray(m.versions) &&
        typeof m.activeVersionIndex === "number" &&
        m.versions[m.activeVersionIndex]
          ? m.versions[m.activeVersionIndex]
          : null;
      const rawContent = activeVer?.content || m.content || "";
      const split = splitNarrativeAndNyxCommentary(rawContent);
      const commentary =
        (activeVer?.nyxCommentary && activeVer.nyxCommentary.trim()) ||
        (m.nyxCommentary && m.nyxCommentary.trim()) ||
        (split.nyxCommentary && split.nyxCommentary.trim()) ||
        synthesizeContextualNyxCommentary({
          icProse: split.icProse || rawContent,
          userNickname: activeProject.userNickname || "Adventurer",
          extraSpicyMode: Boolean(activeProject.extraSpicyMode),
          activeAuthorString: activeProject.creatorNames || "Master Literary",
          turnIndex: idx + 1
        });

      items.push({
        id: `turn-ooc-${m.id}-${m.activeVersionIndex ?? 0}`,
        turnNumber: idx + 1,
        turnHeader: m.turnHeader,
        timestamp: activeVer?.timestamp || m.timestamp || "",
        commentary,
        icPreview: (split.icProse || rawContent).slice(0, 110),
        versionInfo:
          Array.isArray(m.versions) && m.versions.length > 1
            ? `Take ${(m.activeVersionIndex ?? m.versions.length - 1) + 1} of ${m.versions.length}`
            : undefined
      });
    });
    return items;
  }, [messages, activeProject.userNickname, activeProject.extraSpicyMode, activeProject.creatorNames]);

  useEffect(() => {
    if (rightDrawerTab === "nyx" && oocEndRef.current?.parentElement) {
      const container = oocEndRef.current.parentElement;
      container.scrollTop = container.scrollHeight;
    }
  }, [oocMessages.length, rightDrawerTab]);

  useEffect(() => {
    if (rightDrawerTab === "live_ooc" && liveOocEndRef.current?.parentElement) {
      const container = liveOocEndRef.current.parentElement;
      container.scrollTop = container.scrollHeight;
    }
  }, [turnCommentaryItems.length, liveWhispers.length, rightDrawerTab]);

  // Granular Lore Context & Token Metrics
  const loreContext = useMemo(() => {
    return computeGranularLoreContext(
      characters,
      messages,
      activeProject.slidingContextTurns || 12
    );
  }, [characters, messages, activeProject.slidingContextTurns]);

  const singletonProtagonist = useMemo(() => {
    if (activeProject.activeCharacterId) {
      const match = characters.find((c) => c.id === activeProject.activeCharacterId);
      if (match) return match;
    }
    return loreContext.pcEntities[0] || null;
  }, [activeProject.activeCharacterId, characters, loreContext.pcEntities]);

  const latestTurnBreakdown = useMemo(() => {
    const lastNyx = [...messages].reverse().find((m) => m.role !== "user") || messages[messages.length - 1];
    if (!lastNyx) {
      return {
        inputTokens: 0,
        retrievalTokens: 0,
        thinkingTokens: 0,
        outputTokens: 0,
        totalTokens: 0
      };
    }
    return resolveTokenBreakdown(lastNyx, characters);
  }, [messages, characters]);

  const tokenPcts = useMemo(() => {
    return calculateTokenPercentages(latestTurnBreakdown);
  }, [latestTurnBreakdown]);

  // Live Compiled Narrator System Prompt v2.0 for Context & Roster Inspector
  const compiledNarratorPrompt = useMemo(() => {
    const activeSources = loreSources.filter((s) => s.isActive);
    const activeSourcesText = activeSources
      .slice(0, 8)
      .map(
        (s) =>
          `\n### In-Context Lore Source: ${s.name} (${s.category || s.type})\n${(
            s.content ||
            s.summary ||
            ""
          ).slice(0, 600)}`
      )
      .join("\n\n");

    const pcNames = singletonProtagonist ? [singletonProtagonist.name] : [];

    const loreDbPreview = [
      ...(singletonProtagonist
        ? [
            `[Tier 1 Protagonist · 100%] ${singletonProtagonist.name} (${
              singletonProtagonist.role || "Protagonist"
            }): ${singletonProtagonist.personaSynthesis || singletonProtagonist.description || ""}`
          ]
        : []),
      ...loreContext.granularEntities.map(
        (g) =>
          `[Tier 2 · ${g.weightPercent}% wt] ${g.entity.name} (${g.entity.role || g.entity.type || "Entry"}): ${(
            g.entity.personaSynthesis ||
            g.entity.description ||
            ""
          ).slice(0, 300)}`
      )
    ].join("\n\n");

    return buildNarratorSystemPrompt({
      project: activeProject,
      characters,
      activeEntities: loreContext.allActiveContextLore,
      messages,
      loreDatabaseSection: loreDbPreview,
      inContextSourcesPrompt: activeSourcesText,
      notes,
      tasks,
      pcNames
    });
  }, [activeProject, characters, singletonProtagonist, loreContext, loreSources, messages, notes, tasks]);

  // Navigate to a citation's deep-link target (Narrative Turn, Codex Profile, Grounding Doc, Drive, or Web URL)
  const handleCitationNavigate = (cit: AssistantCitation) => {
    const closeDrawerOnMobile = () => {
      if (typeof window !== "undefined" && window.innerWidth < 768) {
        setIsRightDrawerOpen(false);
      }
    };

    if (cit.sourceType === "narrative_turn") {
      setActiveView("adventure");
      closeDrawerOnMobile();
      const targetMsg =
        (cit.messageId && messages.find((m) => m.id === cit.messageId)) ||
        (cit.entityId && messages.find((m) => m.id === cit.entityId)) ||
        (cit.turnNumber && messages[cit.turnNumber - 1]);
      setTimeout(() => {
        window.dispatchEvent(
          new CustomEvent("nyx_jump_to_turn", {
            detail: { turnNumber: cit.turnNumber, messageId: targetMsg?.id || cit.messageId || cit.entityId }
          })
        );
      }, 40);
      showToast("Jumped to Narrative Turn", `Scrolled to ${cit.sourceTitle}.`, "info");
      return;
    }

    if (cit.sourceType === "codex_profile") {
      if (cit.entityId) {
        inspectEntityInCodex(cit.entityId);
      } else {
        setActiveView("codex");
      }
      closeDrawerOnMobile();
      return;
    }

    if (cit.sourceType === "campaign_doc" || cit.sourceType === "keep_note") {
      setActiveView("workspace");
      closeDrawerOnMobile();
      return;
    }

    if (cit.sourceType === "campaign_setting") {
      setActiveView("narrative");
      closeDrawerOnMobile();
      return;
    }

    if (
      (cit.sourceType === "google_drive" || cit.sourceType === "web_canon") &&
      cit.deepLink &&
      cit.deepLink.startsWith("http")
    ) {
      window.open(cit.deepLink, "_blank", "noopener,noreferrer");
    }
  };

  // Stage an import proposal directly from a Google Drive citation or matched file
  const handleStageDriveImportProposal = (
    msgId: string,
    driveFile: { id: string; name: string; quote?: string; webViewLink?: string }
  ) => {
    const newProposal: StagedActionProposal = {
      id: `prop-drive-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      actionType: "import_drive_file_to_lore",
      badgeLabel: "IMPORT FROM DRIVE",
      targetModule: "Grounding Sources (Google Drive)",
      targetEntityName: driveFile.name,
      summary: `Import Google Drive file "${driveFile.name}" into active campaign grounding sources`,
      beforeVerbatim: "(Not currently in active campaign grounding sources)",
      afterVerbatim: [
        `Title: ${driveFile.name}`,
        `Drive ID: ${driveFile.id}`,
        `Category: world_lore`,
        `Active in Prompt: true`,
        ``,
        driveFile.quote || ""
      ].join("\n"),
      args: {
        driveFileId: driveFile.id,
        title: driveFile.name,
        category: "world_lore",
        content: driveFile.quote || "",
        webViewLink: driveFile.webViewLink
      },
      status: "pending"
    };

    setOocMessages((prev) =>
      prev.map((m) =>
        m.id === msgId
          ? {
              ...m,
              stagedProposals: [...(m.stagedProposals || []), newProposal]
            }
          : m
      )
    );
    setExpandedDiffIds((prev) => ({ ...prev, [newProposal.id]: true }));
  };

  // Approve & Apply a Staged Action Proposal
  const handleApproveProposal = (msgId: string, proposal: StagedActionProposal, forceReapply = false) => {
    if (proposal.status !== "pending" && !forceReapply) return;
    const receipt = applyStagedActionProposal({ ...proposal, status: "pending" }, storeDispatcherSlice);
    if (!receipt) {
      showToast(
        "Action Blocked",
        "This proposal could not be applied (player turns are immutable).",
        "error"
      );
      return;
    }

    setOocMessages((prev) =>
      prev.map((m) => {
        if (m.id !== msgId) return m;
        const updatedProposals = (m.stagedProposals || []).map((p) =>
          p.id === proposal.id ? { ...p, status: "approved" as const } : p
        );
        const existingMutations = m.appliedMutations || [];
        const updatedMutations = forceReapply
          ? existingMutations
          : [...existingMutations, receipt];
        return {
          ...m,
          stagedProposals: updatedProposals,
          appliedMutations: updatedMutations
        };
      })
    );

    if (proposal.actionType === "edit_storyteller_turn" || proposal.actionType === "append_storyteller_turn") {
      const turnNum = proposal.args?.turnNumber || messages.length;
      const targetId = proposal.args?.id;
      setTimeout(() => {
        window.dispatchEvent(
          new CustomEvent("nyx_jump_to_turn", {
            detail: { turnNumber: turnNum, messageId: targetId }
          })
        );
      }, 50);
    }

    setPendingAssistantAdjustment((prev) => ({
      userRequest: prev?.projectId === activeProject.id ? prev.userRequest : proposal.summary,
      assistantReply: prev?.projectId === activeProject.id ? prev.assistantReply : undefined,
      proposalSummaries: Array.from(
        new Set([
          ...((prev?.projectId === activeProject.id && prev.proposalSummaries) || []),
          `APPROVED ${proposal.badgeLabel} (${proposal.targetModule}): ${proposal.summary}`
        ])
      ),
      turnCountAtCreation: messages.length,
      projectId: activeProject.id,
      updatedAt: Date.now()
    }));

    showToast("Change Approved & Applied", `${receipt.targetLabel}: ${receipt.summary}`, "success");
  };

  const handleApproveAllProposals = (msgId: string, proposals: StagedActionProposal[]) => {
    const pending = proposals.filter((p) => p.status === "pending");
    if (pending.length === 0) return;
    for (const p of pending) {
      handleApproveProposal(msgId, p);
    }
  };

  const handleSyncTraitProposalToNarrativeTurn = (proposal: StagedActionProposal) => {
    if (isOocLoading) return;
    const diffLines = computeVerbatimLineDiff(proposal.beforeVerbatim, proposal.afterVerbatim);
    const removedLines = diffLines
      .filter((l) => l.type === "removed")
      .map((l) => l.text.trim())
      .filter(Boolean)
      .join(" ; ");
    const addedLines = diffLines
      .filter((l) => l.type === "added")
      .map((l) => l.text.trim())
      .filter(Boolean)
      .join(" ; ");

    const promptText = removedLines && addedLines
      ? `Edit the Storyteller narrative turn in the Adventure Log to replace the outdated trait (${removedLines}) with the updated canonical trait (${addedLines}).`
      : `Edit the Storyteller narrative turn in the Adventure Log to reflect this updated trait from ${proposal.targetEntityName}: ${addedLines || proposal.afterVerbatim.slice(0, 300)}`;
    submitOocPromptText(promptText);
  };

  // Reject a Staged Action Proposal
  const handleRejectProposal = (msgId: string, proposalId: string) => {
    setOocMessages((prev) =>
      prev.map((m) => {
        if (m.id !== msgId) return m;
        return {
          ...m,
          stagedProposals: (m.stagedProposals || []).map((p) =>
            p.id === proposalId ? { ...p, status: "rejected" as const } : p
          )
        };
      })
    );
    showToast("Proposal Dismissed", "No changes were made to your campaign.", "info");
  };

  const handleSendLiveWhisper = async (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    const trimmed = whisperInput.trim();
    if (!trimmed || isWhisperLoading) return;

    const userWhisper = {
      id: `whisp-${Date.now()}-u`,
      role: "user" as const,
      content: trimmed,
      timestamp: new Date().toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" }),
      turnRef: messages.length
    };
    setLiveWhispers((prev) => [...prev, userWhisper]);
    setWhisperInput("");
    setIsWhisperLoading(true);
    const reqStartMs = Date.now();

    try {
      const recentSlice = messages.slice(-4);
      const data = await safeFetchJson<any>("/api/workspace-assistant", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        timeout: 60000,
        body: JSON.stringify({
          prompt: `[LIVE OOC COMMENTARY STREAM — Respond as Nyx in your conversational, witty${
            activeProject.extraSpicyMode ? ", extra-spicy, teasing, unfiltered" : ""
          } co-conspirator persona in 1 to 3 short sentences reacting to the player's remark and current scene]: ${trimmed}`,
          messages: liveWhispers.slice(-6),
          project: activeProject,
          characters,
          adventureMessages: recentSlice,
          sources: slimSourcesForAssistant(loreSources)
        })
      });
      const replyDurationMs = typeof data.durationMs === "number" ? data.durationMs : Date.now() - reqStartMs;
      const replyText =
        data.reply || data.text || data.response || "Oh, I see exactly where you're taking this scene.";
      setLiveWhispers((prev) => [
        ...prev,
        {
          id: `whisp-${Date.now()}-n`,
          role: "nyx",
          content: replyText,
          timestamp: new Date().toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" }),
          turnRef: messages.length,
          durationMs: replyDurationMs
        }
      ]);
    } catch (err: any) {
      showToast("Live OOC Notice", err?.message || "Could not send OOC remark.", "error");
    } finally {
      setIsWhisperLoading(false);
    }
  };

  const handleRunDiagnostics = async (customQuery?: string) => {
    if (isRunningDiagnostics) return;
    setIsRunningDiagnostics(true);
    try {
      const report = await runFullStudioDiagnostics(
        storeDispatcherSlice,
        customQuery !== undefined ? customQuery : probeQueryInput
      );
      setDiagnosticReport(report);
      showToast(
        "7-Pillar Audit Complete",
        `Overall studio health: ${report.overallScore}% (${report.durationMs}ms).`,
        report.overallStatus === "pass" ? "success" : "info"
      );
    } catch (err: any) {
      showToast("Diagnostic Error", err?.message || "Failed to execute studio diagnostics.", "error");
    } finally {
      setIsRunningDiagnostics(false);
    }
  };

  const handleApplyRemediation = (action: DiagnosticRemediationAction) => {
    const receipt = applyDiagnosticRemediation(action, storeDispatcherSlice);
    setAppliedRemediationIds((prev) => ({ ...prev, [action.id]: true }));
    showToast("Applied Auto-Remediation", `${receipt.targetLabel}: ${receipt.summary}`, "success");
    runFullStudioDiagnostics(storeDispatcherSlice, probeQueryInput)
      .then((updated) => setDiagnosticReport(updated))
      .catch(() => {});
  };

  const submitOocPromptText = async (rawPrompt: string) => {
    const trimmed = rawPrompt.trim();
    if (!trimmed || isOocLoading) return;

    const userMsg: OocChatMessage = {
      id: `ooc-${Date.now()}-u`,
      role: "user",
      content: trimmed,
      timestamp: new Date().toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })
    };

    const nextHistory = [...oocMessages, userMsg];
    setOocMessages(nextHistory);
    setOocInput("");
    setIsOocLoading(true);
    const reqStartMs = Date.now();

    // Immediately register this Assistant instruction so clicking Regenerate applies it right away
    setPendingAssistantAdjustment({
      userRequest: trimmed,
      turnCountAtCreation: messages.length,
      projectId: activeProject.id,
      updatedAt: Date.now()
    });

    if (oocAbortControllerRef.current) {
      oocAbortControllerRef.current.abort();
    }
    const controller = new AbortController();
    oocAbortControllerRef.current = controller;

    try {
      // Pass the FULL narrative turn log and Google Drive OAuth token without duplicating the payload
      const slimSources = slimSourcesForAssistant(loreSources);
      const { sources: _omitProjectSources, ...slimProject } = activeProject as any;
      const data = await safeFetchJson<any>("/api/workspace-assistant", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        signal: controller.signal,
        timeout: 95000,
        body: JSON.stringify({
          prompt: trimmed,
          messages: nextHistory.slice(-12),
          project: slimProject,
          characters,
          adventureMessages: messages,
          sources: slimSources,
          notes,
          tasks,
          googleAccessToken
        })
      });
      const replyDurationMs = typeof data.durationMs === "number" ? data.durationMs : Date.now() - reqStartMs;

      // If the server attached a diagnosticReport (or if user asked for a diagnostic/audit), enrich it with client checks
      let attachedReport: StudioDiagnosticReport | null = null;
      if (data.diagnosticReport) {
        try {
          attachedReport = await runFullStudioDiagnostics(storeDispatcherSlice, trimmed);
          setDiagnosticReport(attachedReport);
        } catch {
          attachedReport = data.diagnosticReport;
          setDiagnosticReport(data.diagnosticReport);
        }
      }

      const citations: AssistantCitation[] = Array.isArray(data.citations) ? data.citations : [];
      const stagedProposals: StagedActionProposal[] = Array.isArray(data.stagedProposals)
        ? data.stagedProposals
        : [];
      const driveFilesMatched = Array.isArray(data.driveFilesMatched)
        ? data.driveFilesMatched
        : undefined;

      const replyText =
        data.reply ||
        data.text ||
        data.response ||
        "I have cross-referenced your campaign sources and prepared my findings.";

      const nyxReply: OocChatMessage = {
        id: `ooc-${Date.now()}-n`,
        role: "nyx",
        content: replyText,
        timestamp: new Date().toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" }),
        durationMs: replyDurationMs,
        citations: citations.length > 0 ? citations : undefined,
        stagedProposals: stagedProposals.length > 0 ? stagedProposals : undefined,
        driveFilesMatched,
        diagnosticReport: attachedReport
      };

      setOocMessages((prev) => [...prev, nyxReply]);

      setPendingAssistantAdjustment({
        userRequest: trimmed,
        assistantReply: replyText.slice(0, 1200),
        proposalSummaries: stagedProposals.map(
          (p) => `${p.badgeLabel} (${p.targetModule}): ${p.summary}`
        ),
        turnCountAtCreation: messages.length,
        projectId: activeProject.id,
        updatedAt: Date.now()
      });

      if (stagedProposals.length > 0) {
        showToast(
          "Action Proposal Ready",
          `${stagedProposals.length} proposed change(s) staged for your review and confirmation.`,
          "info"
        );
      }
    } catch (err: any) {
      const msg = String(err?.message || "");
      if (controller.signal.aborted || msg.toLowerCase().includes("cancelled by user") || err?.name === "AbortError") {
        showToast("Assistant Stopped", "Stopped waiting for the Assistant reply.", "info");
      } else {
        showToast("Assistant Error", msg || "Could not reach Studio Assistant.", "error");
      }
    } finally {
      if (oocAbortControllerRef.current === controller) {
        oocAbortControllerRef.current = null;
      }
      setIsOocLoading(false);
    }
  };

  const handleSendOocMessage = async (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    await submitOocPromptText(oocInput);
  };

  // Render Assistant Prose with interactive [1], [2] citation popovers and unobtrusive ✦ synthesis markers
  const renderCitedAssistantMessage = (msg: OocChatMessage) => {
    const citations = msg.citations || [];
    const citationByNumber = new Map<string, AssistantCitation>();
    citations.forEach((c) => citationByNumber.set(String(c.id), c));

    const paragraphs = String(msg.content || "").split(/\n\n+/);

    return (
      <div className="space-y-2.5 text-xs text-slate-100 leading-relaxed">
        {paragraphs.map((para, pIdx) => {
          // Tokenize paragraph by [1], [2], [1, 2], or ✦ markers
          const tokens = para.split(/(\[\d+(?:\s*,\s*\d+)*\]|✦)/g);
          return (
            <div key={pIdx} className="leading-relaxed whitespace-pre-wrap break-words">
              {tokens.map((token, tIdx) => {
                if (token === "✦") {
                  return (
                    <span
                      key={tIdx}
                      className="inline-flex items-center justify-center mx-0.5 px-1 py-0.5 rounded bg-amber-500/15 text-amber-300 border border-amber-500/30 text-[10px] font-semibold align-baseline cursor-help"
                      title="Synthesized across cited sources (cross-referenced inference)"
                    >
                      ✦
                    </span>
                  );
                }

                const bracketMatch = token.match(/^\[(\d+(?:\s*,\s*\d+)*)\]$/);
                if (bracketMatch) {
                  const nums = bracketMatch[1]
                    .split(",")
                    .map((n) => n.trim())
                    .filter(Boolean);

                  return (
                    <React.Fragment key={tIdx}>
                      {nums.map((num, nIdx) => {
                        const cit = citationByNumber.get(num);
                        if (!cit) {
                          return (
                            <span key={nIdx} className="text-slate-400 font-mono text-[10px]">
                              [{num}]
                            </span>
                          );
                        }
                        const popKey = `${msg.id}-inline-${pIdx}-${tIdx}-${num}`;
                        const isOpen = activeCitationKey === popKey;
                        const meta = SOURCE_TYPE_META[cit.sourceType] || SOURCE_TYPE_META.codex_profile;

                        return (
                          <span
                            key={nIdx}
                            className="relative inline-block mx-0.5 align-baseline"
                            onMouseEnter={() => setActiveCitationKey(popKey)}
                            onMouseLeave={() =>
                              setActiveCitationKey((prev) => (prev === popKey ? null : prev))
                            }
                          >
                            <button
                              type="button"
                              onClick={() => {
                                if (isOpen) {
                                  handleCitationNavigate(cit);
                                } else {
                                  setActiveCitationKey(popKey);
                                }
                              }}
                              className={`inline-flex items-center gap-1 px-1.5 py-0.5 rounded border text-[10px] font-mono-tabular font-semibold transition-colors cursor-pointer ${meta.colorClass}`}
                              title={`${cit.sourceTitle}: "${cit.verbatimQuote}"`}
                            >
                              <span>[{cit.id}]</span>
                              {cit.isSingleSourceUnique && (
                                <span
                                  className="text-[9px] text-amber-300 font-sans"
                                  title="Unique to a single source in campaign history"
                                >
                                  • 1-Src
                                </span>
                              )}
                            </button>

                            {isOpen && (
                              <div className="absolute right-0 sm:left-0 bottom-full mb-1.5 w-72 p-3 rounded-xl bg-slate-950 border border-slate-700 shadow-2xl z-50 text-left space-y-2 animate-fade-in">
                                <div className="flex items-center justify-between gap-1.5">
                                  <span
                                    className={`px-1.5 py-0.5 rounded border text-[10px] font-semibold ${meta.colorClass}`}
                                  >
                                    [{cit.id}] {meta.label}
                                  </span>
                                  {cit.isSingleSourceUnique && (
                                    <span className="px-1.5 py-0.5 rounded bg-amber-950/90 border border-amber-700/50 text-[9px] text-amber-300 font-medium">
                                      Single-Source Fact
                                    </span>
                                  )}
                                </div>

                                <div className="text-xs font-semibold text-slate-100 leading-snug">
                                  {cit.sourceTitle}
                                </div>

                                <blockquote className="p-2 rounded-lg bg-slate-900/95 border-l-2 border-violet-500 text-[11px] text-slate-300 italic leading-relaxed line-clamp-5">
                                  "{cit.verbatimQuote}"
                                </blockquote>

                                <div className="flex items-center justify-between gap-2 pt-1 border-t border-slate-800/80">
                                  <button
                                    type="button"
                                    onClick={() => handleCitationNavigate(cit)}
                                    className="text-[11px] font-semibold text-violet-300 hover:text-violet-200 flex items-center gap-1 cursor-pointer"
                                  >
                                    <span>
                                      {cit.sourceType === "narrative_turn"
                                        ? `Jump to Turn #${cit.turnNumber || ""}`
                                        : cit.sourceType === "codex_profile"
                                        ? "Open in Lore Codex"
                                        : cit.sourceType === "google_drive"
                                        ? "Open in Google Drive"
                                        : cit.sourceType === "web_canon"
                                        ? "Open Web Source"
                                        : "Open in Studio"}
                                    </span>
                                    <ExternalLink size={11} />
                                  </button>

                                  {cit.sourceType === "google_drive" && cit.driveFileId && (
                                    <button
                                      type="button"
                                      onClick={() =>
                                        handleStageDriveImportProposal(msg.id, {
                                          id: cit.driveFileId!,
                                          name: cit.sourceTitle.replace(/^Google Drive:\s*/i, ""),
                                          quote: cit.verbatimQuote,
                                          webViewLink: cit.deepLink
                                        })
                                      }
                                      className="text-[10px] px-2 py-0.5 rounded bg-blue-600/25 hover:bg-blue-600/40 border border-blue-500/40 text-blue-200 font-medium cursor-pointer"
                                    >
                                      + Stage Import
                                    </button>
                                  )}
                                </div>
                              </div>
                            )}
                          </span>
                        );
                      })}
                    </React.Fragment>
                  );
                }

                return <span key={tIdx}>{token}</span>;
              })}
            </div>
          );
        })}
      </div>
    );
  };

  // 3 Unified Drawer Tabs: Live OOC, Assistant, Context & Roster
  const drawerTabs: { id: RightDrawerTab; label: string; icon: React.ReactNode; badge?: number }[] = [
    {
      id: "live_ooc",
      label: "Live OOC",
      icon: <Flame size={15} />,
      badge: turnCommentaryItems.length + liveWhispers.length
    },
    { id: "nyx", label: "Assistant", icon: <MessageSquare size={15} /> },
    {
      id: "context",
      label: "Context & Roster",
      icon: <Cpu size={15} />,
      badge: loreContext.allActiveContextLore.length
    }
  ];

  const handleToggleExtraSpicy = () => {
    const nextVal = !activeProject.extraSpicyMode;
    updateActiveProject({ extraSpicyMode: nextVal });
    showToast(
      nextVal ? "Extra Spicy Mode: ON" : "Extra Spicy Mode: OFF",
      nextVal
        ? "Bold romance/heat unlocked in IC prose & unfiltered Nyx spice in Studio Drawer."
        : "Standard campaign heat calibration restored.",
      "info"
    );
  };

  if (!isRightDrawerOpen) {
    return (
      <aside className="w-16 border-l border-slate-800/80 bg-[#0f172a] hidden md:flex flex-col items-center py-3 justify-between shrink-0 select-none">
        <div className="flex flex-col items-center gap-3 w-full">
          <button
            type="button"
            onClick={() => setIsRightDrawerOpen(true)}
            className="w-10 h-10 rounded-lg flex items-center justify-center text-slate-400 hover:text-slate-100 hover:bg-slate-800/70 transition-colors cursor-pointer"
            title="Expand Studio Context & Assistant"
          >
            <PanelRightOpen size={18} />
          </button>

          <div className="w-8 h-px bg-slate-800" />

          {drawerTabs.map((t) => {
            const active = rightDrawerTab === t.id;
            return (
              <button
                key={t.id}
                type="button"
                onClick={() => {
                  setRightDrawerTab(t.id);
                  setIsRightDrawerOpen(true);
                }}
                className={`w-10 h-10 rounded-lg flex items-center justify-center transition-colors cursor-pointer ${
                  active
                    ? "bg-violet-600/20 text-violet-300 border border-violet-500/40"
                    : "text-slate-400 hover:text-slate-100 hover:bg-slate-800/60"
                }`}
                title={`Open ${t.label}`}
              >
                {t.icon}
              </button>
            );
          })}
        </div>

        <div className="flex flex-col items-center gap-2">
          <button
            type="button"
            onClick={handleToggleExtraSpicy}
            className={`w-10 h-10 rounded-lg flex items-center justify-center border transition-colors cursor-pointer ${
              activeProject.extraSpicyMode
                ? "bg-rose-600/25 border-rose-500/60 text-rose-300"
                : "text-slate-400 hover:text-slate-100 hover:bg-slate-800/70 border-slate-800"
            }`}
            title={`Extra Spicy Mode: ${activeProject.extraSpicyMode ? "ON" : "OFF"} (Click to toggle)`}
          >
            <Flame size={16} className={activeProject.extraSpicyMode ? "text-rose-400" : "text-slate-400"} />
          </button>
          <button
            type="button"
            onClick={() => {
              setRightDrawerTab("context");
              setIsRightDrawerOpen(true);
              handleRunDiagnostics();
            }}
            className="w-10 h-10 rounded-lg flex items-center justify-center text-emerald-400 hover:bg-slate-800/70 border border-slate-800 transition-colors cursor-pointer"
            title="Run 7-Pillar System & Continuity Diagnostic"
          >
            <Activity size={16} />
          </button>
          <div
            className="w-10 h-10 rounded-lg flex items-center justify-center text-[10px] font-mono-tabular text-slate-400 bg-slate-900/70 border border-slate-800"
            title={`Active Context Entities: ${loreContext.allActiveContextLore.length}`}
          >
            {loreContext.allActiveContextLore.length}
          </div>
        </div>
      </aside>
    );
  }

  return (
    <div className="fixed inset-0 z-50 md:static md:z-auto flex justify-end select-none">
      {/* Mobile Backdrop */}
      <div
        className="fixed inset-0 bg-black/70 backdrop-blur-sm md:hidden"
        onClick={() => setIsRightDrawerOpen(false)}
      />

      <aside className="relative w-full sm:w-96 max-w-full md:max-w-none border-l border-slate-800/80 bg-[#0f172a] flex flex-col h-full shrink-0 select-none overflow-hidden z-10 shadow-2xl md:shadow-none">
        {/* Drawer Header & 3 Unified Tabs */}
        <div className="p-3 border-b border-slate-800/80 bg-slate-950/60 space-y-2.5 shrink-0">
          <div className="flex items-center justify-between gap-1.5">
            <span className="text-xs font-semibold text-slate-200 font-display truncate">
              Studio Context & Assistant
            </span>
            <div className="flex items-center gap-1 shrink-0">
              <button
                type="button"
                onClick={handleToggleExtraSpicy}
                className={`px-2 py-1 rounded-md text-[11px] font-semibold border flex items-center gap-1 transition-colors cursor-pointer ${
                  activeProject.extraSpicyMode
                    ? "bg-rose-600/25 border-rose-500/60 text-rose-200"
                    : "bg-slate-900 border-slate-800 text-slate-400 hover:text-slate-200"
                }`}
                title="Toggle Extra Spicy Mode across Storyteller, Live OOC, and Studio Assistant"
              >
                <Flame size={12} className={activeProject.extraSpicyMode ? "text-rose-400" : "text-slate-500"} />
                <span>Spicy: {activeProject.extraSpicyMode ? "ON" : "OFF"}</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  setRightDrawerTab("context");
                  handleRunDiagnostics();
                }}
                className="px-2 py-1 rounded-md text-[11px] font-medium text-emerald-300 bg-emerald-950/50 hover:bg-emerald-900/60 border border-emerald-700/40 flex items-center gap-1 transition-colors cursor-pointer"
                title="Run 7-Pillar System, Style & Continuity Audit"
              >
                <Activity size={12} />
                Audit
              </button>
              <button
                type="button"
                onClick={() => setIsRightDrawerOpen(false)}
                className="p-1.5 rounded-lg text-slate-400 hover:text-slate-100 hover:bg-slate-800/70 transition-colors cursor-pointer min-h-[36px] min-w-[36px] flex items-center justify-center"
                title="Close Studio Context & Assistant"
              >
                <PanelRightClose size={16} />
              </button>
            </div>
          </div>

          <div className="grid grid-cols-3 gap-1 p-1 bg-slate-950 border border-slate-800 rounded-lg">
            {drawerTabs.map((t) => (
              <button
                key={t.id}
                type="button"
                onClick={() => setRightDrawerTab(t.id)}
                className={`py-1.5 px-1.5 rounded-md text-[11px] font-medium transition-colors cursor-pointer whitespace-nowrap flex items-center justify-center gap-1 ${
                  rightDrawerTab === t.id
                    ? "bg-violet-600 text-white"
                    : "text-slate-400 hover:text-slate-200"
                }`}
              >
                <span>{t.label}</span>
                {typeof t.badge === "number" && t.badge > 0 && (
                  <span className="font-mono-tabular text-[10px] opacity-85">({t.badge})</span>
                )}
              </button>
            ))}
          </div>
        </div>

        {/* Tab 1: Nyx Live OOC Commentary Scroll Bar */}
        {rightDrawerTab === "live_ooc" && (
          <div className="flex-1 flex flex-col overflow-hidden">
            <div className="px-3.5 py-2.5 border-b border-slate-800/70 bg-slate-950/50 flex items-center justify-between gap-2 shrink-0">
              <div className="min-w-0">
                <div className="text-xs font-bold text-slate-100 font-display flex items-center gap-1.5">
                  <span>Nyx Live Commentary</span>
                </div>
                <div className="text-[10px] text-slate-400 truncate">
                  Real-time OOC reactions & side-bar commentary
                </div>
              </div>

              <button
                type="button"
                onClick={handleToggleExtraSpicy}
                className={`px-2.5 py-1 rounded-lg border text-[11px] font-semibold flex items-center gap-1 transition-colors cursor-pointer shrink-0 ${
                  activeProject.extraSpicyMode
                    ? "bg-rose-600/25 border-rose-500/60 text-rose-200"
                    : "bg-slate-900 border-slate-800 text-slate-400 hover:text-slate-200"
                }`}
                title="Toggle Extra Spicy Mode for IC Romantic/Sensual Tension & Nyx Live OOC Commentary"
              >
                <Flame size={12} className={activeProject.extraSpicyMode ? "text-rose-400" : "text-slate-500"} />
                <span>Extra Spicy: {activeProject.extraSpicyMode ? "ON" : "OFF"}</span>
              </button>
            </div>

            <div className="flex-1 overflow-y-auto p-3.5 space-y-3 select-text">
              {turnCommentaryItems.length === 0 && liveWhispers.length === 0 ? (
                <div className="p-4 rounded-xl bg-slate-950/60 border border-slate-800/80 text-xs text-slate-400 space-y-2.5">
                  <div className="font-semibold text-slate-200 flex items-center gap-1.5">
                    <Flame size={14} className="text-violet-400" />
                    <span>Dual-Channel IC / OOC Active</span>
                  </div>
                  <p className="leading-relaxed">
                    The main Adventure Log stays <strong>100% pure In-Character story prose</strong>.
                  </p>
                  <p className="leading-relaxed">
                    Every time a turn plays out or is regenerated, Nyx posts her live Out-of-Character director's commentary, pacing notes, and reactions right here.
                  </p>
                </div>
              ) : (
                <>
                  {turnCommentaryItems.map((item) => (
                    <div
                      key={item.id}
                      className="p-3 rounded-xl bg-slate-950/85 border border-violet-500/30 text-xs space-y-2"
                    >
                      <div className="flex items-center justify-between text-[11px] text-slate-400 border-b border-slate-800/70 pb-1.5">
                        <div className="flex items-center gap-1.5 min-w-0">
                          <span className="font-semibold text-violet-300 truncate">
                            Nyx Commentary · Turn {item.turnNumber}
                          </span>
                          {item.versionInfo && (
                            <span className="text-[10px] font-mono-tabular text-violet-400 bg-violet-950/70 px-1.5 py-0.5 rounded border border-violet-800/40 shrink-0">
                              {item.versionInfo}
                            </span>
                          )}
                        </div>
                        <span className="font-mono-tabular shrink-0">{item.timestamp}</span>
                      </div>

                      {item.turnHeader && (
                        <div className="text-[11px] font-medium text-slate-300">{item.turnHeader}</div>
                      )}

                      <div className="text-slate-100 leading-relaxed">
                        <ChatMessageMarkdown content={item.commentary} isUser={false} />
                      </div>

                      {item.icPreview && (
                        <div className="pt-1.5 border-t border-slate-800/60 text-[10px] text-slate-500 italic truncate">
                          Scene: "{item.icPreview}..."
                        </div>
                      )}
                    </div>
                  ))}

                  {liveWhispers.map((w) => (
                    <div
                      key={w.id}
                      className={`p-3 rounded-xl border text-xs space-y-1.5 ${
                        w.role === "user"
                          ? "bg-slate-900/90 border-slate-800 text-slate-200 ml-4"
                          : "bg-rose-950/20 border-rose-500/30 text-slate-100 mr-2"
                      }`}
                    >
                      <div className="flex items-center justify-between text-[11px] text-slate-400">
                        <span className="font-semibold text-slate-200">
                          {w.role === "user" ? "You (Sidebar Whisper)" : "Nyx (Live OOC)"}
                        </span>
                        <span className="font-mono-tabular">
                          {w.turnRef ? `Turn ${w.turnRef} · ` : ""}
                          {w.timestamp}
                        </span>
                      </div>
                      <div className="leading-relaxed">
                        <ChatMessageMarkdown content={w.content} isUser={w.role === "user"} />
                      </div>
                    </div>
                  ))}
                </>
              )}

              {isWhisperLoading && (
                <div className="p-2.5 rounded-xl bg-slate-950/60 border border-slate-800 text-[11px] text-slate-400">
                  Nyx is typing a side-channel comment...
                </div>
              )}

              <div ref={liveOocEndRef} />
            </div>

            <form
              onSubmit={handleSendLiveWhisper}
              className="p-3 border-t border-slate-800/80 bg-slate-950/80 flex items-center gap-2 shrink-0"
            >
              <input
                type="text"
                value={whisperInput}
                onChange={(e) => setWhisperInput(e.target.value)}
                placeholder="Toss a quick OOC comment to Nyx..."
                className="flex-1 bg-slate-900 border border-slate-800 rounded-lg px-3 py-2 text-xs text-slate-100 placeholder-slate-500 outline-none focus:border-violet-500"
              />
              <button
                type="submit"
                disabled={!whisperInput.trim() || isWhisperLoading}
                className="h-8 px-3 rounded-lg bg-violet-600 hover:bg-violet-500 disabled:opacity-40 text-white text-xs font-semibold flex items-center justify-center cursor-pointer shrink-0"
                title="Send Live OOC Whisper"
              >
                <Send size={12} />
              </button>
            </form>
          </div>
        )}

        {/* Tab 2: Grounded Studio Assistant (2-Source Citations, Google Drive Search & Staged Verbatim Diff Confirmation) */}
        {rightDrawerTab === "nyx" && (
          <div className="flex-1 flex flex-col overflow-hidden">
            {/* Assistant Subheader: Corpus Status + Google Drive Status + Extra Spicy + Clear */}
            <div className="px-3.5 py-2 border-b border-slate-800/60 flex items-center justify-between gap-2 text-[11px] text-slate-400 bg-slate-950/40 shrink-0">
              <div className="flex items-center gap-1.5 min-w-0">
                <span className="truncate text-slate-300 font-medium">
                  2-Source Cited
                </span>
                {googleAccessToken ? (
                  <span
                    className="px-1.5 py-0.5 rounded bg-blue-950/70 border border-blue-700/50 text-[10px] text-blue-300 flex items-center gap-1 shrink-0"
                    title="Assistant can search and cite your Google Drive files directly"
                  >
                    <HardDrive size={10} />
                    <span>Drive Ready</span>
                  </span>
                ) : (
                  <button
                    type="button"
                    onClick={() => connectGoogleWorkspace()}
                    className="px-1.5 py-0.5 rounded bg-slate-900 hover:bg-slate-800 border border-slate-700 text-[10px] text-blue-300 flex items-center gap-1 cursor-pointer shrink-0"
                    title="Connect Google Drive so the Assistant can search and cite your Google Docs and lore files"
                  >
                    <HardDrive size={10} />
                    <span>Connect Drive</span>
                  </button>
                )}
              </div>
              <div className="flex items-center gap-1.5 shrink-0">
                <button
                  type="button"
                  onClick={handleToggleExtraSpicy}
                  className={`px-2 py-0.5 rounded-md border text-[10px] font-semibold flex items-center gap-1 transition-colors cursor-pointer shrink-0 ${
                    activeProject.extraSpicyMode
                      ? "bg-rose-600/25 border-rose-500/60 text-rose-200"
                      : "bg-slate-900 border-slate-800 text-slate-400 hover:text-slate-200"
                  }`}
                  title="Toggle Extra Spicy Mode for Nyx Studio Assistant & IC Storyteller"
                >
                  <Flame size={11} className={activeProject.extraSpicyMode ? "text-rose-400" : "text-slate-500"} />
                  <span>Extra Spicy: {activeProject.extraSpicyMode ? "ON" : "OFF"}</span>
                </button>
                {oocMessages.length > 0 && (
                  <button
                    type="button"
                    onClick={() => setOocMessages([])}
                    className="text-slate-500 hover:text-red-400 cursor-pointer shrink-0"
                  >
                    Clear
                  </button>
                )}
              </div>
            </div>

            {/* Quick Cross-Reference & Audit Prompts */}
            <div className="px-3.5 py-2 border-b border-slate-800/60 bg-slate-950/50 flex items-center gap-1.5 overflow-x-auto shrink-0">
              <button
                type="button"
                onClick={() =>
                  submitOocPromptText(
                    "Cross-reference our narrative turns, Lore Codex, and Google Drive to summarize key character dynamics and unresolved plot threads with citations."
                  )
                }
                disabled={isOocLoading}
                className="px-2 py-1 rounded bg-slate-900 hover:bg-slate-800 border border-slate-800 text-[10px] text-slate-300 whitespace-nowrap cursor-pointer transition-colors"
              >
                Cross-Reference Narrative & Lore
              </button>
              <button
                type="button"
                onClick={() =>
                  submitOocPromptText(
                    "Search my Google Drive for character dossiers or world lore documents and compare them against our current Codex profiles."
                  )
                }
                disabled={isOocLoading}
                className="px-2 py-1 rounded bg-slate-900 hover:bg-slate-800 border border-slate-800 text-[10px] text-slate-300 whitespace-nowrap cursor-pointer transition-colors"
              >
                Search Google Drive Lore
              </button>
              <button
                type="button"
                onClick={() =>
                  submitOocPromptText(
                    "Run a full diagnostic to verify our workspace settings, campaign notes, RAG sources, author style adherence, and character voice continuity."
                  )
                }
                disabled={isOocLoading}
                className="px-2 py-1 rounded bg-slate-900 hover:bg-slate-800 border border-slate-800 text-[10px] text-slate-300 whitespace-nowrap cursor-pointer transition-colors"
              >
                Run 7-Pillar Audit
              </button>
            </div>

            {/* Assistant Conversation Stream */}
            <div className="flex-1 overflow-y-auto p-3.5 space-y-3.5 select-text">
              {oocMessages.length === 0 ? (
                <div className="p-4 rounded-xl bg-slate-950/60 border border-slate-800/80 text-xs text-slate-400 space-y-3">
                  <div className="space-y-1">
                    <div className="font-semibold text-slate-200 flex items-center gap-1.5">
                      <BookOpen size={14} className="text-violet-400" />
                      <span>Grounded Campaign & Canon Assistant</span>
                    </div>
                    <p className="leading-relaxed text-[11px]">
                      Reads and cites your entire <strong>Narrative Adventure Log</strong>, <strong>Lore Codex</strong>, <strong>Grounding Docs</strong>, <strong>Google Drive</strong>, and <strong>Web Canon</strong>. Every claim cites 2+ sources (or flags unique single-turn facts), marks cross-source synthesis with <span className="text-amber-300 font-semibold">✦</span>, and stages any proposed edits with a verbatim diff for your approval.
                    </p>
                  </div>

                  <div className="space-y-1.5">
                    {[
                      "What happened in our recent narrative turns, and how does it affect our active companions?",
                      "Search my Google Drive for character profiles and propose updates to our Lore Codex",
                      "Based on Codex psychology and narrative turns, how would our companion react if betrayed?",
                      "Propose a Living Persona Synthesis update for our main companion based on recent turns"
                    ].map((suggestion) => (
                      <button
                        key={suggestion}
                        type="button"
                        onClick={() => submitOocPromptText(suggestion)}
                        className="w-full text-left px-2.5 py-2 rounded-lg bg-slate-900 hover:bg-slate-800 border border-slate-800 text-[11px] text-slate-300 transition-colors cursor-pointer leading-snug"
                      >
                        {suggestion}
                      </button>
                    ))}
                  </div>
                </div>
              ) : (
                oocMessages.map((msg) => (
                  <div
                    key={msg.id}
                    className={`p-3 rounded-xl border text-xs space-y-3 ${
                      msg.role === "user"
                        ? "bg-slate-900/90 border-slate-800 text-slate-200 ml-4"
                        : "bg-slate-950/85 border-slate-800/90 text-slate-100 mr-1"
                    }`}
                  >
                    <div className="flex items-center justify-between text-[11px] text-slate-400">
                      <span className="font-semibold text-slate-200">
                        {msg.role === "user" ? "You" : "Studio Assistant"}
                      </span>
                      <div className="flex items-center gap-1.5 font-mono-tabular">
                        {msg.role !== "user" && typeof msg.durationMs === "number" && msg.durationMs > 0 && (
                          <span
                            className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-cyan-950/60 border border-cyan-500/30 text-[10px] text-cyan-300"
                            title={`Assistant response time: ${(msg.durationMs / 1000).toFixed(2)}s (${msg.durationMs}ms)`}
                          >
                            <Clock size={10} className="text-cyan-400" />
                            {(msg.durationMs / 1000).toFixed(1)}s
                          </span>
                        )}
                        <span>{msg.timestamp}</span>
                      </div>
                    </div>

                    {/* Message Body with Interactive Citation Popovers & ✦ Synthesis Markers */}
                    {msg.role === "user" ? (
                      <div className="leading-relaxed">
                        <ChatMessageMarkdown content={msg.content} isUser={true} />
                      </div>
                    ) : (
                      renderCitedAssistantMessage(msg)
                    )}

                    {/* Citation Sources Strip (Hover or Click for Verbatim Quote Popover) */}
                    {msg.role === "nyx" && Array.isArray(msg.citations) && msg.citations.length > 0 && (
                      <div className="pt-2 border-t border-slate-800/80 space-y-1.5">
                        <div className="flex items-center justify-between text-[10px] text-slate-400">
                          <span className="font-semibold uppercase tracking-wider">
                            Verified Citations ({msg.citations.length})
                          </span>
                          <span className="text-[10px] text-slate-500">
                            Hover for quote · Click to open source
                          </span>
                        </div>
                        <div className="flex flex-wrap gap-1.5">
                          {msg.citations.map((cit) => {
                            const pillKey = `${msg.id}-pill-${cit.id}`;
                            const isOpen = activeCitationKey === pillKey;
                            const meta =
                              SOURCE_TYPE_META[cit.sourceType] || SOURCE_TYPE_META.codex_profile;
                            return (
                              <div
                                key={cit.id}
                                className="relative inline-block"
                                onMouseEnter={() => setActiveCitationKey(pillKey)}
                                onMouseLeave={() =>
                                  setActiveCitationKey((prev) => (prev === pillKey ? null : prev))
                                }
                              >
                                <button
                                  type="button"
                                  onClick={() => handleCitationNavigate(cit)}
                                  className={`px-2 py-1 rounded-md border text-[10px] font-medium flex items-center gap-1.5 transition-colors cursor-pointer max-w-[240px] ${meta.colorClass}`}
                                >
                                  <span className="font-mono-tabular font-bold shrink-0">
                                    [{cit.id}]
                                  </span>
                                  <span className="truncate">{cit.sourceTitle}</span>
                                  {cit.isSingleSourceUnique && (
                                    <span className="text-[9px] text-amber-300 shrink-0">
                                      • 1-Src
                                    </span>
                                  )}
                                </button>

                                {isOpen && (
                                  <div className="absolute left-0 bottom-full mb-1.5 w-72 p-3 rounded-xl bg-slate-950 border border-slate-700 shadow-2xl z-50 text-left space-y-2 animate-fade-in">
                                    <div className="flex items-center justify-between gap-1.5">
                                      <span
                                        className={`px-1.5 py-0.5 rounded border text-[10px] font-semibold ${meta.colorClass}`}
                                      >
                                        [{cit.id}] {meta.label}
                                      </span>
                                      {cit.isSingleSourceUnique && (
                                        <span className="px-1.5 py-0.5 rounded bg-amber-950/90 border border-amber-700/50 text-[9px] text-amber-300 font-medium">
                                          Unique to 1 Source
                                        </span>
                                      )}
                                    </div>
                                    <div className="text-xs font-semibold text-slate-100 leading-snug">
                                      {cit.sourceTitle}
                                    </div>
                                    <blockquote className="p-2 rounded-lg bg-slate-900/95 border-l-2 border-violet-500 text-[11px] text-slate-300 italic leading-relaxed line-clamp-5">
                                      "{cit.verbatimQuote}"
                                    </blockquote>
                                    <div className="flex items-center justify-between gap-2 pt-1 border-t border-slate-800/80">
                                      <button
                                        type="button"
                                        onClick={() => handleCitationNavigate(cit)}
                                        className="text-[11px] font-semibold text-violet-300 hover:text-violet-200 flex items-center gap-1 cursor-pointer"
                                      >
                                        <span>Open Source</span>
                                        <ExternalLink size={11} />
                                      </button>
                                      {cit.sourceType === "google_drive" && cit.driveFileId && (
                                        <button
                                          type="button"
                                          onClick={() =>
                                            handleStageDriveImportProposal(msg.id, {
                                              id: cit.driveFileId!,
                                              name: cit.sourceTitle.replace(/^Google Drive:\s*/i, ""),
                                              quote: cit.verbatimQuote,
                                              webViewLink: cit.deepLink
                                            })
                                          }
                                          className="text-[10px] px-2 py-0.5 rounded bg-blue-600/25 hover:bg-blue-600/40 border border-blue-500/40 text-blue-200 font-medium cursor-pointer"
                                        >
                                          + Stage Import
                                        </button>
                                      )}
                                    </div>
                                  </div>
                                )}
                              </div>
                            );
                          })}
                        </div>
                      </div>
                    )}

                    {/* Staged Action Proposals (Requires Explicit User Confirmation + Expandable Verbatim Diff) */}
                    {Array.isArray(msg.stagedProposals) && msg.stagedProposals.length > 0 && (
                      <div className="pt-2.5 border-t border-slate-800/80 space-y-2.5">
                        <div className="flex items-center justify-between gap-2 text-[11px]">
                          <span className="font-semibold text-amber-300 flex items-center gap-1.5">
                            <GitCompare size={13} className="text-amber-400" />
                            <span>
                              Proposed Studio Changes ({msg.stagedProposals.length})
                            </span>
                          </span>
                          {msg.stagedProposals.filter((p) => p.status === "pending").length > 1 ? (
                            <button
                              type="button"
                              onClick={() => handleApproveAllProposals(msg.id, msg.stagedProposals!)}
                              className="px-2 py-0.5 rounded bg-emerald-600 hover:bg-emerald-500 text-white text-[10px] font-semibold flex items-center gap-1 cursor-pointer"
                            >
                              <Check size={11} />
                              <span>Approve & Apply All ({msg.stagedProposals.filter((p) => p.status === "pending").length})</span>
                            </button>
                          ) : (
                            <span className="text-[10px] text-slate-400">
                              Requires your confirmation
                            </span>
                          )}
                        </div>

                        {msg.stagedProposals.map((proposal) => {
                          const isDiffOpen =
                            expandedDiffIds[proposal.id] !== undefined
                              ? Boolean(expandedDiffIds[proposal.id])
                              : proposal.actionType === "edit_storyteller_turn";
                          const allDiffLines = isDiffOpen
                            ? computeVerbatimLineDiff(
                                proposal.beforeVerbatim,
                                proposal.afterVerbatim
                              )
                            : [];
                          const addedCount = allDiffLines.filter((l) => l.type === "added").length;
                          const removedCount = allDiffLines.filter((l) => l.type === "removed").length;
                          const hasChanges = addedCount > 0 || removedCount > 0;
                          const msgHasTurnEditProposal = (msg.stagedProposals || []).some(
                            (p) => p.actionType === "edit_storyteller_turn"
                          );

                          // Filter to changed lines + 1 surrounding context line so changes are immediately visible at the top
                          const visibleDiffLines = hasChanges
                            ? allDiffLines.filter((line, idx, arr) => {
                                if (line.type !== "unchanged") return true;
                                const prevChanged = idx > 0 && arr[idx - 1].type !== "unchanged";
                                const nextChanged = idx < arr.length - 1 && arr[idx + 1].type !== "unchanged";
                                return prevChanged || nextChanged;
                              })
                            : allDiffLines;

                          return (
                            <div
                              key={proposal.id}
                              className={`p-3 rounded-xl border space-y-2.5 transition-colors ${
                                proposal.status === "approved"
                                  ? "bg-emerald-950/20 border-emerald-700/50"
                                  : proposal.status === "rejected"
                                  ? "bg-slate-900/40 border-slate-800 opacity-60"
                                  : "bg-slate-900/95 border-amber-500/40"
                              }`}
                            >
                              <div className="flex items-start justify-between gap-2">
                                <div className="space-y-0.5 min-w-0">
                                  <div className="flex items-center gap-1.5 flex-wrap">
                                    <span
                                      className={`px-1.5 py-0.5 rounded text-[9px] font-bold uppercase ${
                                        proposal.badgeLabel === "CREATE" ||
                                        proposal.badgeLabel === "IMPORT FROM DRIVE"
                                          ? "bg-emerald-500/20 text-emerald-300 border border-emerald-500/40"
                                          : proposal.badgeLabel === "DELETE"
                                          ? "bg-rose-500/20 text-rose-300 border border-rose-500/40"
                                          : "bg-violet-500/20 text-violet-300 border border-violet-500/40"
                                      }`}
                                    >
                                      {proposal.badgeLabel}
                                    </span>
                                    <span className="text-[11px] font-semibold text-slate-100 truncate">
                                      {proposal.targetModule} · {proposal.targetEntityName}
                                    </span>
                                  </div>
                                  <p className="text-[11px] text-slate-300 leading-snug">
                                    {proposal.summary}
                                  </p>
                                </div>

                                {proposal.status !== "pending" && (
                                  <div className="flex items-center gap-1.5 shrink-0">
                                    {proposal.status === "approved" &&
                                      proposal.actionType === "edit_storyteller_turn" && (
                                        <button
                                          type="button"
                                          onClick={() => handleApproveProposal(msg.id, proposal, true)}
                                          className="px-2 py-0.5 rounded text-[10px] font-semibold bg-violet-950/80 hover:bg-violet-900 text-violet-200 border border-violet-700/50 cursor-pointer"
                                          title="Re-apply this revision directly to the Adventure Log turn"
                                        >
                                          Sync to Log
                                        </button>
                                      )}
                                    {proposal.status === "approved" &&
                                      !msgHasTurnEditProposal &&
                                      messages.length > 0 &&
                                      (proposal.actionType === "update_project_value" ||
                                        proposal.actionType === "add_to_grounding_context" ||
                                        proposal.actionType === "update_character_or_lore") && (
                                        <button
                                          type="button"
                                          disabled={isOocLoading}
                                          onClick={() => handleSyncTraitProposalToNarrativeTurn(proposal)}
                                          className="px-2 py-0.5 rounded text-[10px] font-semibold bg-violet-950/80 hover:bg-violet-900 text-violet-200 border border-violet-700/50 disabled:opacity-40 cursor-pointer"
                                          title="Stage an Adventure Log narrative turn update with this canonical trait"
                                        >
                                          Sync to Turn
                                        </button>
                                      )}
                                    <span
                                      className={`px-2 py-0.5 rounded text-[10px] font-semibold shrink-0 ${
                                        proposal.status === "approved"
                                          ? "bg-emerald-950 text-emerald-300 border border-emerald-700/50"
                                          : "bg-slate-800 text-slate-400"
                                      }`}
                                    >
                                      {proposal.status === "approved" ? "Approved" : "Rejected"}
                                    </span>
                                  </div>
                                )}
                              </div>

                              {/* Toggle Verbatim Diff Inspection */}
                              <div>
                                <div className="flex items-center justify-between gap-2">
                                  <button
                                    type="button"
                                    onClick={() =>
                                      setExpandedDiffIds((prev) => ({
                                        ...prev,
                                        [proposal.id]: !isDiffOpen
                                      }))
                                    }
                                    className="text-[11px] text-violet-300 hover:text-violet-200 font-medium flex items-center gap-1 cursor-pointer"
                                  >
                                    {isDiffOpen ? <ChevronUp size={12} /> : <ChevronDown size={12} />}
                                    <span>
                                      {isDiffOpen
                                        ? "Hide Verbatim Diff"
                                        : "Review Verbatim Change (Before / After)"}
                                    </span>
                                  </button>
                                  {isDiffOpen && hasChanges && (
                                    <span className="text-[10px] font-mono-tabular text-slate-400">
                                      <span className="text-emerald-400">+{addedCount}</span>
                                      {" / "}
                                      <span className="text-rose-400">-{removedCount}</span>
                                    </span>
                                  )}
                                </div>

                                {isDiffOpen && (
                                  <div className="mt-2 p-2.5 rounded-lg bg-slate-950 border border-slate-800 font-mono text-[10px] space-y-1 max-h-64 overflow-y-auto overflow-x-auto">
                                    {visibleDiffLines.map((line, lIdx) => (
                                      <div
                                        key={lIdx}
                                        className={`px-1.5 py-0.5 rounded whitespace-pre-wrap break-words ${
                                          line.type === "added"
                                            ? "bg-emerald-950/70 text-emerald-200 border-l-2 border-emerald-400"
                                            : line.type === "removed"
                                            ? "bg-rose-950/70 text-rose-200 border-l-2 border-rose-400 line-through opacity-85"
                                            : "text-slate-500"
                                        }`}
                                      >
                                        <span className="select-none mr-1.5 font-bold">
                                          {line.type === "added"
                                            ? "+"
                                            : line.type === "removed"
                                            ? "-"
                                            : " "}
                                        </span>
                                        {line.text || " "}
                                      </div>
                                    ))}
                                  </div>
                                )}
                              </div>

                              {/* Approve & Apply / Reject Buttons */}
                              {proposal.status === "pending" && (
                                <div className="flex items-center gap-2 pt-1">
                                  <button
                                    type="button"
                                    onClick={() => handleApproveProposal(msg.id, proposal)}
                                    className="flex-1 py-1.5 px-3 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white text-[11px] font-semibold flex items-center justify-center gap-1.5 transition-colors cursor-pointer"
                                  >
                                    <Check size={13} />
                                    <span>Approve & Apply</span>
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => handleRejectProposal(msg.id, proposal.id)}
                                    className="py-1.5 px-3 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-300 text-[11px] font-medium flex items-center justify-center gap-1 transition-colors cursor-pointer"
                                  >
                                    <X size={13} />
                                    <span>Reject</span>
                                  </button>
                                </div>
                              )}
                            </div>
                          );
                        })}
                      </div>
                    )}

                    {/* Verified State Mutation Receipts (Only after user clicks Approve & Apply) */}
                    {Array.isArray(msg.appliedMutations) && msg.appliedMutations.length > 0 && (
                      <div className="pt-2 border-t border-slate-800/80 space-y-1.5">
                        <div className="text-[10px] font-semibold text-emerald-400 flex items-center gap-1">
                          <CheckCircle2 size={12} />
                          Confirmed & Applied Updates ({msg.appliedMutations.length})
                        </div>
                        {msg.appliedMutations.map((rec) => (
                          <div
                            key={rec.id}
                            className="p-2 rounded-lg bg-emerald-950/30 border border-emerald-800/40 text-[11px] space-y-0.5"
                          >
                            <div className="font-medium text-emerald-200">{rec.targetLabel}</div>
                            <div className="text-slate-300">{rec.summary}</div>
                          </div>
                        ))}
                      </div>
                    )}

                    {/* Embedded Interactive Diagnostic Report Card */}
                    {msg.diagnosticReport && (
                      <div className="pt-2 border-t border-slate-800/80 space-y-2">
                        <div className="flex items-center justify-between text-[11px]">
                          <span className="font-semibold text-violet-300 flex items-center gap-1">
                            <Activity size={12} />
                            7-Pillar Audit ({msg.diagnosticReport.overallScore}%)
                          </span>
                          <button
                            type="button"
                            onClick={() => setRightDrawerTab("context")}
                            className="text-[10px] text-violet-400 hover:text-violet-300 underline cursor-pointer"
                          >
                            Open Full HUD
                          </button>
                        </div>

                        <div className="space-y-1">
                          {msg.diagnosticReport.pillars.map((p) => (
                            <div
                              key={p.id}
                              className="px-2 py-1.5 rounded bg-slate-900/90 border border-slate-800/80 flex items-center justify-between gap-2 text-[11px]"
                            >
                              <span className="text-slate-200 truncate">{p.title}</span>
                              <span
                                className={`font-mono-tabular shrink-0 font-semibold ${
                                  p.status === "pass"
                                    ? "text-emerald-400"
                                    : p.status === "warn"
                                    ? "text-amber-400"
                                    : "text-rose-400"
                                }`}
                              >
                                {p.status === "pass" ? "PASS" : "DRIFT/WARN"} · {p.scorePercent}%
                              </span>
                            </div>
                          ))}
                        </div>
                      </div>
                    )}
                  </div>
                ))
              )}

              {isOocLoading && (
                <div className="p-3 rounded-xl bg-slate-950/60 border border-slate-800 text-xs text-slate-400 flex items-center justify-between gap-2">
                  <span>
                    Assistant is cross-referencing narrative turns, Codex profiles, and canon sources...
                  </span>
                  <div className="flex items-center gap-1.5 shrink-0">
                    <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-cyan-950/70 border border-cyan-500/30 text-[10px] font-mono-tabular text-cyan-300">
                      <Clock size={10} className="animate-pulse text-cyan-400" />
                      {(oocElapsedMs / 1000).toFixed(1)}s
                    </span>
                    <button
                      type="button"
                      onClick={stopOocGeneration}
                      className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-rose-950/80 hover:bg-rose-900 border border-rose-500/40 text-[10px] font-semibold text-rose-200 cursor-pointer"
                      title="Stop waiting for Assistant reply"
                    >
                      <Square size={9} className="fill-current" />
                      Stop
                    </button>
                  </div>
                </div>
              )}
              <div ref={oocEndRef} />
            </div>

            <form
              onSubmit={handleSendOocMessage}
              className="p-3 border-t border-slate-800/80 bg-slate-950/80 flex items-end gap-2 shrink-0"
            >
              <textarea
                rows={2}
                value={oocInput}
                onChange={(e) => setOocInput(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Enter" && !e.shiftKey) {
                    e.preventDefault();
                    handleSendOocMessage();
                  }
                }}
                placeholder="Ask a question (2-source cited), search Google Drive, or request an edit..."
                className="flex-1 bg-slate-900 border border-slate-800 rounded-lg px-3 py-2 text-xs text-slate-100 placeholder-slate-500 outline-none focus:border-violet-500 resize-none"
              />
              {isOocLoading ? (
                <button
                  type="button"
                  onClick={stopOocGeneration}
                  className="h-9 px-3 rounded-lg bg-rose-600 hover:bg-rose-500 text-white text-xs font-semibold flex items-center justify-center gap-1 cursor-pointer shrink-0"
                  title="Stop Assistant reply"
                >
                  <Square size={12} className="fill-current" />
                </button>
              ) : (
                <button
                  type="submit"
                  disabled={!oocInput.trim()}
                  className="h-9 px-3 rounded-lg bg-violet-600 hover:bg-violet-500 disabled:opacity-40 text-white text-xs font-semibold flex items-center justify-center cursor-pointer shrink-0"
                >
                  <Send size={13} />
                </button>
              )}
            </form>
          </div>
        )}

        {/* Tab 3: Unified Context & Roster (Scene Cast Roster + Prompt Inspector + Diagnostics + Token Telemetry) */}
        {rightDrawerTab === "context" && (
          <div className="flex-1 flex flex-col overflow-hidden">
            <div className="px-3.5 py-2.5 border-b border-slate-800/70 bg-slate-950/50 flex items-center justify-between gap-2 shrink-0">
              <div className="min-w-0">
                <div className="text-xs font-bold text-slate-100 font-display">
                  Scene Cast, Prompt & Diagnostics
                </div>
                <div className="text-[10px] text-slate-400 truncate">
                  Active cast presence, live prompt layers & 7-pillar audit
                </div>
              </div>
              <button
                type="button"
                onClick={handleToggleExtraSpicy}
                className={`px-2.5 py-1 rounded-lg border text-[11px] font-semibold flex items-center gap-1 transition-colors cursor-pointer shrink-0 ${
                  activeProject.extraSpicyMode
                    ? "bg-rose-600/25 border-rose-500/60 text-rose-200"
                    : "bg-slate-900 border-slate-800 text-slate-400 hover:text-slate-200"
                }`}
                title="Toggle Extra Spicy Mode for Prompt Calibration & Scene Tension"
              >
                <Flame size={12} className={activeProject.extraSpicyMode ? "text-rose-400" : "text-slate-500"} />
                <span>Extra Spicy: {activeProject.extraSpicyMode ? "ON" : "OFF"}</span>
              </button>
            </div>
            <div className="flex-1 overflow-y-auto p-4 space-y-5 select-text">
            {/* Section 1: Active Scene Cast Roster (Single Protagonist + Companions/NPCs) */}
            <div className="p-4 rounded-xl bg-slate-950/90 border border-slate-800 space-y-3.5">
              <div className="flex items-center justify-between gap-2">
                <div>
                  <h3 className="text-xs font-bold text-slate-100 font-display flex items-center gap-1.5">
                    <Users size={14} className="text-violet-400" />
                    <span>Active Scene Cast & Context Roster</span>
                  </h3>
                  <p className="text-[11px] text-slate-400 mt-0.5 leading-snug">
                    Protagonist is permanently anchored at 100%. Pin Companions & NPCs to "In Scene" for full Living Persona Synthesis injection.
                  </p>
                </div>
              </div>

              {/* Singleton Protagonist (PC) */}
              <div className="space-y-1.5">
                <div className="text-[10px] font-semibold uppercase tracking-wider text-slate-400">
                  Protagonist (PC · 100% Anchored)
                </div>
                {!singletonProtagonist ? (
                  <div className="p-2.5 rounded-lg bg-slate-900/60 border border-slate-800 text-xs text-slate-400 flex items-center justify-between">
                    <span>{activeProject.userNickname || "Protagonist"}</span>
                    <button
                      type="button"
                      onClick={() => setActiveView("codex")}
                      className="text-[11px] text-violet-400 hover:text-violet-300 underline cursor-pointer"
                    >
                      Open Codex
                    </button>
                  </div>
                ) : (
                  <div
                    onClick={() => inspectEntityInCodex(singletonProtagonist.id)}
                    className="p-2.5 rounded-lg bg-slate-900/90 border border-violet-500/30 hover:border-violet-500/60 flex items-center justify-between text-xs cursor-pointer transition-colors"
                  >
                    <div className="min-w-0">
                      <div className="font-semibold text-slate-100 truncate">
                        {singletonProtagonist.name}
                      </div>
                      <div className="text-[11px] text-slate-400 truncate">
                        {singletonProtagonist.role || "Protagonist"}
                      </div>
                    </div>
                    <span className="font-mono-tabular text-[11px] text-violet-300 shrink-0">
                      PC · 100%
                    </span>
                  </div>
                )}
              </div>

              {/* Companions, NPCs & World Entities */}
              <div className="space-y-1.5">
                <div className="text-[10px] font-semibold uppercase tracking-wider text-slate-400">
                  Companions, NPCs & World Entities (
                  {characters.filter((c) => c.id !== singletonProtagonist?.id && !c.isPlayerCharacter && c.type !== "pc").length}
                  )
                </div>
                <div className="space-y-1.5">
                  {characters
                    .filter(
                      (c) =>
                        c.id !== singletonProtagonist?.id &&
                        !c.isPlayerCharacter &&
                        c.type !== "pc"
                    )
                    .map((entity) => {
                      const weighted = loreContext.granularEntities.find(
                        (g) => g.entity.id === entity.id
                      );
                      const weightPct = weighted?.weightPercent || 0;
                      return (
                        <div
                          key={entity.id}
                          className="p-2 rounded-lg bg-slate-900/70 border border-slate-800/90 flex items-center justify-between gap-2 text-xs"
                        >
                          <button
                            type="button"
                            onClick={() => inspectEntityInCodex(entity.id)}
                            className="flex-1 text-left truncate hover:text-violet-300 cursor-pointer"
                          >
                            <div className="font-medium text-slate-200 truncate">{entity.name}</div>
                            <div className="text-[10px] text-slate-400 truncate">
                              {entity.type || "npc"} · {entity.role || "Entry"} ·{" "}
                              <span className="font-mono-tabular">{weightPct}% wt</span>
                            </div>
                          </button>

                          <span
                            className={`text-[10px] font-mono-tabular shrink-0 ${
                              weightPct >= 70
                                ? "text-emerald-400"
                                : weightPct > 0
                                  ? "text-amber-400"
                                  : "text-slate-500"
                            }`}
                          >
                            {weightPct >= 70
                              ? `Scene · ${weightPct}%`
                              : weightPct > 0
                                ? `Warm · ${weightPct}%`
                                : "Off-Screen"}
                          </span>
                        </div>
                      );
                    })}
                </div>
              </div>
            </div>

            {/* Section 2: Live Narrator System Prompt v2.0 Inspector (Un-nested for Smooth Mobile Scrolling) */}
            <div className="p-4 rounded-xl bg-slate-950/90 border border-slate-800 space-y-3">
              <div className="flex items-center justify-between gap-2">
                <div className="min-w-0">
                  <div className="text-xs font-bold text-slate-100 font-display flex items-center gap-1.5">
                    <Code2 size={14} className="text-violet-400 shrink-0" />
                    <span className="truncate">Narrator System Prompt v2.0</span>
                  </div>
                  <p className="text-[11px] text-slate-400 mt-0.5 font-mono-tabular">
                    {compiledNarratorPrompt.sectionsBreakdown.length} XML Blocks · ~
                    {formatTokens(compiledNarratorPrompt.totalEstimatedTokens)} sys tok ·{" "}
                    {compiledNarratorPrompt.activeCastVoiceLocksCount} Persona Locks
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setIsPromptInspectorOpen((prev) => !prev)}
                  className="px-2.5 py-1.5 rounded-lg bg-slate-900 hover:bg-slate-800 border border-slate-700/80 text-xs font-medium text-violet-300 flex items-center gap-1 cursor-pointer shrink-0"
                >
                  <Eye size={12} />
                  <span>{isPromptInspectorOpen ? "Hide XML" : "Inspect"}</span>
                </button>
              </div>

              {isPromptInspectorOpen && (
                <div className="space-y-2.5 pt-2 border-t border-slate-800/80">
                  <div className="space-y-2 p-2.5 rounded-lg bg-slate-900/90 border border-slate-800">
                    <label className="block text-[10px] text-slate-400">
                      Author Style Mix (`&lt;author_style_blueprint&gt;`)
                    </label>
                    <input
                      type="text"
                      value={activeProject.creatorNames || ""}
                      onChange={(e) =>
                        updateActiveProject({
                          creatorNames: e.target.value,
                          stAuthorsMix: e.target.value
                        })
                      }
                      placeholder="e.g. Matt Mercer + Timothy Zahn"
                      className="w-full px-2.5 py-1 rounded bg-slate-950 border border-slate-800 text-xs text-slate-100 outline-none focus:border-violet-500"
                    />
                  </div>

                  {/* Turn Frontier Anchor Preview (Un-nested so mobile scrolls naturally) */}
                  <div className="rounded-lg bg-slate-900/80 border border-violet-500/30 overflow-hidden">
                    <button
                      type="button"
                      onClick={() =>
                        setExpandedXmlSectionIds((prev) => ({
                          ...prev,
                          turn_frontier_anchor: !prev.turn_frontier_anchor
                        }))
                      }
                      className="w-full px-3 py-2 text-left flex items-center justify-between text-xs font-semibold text-violet-300 hover:bg-slate-800/50 cursor-pointer"
                    >
                      <span>&lt;turn_frontier_anchor&gt; (Final Turn Lock)</span>
                      <span className="font-mono-tabular text-[11px]">
                        {Math.max(1, Math.round(compiledNarratorPrompt.frontierAnchor.length / 4))} tok
                      </span>
                    </button>
                    {expandedXmlSectionIds.turn_frontier_anchor && (
                      <div className="p-2.5 bg-slate-950 border-t border-slate-800/80 text-[10px] text-slate-300 font-mono whitespace-pre-wrap break-words leading-relaxed">
                        {compiledNarratorPrompt.frontierAnchor}
                      </div>
                    )}
                  </div>

                  {/* Semantic XML System Prompt Blocks (Un-nested for full mobile scrollability) */}
                  <div className="space-y-1.5">
                    {compiledNarratorPrompt.sectionsBreakdown.map((sec) => {
                      const isOpen = Boolean(expandedXmlSectionIds[sec.id]);
                      return (
                        <div
                          key={sec.id}
                          className="rounded-lg bg-slate-900/80 border border-slate-800/90 overflow-hidden"
                        >
                          <button
                            type="button"
                            onClick={() =>
                              setExpandedXmlSectionIds((prev) => ({
                                ...prev,
                                [sec.id]: !prev[sec.id]
                              }))
                            }
                            className="w-full px-3 py-2 text-left flex items-center justify-between gap-2 hover:bg-slate-800/50 cursor-pointer"
                          >
                            <div className="min-w-0 flex-1">
                              <div className="text-[11px] font-semibold text-slate-200 truncate">
                                {sec.title}
                              </div>
                              <div className="text-[10px] font-mono text-slate-500 truncate">
                                {sec.tag}
                              </div>
                            </div>
                            <div className="flex items-center gap-1.5 shrink-0">
                              <span className="text-[11px] font-mono-tabular text-slate-300">
                                {sec.tokenCount} tok
                              </span>
                              {isOpen ? (
                                <ChevronUp size={12} className="text-slate-400" />
                              ) : (
                                <ChevronDown size={12} className="text-slate-400" />
                              )}
                            </div>
                          </button>
                          {isOpen && (
                            <div className="p-2.5 bg-slate-950 border-t border-slate-800/80 text-[10px] text-slate-300 font-mono whitespace-pre-wrap break-words leading-relaxed">
                              {sec.content}
                            </div>
                          )}
                        </div>
                      );
                    })}
                  </div>
                </div>
              )}
            </div>

            {/* Section 3: 7-Pillar System, Style & Continuity Diagnostic Suite */}
            <div className="p-4 rounded-xl bg-slate-950/90 border border-slate-800 space-y-3.5">
              <div>
                <div className="text-xs font-bold text-slate-100 font-display flex items-center gap-1.5">
                  <Activity size={14} className="text-violet-400" />
                  <span>System, Style & Continuity Audit</span>
                </div>
                <p className="text-[11px] text-slate-400 mt-0.5">
                  Audits world settings, Living Persona Synthesis coverage, author style adherence, character voice drift, and RAG chunk retrieval.
                </p>
              </div>

              <button
                type="button"
                onClick={() => handleRunDiagnostics()}
                disabled={isRunningDiagnostics}
                className="w-full py-2 px-3 rounded-lg bg-violet-600 hover:bg-violet-500 disabled:opacity-50 text-white text-xs font-semibold flex items-center justify-center gap-2 transition-colors cursor-pointer"
              >
                <Sparkles size={14} />
                {isRunningDiagnostics
                  ? "Running 7-Pillar Studio Diagnostic..."
                  : diagnosticReport
                  ? `Re-Run 7-Pillar Audit (Last: ${diagnosticReport.overallScore}%)`
                  : "Run 7-Pillar Diagnostic & Drift Audit"}
              </button>

              <div className="space-y-1.5 pt-1">
                <label className="block text-[11px] font-medium text-slate-300">
                  Interactive RAG Chunk Retrieval Probe
                </label>
                <div className="flex items-center gap-1.5">
                  <input
                    type="text"
                    value={probeQueryInput}
                    onChange={(e) => setProbeQueryInput(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === "Enter") handleRunDiagnostics(probeQueryInput);
                    }}
                    placeholder="Probe keyword, character, or rule across sources..."
                    className="flex-1 bg-slate-900 border border-slate-800 rounded-lg px-2.5 py-1.5 text-xs text-slate-100 placeholder-slate-500 outline-none focus:border-violet-500"
                  />
                  <button
                    type="button"
                    onClick={() => handleRunDiagnostics(probeQueryInput)}
                    disabled={isRunningDiagnostics}
                    className="px-2.5 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-200 text-xs font-medium flex items-center gap-1 cursor-pointer shrink-0"
                  >
                    <Search size={12} />
                    Probe
                  </button>
                </div>
              </div>

              {diagnosticReport && (
                <div className="space-y-3 pt-2 border-t border-slate-800/80">
                  <div className="flex items-center justify-between text-xs">
                    <span className="text-slate-400">
                      Audit Score · <span className="font-mono-tabular">{diagnosticReport.durationMs}ms</span>
                    </span>
                    <span
                      className={`font-mono-tabular font-semibold ${
                        diagnosticReport.overallStatus === "pass"
                          ? "text-emerald-400"
                          : diagnosticReport.overallStatus === "warn"
                          ? "text-amber-400"
                          : "text-rose-400"
                      }`}
                    >
                      {diagnosticReport.overallStatus.toUpperCase()} · {diagnosticReport.overallScore}%
                    </span>
                  </div>

                  {diagnosticReport.remediations.length > 0 && (
                    <div className="p-3 rounded-lg bg-amber-950/20 border border-amber-700/40 space-y-2">
                      <div className="text-[11px] font-semibold text-amber-300 flex items-center gap-1.5">
                        <Wrench size={12} />
                        One-Click Auto-Remediations ({diagnosticReport.remediations.length})
                      </div>
                      {diagnosticReport.remediations.map((rem) => {
                        const isDone = appliedRemediationIds[rem.id];
                        return (
                          <div
                            key={rem.id}
                            className="p-2.5 rounded-lg bg-slate-950/90 border border-slate-800 space-y-1.5"
                          >
                            <div className="text-xs font-semibold text-slate-100">{rem.title}</div>
                            <div className="text-[11px] text-slate-400 leading-relaxed">
                              {rem.description}
                            </div>
                            <button
                              type="button"
                              disabled={isDone}
                              onClick={() => handleApplyRemediation(rem)}
                              className={`px-2.5 py-1 rounded text-[11px] font-semibold transition-colors cursor-pointer ${
                                isDone
                                  ? "bg-emerald-950 text-emerald-300 border border-emerald-700/50"
                                  : "bg-violet-600 hover:bg-violet-500 text-white"
                              }`}
                            >
                              {isDone ? "Applied to CampaignStore" : "Apply Fix to Studio"}
                            </button>
                          </div>
                        );
                      })}
                    </div>
                  )}

                  <div className="space-y-2">
                    {diagnosticReport.pillars.map((pillar) => {
                      const isExpanded = Boolean(expandedPillarIds[pillar.id]);
                      return (
                        <div
                          key={pillar.id}
                          className="rounded-lg bg-slate-900/80 border border-slate-800/90 overflow-hidden"
                        >
                          <button
                            type="button"
                            onClick={() =>
                              setExpandedPillarIds((prev) => ({
                                ...prev,
                                [pillar.id]: !prev[pillar.id]
                              }))
                            }
                            className="w-full p-2.5 text-left flex items-center justify-between gap-2 hover:bg-slate-800/50 transition-colors cursor-pointer"
                          >
                            <div className="min-w-0 flex-1">
                              <div className="flex items-center gap-1.5 text-xs font-semibold text-slate-100">
                                {pillar.status === "pass" ? (
                                  <CheckCircle2 size={13} className="text-emerald-400 shrink-0" />
                                ) : (
                                  <AlertTriangle size={13} className="text-amber-400 shrink-0" />
                                )}
                                <span className="truncate">{pillar.title}</span>
                              </div>
                              <div className="text-[11px] text-slate-400 truncate mt-0.5">
                                {pillar.summary}
                              </div>
                            </div>
                            <div className="flex items-center gap-1.5 shrink-0">
                              <span
                                className={`text-[11px] font-mono-tabular font-semibold ${
                                  pillar.status === "pass" ? "text-emerald-400" : "text-amber-400"
                                }`}
                              >
                                {pillar.scorePercent}%
                              </span>
                              {isExpanded ? (
                                <ChevronUp size={13} className="text-slate-400" />
                              ) : (
                                <ChevronDown size={13} className="text-slate-400" />
                              )}
                            </div>
                          </button>

                          {isExpanded && (
                            <div className="px-3 pb-3 pt-1.5 border-t border-slate-800/70 space-y-2 text-[11px]">
                              <div className="grid grid-cols-2 gap-1.5">
                                {pillar.metrics.map((m) => (
                                  <div
                                    key={m.label}
                                    className="px-2 py-1 rounded bg-slate-950 border border-slate-800/80"
                                  >
                                    <div className="text-[10px] text-slate-500">{m.label}</div>
                                    <div className="font-mono-tabular text-slate-200 font-medium truncate">
                                      {m.value}
                                    </div>
                                  </div>
                                ))}
                              </div>

                              <ul className="space-y-1 text-slate-300 list-disc pl-4">
                                {pillar.findings.map((f, i) => (
                                  <li key={i} className="leading-snug">
                                    {f}
                                  </li>
                                ))}
                              </ul>
                            </div>
                          )}
                        </div>
                      );
                    })}
                  </div>
                </div>
              )}
            </div>

            {/* Section 4: Latest Turn 4-Part Token Telemetry & Budget */}
            <div className="p-4 rounded-xl bg-slate-950/80 border border-slate-800 space-y-3">
              <div className="flex items-center justify-between">
                <span className="text-xs font-bold text-slate-100 font-display">
                  Latest Turn Token Telemetry
                </span>
                <span className="text-xs font-mono-tabular text-violet-300 font-semibold">
                  {formatTokens(latestTurnBreakdown.totalTokens)} total
                </span>
              </div>

              <div className="space-y-2 text-xs">
                {[
                  {
                    label: "Input (Directives & History)",
                    val: latestTurnBreakdown.inputTokens,
                    pct: tokenPcts.inputPct
                  },
                  {
                    label: "Retrieval (Codex & RAG Sources)",
                    val: latestTurnBreakdown.retrievalTokens,
                    pct: tokenPcts.retrievalPct
                  },
                  {
                    label: "Thinking (Internal Reasoning)",
                    val: latestTurnBreakdown.thinkingTokens,
                    pct: tokenPcts.thinkingPct
                  },
                  {
                    label: "Output (Storyteller Prose)",
                    val: latestTurnBreakdown.outputTokens,
                    pct: tokenPcts.outputPct
                  }
                ].map((row) => (
                  <div
                    key={row.label}
                    className="flex items-center justify-between py-1 border-b border-slate-800/60 last:border-b-0"
                  >
                    <span className="text-slate-400">{row.label}</span>
                    <span className="font-mono-tabular text-slate-200">
                      {formatTokens(row.val)} ({row.pct}%)
                    </span>
                  </div>
                ))}
              </div>
            </div>

            {/* Rolling RAG Memory Anchor Editor */}
            <div className="space-y-2">
              <div className="flex items-center justify-between">
                <label className="text-xs font-bold text-slate-200 font-display">
                  Rolling RAG Memory Anchor
                </label>
                <span className="text-[11px] text-slate-500 font-mono-tabular">
                  {Math.round((activeProject.ragSummary?.length || 0) / 4)} tok
                </span>
              </div>
              <textarea
                rows={6}
                value={activeProject.ragSummary || ""}
                onChange={(e) => updateActiveProject({ ragSummary: e.target.value })}
                placeholder="Major plot milestones, character injuries, inventory changes, and world consequences are anchored here..."
                className="w-full p-3 rounded-xl bg-slate-950 border border-slate-800 text-xs text-slate-100 leading-relaxed outline-none focus:border-violet-500 resize-y"
              />
            </div>
            </div>
          </div>
        )}
      </aside>
    </div>
  );
};
