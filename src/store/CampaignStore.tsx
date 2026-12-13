import React, { createContext, useContext, useState, useEffect, useRef, useCallback, useMemo } from "react";
import {
  Project,
  Message,
  MessageVersion,
  CharacterProfile,
  LoreSource,
  KeepNote,
  KeepTask,
  SyncActivityLog,
  DEFAULT_INITIAL_PROJECT
} from "../types";
import {
  auth,
  db,
  isFirebaseConfigured,
  googleProvider,
  googleDriveProvider,
  signInWithPopup,
  signOut,
  onAuthStateChanged,
  collection,
  doc,
  setDoc,
  getDoc,
  getDocs,
  deleteDoc,
  onSnapshot,
  isFirestoreQuotaExhausted,
  handleFirestoreError,
  OperationType,
  cleanForFirestore,
  User
} from "../lib/firebase";
import { GoogleAuthProvider } from "firebase/auth";
import { getDocFromServer } from "firebase/firestore";
import { normalizeCharacterName, isPlaceholderEntityName } from "../lib/nyxLoreEngine";
import { separateTriviaFromWorldSetting } from "../lib/narratorPromptEngine";

// Pure in-memory runtime cache (ZERO browser localStorage or sessionStorage used)
const inMemoryStorage: Record<string, string> = {};

export function compactProjectsForCloud(projects: Project[]): Project[] {
  if (!Array.isArray(projects)) return [];
  return projects.map((p) => {
    if (!p || !Array.isArray(p.sources)) return p;
    const compactSources = p.sources.map((s) => {
      if (!s) return s;
      const mime = (s.fileMimeType || s.mimeType || "").toLowerCase();
      const isImage = mime.startsWith("image/");
      let nextSource: any = s;
      if (s.semanticIndex && (s.semanticIndex.embedding || s.semanticIndex.sectionEmbeddings)) {
        const { embedding: _e, sectionEmbeddings: _se, ...lightIndex } = s.semanticIndex;
        nextSource = { ...nextSource, semanticIndex: lightIndex };
      }
      // Omit redundant fileBase64 when decoded text content is already present so project docs stay well under Firestore's 1MB limit
      if (!isImage && nextSource.content && nextSource.content.trim().length > 0 && nextSource.fileBase64) {
        const { fileBase64: _fb, ...rest } = nextSource;
        return rest as LoreSource;
      }
      return nextSource as LoreSource;
    });
    return { ...p, sources: compactSources };
  });
}

export function cleanRedundantStorage(): void {
  // No-op: browser storage is not used
}

export const safeLocalStorage = {
  isAvailable: (): boolean => true,
  getItem: (key: string): string | null => {
    return inMemoryStorage[key] !== undefined ? inMemoryStorage[key] : null;
  },
  setItem: (key: string, value: string): void => {
    inMemoryStorage[key] = value;
  },
  removeItem: (key: string): void => {
    delete inMemoryStorage[key];
  }
};

function synthesizeTextField(olderText?: string, newerText?: string, separator = "\n\n"): string {
  const oldClean = (olderText || "").trim();
  const newClean = (newerText || "").trim();
  if (!oldClean) return newClean;
  if (!newClean) return oldClean;
  if (oldClean.toLowerCase() === newClean.toLowerCase()) return newClean;
  if (newClean.toLowerCase().includes(oldClean.toLowerCase().slice(0, Math.min(40, oldClean.length)))) {
    return newClean;
  }
  if (oldClean.toLowerCase().includes(newClean.toLowerCase())) {
    return oldClean;
  }
  if (newClean.length >= oldClean.length * 0.75) {
    return newClean;
  }
  return `${oldClean}${separator}${newClean}`;
}

export function mergeCharacterProfiles(
  older: CharacterProfile,
  newer: CharacterProfile
): CharacterProfile {
  const oldName = (older.name || "").trim();
  const newName = (newer.name || "").trim();
  const mergedName =
    newName.length >= oldName.length ? newName || oldName : oldName || newName;

  const mergedRole =
    newer.role && newer.role !== "NPC" && newer.role !== "Role" && newer.role !== "Notable Figure"
      ? newer.role
      : older.role || newer.role || "NPC";

  const mergedType =
    newer.type === "companion" || older.type === "companion"
      ? "companion"
      : newer.type === "pc" || older.type === "pc"
      ? "pc"
      : newer.type && newer.type !== "npc"
      ? newer.type
      : older.type || newer.type || "npc";

  const oldTracks = Array.isArray(older.romanceTracks) ? older.romanceTracks : [];
  const newTracks = Array.isArray(newer.romanceTracks) ? newer.romanceTracks : [];
  const trackMap = new Map<string, any>();
  for (const t of oldTracks) {
    if (t?.npcName) trackMap.set(t.npcName.trim().toLowerCase(), t);
  }
  for (const t of newTracks) {
    if (!t?.npcName) continue;
    const key = t.npcName.trim().toLowerCase();
    const prevT = trackMap.get(key);
    if (prevT) {
      trackMap.set(key, {
        ...prevT,
        ...t,
        id: prevT.id || t.id,
        relationshipStatus: t.relationshipStatus || prevT.relationshipStatus,
        milestones: synthesizeTextField(prevT.milestones, t.milestones, " · "),
        openness: t.openness || prevT.openness
      });
    } else {
      trackMap.set(key, t);
    }
  }

  const aliasMatches = [
    ...(String(older.name || "").match(/\(([^)]+)\)/g) || []),
    ...(String(newer.name || "").match(/\(([^)]+)\)/g) || [])
  ]
    .map((m) => m.replace(/[()]/g, "").trim())
    .filter((a) => a && !/^(?:companion|pc|npc|protagonist|expanded npc)$/i.test(a));

  const combinedKeys = Array.from(
    new Set([
      ...(Array.isArray(older.activationKeys) ? older.activationKeys : []),
      ...(Array.isArray(newer.activationKeys) ? newer.activationKeys : []),
      ...aliasMatches
    ])
  ).filter(Boolean);

  return {
    ...older,
    ...newer,
    id: older.id || newer.id,
    projectId: older.projectId || newer.projectId,
    name: mergedName,
    role: mergedRole,
    type: mergedType as any,
    isPlayerCharacter: mergedType === "pc" || Boolean(older.isPlayerCharacter || newer.isPlayerCharacter),
    isInScene: Boolean(older.isInScene ?? newer.isInScene),
    portraitUrl: newer.portraitUrl || older.portraitUrl || "",
    factionName: newer.factionName || older.factionName || "",
    description: synthesizeTextField(older.description, newer.description, "\n\n"),
    backstory: synthesizeTextField(older.backstory, newer.backstory, "\n\n"),
    personaSynthesis: synthesizeTextField(older.personaSynthesis, newer.personaSynthesis, "\n\n"),
    coreContradiction: synthesizeTextField(older.coreContradiction, newer.coreContradiction, " — "),
    ensembleDynamic: synthesizeTextField(older.ensembleDynamic, newer.ensembleDynamic, " — "),
    appearanceBuild: synthesizeTextField(older.appearanceBuild, newer.appearanceBuild, " — "),
    distinguishingMarks: synthesizeTextField(older.distinguishingMarks, newer.distinguishingMarks, " — "),
    attireWardrobe: synthesizeTextField(older.attireWardrobe, newer.attireWardrobe, " — "),
    wardrobeMode: newer.wardrobeMode || older.wardrobeMode || "style_varied",
    voiceCadence: synthesizeTextField(older.voiceCadence, newer.voiceCadence, " — "),
    mannerisms: synthesizeTextField(older.mannerisms, newer.mannerisms, " — "),
    temperament: synthesizeTextField(older.temperament, newer.temperament, " — "),
    motivationsSecrets: synthesizeTextField(older.motivationsSecrets, newer.motivationsSecrets, "\n"),
    tacticalStyle: synthesizeTextField(older.tacticalStyle, newer.tacticalStyle, " — "),
    signatureItems: synthesizeTextField(older.signatureItems, newer.signatureItems, ", "),
    relationships: synthesizeTextField(older.relationships, newer.relationships, "\n"),
    canonDelta: synthesizeTextField(older.canonDelta, newer.canonDelta, "\n\n"),
    timelineStage: newer.timelineStage || older.timelineStage,
    romanceTracks: Array.from(trackMap.values()),
    activationKeys: combinedKeys,
    customFields: { ...(older.customFields || {}), ...(newer.customFields || {}) }
  };
}

function isPersonProfile(c?: CharacterProfile): boolean {
  if (!c) return false;
  if (c.isPlayerCharacter) return true;
  const t = (c.type || "npc").toLowerCase().trim();
  return t === "pc" || t === "companion" || t === "npc";
}

export function deduplicateCharacters(chars: CharacterProfile[]): CharacterProfile[] {
  if (!Array.isArray(chars) || chars.length === 0) return [];
  const seen = new Map<string, CharacterProfile>();

  for (const c of chars) {
    if (!c) continue;
    const rawName = c.name || "";
    const norm = normalizeCharacterName(rawName);
    if (!norm) {
      const fallbackKey = c.id || Math.random().toString();
      seen.set(fallbackKey, c);
      continue;
    }

    const cIsPerson = isPersonProfile(c);
    let matchedKey: string | null = seen.has(norm) ? norm : null;
    if (!matchedKey) {
      const firstToken = norm.replace(/^the\s+/, "").split(/\s+/)[0];
      for (const [k, existingVal] of seen.entries()) {
        if (c.id && existingVal.id === c.id) {
          matchedKey = k;
          break;
        }
        const exFirst = k.replace(/^the\s+/, "").split(/\s+/)[0];
        const existingIsPerson = isPersonProfile(existingVal);
        const compatibleTypes =
          (cIsPerson && existingIsPerson) ||
          (existingVal.type || "npc") === (c.type || "npc");
        if (firstToken && firstToken.length >= 3 && exFirst === firstToken && compatibleTypes) {
          matchedKey = k;
          break;
        }
      }
    }

    if (!matchedKey) {
      seen.set(norm, c);
    } else {
      const existing = seen.get(matchedKey)!;
      seen.set(matchedKey, mergeCharacterProfiles(existing, c));
    }
  }

  return Array.from(seen.values());
}

export function deduplicateLoreSources(sources: LoreSource[]): LoreSource[] {
  if (!Array.isArray(sources) || sources.length === 0) return [];
  const byKey = new Map<string, LoreSource>();

  for (const s of sources) {
    if (!s) continue;
    const rawName = String(s.name || "")
      .toLowerCase()
      .replace(/\((?:converted|imported)[^)]*\)/gi, "")
      .replace(/\.(?:docx|pdf|md|txt|gdoc)$/gi, "")
      .replace(/[^a-z0-9]+/g, " ")
      .trim();

    const key = rawName || s.id || Math.random().toString();
    const existing = byKey.get(key);
    if (!existing) {
      byKey.set(key, s);
    } else {
      // Keep the entry with richer content or semanticIndex
      const exLen = String(existing.content || "").length;
      const newLen = String(s.content || "").length;
      byKey.set(key, {
        ...existing,
        ...s,
        id: existing.id || s.id,
        content: newLen >= exLen ? s.content || existing.content : existing.content || s.content,
        semanticIndex: s.semanticIndex || existing.semanticIndex,
        isActive: s.isActive !== undefined ? s.isActive : existing.isActive
      });
    }
  }

  return Array.from(byKey.values());
}

export function loadAllProjectsSafely(_currentUid?: string): Project[] {
  const raw = safeLocalStorage.getItem("local_projects");
  if (raw) {
    try {
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed) && parsed.length > 0) return parsed;
    } catch {}
  }
  return [DEFAULT_INITIAL_PROJECT];
}

function reconcileMessageVersions(msgs: Message[]): Message[] {
  if (!Array.isArray(msgs)) return [];
  return msgs.map((m) => {
    if (!m || m.role === "user" || !Array.isArray(m.versions) || m.versions.length === 0) {
      return m;
    }
    const activeIdx =
      typeof m.activeVersionIndex === "number" && m.versions[m.activeVersionIndex]
        ? m.activeVersionIndex
        : m.versions.length - 1;
    const activeVer = m.versions[activeIdx];
    if (m.content && activeVer && activeVer.content !== m.content) {
      const existingIdx = m.versions.findIndex((v) => v.content === m.content);
      if (existingIdx !== -1) {
        return { ...m, activeVersionIndex: existingIdx };
      }
      const reconciledVer: MessageVersion = {
        ...activeVer,
        id: `ver-reconciled-${m.id}-${m.versions.length}`,
        content: m.content
      };
      const nextVersions = [...m.versions, reconciledVer];
      return {
        ...m,
        versions: nextVersions,
        activeVersionIndex: nextVersions.length - 1
      };
    }
    return m;
  });
}

export function loadProjectMessagesSafely(projectId: string, _uid?: string): Message[] {
  if (!projectId) return [];
  const raw = safeLocalStorage.getItem(`local_messages_${projectId}`);
  if (raw) {
    try {
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed)) return reconcileMessageVersions(parsed);
    } catch {}
  }
  return [];
}

export function pruneEmptyPlaceholderCharacters(chars: CharacterProfile[]): CharacterProfile[] {
  if (!Array.isArray(chars)) return [];
  return chars.filter((c) => {
    if (!c) return false;
    if (isPlaceholderEntityName(c.name)) {
      const hasRealContent =
        Boolean((c.description || "").trim()) ||
        Boolean((c.backstory || "").trim()) ||
        Boolean((c.personaSynthesis || "").trim());
      if (!hasRealContent) return false;
    }
    return true;
  });
}

export function loadProjectCharactersSafely(projectId: string): CharacterProfile[] {
  if (!projectId) return [];
  const raw = safeLocalStorage.getItem(`local_characters_${projectId}`);
  if (raw) {
    try {
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed)) return deduplicateCharacters(pruneEmptyPlaceholderCharacters(parsed));
    } catch {}
  }
  return [];
}

export type WorkspaceView = "adventure" | "codex" | "narrative" | "workspace" | "settings";
export type RightDrawerTab = "live_ooc" | "nyx" | "roster" | "context";
export type SyncStateStatus = "synced" | "syncing" | "local" | "error";

export interface ToastNotification {
  id: string;
  title: string;
  description: string;
  type: "success" | "error" | "info";
}

export interface AssistantNarrativeAdjustment {
  userRequest: string;
  assistantReply?: string;
  proposalSummaries?: string[];
  turnCountAtCreation: number;
  projectId: string;
  updatedAt: number;
}

// Strictly in-memory OAuth access token cache per workspace-integration skill
let cachedWorkspaceAccessToken: string | null = null;

interface CampaignStoreContextValue {
  // Auth & Workspace OAuth
  user: User | null;
  isSigningIn: boolean;
  googleAccessToken: string | null;
  signInWithGoogle: () => Promise<void>;
  connectGoogleWorkspace: () => Promise<string | null>;
  signOutUser: () => Promise<void>;

  // Navigation & Layout
  activeView: WorkspaceView;
  setActiveView: (view: WorkspaceView) => void;
  isLeftRailCollapsed: boolean;
  setIsLeftRailCollapsed: React.Dispatch<React.SetStateAction<boolean>>;
  isRightDrawerOpen: boolean;
  setIsRightDrawerOpen: React.Dispatch<React.SetStateAction<boolean>>;
  rightDrawerTab: RightDrawerTab;
  setRightDrawerTab: (tab: RightDrawerTab) => void;
  openRightDrawerWithTab: (tab: RightDrawerTab) => void;
  selectedCodexEntityId: string | null;
  setSelectedCodexEntityId: (id: string | null) => void;
  inspectEntityInCodex: (entityId: string) => void;

  // Campaigns
  projects: Project[];
  activeProjectId: string;
  activeProject: Project;
  selectProject: (id: string) => void;
  createProject: (partial?: Partial<Project>) => Project;
  updateActiveProject: (updates: Partial<Project>) => void;
  updateProjectById: (id: string, updates: Partial<Project>) => void;
  duplicateProject: (id: string) => void;
  deleteProject: (id: string) => void;

  // Adventure Chat Messages
  messages: Message[];
  setMessages: React.Dispatch<React.SetStateAction<Message[]>>;
  appendMessage: (msg: Message) => void;
  updateMessageById: (id: string, updater: (prev: Message) => Message) => void;
  deleteMessageById: (id: string) => void;
  switchMessageVersion: (messageId: string, versionIndex: number) => void;
  clearAdventureLog: () => void;

  // Lore Codex Entities (PCs, Companions, NPCs, Locations, Factions, Vehicles, Equipment, Chronicles)
  characters: CharacterProfile[];
  setCharacters: React.Dispatch<React.SetStateAction<CharacterProfile[]>>;
  upsertCharacter: (entity: CharacterProfile) => void;
  bulkUpsertCharacters: (entities: CharacterProfile[]) => void;
  deleteCharacterById: (id: string) => void;
  toggleEntityInScene: (id: string) => void;

  // Lore Sources (RAG Documents, Google Docs, Snippets)
  loreSources: LoreSource[];
  upsertLoreSource: (source: LoreSource) => void;
  removeLoreSource: (sourceId: string) => void;
  toggleLoreSourceActive: (sourceId: string) => void;

  // Scratchpad Notes & Tasks
  notes: KeepNote[];
  setNotes: React.Dispatch<React.SetStateAction<KeepNote[]>>;
  tasks: KeepTask[];
  setTasks: React.Dispatch<React.SetStateAction<KeepTask[]>>;

  // Cloud Sync Telemetry
  syncStatus: SyncStateStatus;
  lastSyncedAt: string | null;
  syncLogs: SyncActivityLog[];
  addSyncLog: (sourceName: string, message: string, type?: "success" | "info" | "warning") => void;
  syncCampaignToCloud: (manual?: boolean) => Promise<void>;

  // Studio Assistant -> Storyteller bridge
  pendingAssistantAdjustment: AssistantNarrativeAdjustment | null;
  setPendingAssistantAdjustment: React.Dispatch<React.SetStateAction<AssistantNarrativeAdjustment | null>>;

  // Toasts
  toasts: ToastNotification[];
  showToast: (title: string, description: string, type?: "success" | "error" | "info") => void;
  dismissToast: (id: string) => void;
}

const CampaignStoreContext = createContext<CampaignStoreContextValue | null>(null);

export function CampaignStoreProvider({ children }: { children: React.ReactNode }) {
  const [toasts, setToasts] = useState<ToastNotification[]>([]);

  const showToast = useCallback(
    (title: string, description: string, type: "success" | "error" | "info" = "info") => {
      const id = `toast-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
      setToasts((prev) => [...prev.slice(-3), { id, title, description, type }]);
      setTimeout(() => {
        setToasts((prev) => prev.filter((t) => t.id !== id));
      }, 5000);
    },
    []
  );

  const dismissToast = useCallback((id: string) => {
    setToasts((prev) => prev.filter((t) => t.id !== id));
  }, []);

  // Auth & In-Memory OAuth Token
  const [user, setUser] = useState<User | null>(null);
  const [isSigningIn, setIsSigningIn] = useState(false);
  const [googleAccessToken, setGoogleAccessToken] = useState<string | null>(cachedWorkspaceAccessToken);

  // Layout state
  const [activeView, setActiveView] = useState<WorkspaceView>("adventure");
  const [isLeftRailCollapsed, setIsLeftRailCollapsed] = useState<boolean>(() => {
    return typeof window !== "undefined" ? window.innerWidth < 1024 : false;
  });
  const [isRightDrawerOpen, setIsRightDrawerOpen] = useState<boolean>(() => {
    return typeof window !== "undefined" ? window.innerWidth >= 1280 : false;
  });
  const [rightDrawerTabState, setRightDrawerTabState] = useState<RightDrawerTab>("live_ooc");
  const [selectedCodexEntityId, setSelectedCodexEntityId] = useState<string | null>(null);

  const rightDrawerTab: RightDrawerTab =
    rightDrawerTabState === "roster" ? "context" : rightDrawerTabState;

  const setRightDrawerTab = useCallback((tab: RightDrawerTab) => {
    setRightDrawerTabState(tab === "roster" ? "context" : tab);
  }, []);

  const openRightDrawerWithTab = useCallback((tab: RightDrawerTab) => {
    setRightDrawerTabState(tab === "roster" ? "context" : tab);
    setIsRightDrawerOpen(true);
  }, []);

  const inspectEntityInCodex = useCallback((entityId: string) => {
    setSelectedCodexEntityId(entityId);
    setActiveView("codex");
  }, []);

  // Campaigns state (100% Cloud Firestore-backed)
  const [projects, setProjects] = useState<Project[]>([DEFAULT_INITIAL_PROJECT]);
  const [activeProjectId, setActiveProjectId] = useState<string>(DEFAULT_INITIAL_PROJECT.id);
  const hasHydratedCloudWorkspaceRef = useRef<boolean>(false);

  const activeProject = useMemo(() => {
    return projects.find((p) => p.id === activeProjectId) || projects[0] || DEFAULT_INITIAL_PROJECT;
  }, [projects, activeProjectId]);

  // Active Project Messages & Characters (internal state setters used by onSnapshot)
  const [messages, setMessagesState] = useState<Message[]>([]);
  const [characters, setCharactersState] = useState<CharacterProfile[]>([]);

  // Notes & Tasks (internal state setters used by onSnapshot)
  const [notes, setNotesState] = useState<KeepNote[]>([]);
  const [tasks, setTasksState] = useState<KeepTask[]>([]);

  // Studio Assistant -> Storyteller narrative adjustment bridge
  const [pendingAssistantAdjustment, setPendingAssistantAdjustment] = useState<AssistantNarrativeAdjustment | null>(null);

  // Sync status & activity logs
  const [syncStatus, setSyncStatus] = useState<SyncStateStatus>("local");
  const [lastSyncedAt, setLastSyncedAt] = useState<string | null>(null);
  const [syncLogs, setSyncLogs] = useState<SyncActivityLog[]>([]);

  const markCloudWriteSuccess = useCallback(() => {
    setSyncStatus("synced");
    setLastSyncedAt(new Date().toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" }));
  }, []);

  const addSyncLog = useCallback(
    (sourceName: string, message: string, type: "success" | "info" | "warning" = "info") => {
      const entry: SyncActivityLog = {
        id: `sync-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        timestamp: new Date().toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" }),
        sourceName,
        type,
        message
      };
      setSyncLogs((prev) => [entry, ...prev].slice(0, 50));
    },
    []
  );

  // Validate connection to Firestore on boot per firebase-integration-rpc skill
  useEffect(() => {
    if (!isFirebaseConfigured || !db || isFirestoreQuotaExhausted()) return;
    if (typeof navigator !== "undefined" && navigator.onLine === false) return;
    let cancelled = false;
    async function testConnection() {
      try {
        await getDocFromServer(doc(db, "test", "connection"));
      } catch (error) {
        if (cancelled) return;
        const msg = error instanceof Error ? error.message : String(error || "");
        if (msg.includes("resource-exhausted") || msg.includes("Quota limit exceeded")) {
          return;
        }
        if (error instanceof Error && error.message.includes("the client is offline")) {
          await new Promise((resolve) => setTimeout(resolve, 1500));
          if (cancelled || (typeof navigator !== "undefined" && navigator.onLine === false)) return;
          try {
            await getDocFromServer(doc(db, "test", "connection"));
          } catch (retryError) {
            if (retryError instanceof Error && retryError.message.includes("the client is offline")) {
              console.warn("Firestore connection waiting for network handshake.");
            }
          }
        }
      }
    }
    testConnection();
    return () => {
      cancelled = true;
    };
  }, []);

  // Track activeProjectId in a ref for async callbacks
  const activeProjectIdRef = useRef<string>(activeProjectId);
  activeProjectIdRef.current = activeProjectId;

  // 1. Listen to Firebase Auth state and attach real-time Cloud Firestore listeners for workspace & projects
  useEffect(() => {
    let unsubProjects: (() => void) | null = null;
    let unsubWorkspace: (() => void) | null = null;

    const unsubscribeAuth = onAuthStateChanged(auth, async (currentUser: User | null) => {
      if (unsubProjects) {
        unsubProjects();
        unsubProjects = null;
      }
      if (unsubWorkspace) {
        unsubWorkspace();
        unsubWorkspace = null;
      }

      setUser(currentUser);
      if (!currentUser || !db) {
        cachedWorkspaceAccessToken = null;
        setGoogleAccessToken(null);
        setSyncStatus("local");
        hasHydratedCloudWorkspaceRef.current = false;
        return;
      }

      setSyncStatus("syncing");
      const workspaceDocPath = `users/${currentUser.uid}/workspace/keep`;
      const projectsPath = `users/${currentUser.uid}/projects`;

      // First fetch workspace state so we know which campaign was last active on any device
      let cloudActiveProjectId: string | null = null;
      try {
        const wsSnap = await getDoc(doc(db, `users/${currentUser.uid}/workspace`, "keep"));
        if (wsSnap.exists()) {
          const wsData = wsSnap.data();
          if (wsData?.activeProjectId && typeof wsData.activeProjectId === "string") {
            cloudActiveProjectId = wsData.activeProjectId;
            setActiveProjectId(wsData.activeProjectId);
          }
          if (Array.isArray(wsData?.notes)) setNotesState(wsData.notes);
          if (Array.isArray(wsData?.tasks)) setTasksState(wsData.tasks);
          if (Array.isArray(wsData?.syncLogs)) setSyncLogs(wsData.syncLogs);
        }
      } catch (err: any) {
        if (err?.code === "permission-denied" || String(err?.message || "").includes("Missing or insufficient permissions")) {
          try {
            handleFirestoreError(err, OperationType.GET, workspaceDocPath);
          } catch {}
        }
      }

      // Attach live listener to workspace/keep for cross-device notes, tasks, and activeProjectId sync
      unsubWorkspace = onSnapshot(
        doc(db, `users/${currentUser.uid}/workspace`, "keep"),
        (snap: any) => {
          if (!snap.exists()) return;
          const data = snap.data();
          if (!data) return;
          if (Array.isArray(data.notes)) setNotesState(data.notes);
          if (Array.isArray(data.tasks)) setTasksState(data.tasks);
          if (
            data.activeProjectId &&
            typeof data.activeProjectId === "string" &&
            !hasHydratedCloudWorkspaceRef.current
          ) {
            setActiveProjectId(data.activeProjectId);
          }
          hasHydratedCloudWorkspaceRef.current = true;
        },
        (err: any) => {
          if (err?.code === "permission-denied" || String(err?.message || "").includes("Missing or insufficient permissions")) {
            try {
              handleFirestoreError(err, OperationType.GET, workspaceDocPath);
            } catch {}
          }
        }
      );

      // Attach live listener to users/{uid}/projects so all campaigns stay identical across devices
      unsubProjects = onSnapshot(
        collection(db, projectsPath),
        (snap: any) => {
          if (!snap || snap.empty) {
            hasHydratedCloudWorkspaceRef.current = true;
            setSyncStatus("synced");
            setLastSyncedAt(new Date().toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" }));
            return;
          }

          const cloudProjects: Project[] = [];
          snap.docs.forEach((d: any) => {
            const data = d.data();
            if (data) {
              const partitioned = separateTriviaFromWorldSetting(
                data.setting,
                data.persistentContext,
                data.pastSessionTrivia
              );
              cloudProjects.push({
                ...DEFAULT_INITIAL_PROJECT,
                ...data,
                setting: partitioned.cleanSetting || data.setting || data.name || "Untitled Campaign",
                persistentContext: partitioned.cleanPersistentContext,
                pastSessionTrivia: partitioned.pastSessionTrivia,
                id: d.id || data.id
              });
            }
          });

          if (cloudProjects.length > 0) {
            // Sort by updatedAt descending so most recently used campaign is first
            cloudProjects.sort((a, b) => (b.updatedAt || 0) - (a.updatedAt || 0));

            setProjects((prev) => {
              const prevById = new Map<string, Project>();
              prev.forEach((p) => prevById.set(p.id, p));

              const merged = cloudProjects.map((cp) => {
                const existing = prevById.get(cp.id);
                const rawSources =
                  Array.isArray(cp.sources) && cp.sources.length > 0
                    ? cp.sources
                    : existing?.sources || [];
                return {
                  ...existing,
                  ...cp,
                  sources: deduplicateLoreSources(rawSources)
                };
              });
              safeLocalStorage.setItem("local_projects", JSON.stringify(merged));
              return merged;
            });

            setActiveProjectId((currentId) => {
              if (cloudProjects.some((cp) => cp.id === currentId)) {
                return currentId;
              }
              if (cloudActiveProjectId && cloudProjects.some((cp) => cp.id === cloudActiveProjectId)) {
                return cloudActiveProjectId;
              }
              return cloudProjects[0].id;
            });
          }

          hasHydratedCloudWorkspaceRef.current = true;
          setSyncStatus("synced");
          setLastSyncedAt(new Date().toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" }));
        },
        (err: any) => {
          setSyncStatus("error");
          if (err?.code === "permission-denied" || String(err?.message || "").includes("Missing or insufficient permissions")) {
            try {
              handleFirestoreError(err, OperationType.LIST, projectsPath);
            } catch {}
          }
        }
      );
    });

    return () => {
      unsubscribeAuth();
      if (unsubProjects) unsubProjects();
      if (unsubWorkspace) unsubWorkspace();
    };
  }, []);

  const recentLocalMessageUpdatesRef = useRef<Record<string, number>>({});

  // 2. Real-time Cloud Firestore listeners for the active project's messages, characters, and sources subcollections
  const prevProjectIdRef = useRef<string>(activeProjectId);
  useEffect(() => {
    if (prevProjectIdRef.current !== activeProjectId) {
      prevProjectIdRef.current = activeProjectId;
      setMessagesState(loadProjectMessagesSafely(activeProjectId));
      setCharactersState(loadProjectCharactersSafely(activeProjectId));
      setSelectedCodexEntityId(null);
    }

    if (!user?.uid || !activeProjectId || !db) return;
    const targetProjectId = activeProjectId;
    const msgsPath = `users/${user.uid}/projects/${targetProjectId}/messages`;
    const charsPath = `users/${user.uid}/projects/${targetProjectId}/characters`;
    const sourcesPath = `users/${user.uid}/projects/${targetProjectId}/sources`;

    const sortMessagesChronologically = (list: Message[]) => {
      const extractTs = (id: string) => {
        const nums = String(id || "").split("-").find((part) => part.length >= 10 && !Number.isNaN(Number(part)));
        return nums ? Number(nums) : 0;
      };
      return [...list].sort((a, b) => {
        const tsA = extractTs(a.id || "");
        const tsB = extractTs(b.id || "");
        if (tsA && tsB && tsA !== tsB) return tsA - tsB;
        return (a.timestamp || "").localeCompare(b.timestamp || "");
      });
    };

    const unsubMsgs = onSnapshot(
      collection(db, msgsPath),
      (mSnap: any) => {
        if (activeProjectIdRef.current !== targetProjectId) return;
        const cloudMsgs = sortMessagesChronologically(
          reconcileMessageVersions(
            (mSnap?.docs || [])
              .map((d: any) => d.data() as Message)
              .filter(
                (m: Message) =>
                  m && m.id && (m.content || (Array.isArray(m.versions) && m.versions.length > 0))
              )
          )
        );

        setMessagesState((prev) => {
          if (cloudMsgs.length === 0 && prev.length === 0) return prev;
          const byId = new Map<string, Message>();
          cloudMsgs.forEach((cm) => byId.set(cm.id, cm));
          const now = Date.now();
          // Preserve any optimistic in-flight message or recent local regeneration not yet reflected by snapshot
          prev.forEach((pm) => {
            if (pm?.id && !byId.has(pm.id)) {
              byId.set(pm.id, pm);
            } else if (pm?.id && byId.has(pm.id)) {
              const cm = byId.get(pm.id)!;
              const pmVerCount = Array.isArray(pm.versions) ? pm.versions.length : 0;
              const cmVerCount = Array.isArray(cm.versions) ? cm.versions.length : 0;
              const recentLocalTs = recentLocalMessageUpdatesRef.current[pm.id] || 0;
              const isRecentLocalWrite = now - recentLocalTs < 15000;
              if (pmVerCount > cmVerCount || (isRecentLocalWrite && pmVerCount >= cmVerCount)) {
                byId.set(pm.id, pm);
              }
            }
          });
          const merged = sortMessagesChronologically(reconcileMessageVersions(Array.from(byId.values())));
          safeLocalStorage.setItem(`local_messages_${targetProjectId}`, JSON.stringify(merged));
          return merged;
        });
      },
      (err: any) => {
        if (err?.code === "permission-denied" || String(err?.message || "").includes("Missing or insufficient permissions")) {
          try {
            handleFirestoreError(err, OperationType.GET, msgsPath);
          } catch {}
        }
      }
    );

    const unsubChars = onSnapshot(
      collection(db, charsPath),
      (cSnap: any) => {
        if (activeProjectIdRef.current !== targetProjectId) return;
        const cloudChars = deduplicateCharacters(
          pruneEmptyPlaceholderCharacters((cSnap?.docs || []).map((d: any) => d.data() as CharacterProfile))
        );
        if (cloudChars.length > 0) {
          setCharactersState((prev) => {
            const merged = deduplicateCharacters([...cloudChars, ...prev]);
            safeLocalStorage.setItem(`local_characters_${targetProjectId}`, JSON.stringify(merged));
            return merged;
          });
        }
      },
      (err: any) => {
        if (err?.code === "permission-denied" || String(err?.message || "").includes("Missing or insufficient permissions")) {
          try {
            handleFirestoreError(err, OperationType.GET, charsPath);
          } catch {}
        }
      }
    );

    const unsubSources = onSnapshot(
      collection(db, sourcesPath),
      (sSnap: any) => {
        if (activeProjectIdRef.current !== targetProjectId) return;
        const cloudSources = (sSnap?.docs || [])
          .map((d: any) => d.data() as LoreSource)
          .filter((s: LoreSource) => s && s.id);
        if (cloudSources.length > 0) {
          setProjects((prev) =>
            prev.map((p) => {
              if (p.id !== targetProjectId) return p;
              const byId = new Map<string, LoreSource>();
              (Array.isArray(p.sources) ? p.sources : []).forEach((s) => {
                if (s?.id) byId.set(s.id, s);
              });
              cloudSources.forEach((cs: LoreSource) => {
                byId.set(cs.id, { ...byId.get(cs.id), ...cs });
              });
              return { ...p, sources: deduplicateLoreSources(Array.from(byId.values())) };
            })
          );
        }
      },
      () => {}
    );

    return () => {
      unsubMsgs();
      unsubChars();
      unsubSources();
    };
  }, [activeProjectId, user?.uid]);

  // Keep in-memory mirror updated for synchronous helpers
  useEffect(() => {
    if (!activeProjectId) return;
    safeLocalStorage.setItem(`local_messages_${activeProjectId}`, JSON.stringify(messages));
  }, [messages, activeProjectId]);

  useEffect(() => {
    if (!activeProjectId) return;
    safeLocalStorage.setItem(`local_characters_${activeProjectId}`, JSON.stringify(characters));
  }, [characters, activeProjectId]);

  // Explicit Cloud Firestore full-campaign sync helper (called only on bulk import/restore)
  const syncCampaignToCloud = useCallback(
    async (manual = false) => {
      if (!user || !db || isFirestoreQuotaExhausted()) {
        if (manual) {
          showToast(
            "Sign In Required",
            "Sign in with Google to sync campaigns across all devices.",
            "info"
          );
        }
        return;
      }

      const projPath = `users/${user.uid}/projects/${activeProject.id}`;
      try {
        // 1. Sync all messages in the active campaign
        for (const msg of messages) {
          if (!msg?.id) continue;
          await setDoc(
            doc(db, `users/${user.uid}/projects/${activeProject.id}/messages`, msg.id),
            cleanForFirestore({ ...msg, projectId: activeProject.id }),
            { merge: true }
          );
        }

        // 2. Sync active codex characters
        for (const ch of characters) {
          if (!ch?.id) continue;
          await setDoc(
            doc(db, `users/${user.uid}/projects/${activeProject.id}/characters`, ch.id),
            cleanForFirestore({ ...ch, projectId: activeProject.id }),
            { merge: true }
          );
        }

        // 3. Sync attached lore sources into dedicated subcollection
        const activeSources = Array.isArray(activeProject.sources) ? activeProject.sources : [];
        for (const src of activeSources) {
          if (!src?.id) continue;
          const compactSrc = compactProjectsForCloud([{ ...activeProject, sources: [src] }])[0]?.sources?.[0] || src;
          await setDoc(
            doc(db, `users/${user.uid}/projects/${activeProject.id}/sources`, src.id),
            cleanForFirestore(compactSrc),
            { merge: true }
          );
        }

        // 4. Sync compacted campaign project metadata
        const compactedProject = compactProjectsForCloud([activeProject])[0] || activeProject;
        await setDoc(
          doc(db, `users/${user.uid}/projects`, activeProject.id),
          cleanForFirestore({
            ...compactedProject,
            updatedAt: Date.now()
          }),
          { merge: true }
        );

        // 5. Sync workspace activeProjectId, notes & objectives
        if (hasHydratedCloudWorkspaceRef.current) {
          await setDoc(
            doc(db, `users/${user.uid}/workspace`, "keep"),
            cleanForFirestore({
              activeProjectId: activeProject.id,
              notes,
              tasks,
              syncLogs: syncLogs.slice(0, 30),
              updatedAt: Date.now()
            }),
            { merge: true }
          );
        }

        markCloudWriteSuccess();
        if (manual) {
          addSyncLog(activeProject.name, `Synced campaign (${messages.length} turns, ${characters.length} codex entries) to Firestore`, "success");
          showToast("Cloud Sync Complete", `${activeProject.name} is backed up to Cloud Firestore.`, "success");
        }
      } catch (err: any) {
        setSyncStatus("error");
        if (err?.code === "permission-denied" || String(err?.message || "").includes("Missing or insufficient permissions")) {
          try {
            handleFirestoreError(err, OperationType.WRITE, projPath);
          } catch {}
        }
      }
    },
    [user, activeProject, messages, characters, notes, tasks, syncLogs, addSyncLog, showToast, markCloudWriteSuccess]
  );

  // Wrapped setters for notes, tasks, messages, and characters that write to Firestore only on user/assistant actions
  const setNotes: React.Dispatch<React.SetStateAction<KeepNote[]>> = useCallback(
    (action) => {
      setNotesState((prev) => {
        const next = typeof action === "function" ? (action as (p: KeepNote[]) => KeepNote[])(prev) : action;
        if (user && db && !isFirestoreQuotaExhausted()) {
          setDoc(
            doc(db, `users/${user.uid}/workspace`, "keep"),
            cleanForFirestore({ notes: next, updatedAt: Date.now() }),
            { merge: true }
          )
            .then(markCloudWriteSuccess)
            .catch(() => {});
        }
        return next;
      });
    },
    [user, markCloudWriteSuccess]
  );

  const setTasks: React.Dispatch<React.SetStateAction<KeepTask[]>> = useCallback(
    (action) => {
      setTasksState((prev) => {
        const next = typeof action === "function" ? (action as (p: KeepTask[]) => KeepTask[])(prev) : action;
        if (user && db && !isFirestoreQuotaExhausted()) {
          setDoc(
            doc(db, `users/${user.uid}/workspace`, "keep"),
            cleanForFirestore({ tasks: next, updatedAt: Date.now() }),
            { merge: true }
          )
            .then(markCloudWriteSuccess)
            .catch(() => {});
        }
        return next;
      });
    },
    [user, markCloudWriteSuccess]
  );

  const setMessages: React.Dispatch<React.SetStateAction<Message[]>> = useCallback(
    (action) => {
      setMessagesState((prev) => {
        const next = reconcileMessageVersions(
          typeof action === "function" ? (action as (p: Message[]) => Message[])(prev) : action
        );
        safeLocalStorage.setItem(`local_messages_${activeProject.id}`, JSON.stringify(next));
        if (user && db && !isFirestoreQuotaExhausted()) {
          for (const msg of next) {
            if (msg?.id) {
              setDoc(
                doc(db, `users/${user.uid}/projects/${activeProject.id}/messages`, msg.id),
                cleanForFirestore({ ...msg, projectId: activeProject.id }),
                { merge: true }
              )
                .then(markCloudWriteSuccess)
                .catch(() => {});
            }
          }
        }
        return next;
      });
    },
    [activeProject.id, user, markCloudWriteSuccess]
  );

  const setCharacters: React.Dispatch<React.SetStateAction<CharacterProfile[]>> = useCallback(
    (action) => {
      setCharactersState((prev) => {
        const next = deduplicateCharacters(
          typeof action === "function"
            ? (action as (p: CharacterProfile[]) => CharacterProfile[])(prev)
            : action
        );
        safeLocalStorage.setItem(`local_characters_${activeProject.id}`, JSON.stringify(next));
        if (user && db && !isFirestoreQuotaExhausted()) {
          for (const ch of next) {
            if (ch?.id) {
              setDoc(
                doc(db, `users/${user.uid}/projects/${activeProject.id}/characters`, ch.id),
                cleanForFirestore({ ...ch, projectId: activeProject.id }),
                { merge: true }
              )
                .then(markCloudWriteSuccess)
                .catch(() => {});
            }
          }
        }
        return next;
      });
    },
    [activeProject.id, user, markCloudWriteSuccess]
  );

  // Auth Actions
  const signInWithGoogle = useCallback(async () => {
    setIsSigningIn(true);
    try {
      const result = await signInWithPopup(auth, googleProvider);
      const credential = GoogleAuthProvider.credentialFromResult(result);
      if (credential?.accessToken) {
        cachedWorkspaceAccessToken = credential.accessToken;
        setGoogleAccessToken(credential.accessToken);
      }
      showToast("Signed In", `Welcome back, ${result.user.displayName || result.user.email}`, "success");
    } catch (err: any) {
      if (!String(err?.message || "").includes("popup-closed-by-user")) {
        showToast("Sign-In Notice", err?.message || "Could not complete Google sign-in.", "error");
      }
    } finally {
      setIsSigningIn(false);
    }
  }, [showToast]);

  const connectGoogleWorkspace = useCallback(async (): Promise<string | null> => {
    setIsSigningIn(true);
    try {
      const result = await signInWithPopup(auth, googleDriveProvider);
      const credential = GoogleAuthProvider.credentialFromResult(result);
      if (!credential?.accessToken) {
        throw new Error("No OAuth access token returned from Google Workspace sign-in.");
      }
      cachedWorkspaceAccessToken = credential.accessToken;
      setGoogleAccessToken(credential.accessToken);
      addSyncLog("Google Workspace", "Connected Google Drive, Docs & Sheets OAuth session", "success");
      showToast("Google Workspace Connected", "Drive, Docs, and Sheets integration is active for this session.", "success");
      return credential.accessToken;
    } catch (err: any) {
      if (!String(err?.message || "").includes("popup-closed-by-user")) {
        showToast("Workspace Auth Error", err?.message || "Could not authorize Google Workspace.", "error");
      }
      return null;
    } finally {
      setIsSigningIn(false);
    }
  }, [addSyncLog, showToast]);

  const signOutUser = useCallback(async () => {
    await signOut(auth);
    cachedWorkspaceAccessToken = null;
    setGoogleAccessToken(null);
    setUser(null);
    setSyncStatus("local");
    showToast("Signed Out", "Signed out of Cloud Firestore.", "info");
  }, [showToast]);

  // Campaign CRUD
  const selectProject = useCallback(
    (id: string) => {
      setActiveProjectId(id);
      if (user && db && !isFirestoreQuotaExhausted()) {
        setDoc(
          doc(db, `users/${user.uid}/workspace`, "keep"),
          cleanForFirestore({ activeProjectId: id, updatedAt: Date.now() }),
          { merge: true }
        )
          .then(markCloudWriteSuccess)
          .catch(() => {});
      }
    },
    [user, markCloudWriteSuccess]
  );

  const createProject = useCallback(
    (partial?: Partial<Project>): Project => {
      const id = `proj-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
      const newProj: Project = {
        ...DEFAULT_INITIAL_PROJECT,
        ...partial,
        id,
        name: partial?.name?.trim() || `New Campaign ${projects.length + 1}`,
        setting: partial?.setting?.trim() || "Custom World",
        activeChatId: `chat-${id}`,
        selectedModel: partial?.selectedModel || "gemini-3.8-flash",
        thinkingLevel: partial?.thinkingLevel || "Low",
        updatedAt: Date.now()
      };
      setProjects((prev) => [newProj, ...prev]);
      setActiveProjectId(id);
      setMessagesState([]);
      setCharactersState([]);
      if (user && db && !isFirestoreQuotaExhausted()) {
        const compacted = compactProjectsForCloud([newProj])[0] || newProj;
        setDoc(doc(db, `users/${user.uid}/projects`, id), cleanForFirestore(compacted), { merge: true })
          .then(markCloudWriteSuccess)
          .catch(() => {});
        setDoc(
          doc(db, `users/${user.uid}/workspace`, "keep"),
          cleanForFirestore({ activeProjectId: id, updatedAt: Date.now() }),
          { merge: true }
        ).catch(() => {});
      }
      showToast("Campaign Created", `Switched to "${newProj.name}".`, "success");
      return newProj;
    },
    [projects.length, user, showToast, markCloudWriteSuccess]
  );

  const projectWriteTimerRef = useRef<Record<string, ReturnType<typeof setTimeout>>>({});

  const updateProjectById = useCallback(
    (id: string, updates: Partial<Project>) => {
      setProjects((prev) =>
        prev.map((p) => {
          if (p.id !== id) return p;
          // Skip no-op updates so we don't trigger unnecessary renders or Firestore writes
          const hasChanged = Object.keys(updates).some((k) => {
            if (k === "updatedAt") return false;
            return (p as any)[k] !== (updates as any)[k];
          });
          if (!hasChanged && !("updatedAt" in updates && Object.keys(updates).length === 1)) {
            return p;
          }
          const nextProj = { ...p, ...updates, updatedAt: Date.now() };
          if (user && db && !isFirestoreQuotaExhausted()) {
            if (projectWriteTimerRef.current[id]) {
              clearTimeout(projectWriteTimerRef.current[id]);
            }
            projectWriteTimerRef.current[id] = setTimeout(() => {
              const compacted = compactProjectsForCloud([nextProj])[0] || nextProj;
              setDoc(doc(db, `users/${user.uid}/projects`, id), cleanForFirestore(compacted), { merge: true })
                .then(markCloudWriteSuccess)
                .catch(() => {});
            }, 250);
          }
          return nextProj;
        })
      );
    },
    [user, markCloudWriteSuccess]
  );

  const updateActiveProject = useCallback(
    (updates: Partial<Project>) => {
      updateProjectById(activeProject.id, updates);
    },
    [activeProject.id, updateProjectById]
  );

  const duplicateProject = useCallback(
    (id: string) => {
      const source = projects.find((p) => p.id === id);
      if (!source) return;
      const newId = `proj-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
      const copy: Project = {
        ...source,
        id: newId,
        name: `${source.name} (Copy)`,
        activeChatId: `chat-${newId}`,
        updatedAt: Date.now()
      };
      const sourceMsgs = loadProjectMessagesSafely(id);
      const sourceChars = loadProjectCharactersSafely(id).map((c) => ({ ...c, projectId: newId }));
      safeLocalStorage.setItem(`local_messages_${newId}`, JSON.stringify(sourceMsgs));
      safeLocalStorage.setItem(`local_characters_${newId}`, JSON.stringify(sourceChars));
      setProjects((prev) => [copy, ...prev]);
      setActiveProjectId(newId);
      if (user && db && !isFirestoreQuotaExhausted()) {
        const compacted = compactProjectsForCloud([copy])[0] || copy;
        setDoc(doc(db, `users/${user.uid}/projects`, newId), cleanForFirestore(compacted), { merge: true }).catch(
          () => {}
        );
      }
      showToast("Campaign Duplicated", `Created "${copy.name}" with ${sourceMsgs.length} turns and ${sourceChars.length} codex entries.`, "success");
    },
    [projects, user, showToast]
  );

  const deleteProject = useCallback(
    (id: string) => {
      if (projects.length <= 1) {
        showToast("Cannot Delete", "At least one active campaign is required.", "error");
        return;
      }
      const target = projects.find((p) => p.id === id);
      const remaining = projects.filter((p) => p.id !== id);
      setProjects(remaining);
      safeLocalStorage.removeItem(`local_messages_${id}`);
      safeLocalStorage.removeItem(`local_characters_${id}`);
      if (activeProjectId === id && remaining[0]) {
        setActiveProjectId(remaining[0].id);
      }
      if (user && db && !isFirestoreQuotaExhausted()) {
        deleteDoc(doc(db, `users/${user.uid}/projects`, id)).catch(() => {});
      }
      showToast("Campaign Deleted", `Removed "${target?.name || "Campaign"}".`, "info");
    },
    [projects, activeProjectId, user, showToast]
  );

  // Message Operations
  const appendMessage = useCallback(
    (msg: Message) => {
      const stampedMsg: Message = { ...msg, projectId: activeProject.id };
      setMessagesState((prev) => {
        const next = [...prev, stampedMsg];
        safeLocalStorage.setItem(`local_messages_${activeProject.id}`, JSON.stringify(next));
        return next;
      });
      if (user && db && !isFirestoreQuotaExhausted() && stampedMsg.id) {
        setDoc(
          doc(db, `users/${user.uid}/projects/${activeProject.id}/messages`, stampedMsg.id),
          cleanForFirestore(stampedMsg),
          { merge: true }
        )
          .then(markCloudWriteSuccess)
          .catch(() => {});
      }
    },
    [activeProject.id, user, markCloudWriteSuccess]
  );

  const updateMessageById = useCallback(
    (id: string, updater: (prev: Message) => Message) => {
      recentLocalMessageUpdatesRef.current[id] = Date.now();
      setMessagesState((prev) => {
        const next = prev.map((m) => {
          if (m.id !== id) return m;
          const updated = reconcileMessageVersions([updater(m)])[0];
          if (user && db && !isFirestoreQuotaExhausted() && updated && updated.id) {
            setDoc(
              doc(db, `users/${user.uid}/projects/${activeProject.id}/messages`, updated.id),
              cleanForFirestore({ ...updated, projectId: activeProject.id }),
              { merge: true }
            )
              .then(markCloudWriteSuccess)
              .catch(() => {});
          }
          return updated;
        });
        safeLocalStorage.setItem(`local_messages_${activeProject.id}`, JSON.stringify(next));
        return next;
      });
    },
    [activeProject.id, user, markCloudWriteSuccess]
  );

  const deleteMessageById = useCallback(
    (id: string) => {
      setMessagesState((prev) => prev.filter((m) => m.id !== id));
      if (user && db && !isFirestoreQuotaExhausted()) {
        deleteDoc(doc(db, `users/${user.uid}/projects/${activeProject.id}/messages`, id))
          .then(markCloudWriteSuccess)
          .catch(() => {});
      }
    },
    [user, activeProject.id, markCloudWriteSuccess]
  );

  const switchMessageVersion = useCallback(
    (messageId: string, versionIndex: number) => {
      recentLocalMessageUpdatesRef.current[messageId] = Date.now();
      setMessagesState((prev) => {
        const next = prev.map((m) => {
          if (m.id !== messageId || !Array.isArray(m.versions) || !m.versions[versionIndex]) {
            return m;
          }
          const targetVer: MessageVersion = m.versions[versionIndex];
          const updatedMsg: Message = {
            ...m,
            activeVersionIndex: versionIndex,
            content: targetVer.content,
            nyxCommentary: targetVer.nyxCommentary !== undefined ? targetVer.nyxCommentary : m.nyxCommentary,
            chainOfThought: targetVer.chainOfThought,
            tokensUsed: targetVer.tokensUsed,
            tokenBreakdown: targetVer.tokenBreakdown,
            speakerIds: targetVer.speakerIds || m.speakerIds,
            contextEntities: targetVer.contextEntities || m.contextEntities,
            groundedSources: targetVer.groundedSources || m.groundedSources,
            modelUsed: targetVer.modelUsed || m.modelUsed,
            requestedModel: targetVer.requestedModel || m.requestedModel,
            wasModelFallback: targetVer.wasModelFallback ?? m.wasModelFallback,
            fallbackReason: targetVer.fallbackReason !== undefined ? targetVer.fallbackReason : m.fallbackReason,
            thinkingLevel: targetVer.thinkingLevel || m.thinkingLevel,
            durationMs: targetVer.durationMs !== undefined ? targetVer.durationMs : m.durationMs
          };
          if (user && db && !isFirestoreQuotaExhausted()) {
            setDoc(
              doc(db, `users/${user.uid}/projects/${activeProject.id}/messages`, updatedMsg.id),
              cleanForFirestore({ ...updatedMsg, projectId: activeProject.id }),
              { merge: true }
            )
              .then(markCloudWriteSuccess)
              .catch(() => {});
          }
          return updatedMsg;
        });
        safeLocalStorage.setItem(`local_messages_${activeProject.id}`, JSON.stringify(next));
        return next;
      });
    },
    [user, activeProject.id, markCloudWriteSuccess]
  );

  const clearAdventureLog = useCallback(() => {
    const toDelete = [...messages];
    setMessagesState([]);
    safeLocalStorage.setItem(`local_messages_${activeProject.id}`, JSON.stringify([]));
    if (user && db && !isFirestoreQuotaExhausted()) {
      for (const m of toDelete) {
        if (m?.id) {
          deleteDoc(doc(db, `users/${user.uid}/projects/${activeProject.id}/messages`, m.id)).catch(() => {});
        }
      }
    }
    showToast("Adventure Log Cleared", "All turns in the current log have been cleared.", "info");
  }, [activeProject.id, messages, user, showToast]);

  // Character / Lore Codex Operations
  const upsertCharacter = useCallback(
    (entity: CharacterProfile) => {
      const normalizedEntity: CharacterProfile = {
        ...entity,
        id: entity.id || `char-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        projectId: activeProject.id,
        type: entity.type || (entity.isPlayerCharacter ? "pc" : "npc")
      };
      setCharactersState((prev) => {
        const exists = prev.some((c) => c.id === normalizedEntity.id);
        const next = exists
          ? prev.map((c) => (c.id === normalizedEntity.id ? normalizedEntity : c))
          : [normalizedEntity, ...prev];
        return deduplicateCharacters(next);
      });
      if (user && db && !isFirestoreQuotaExhausted()) {
        setDoc(
          doc(db, `users/${user.uid}/projects/${activeProject.id}/characters`, normalizedEntity.id),
          cleanForFirestore(normalizedEntity),
          { merge: true }
        )
          .then(markCloudWriteSuccess)
          .catch(() => {});
      }
    },
    [activeProject.id, user, markCloudWriteSuccess]
  );

  const bulkUpsertCharacters = useCallback(
    (entities: CharacterProfile[]) => {
      if (!Array.isArray(entities) || entities.length === 0) return;
      setCharactersState((prev) => {
        const stamped = entities.map((e) => ({
          ...e,
          id: e.id || `char-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
          projectId: activeProject.id
        }));
        const merged = deduplicateCharacters([...prev, ...stamped]);
        if (user && db && !isFirestoreQuotaExhausted()) {
          for (const ch of merged) {
            if (ch?.id) {
              setDoc(
                doc(db, `users/${user.uid}/projects/${activeProject.id}/characters`, ch.id),
                cleanForFirestore({ ...ch, projectId: activeProject.id }),
                { merge: true }
              )
                .then(markCloudWriteSuccess)
                .catch(() => {});
            }
          }
        }
        return merged;
      });
    },
    [activeProject.id, user, markCloudWriteSuccess]
  );

  const deleteCharacterById = useCallback(
    (id: string) => {
      setCharactersState((prev) => prev.filter((c) => c.id !== id));
      if (selectedCodexEntityId === id) {
        setSelectedCodexEntityId(null);
      }
      if (user && db && !isFirestoreQuotaExhausted()) {
        deleteDoc(doc(db, `users/${user.uid}/projects/${activeProject.id}/characters`, id))
          .then(markCloudWriteSuccess)
          .catch(() => {});
      }
    },
    [selectedCodexEntityId, user, activeProject.id, markCloudWriteSuccess]
  );

  const toggleEntityInScene = useCallback(
    (id: string) => {
      setCharactersState((prev) =>
        prev.map((c) => {
          if (c.id !== id) return c;
          const updated = { ...c, isInScene: !c.isInScene };
          if (user && db && !isFirestoreQuotaExhausted()) {
            setDoc(
              doc(db, `users/${user.uid}/projects/${activeProject.id}/characters`, updated.id),
              cleanForFirestore({ ...updated, projectId: activeProject.id }),
              { merge: true }
            )
              .then(markCloudWriteSuccess)
              .catch(() => {});
          }
          return updated;
        })
      );
    },
    [user, activeProject.id, markCloudWriteSuccess]
  );

  // Lore Sources (attached to activeProject.sources and synced to sources subcollection)
  const loreSources = useMemo(() => {
    return Array.isArray(activeProject.sources) ? activeProject.sources : [];
  }, [activeProject.sources]);

  const upsertLoreSource = useCallback(
    (source: LoreSource) => {
      const current = Array.isArray(activeProject.sources) ? activeProject.sources : [];
      const exists = current.some((s) => s.id === source.id);
      const next = exists
        ? current.map((s) => (s.id === source.id ? source : s))
        : [source, ...current];
      updateActiveProject({ sources: next });
      if (user && db && !isFirestoreQuotaExhausted() && source.id) {
        const compactSrc = compactProjectsForCloud([{ ...activeProject, sources: [source] }])[0]?.sources?.[0] || source;
        setDoc(
          doc(db, `users/${user.uid}/projects/${activeProject.id}/sources`, source.id),
          cleanForFirestore(compactSrc),
          { merge: true }
        ).catch(() => {});
      }
    },
    [activeProject, user, updateActiveProject]
  );

  const removeLoreSource = useCallback(
    (sourceId: string) => {
      const current = Array.isArray(activeProject.sources) ? activeProject.sources : [];
      updateActiveProject({ sources: current.filter((s) => s.id !== sourceId) });
      if (user && db && !isFirestoreQuotaExhausted() && sourceId) {
        deleteDoc(doc(db, `users/${user.uid}/projects/${activeProject.id}/sources`, sourceId)).catch(() => {});
      }
    },
    [activeProject.id, activeProject.sources, user, updateActiveProject]
  );

  const toggleLoreSourceActive = useCallback(
    (sourceId: string) => {
      const current = Array.isArray(activeProject.sources) ? activeProject.sources : [];
      const next = current.map((s) => (s.id === sourceId ? { ...s, isActive: !s.isActive } : s));
      updateActiveProject({ sources: next });
      const toggled = next.find((s) => s.id === sourceId);
      if (user && db && !isFirestoreQuotaExhausted() && toggled?.id) {
        const compactSrc = compactProjectsForCloud([{ ...activeProject, sources: [toggled] }])[0]?.sources?.[0] || toggled;
        setDoc(
          doc(db, `users/${user.uid}/projects/${activeProject.id}/sources`, toggled.id),
          cleanForFirestore(compactSrc),
          { merge: true }
        ).catch(() => {});
      }
    },
    [activeProject, user, updateActiveProject]
  );

  const value: CampaignStoreContextValue = {
    user,
    isSigningIn,
    googleAccessToken,
    signInWithGoogle,
    connectGoogleWorkspace,
    signOutUser,
    activeView,
    setActiveView,
    isLeftRailCollapsed,
    setIsLeftRailCollapsed,
    isRightDrawerOpen,
    setIsRightDrawerOpen,
    rightDrawerTab,
    setRightDrawerTab,
    openRightDrawerWithTab,
    selectedCodexEntityId,
    setSelectedCodexEntityId,
    inspectEntityInCodex,
    projects,
    activeProjectId,
    activeProject,
    selectProject,
    createProject,
    updateActiveProject,
    updateProjectById,
    duplicateProject,
    deleteProject,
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
    deleteCharacterById,
    toggleEntityInScene,
    loreSources,
    upsertLoreSource,
    removeLoreSource,
    toggleLoreSourceActive,
    notes,
    setNotes,
    tasks,
    setTasks,
    syncStatus,
    lastSyncedAt,
    syncLogs,
    addSyncLog,
    syncCampaignToCloud,
    pendingAssistantAdjustment,
    setPendingAssistantAdjustment,
    toasts,
    showToast,
    dismissToast
  };

  return <CampaignStoreContext.Provider value={value}>{children}</CampaignStoreContext.Provider>;
}

export function useCampaignStore(): CampaignStoreContextValue {
  const ctx = useContext(CampaignStoreContext);
  if (!ctx) {
    throw new Error("useCampaignStore must be used within a CampaignStoreProvider");
  }
  return ctx;
}
