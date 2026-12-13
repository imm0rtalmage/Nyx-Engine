import React, { useState, useEffect } from "react";
import { useCampaignStore } from "../../store/CampaignStore";
import { LoreSource, CharacterProfile } from "../../types";
import { safeFetchJson } from "../../utils/apiClient";
import {
  Cloud,
  FileText,
  Plus,
  Trash2,
  RefreshCw,
  Check,
  Search,
  Upload,
  ExternalLink,
  BookOpen,
  AlertTriangle,
  Info
} from "lucide-react";
import { GooglePickerButton, PickedGoogleFile } from "../GooglePickerButton";
import { fetchGoogleFile, extractDocId } from "../../utils/googleWorkspace";

type WorkspaceTab = "sources" | "drive_browser" | "notes_logs";

interface DriveFileItem {
  id: string;
  name: string;
  mimeType: string;
  modifiedTime?: string;
  webViewLink?: string;
}

interface PendingConfirmation {
  title: string;
  description: string;
  confirmLabel: string;
  isDestructive?: boolean;
  onConfirm: () => Promise<void> | void;
}

export const WorkspaceSyncHub: React.FC = () => {
  const {
    activeProject,
    messages,
    characters,
    bulkUpsertCharacters,
    loreSources,
    upsertLoreSource,
    removeLoreSource,
    toggleLoreSourceActive,
    googleAccessToken,
    connectGoogleWorkspace,
    isSigningIn,
    notes,
    setNotes,
    tasks,
    setTasks,
    syncLogs,
    addSyncLog,
    showToast
  } = useCampaignStore();

  const [tab, setTab] = useState<WorkspaceTab>("sources");

  // Add Source Form State
  const [newSourceTitle, setNewSourceTitle] = useState("");
  const [newSourceCategory, setNewSourceCategory] = useState<LoreSource["category"]>("world_lore");
  const [newSourceUrlOrId, setNewSourceUrlOrId] = useState("");
  const [newSourceContent, setNewSourceContent] = useState("");
  const [isIngestingSource, setIsIngestingSource] = useState(false);
  const [distillingSourceId, setDistillingSourceId] = useState<string | null>(null);
  const [summarizingSourceId, setSummarizingSourceId] = useState<string | null>(null);

  // Google Drive Browser State
  const [driveFiles, setDriveFiles] = useState<DriveFileItem[]>([]);
  const [driveSearchQuery, setDriveSearchQuery] = useState("");
  const [isLoadingDrive, setIsLoadingDrive] = useState(false);
  const [importingFileId, setImportingFileId] = useState<string | null>(null);
  const [isExportingDoc, setIsExportingDoc] = useState(false);

  // Scratchpad State
  const [newNoteTitle, setNewNoteTitle] = useState("");
  const [newNoteContent, setNewNoteContent] = useState("");
  const [newTaskText, setNewTaskText] = useState("");

  // Mandatory Confirmation Dialog State (per workspace-integration skill)
  const [pendingConfirm, setPendingConfirm] = useState<PendingConfirmation | null>(null);
  const [isExecutingConfirm, setIsExecutingConfirm] = useState(false);

  const reportCodexSynthesisToast = (sourceName: string, data: any) => {
    const extracted: any[] = Array.isArray(data.entities)
      ? data.entities
      : Array.isArray(data.characters)
      ? data.characters
      : Array.isArray(data.extractedCharacters)
      ? data.extractedCharacters
      : [];

    if (extracted.length > 0) {
      bulkUpsertCharacters(extracted as CharacterProfile[]);
    }

    const updatedEntities = extracted.filter((e) => e.operation === "updated");
    const createdEntities = extracted.filter((e) => e.operation !== "updated");

    const updatedNames = updatedEntities.map((e) => e.name).slice(0, 4).join(", ");
    const createdNames = createdEntities.map((e) => e.name).slice(0, 4).join(", ");

    const modelBadge = data.modelUsed
      ? String(data.modelUsed).includes("neon") || String(data.modelUsed).includes("argon")
        ? "4.0 Neon"
        : "3.8 Flash"
      : "Smart Auto";

    const parts: string[] = [];
    if (updatedEntities.length > 0) {
      parts.push(`Updated ${updatedEntities.length}: ${updatedNames}`);
    }
    if (createdEntities.length > 0) {
      parts.push(`Created ${createdEntities.length}: ${createdNames}`);
    }

    const summaryLine =
      parts.length > 0
        ? `[${modelBadge}] ${parts.join(" · ")}`
        : data.changelogSummary || `"${sourceName}" is now active in campaign RAG memory.`;

    const detailChanges = extracted
      .filter((e) => e.changeSummary)
      .slice(0, 2)
      .map((e) => `${e.name}: ${e.changeSummary}`)
      .join(" | ");

    addSyncLog(
      sourceName,
      `${summaryLine}${detailChanges ? ` — ${detailChanges}` : ""}`,
      "success"
    );

    showToast(
      updatedEntities.length > 0 && createdEntities.length > 0
        ? "Codex Profiles Updated & Created"
        : updatedEntities.length > 0
        ? "Existing Codex Profiles Updated"
        : createdEntities.length > 0
        ? "New Codex Profiles Created"
        : "Lore Source Grounded",
      detailChanges ? `${summaryLine} — ${detailChanges}` : summaryLine,
      "success"
    );
  };

  const triggerSemanticIndexForSource = async (src: LoreSource) => {
    try {
      const res = await safeFetchJson<any>("/api/sources/semantic-index", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          source: src,
          characters
        })
      });
      if (res?.semanticIndex) {
        const updated: LoreSource = {
          ...src,
          semanticIndex: res.semanticIndex,
          summary: src.summary || res.semanticIndex.synopsis || src.content.slice(0, 320)
        };
        upsertLoreSource(updated);
        return updated;
      }
    } catch (err) {
      console.warn("Background semantic indexing skipped:", err);
    }
    return src;
  };

  const handleAddLoreSource = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newSourceTitle.trim() && !newSourceUrlOrId.trim() && !newSourceContent.trim()) return;

    setIsIngestingSource(true);
    try {
      const data = await safeFetchJson<any>("/api/ingest-gdoc-lore", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          ...(googleAccessToken ? { Authorization: `Bearer ${googleAccessToken}` } : {})
        },
        body: JSON.stringify({
          docUrlOrId: newSourceUrlOrId.trim() || undefined,
          docText: newSourceContent.trim() || undefined,
          sourceName: newSourceTitle.trim() || undefined,
          accessToken: googleAccessToken || undefined,
          existingCharacters: characters,
          setting: activeProject.setting,
          modelPreference: "auto"
        })
      });

      const finalContent = data.content || data.rawText || data.text || newSourceContent.trim();
      const finalName = newSourceTitle.trim() || data.title || "Campaign Lore Source";
      const gdocId = data.docId;

      if (!finalContent) {
        showToast("Empty Source", "Provide text content or a readable Google Doc URL.", "error");
        return;
      }

      const source: LoreSource = {
        id: `src-${Date.now()}`,
        name: finalName,
        type: gdocId ? "gdoc" : newSourceUrlOrId.trim() ? "url" : "text_snippet",
        category: newSourceCategory,
        content: finalContent,
        summary: finalContent.slice(0, 320),
        url: newSourceUrlOrId.trim() || undefined,
        gdocId,
        addedAt: new Date().toLocaleDateString(),
        isActive: true
      };

      upsertLoreSource(source);
      void triggerSemanticIndexForSource(source);
      reportCodexSynthesisToast(finalName, data);
      setNewSourceTitle("");
      setNewSourceUrlOrId("");
      setNewSourceContent("");
    } catch (err: any) {
      showToast("Ingestion Error", err?.message || "Could not ingest lore source.", "error");
    } finally {
      setIsIngestingSource(false);
    }
  };

  // Handle files picked directly via Google Drive Picker
  const handleGooglePickerFilesPicked = async (pickedFiles: PickedGoogleFile[]) => {
    if (!pickedFiles || pickedFiles.length === 0) return;
    for (const file of pickedFiles) {
      const textContent = (file.text || file.data || "").trim();
      if (!textContent) continue;
      const src: LoreSource = {
        id: `src-gdoc-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        name: file.name,
        type: "gdoc",
        category: "character",
        content: textContent,
        summary: textContent.slice(0, 320),
        addedAt: new Date().toLocaleDateString(),
        isActive: true
      };
      upsertLoreSource(src);
      void triggerSemanticIndexForSource(src);
      await handleDistillSourceToCodex(src);
      showToast("Google Doc Ingested", `Imported "${file.name}" into campaign lore and distilled to Codex.`, "success");
    }
  };

  const handleUploadLocalLoreFile = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = async () => {
      const content = String(reader.result || "").trim();
      if (!content) return;

      // Smart check: if user uploaded a .gdoc shortcut or JSON pointer
      const docMatch = content.match(/docs\.google\.com\/document\/d\/([a-zA-Z0-9_-]+)/);
      if (docMatch && docMatch[1]) {
        const docId = docMatch[1];
        showToast("Google Doc Pointer Detected", `Attempting to fetch full live text for "${file.name}"...`, "info");
        if (googleAccessToken) {
          try {
            const fetched = await fetchGoogleFile(googleAccessToken, docId, "application/vnd.google-apps.document");
            if (fetched?.text && !fetched.text.startsWith("[Mock Mode")) {
              const src: LoreSource = {
                id: `src-gdoc-${docId}`,
                name: file.name.replace(/\.gdoc$/i, ""),
                type: "gdoc",
                category: "character",
                content: fetched.text,
                summary: fetched.text.slice(0, 320),
                url: `https://docs.google.com/document/d/${docId}`,
                gdocId: docId,
                addedAt: new Date().toLocaleDateString(),
                isActive: true
              };
              upsertLoreSource(src);
              void triggerSemanticIndexForSource(src);
              await handleDistillSourceToCodex(src);
              showToast("Google Doc Ingested", `Successfully imported "${src.name}"!`, "success");
              return;
            }
          } catch (fetchErr: any) {
            console.warn("Could not auto-fetch Google Doc pointer:", fetchErr);
          }
        }
      }

      const src: LoreSource = {
        id: `src-file-${Date.now()}`,
        name: file.name,
        type: "local_file",
        category: "world_lore",
        content,
        summary: content.slice(0, 300),
        size: `${(file.size / 1024).toFixed(1)} KB`,
        addedAt: new Date().toLocaleDateString(),
        isActive: true
      };
      upsertLoreSource(src);
      void triggerSemanticIndexForSource(src);
      await handleDistillSourceToCodex(src);
    };
    reader.readAsText(file);
    e.target.value = "";
  };

  const handleSummarizeSource = async (source: LoreSource) => {
    if (summarizingSourceId) return;
    setSummarizingSourceId(source.id);
    try {
      const data = await safeFetchJson<any>("/api/summarize-source", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name: source.name,
          content: source.content,
          setting: activeProject.setting
        })
      });

      const summary = data.summary || data.studyGuide || "";
      if (summary) {
        upsertLoreSource({
          ...source,
          summary,
          topics: Array.isArray(data.topics) ? data.topics : source.topics
        });
        showToast("Study Summary Ready", `Generated AI study guide for "${source.name}".`, "success");
      }
    } catch (err: any) {
      showToast("Summary Error", err?.message || "Could not summarize lore source.", "error");
    } finally {
      setSummarizingSourceId(null);
    }
  };

  const handleDistillSourceToCodex = async (source: LoreSource) => {
    if (distillingSourceId) return;
    setDistillingSourceId(source.id);
    try {
      const data = await safeFetchJson<any>("/api/lore/distill-sources", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          sources: [source],
          setting: activeProject.setting,
          existingCharacters: characters,
          modelPreference: "auto"
        })
      });

      reportCodexSynthesisToast(source.name, data);
    } catch (err: any) {
      showToast("Distillation Error", err?.message || "Failed to distill lore source.", "error");
    } finally {
      setDistillingSourceId(null);
    }
  };

  // Fetch files from Google Drive (Docs & Sheets) using in-memory OAuth access token
  const fetchGoogleDriveFiles = async (tokenOverride?: string) => {
    const token = tokenOverride || googleAccessToken;
    if (!token) {
      const acquired = await connectGoogleWorkspace();
      if (!acquired) return;
      return fetchGoogleDriveFiles(acquired);
    }

    setIsLoadingDrive(true);
    try {
      const qParts = [
        "trashed = false",
        "(mimeType = 'application/vnd.google-apps.document' or mimeType = 'application/vnd.google-apps.spreadsheet' or mimeType = 'text/plain' or mimeType = 'text/markdown')"
      ];
      if (driveSearchQuery.trim()) {
        const escaped = driveSearchQuery.trim().replace(/'/g, "\\'");
        qParts.push(`name contains '${escaped}'`);
      }
      const queryParam = encodeURIComponent(qParts.join(" and "));
      const url = `https://www.googleapis.com/drive/v3/files?q=${queryParam}&pageSize=30&fields=files(id,name,mimeType,modifiedTime,webViewLink)&orderBy=modifiedTime desc`;

      const res = await fetch(url, {
        headers: { Authorization: `Bearer ${token}` }
      });

      if (!res.ok) {
        throw new Error(`Google Drive API returned HTTP ${res.status}. Please reconnect Google Workspace.`);
      }
      const data = await res.json();
      setDriveFiles(Array.isArray(data.files) ? data.files : []);
    } catch (err: any) {
      showToast("Drive Listing Error", err?.message || "Could not list Google Drive files.", "error");
    } finally {
      setIsLoadingDrive(false);
    }
  };

  // Auto-fetch Drive files when navigating to drive_browser tab if authenticated
  useEffect(() => {
    if (tab === "drive_browser" && googleAccessToken && driveFiles.length === 0 && !isLoadingDrive) {
      fetchGoogleDriveFiles();
    }
  }, [tab, googleAccessToken]);

  const handleImportDriveFile = async (file: DriveFileItem) => {
    if (!googleAccessToken) {
      showToast("Auth Required", "Connect Google Workspace first.", "info");
      return;
    }
    setImportingFileId(file.id);
    try {
      let textContent = "";
      if (file.mimeType === "application/vnd.google-apps.document") {
        const fetched = await fetchGoogleFile(googleAccessToken, file.id, file.mimeType);
        textContent = fetched.text || "";
      } else if (file.mimeType === "application/vnd.google-apps.spreadsheet") {
        const res = await fetch(
          `https://www.googleapis.com/drive/v3/files/${file.id}/export?mimeType=text/csv`,
          { headers: { Authorization: `Bearer ${googleAccessToken}` } }
        );
        if (!res.ok) throw new Error(`Spreadsheet export failed with HTTP ${res.status}`);
        textContent = await res.text();
      } else {
        const res = await fetch(
          `https://www.googleapis.com/drive/v3/files/${file.id}?alt=media`,
          { headers: { Authorization: `Bearer ${googleAccessToken}` } }
        );
        if (!res.ok) throw new Error(`Download failed with HTTP ${res.status}`);
        textContent = await res.text();
      }

      if (textContent.trim()) {
        const src: LoreSource = {
          id: `src-gdoc-${file.id}`,
          name: file.name,
          type: "gdoc",
          category: "world_lore",
          content: textContent.trim(),
          summary: textContent.trim().slice(0, 320),
          url: file.webViewLink,
          gdocId: file.id,
          addedAt: new Date().toLocaleDateString(),
          isActive: true
        };
        upsertLoreSource(src);
        void triggerSemanticIndexForSource(src);
        await handleDistillSourceToCodex(src);
      }
    } catch (err: any) {
      showToast("Drive Import Error", err?.message || "Failed to import file from Google Drive.", "error");
    } finally {
      setImportingFileId(null);
    }
  };

  // Mandatory user confirmation gate before creating/updating a Google Doc
  const requestExportChronicleToGoogleDoc = () => {
    if (!googleAccessToken) {
      showToast("Connect Workspace", "Sign in with Google Workspace first to export to Google Docs.", "info");
      return;
    }

    const docTitle = `${activeProject.name} — Campaign Chronicle & Codex`;
    setPendingConfirm({
      title: "Create New Google Doc in Google Drive?",
      description: `This will create a new Google Document titled "${docTitle}" in your Google Drive containing ${messages.length} adventure log turns and ${characters.length} Lore Codex profiles.`,
      confirmLabel: "Create Google Doc",
      isDestructive: false,
      onConfirm: async () => {
        setIsExportingDoc(true);
        try {
          const codexSection = characters
            .map((c) => `• ${c.name} (${c.type?.toUpperCase() || "NPC"} - ${c.role}): ${c.description || ""}`)
            .join("\n");
          const logSection = messages
            .map((m, idx) => `[Turn ${idx + 1} - ${m.role.toUpperCase()}]\n${m.content}`)
            .join("\n\n---\n\n");

          const fullBody = `${activeProject.name} (${activeProject.setting})\nExported: ${new Date().toLocaleString()}\n\n=== LORE CODEX ===\n${codexSection}\n\n=== ADVENTURE LOG ===\n${logSection}`;

          const data = await safeFetchJson<any>("/api/google-workspace/create-doc", {
            method: "POST",
            headers: {
              "Content-Type": "application/json",
              Authorization: `Bearer ${googleAccessToken}`
            },
            body: JSON.stringify({
              title: docTitle,
              content: fullBody,
              accessToken: googleAccessToken
            })
          });

          addSyncLog(docTitle, `Exported campaign chronicle to Google Docs (ID: ${data.documentId || "created"})`, "success");
          showToast("Exported to Google Docs", `Created "${docTitle}" in your Google Drive.`, "success");
        } catch (err: any) {
          showToast("Google Docs Export Error", err?.message || "Could not create Google Doc.", "error");
        } finally {
          setIsExportingDoc(false);
        }
      }
    });
  };

  const requestOverwriteExistingGoogleDoc = (file: DriveFileItem) => {
    if (!googleAccessToken) return;
    setPendingConfirm({
      title: `Overwrite Google Doc "${file.name}"?`,
      description: `Are you sure you want to update "${file.name}" in Google Drive with your current campaign chronicle (${messages.length} turns)? This will modify the existing document content.`,
      confirmLabel: "Confirm Update",
      isDestructive: true,
      onConfirm: async () => {
        setIsExportingDoc(true);
        try {
          const logSection = messages
            .map((m, idx) => `[Turn ${idx + 1} - ${m.role.toUpperCase()}]\n${m.content}`)
            .join("\n\n---\n\n");

          await safeFetchJson<any>("/api/google-workspace/update-doc", {
            method: "POST",
            headers: {
              "Content-Type": "application/json",
              Authorization: `Bearer ${googleAccessToken}`
            },
            body: JSON.stringify({
              documentId: file.id,
              content: `${activeProject.name} — Updated ${new Date().toLocaleString()}\n\n${logSection}`,
              accessToken: googleAccessToken
            })
          });

          addSyncLog(file.name, "Updated existing Google Doc with campaign chronicle", "success");
          showToast("Google Doc Updated", `Successfully updated "${file.name}".`, "success");
        } catch (err: any) {
          showToast("Update Error", err?.message || "Could not update Google Doc.", "error");
        } finally {
          setIsExportingDoc(false);
        }
      }
    });
  };

  const requestDeleteLoreSource = (source: LoreSource) => {
    setPendingConfirm({
      title: `Remove Lore Source "${source.name}"?`,
      description: `This will remove "${source.name}" from your campaign's active RAG grounding library.`,
      confirmLabel: "Remove Source",
      isDestructive: true,
      onConfirm: () => {
        removeLoreSource(source.id);
        addSyncLog(source.name, "Removed lore source from campaign grounding", "info");
        showToast("Source Removed", `Removed "${source.name}".`, "info");
      }
    });
  };

  return (
    <div className="flex-1 flex flex-col h-full bg-[#090d16] overflow-hidden relative min-w-0">
      {/* Top Workspace Sync Header */}
      <div className="flex flex-col sm:flex-row sm:flex-wrap items-stretch sm:items-center justify-between gap-2.5 sm:gap-4 px-3 sm:px-6 py-2.5 sm:py-3 border-b border-slate-800/80 bg-[#0f172a]/70 shrink-0">
        <div className="grid grid-cols-3 sm:flex items-center gap-1 p-1 bg-slate-950 border border-slate-800 rounded-lg w-full sm:w-auto">
          {(
            [
              {
                id: "sources",
                mobileLabel: `01. Sources (${loreSources.length})`,
                desktopLabel: `01. Grounded RAG Sources (${loreSources.length})`
              },
              {
                id: "drive_browser",
                mobileLabel: "02. Google Drive",
                desktopLabel: "02. Google Drive, Docs & Sheets"
              },
              {
                id: "notes_logs",
                mobileLabel: `03. Notes (${syncLogs.length})`,
                desktopLabel: `03. Scratchpad & Sync Logs (${syncLogs.length})`
              }
            ] as const
          ).map((t) => (
            <button
              key={t.id}
              type="button"
              onClick={() => setTab(t.id)}
              className={`px-2 sm:px-3.5 py-1.5 rounded-md text-[11px] sm:text-xs font-medium transition-colors cursor-pointer text-center truncate ${
                tab === t.id
                  ? "bg-violet-600 text-white"
                  : "text-slate-400 hover:text-slate-200"
              }`}
            >
              <span className="sm:hidden">{t.mobileLabel}</span>
              <span className="hidden sm:inline">{t.desktopLabel}</span>
            </button>
          ))}
        </div>

        {/* Google Workspace Connection Status */}
        <div className="flex items-center justify-between sm:justify-end gap-2 sm:gap-3 w-full sm:w-auto">
          {googleAccessToken ? (
            <div className="flex flex-wrap items-center justify-between sm:justify-end gap-2 text-xs text-slate-300 w-full sm:w-auto">
              <span className="text-[11px] sm:text-xs text-emerald-300 font-medium">
                Google Workspace: Connected
              </span>
              <span className="hidden sm:inline">·</span>
              <button
                type="button"
                disabled={isExportingDoc}
                onClick={requestExportChronicleToGoogleDoc}
                className="px-3 py-1.5 rounded-lg bg-violet-600 hover:bg-violet-500 text-white text-[11px] sm:text-xs font-medium cursor-pointer whitespace-nowrap"
              >
                {isExportingDoc ? "Exporting..." : "Export Chronicle to Google Docs"}
              </button>
            </div>
          ) : (
            <button
              type="button"
              disabled={isSigningIn}
              onClick={() => connectGoogleWorkspace()}
              className="w-full sm:w-auto justify-center px-4 py-1.5 rounded-lg bg-white hover:bg-slate-100 text-slate-900 text-xs font-semibold flex items-center gap-2 transition-colors cursor-pointer whitespace-nowrap"
            >
              <svg className="w-4 h-4 shrink-0" viewBox="0 0 48 48">
                <path
                  fill="#EA4335"
                  d="M24 9.5c3.54 0 6.71 1.22 9.21 3.6l6.85-6.85C35.9 2.38 30.47 0 24 0 14.62 0 6.51 5.38 2.56 13.22l7.98 6.19C12.43 13.72 17.74 9.5 24 9.5z"
                />
                <path
                  fill="#4285F4"
                  d="M46.98 24.55c0-1.57-.15-3.09-.38-4.55H24v9.02h12.94c-.58 2.96-2.26 5.48-4.78 7.18l7.73 6c4.51-4.18 7.09-10.36 7.09-17.65z"
                />
                <path
                  fill="#FBBC05"
                  d="M10.53 28.59c-.48-1.45-.76-2.99-.76-4.59s.27-3.14.76-4.59l-7.98-6.19C.92 16.46 0 20.12 0 24c0 3.88.92 7.54 2.56 10.78l7.97-6.19z"
                />
                <path
                  fill="#34A853"
                  d="M24 48c6.48 0 11.93-2.13 15.89-5.81l-7.73-6c-2.15 1.45-4.92 2.3-8.16 2.3-6.26 0-11.57-4.22-13.47-9.91l-7.98 6.19C6.51 42.62 14.62 48 24 48z"
                />
              </svg>
              <span>{isSigningIn ? "Connecting..." : "Sign in with Google Workspace"}</span>
            </button>
          )}
        </div>
      </div>

      {/* Main Content */}
      <div className="flex-1 w-full overflow-y-auto p-3 sm:p-6">
        <div className="w-full max-w-none">
          {/* Tab 1: Grounded RAG Sources */}
          {tab === "sources" && (
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 sm:gap-6">
              {/* Left 5 Cols: Add Source Panel */}
              <div className="lg:col-span-5 space-y-4">
                <form
                  onSubmit={handleAddLoreSource}
                  className="p-3.5 sm:p-5 rounded-xl bg-[#0f172a]/70 border border-slate-800 space-y-3.5 sm:space-y-4"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <h3 className="text-sm font-bold text-slate-100 font-display">
                      Add Grounded Lore Source
                    </h3>
                    <div className="flex flex-wrap items-center gap-2 w-full sm:w-auto">
                      <GooglePickerButton
                        googleToken={googleAccessToken}
                        onGoogleSignIn={connectGoogleWorkspace}
                        onFilesPicked={handleGooglePickerFilesPicked}
                        onShowToast={showToast}
                        mode="document"
                        label="Google Drive / Docs"
                        buttonSize="sm"
                      />
                      <label className="px-2.5 py-1.5 rounded-md bg-slate-900 hover:bg-slate-800 border border-slate-700 text-xs text-slate-200 flex items-center gap-1.5 cursor-pointer whitespace-nowrap">
                        <Upload size={12} />
                        <span>Upload Local File</span>
                        <input
                          type="file"
                          accept=".txt,.md,.json,.csv,.doc,.docx,.pdf,.gdoc,text/*,*/*"
                          onChange={handleUploadLocalLoreFile}
                          className="hidden"
                        />
                      </label>
                    </div>
                  </div>

                  {/* Android & Google Docs Helper Alert */}
                  <div className="p-3 rounded-xl bg-violet-950/40 border border-violet-500/25 text-xs text-violet-200 space-y-1">
                    <div className="flex items-center gap-1.5 font-semibold text-slate-200">
                      <Info size={14} className="text-violet-400 shrink-0" />
                      <span>Selecting Google Docs on Mobile?</span>
                    </div>
                    <p className="text-[11px] text-slate-300 leading-relaxed">
                      Use the{" "}
                      <button
                        type="button"
                        onClick={() => setTab("drive_browser")}
                        className="text-violet-300 font-semibold underline hover:text-white inline cursor-pointer"
                      >
                        02. Google Drive tab
                      </button>{" "}
                      or the <span className="text-violet-300 font-semibold">Google Drive / Docs</span> button above to import directly from Drive, or paste a doc link below.
                    </p>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div className="space-y-1.5">
                      <label className="text-xs font-medium text-slate-300">Source Title</label>
                      <input
                        type="text"
                        value={newSourceTitle}
                        onChange={(e) => setNewSourceTitle(e.target.value)}
                        placeholder="e.g. Core Sector Sourcebook"
                        className="w-full px-3 py-2 rounded-lg bg-slate-950 border border-slate-800 text-xs text-slate-100 outline-none focus:border-violet-500"
                      />
                    </div>

                    <div className="space-y-1.5">
                      <label className="text-xs font-medium text-slate-300">Category</label>
                      <select
                        value={newSourceCategory}
                        onChange={(e) => setNewSourceCategory(e.target.value as any)}
                        className="w-full px-3 py-2 rounded-lg bg-slate-950 border border-slate-800 text-xs text-slate-100 outline-none focus:border-violet-500"
                      >
                        <option value="world_lore">World Lore & History</option>
                        <option value="character">Character Roster / Bios</option>
                        <option value="narrative">Story Chronicle / Transcript</option>
                        <option value="rules">System Mechanics & Rules</option>
                        <option value="module">Adventure Module</option>
                      </select>
                    </div>
                  </div>

                  <div className="space-y-1.5">
                    <label className="text-xs font-medium text-slate-300">
                      Google Doc URL / Document ID (Optional)
                    </label>
                    <input
                      type="text"
                      value={newSourceUrlOrId}
                      onChange={(e) => setNewSourceUrlOrId(e.target.value)}
                      placeholder="https://docs.google.com/document/d/..."
                      className="w-full px-3 py-2 rounded-lg bg-slate-950 border border-slate-800 text-xs text-slate-100 outline-none focus:border-violet-500"
                    />
                  </div>

                  <div className="space-y-1.5">
                    <label className="text-xs font-medium text-slate-300">
                      Lore Text / Snippet Content
                    </label>
                    <textarea
                      rows={4}
                      value={newSourceContent}
                      onChange={(e) => setNewSourceContent(e.target.value)}
                      placeholder="Paste lore notes, faction briefs, or leave blank if importing via Google Doc URL above..."
                      className="w-full p-3 rounded-lg bg-slate-950 border border-slate-800 text-xs text-slate-100 leading-relaxed outline-none focus:border-violet-500 resize-y"
                    />
                  </div>

                  <button
                    type="submit"
                    disabled={isIngestingSource}
                    className="w-full py-2.5 rounded-lg bg-violet-600 hover:bg-violet-500 disabled:opacity-50 text-white text-xs font-semibold transition-colors cursor-pointer"
                  >
                    {isIngestingSource ? "Ingesting & Grounding..." : "Ground Source in Campaign"}
                  </button>
                </form>
              </div>

              {/* Right 7 Cols: Active Lore Sources List */}
              <div className="lg:col-span-7 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <h3 className="text-sm font-bold text-slate-100 font-display">
                    Campaign RAG Sources ({loreSources.filter((s) => s.isActive).length} Active)
                  </h3>
                  <span className="text-xs text-slate-400 font-mono-tabular">
                    Total Est. ~
                    {loreSources
                      .filter((s) => s.isActive)
                      .reduce((acc, s) => acc + Math.round((s.content?.length || 0) / 4), 0)
                      .toLocaleString()}{" "}
                    tokens
                  </span>
                </div>

                {loreSources.length === 0 ? (
                  <div className="p-6 sm:p-8 rounded-xl border border-slate-800 bg-[#0f172a]/40 text-center space-y-2">
                    <p className="text-xs text-slate-400">
                      No external lore sources attached to this campaign yet. Add a Google Doc, upload a file, or paste world notes to ground the Storyteller.
                    </p>
                  </div>
                ) : (
                  loreSources.map((source) => (
                    <div
                      key={source.id}
                      className="p-3.5 sm:p-4 rounded-xl bg-[#0f172a]/70 border border-slate-800/90 space-y-3"
                    >
                      <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-2.5">
                        <div className="min-w-0 flex-1">
                          <div className="text-sm font-semibold text-slate-100 break-words">
                            {source.name}
                          </div>
                          <div className="text-[11px] text-slate-400 mt-0.5 leading-relaxed">
                            <span>{source.type.toUpperCase()}</span>
                            <span> · </span>
                            <span className="text-violet-300">
                              {source.semanticIndex?.categoryLabel || source.category || "World Lore"}
                            </span>
                            {source.semanticIndex?.subjects && source.semanticIndex.subjects.length > 0 && (
                              <>
                                <span> · </span>
                                <span className="text-slate-300">
                                  Subjects: {source.semanticIndex.subjects.slice(0, 6).join(", ")}
                                </span>
                              </>
                            )}
                            <span> · </span>
                            <span className="font-mono-tabular">
                              ~{Math.round((source.content?.length || 0) / 4).toLocaleString()} tok
                            </span>
                            <span> · </span>
                            <span>
                              {(source.content?.length || 0) <= 18000 ? "Full-Doc Eligible" : "Semantic Sections"}
                            </span>
                            <span> · </span>
                            <span>Added {source.addedAt}</span>
                          </div>
                        </div>

                        <div className="flex flex-wrap items-center gap-1.5 sm:gap-2 shrink-0">
                          <button
                            type="button"
                            onClick={() => toggleLoreSourceActive(source.id)}
                            className={`px-2.5 py-1.5 rounded-lg text-xs font-medium cursor-pointer ${
                              source.isActive
                                ? "bg-emerald-950 text-emerald-300 border border-emerald-700/50"
                                : "bg-slate-900 text-slate-500 border border-slate-800"
                            }`}
                          >
                            {source.isActive ? "Active in RAG" : "Muted"}
                          </button>

                          <button
                            type="button"
                            disabled={summarizingSourceId === source.id}
                            onClick={() => handleSummarizeSource(source)}
                            className="px-2.5 py-1.5 rounded-lg bg-slate-900 hover:bg-slate-800 border border-slate-800 text-xs text-slate-300 cursor-pointer"
                          >
                            {summarizingSourceId === source.id ? "Summarizing..." : "Summarize"}
                          </button>

                          <button
                            type="button"
                            disabled={distillingSourceId === source.id}
                            onClick={() => handleDistillSourceToCodex(source)}
                            className="px-2.5 py-1.5 rounded-lg bg-violet-600/20 hover:bg-violet-600/30 border border-violet-500/40 text-xs text-violet-200 cursor-pointer"
                          >
                            {distillingSourceId === source.id ? "Distilling..." : "Distill to Codex"}
                          </button>

                          <button
                            type="button"
                            onClick={() => requestDeleteLoreSource(source)}
                            className="p-1.5 rounded-lg text-slate-400 hover:text-red-400 bg-slate-900/60 border border-slate-800 cursor-pointer"
                            title="Remove Source"
                          >
                            <Trash2 size={13} />
                          </button>
                        </div>
                      </div>

                      {(source.semanticIndex?.synopsis || source.summary) && (
                        <p className="text-xs text-slate-300/90 leading-relaxed bg-slate-950/60 p-3 rounded-lg border border-slate-800/60 break-words">
                          {source.semanticIndex?.synopsis || source.summary}
                        </p>
                      )}
                    </div>
                  ))
                )}
              </div>
            </div>
          )}

          {/* Tab 2: Google Drive, Docs & Sheets Browser */}
          {tab === "drive_browser" && (
            <div className="space-y-4 sm:space-y-5">
              {!googleAccessToken ? (
                <div className="p-6 sm:p-8 rounded-xl border border-slate-800 bg-[#0f172a]/50 text-center space-y-4 max-w-xl mx-auto my-4 sm:my-8">
                  <h3 className="text-base font-bold text-slate-100 font-display">
                    Connect Google Workspace
                  </h3>
                  <p className="text-xs text-slate-400 leading-relaxed">
                    Sign in with Google to browse your Google Docs and Google Sheets, import lore documents directly into RAG memory, and export formatted campaign chronicles.
                  </p>
                  <button
                    type="button"
                    disabled={isSigningIn}
                    onClick={() => fetchGoogleDriveFiles()}
                    className="px-5 py-2.5 rounded-lg bg-violet-600 hover:bg-violet-500 text-white text-xs font-semibold cursor-pointer"
                  >
                    {isSigningIn ? "Authorizing..." : "Authorize Google Drive & Docs"}
                  </button>
                </div>
              ) : (
                <div className="space-y-4">
                  <div className="flex flex-col sm:flex-row sm:flex-wrap items-stretch sm:items-center justify-between gap-2.5 sm:gap-3">
                    <form
                      onSubmit={(e) => {
                        e.preventDefault();
                        fetchGoogleDriveFiles();
                      }}
                      className="flex items-center gap-2 flex-1 max-w-full sm:max-w-md"
                    >
                      <input
                        type="text"
                        value={driveSearchQuery}
                        onChange={(e) => setDriveSearchQuery(e.target.value)}
                        placeholder="Search Google Docs & Sheets..."
                        className="flex-1 min-w-0 px-3.5 py-2 rounded-lg bg-slate-950 border border-slate-800 text-xs text-slate-100 outline-none focus:border-violet-500"
                      />
                      <button
                        type="submit"
                        disabled={isLoadingDrive}
                        className="px-3.5 py-2 rounded-lg bg-slate-900 hover:bg-slate-800 border border-slate-700 text-xs font-medium text-slate-200 cursor-pointer shrink-0 whitespace-nowrap"
                      >
                        {isLoadingDrive ? "Loading..." : "Search Drive"}
                      </button>
                    </form>

                    <div className="flex flex-wrap items-center gap-2">
                      <GooglePickerButton
                        googleToken={googleAccessToken}
                        onGoogleSignIn={connectGoogleWorkspace}
                        onFilesPicked={handleGooglePickerFilesPicked}
                        onShowToast={showToast}
                        mode="document"
                        label="Open Drive Picker"
                        buttonSize="sm"
                      />
                      <button
                        type="button"
                        disabled={isLoadingDrive}
                        onClick={() => fetchGoogleDriveFiles()}
                        className="px-3.5 py-2 rounded-lg bg-slate-900 hover:bg-slate-800 border border-slate-800 text-xs text-slate-300 flex items-center gap-1.5 cursor-pointer"
                      >
                        <RefreshCw size={13} className={isLoadingDrive ? "animate-spin" : ""} />
                        <span>Refresh Files</span>
                      </button>
                    </div>
                  </div>

                  {driveFiles.length === 0 ? (
                    <div className="p-6 sm:p-8 rounded-xl border border-slate-800 bg-[#0f172a]/40 text-center space-y-3">
                      <p className="text-xs text-slate-400">
                        Click "Refresh Files" or search above to load your recent Google Docs and Sheets.
                      </p>
                      <button
                        type="button"
                        onClick={() => fetchGoogleDriveFiles()}
                        className="px-4 py-2 rounded-lg bg-violet-600 hover:bg-violet-500 text-white text-xs font-medium cursor-pointer"
                      >
                        Load Recent Drive Files
                      </button>
                    </div>
                  ) : (
                    <>
                      {/* Mobile Card List (No Horizontal Clipping on Phones) */}
                      <div className="md:hidden space-y-2.5">
                        {driveFiles.map((file) => {
                          const isSheet = file.mimeType.includes("spreadsheet");
                          const isDoc = file.mimeType.includes("document");
                          const alreadyImported = loreSources.some(
                            (s) => s.gdocId === file.id || s.id === `src-gdoc-${file.id}` || s.name === file.name
                          );
                          return (
                            <div
                              key={file.id}
                              className="p-3.5 rounded-xl border border-slate-800 bg-[#0f172a]/70 space-y-3"
                            >
                              <div className="flex items-start justify-between gap-2">
                                <div className="min-w-0 flex-1">
                                  <div className="text-xs font-semibold text-slate-100 break-words">
                                    {file.name}
                                  </div>
                                  <div className="text-[11px] text-slate-400 mt-0.5 flex flex-wrap items-center gap-1.5">
                                    <span>
                                      {isSheet ? "Google Sheet" : isDoc ? "Google Doc" : "Text Document"}
                                    </span>
                                    {file.modifiedTime && (
                                      <>
                                        <span>·</span>
                                        <span className="font-mono-tabular">
                                          {new Date(file.modifiedTime).toLocaleDateString()}
                                        </span>
                                      </>
                                    )}
                                    {alreadyImported && (
                                      <>
                                        <span>·</span>
                                        <span className="text-emerald-400 font-medium">In RAG</span>
                                      </>
                                    )}
                                  </div>
                                </div>
                                {file.webViewLink && (
                                  <a
                                    href={file.webViewLink}
                                    target="_blank"
                                    rel="noopener noreferrer"
                                    className="p-1.5 rounded-lg bg-slate-900 border border-slate-800 text-slate-300 hover:text-white shrink-0"
                                    title="Open in Google Drive"
                                  >
                                    <ExternalLink size={13} />
                                  </a>
                                )}
                              </div>

                              <div className="flex flex-wrap items-center gap-2">
                                <button
                                  type="button"
                                  disabled={importingFileId === file.id}
                                  onClick={() => handleImportDriveFile(file)}
                                  className="flex-1 min-w-[140px] py-2 px-3 rounded-lg bg-violet-600 hover:bg-violet-500 disabled:opacity-50 text-white text-xs font-semibold text-center cursor-pointer"
                                >
                                  {importingFileId === file.id
                                    ? "Importing..."
                                    : alreadyImported
                                      ? "Re-Sync into RAG"
                                      : "Import as RAG Source"}
                                </button>
                                {isDoc && (
                                  <button
                                    type="button"
                                    onClick={() => requestOverwriteExistingGoogleDoc(file)}
                                    className="py-2 px-3 rounded-lg bg-slate-900 hover:bg-slate-800 border border-slate-700 text-xs text-slate-200 font-medium cursor-pointer"
                                  >
                                    Sync Log to Doc
                                  </button>
                                )}
                              </div>
                            </div>
                          );
                        })}
                      </div>

                      {/* Desktop Table View */}
                      <div className="hidden md:block border border-slate-800 rounded-xl overflow-x-auto bg-[#0f172a]/50">
                        <table className="w-full text-left text-xs">
                          <thead className="bg-slate-950/90 border-b border-slate-800 text-slate-400">
                            <tr>
                              <th className="px-4 py-3 font-medium">Document Name</th>
                              <th className="px-4 py-3 font-medium">Type</th>
                              <th className="px-4 py-3 font-medium">Modified</th>
                              <th className="px-4 py-3 font-medium text-right">Actions</th>
                            </tr>
                          </thead>
                          <tbody className="divide-y divide-slate-800/60">
                            {driveFiles.map((file) => {
                              const isSheet = file.mimeType.includes("spreadsheet");
                              const isDoc = file.mimeType.includes("document");
                              return (
                                <tr key={file.id} className="hover:bg-slate-900/50 transition-colors">
                                  <td className="px-4 py-3 font-medium text-slate-100">
                                    {file.name}
                                  </td>
                                  <td className="px-4 py-3 text-slate-400 whitespace-nowrap">
                                    {isSheet ? "Google Sheet" : isDoc ? "Google Doc" : "Text Document"}
                                  </td>
                                  <td className="px-4 py-3 text-slate-400 font-mono-tabular whitespace-nowrap">
                                    {file.modifiedTime
                                      ? new Date(file.modifiedTime).toLocaleDateString()
                                      : "—"}
                                  </td>
                                  <td className="px-4 py-3 text-right whitespace-nowrap">
                                    <div className="flex items-center justify-end gap-2">
                                      <button
                                        type="button"
                                        disabled={importingFileId === file.id}
                                        onClick={() => handleImportDriveFile(file)}
                                        className="px-2.5 py-1 rounded bg-violet-600/20 hover:bg-violet-600/30 border border-violet-500/40 text-violet-200 font-medium cursor-pointer"
                                      >
                                        {importingFileId === file.id
                                          ? "Importing..."
                                          : "Import as RAG Source"}
                                      </button>
                                      {isDoc && (
                                        <button
                                          type="button"
                                          onClick={() => requestOverwriteExistingGoogleDoc(file)}
                                          className="px-2.5 py-1 rounded bg-slate-900 hover:bg-slate-800 border border-slate-700 text-slate-300 cursor-pointer"
                                        >
                                          Sync Log to Doc
                                        </button>
                                      )}
                                      {file.webViewLink && (
                                        <a
                                          href={file.webViewLink}
                                          target="_blank"
                                          rel="noopener noreferrer"
                                          className="p-1 text-slate-400 hover:text-white"
                                          title="Open in Google Drive"
                                        >
                                          <ExternalLink size={13} />
                                        </a>
                                      )}
                                    </div>
                                  </td>
                                </tr>
                              );
                            })}
                          </tbody>
                        </table>
                      </div>
                    </>
                  )}
                </div>
              )}
            </div>
          )}

          {/* Tab 3: Scratchpad Notes, Tasks & Sync Activity Logs */}
          {tab === "notes_logs" && (
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
              {/* Left Column: Campaign Scratchpad Notes & Tasks */}
              <div className="space-y-5">
                <div className="p-5 rounded-xl bg-[#0f172a]/70 border border-slate-800 space-y-3">
                  <h3 className="text-sm font-bold text-slate-100 font-display">
                    Campaign Checklist & Tasks
                  </h3>
                  <form
                    onSubmit={(e) => {
                      e.preventDefault();
                      if (!newTaskText.trim()) return;
                      setTasks((prev) => [
                        { id: `task-${Date.now()}`, text: newTaskText.trim(), completed: false },
                        ...prev
                      ]);
                      setNewTaskText("");
                    }}
                    className="flex items-center gap-2"
                  >
                    <input
                      type="text"
                      value={newTaskText}
                      onChange={(e) => setNewTaskText(e.target.value)}
                      placeholder="Add plot thread or session task..."
                      className="flex-1 px-3 py-1.5 rounded-lg bg-slate-950 border border-slate-800 text-xs text-slate-100 outline-none"
                    />
                    <button
                      type="submit"
                      className="px-3 py-1.5 rounded-lg bg-violet-600 hover:bg-violet-500 text-white text-xs font-medium cursor-pointer"
                    >
                      Add
                    </button>
                  </form>

                  <div className="space-y-1.5 max-h-48 overflow-y-auto">
                    {tasks.map((t) => (
                      <div
                        key={t.id}
                        className="flex items-center justify-between px-3 py-2 rounded-lg bg-slate-950/70 border border-slate-800/80 text-xs"
                      >
                        <label className="flex items-center gap-2.5 cursor-pointer flex-1">
                          <input
                            type="checkbox"
                            checked={t.completed}
                            onChange={() =>
                              setTasks((prev) =>
                                prev.map((item) =>
                                  item.id === t.id ? { ...item, completed: !item.completed } : item
                                )
                              )
                            }
                            className="accent-violet-500 rounded cursor-pointer"
                          />
                          <span className={t.completed ? "line-through text-slate-500" : "text-slate-200"}>
                            {t.text}
                          </span>
                        </label>
                        <button
                          type="button"
                          onClick={() => setTasks((prev) => prev.filter((item) => item.id !== t.id))}
                          className="text-slate-500 hover:text-red-400 cursor-pointer"
                        >
                          <Trash2 size={12} />
                        </button>
                      </div>
                    ))}
                  </div>
                </div>

                <div className="p-5 rounded-xl bg-[#0f172a]/70 border border-slate-800 space-y-3">
                  <h3 className="text-sm font-bold text-slate-100 font-display">
                    Session Scratchpad Notes
                  </h3>
                  <form
                    onSubmit={(e) => {
                      e.preventDefault();
                      if (!newNoteTitle.trim() && !newNoteContent.trim()) return;
                      setNotes((prev) => [
                        {
                          id: `note-${Date.now()}`,
                          title: newNoteTitle.trim() || "Session Note",
                          content: newNoteContent.trim(),
                          updatedAt: new Date().toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })
                        },
                        ...prev
                      ]);
                      setNewNoteTitle("");
                      setNewNoteContent("");
                    }}
                    className="space-y-2"
                  >
                    <input
                      type="text"
                      value={newNoteTitle}
                      onChange={(e) => setNewNoteTitle(e.target.value)}
                      placeholder="Note Title..."
                      className="w-full px-3 py-1.5 rounded-lg bg-slate-950 border border-slate-800 text-xs text-slate-100 outline-none"
                    />
                    <textarea
                      rows={3}
                      value={newNoteContent}
                      onChange={(e) => setNewNoteContent(e.target.value)}
                      placeholder="Write quick DM notes, clues, or reminders..."
                      className="w-full p-2.5 rounded-lg bg-slate-950 border border-slate-800 text-xs text-slate-100 outline-none"
                    />
                    <button
                      type="submit"
                      className="px-3.5 py-1.5 rounded-lg bg-violet-600 hover:bg-violet-500 text-white text-xs font-medium cursor-pointer"
                    >
                      Save Note
                    </button>
                  </form>

                  <div className="space-y-2 max-h-60 overflow-y-auto pt-2">
                    {notes.map((n) => (
                      <div
                        key={n.id}
                        className="p-3 rounded-lg bg-slate-950/70 border border-slate-800/80 space-y-1 text-xs"
                      >
                        <div className="flex items-center justify-between">
                          <span className="font-semibold text-slate-200">{n.title}</span>
                          <button
                            type="button"
                            onClick={() => setNotes((prev) => prev.filter((item) => item.id !== n.id))}
                            className="text-slate-500 hover:text-red-400 cursor-pointer"
                          >
                            <Trash2 size={12} />
                          </button>
                        </div>
                        <p className="text-slate-400 whitespace-pre-wrap">{n.content}</p>
                      </div>
                    ))}
                  </div>
                </div>
              </div>

              {/* Right Column: Sync Activity Log */}
              <div className="p-5 rounded-xl bg-[#0f172a]/70 border border-slate-800 space-y-3">
                <h3 className="text-sm font-bold text-slate-100 font-display">
                  Sync & Ingestion Activity History
                </h3>
                {syncLogs.length === 0 ? (
                  <p className="text-xs text-slate-400">
                    No sync events recorded in this session yet.
                  </p>
                ) : (
                  <div className="space-y-2 max-h-[480px] overflow-y-auto">
                    {syncLogs.map((log) => (
                      <div
                        key={log.id}
                        className="p-3 rounded-lg bg-slate-950/70 border border-slate-800/80 text-xs flex items-start justify-between gap-3"
                      >
                        <div className="space-y-0.5">
                          <div className="font-medium text-slate-200">{log.sourceName}</div>
                          <div className="text-slate-400">{log.message}</div>
                        </div>
                        <span className="text-[11px] text-slate-500 font-mono-tabular shrink-0">
                          {log.timestamp}
                        </span>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>
          )}
        </div>
      </div>

      {/* Mandatory User Confirmation Dialog for Destructive / Mutating Operations */}
      {pendingConfirm && (
        <div className="fixed inset-0 z-50 bg-black/75 flex items-center justify-center p-4">
          <div className="max-w-md w-full p-6 rounded-xl bg-[#0f172a] border border-slate-700 shadow-2xl space-y-4">
            <div className="flex items-start gap-3">
              <AlertTriangle
                size={20}
                className={pendingConfirm.isDestructive ? "text-amber-400 shrink-0 mt-0.5" : "text-violet-400 shrink-0 mt-0.5"}
              />
              <div className="space-y-1.5">
                <h3 className="text-sm font-bold text-slate-100 font-display">
                  {pendingConfirm.title}
                </h3>
                <p className="text-xs text-slate-300 leading-relaxed">
                  {pendingConfirm.description}
                </p>
              </div>
            </div>

            <div className="flex items-center justify-end gap-2 pt-2">
              <button
                type="button"
                disabled={isExecutingConfirm}
                onClick={() => setPendingConfirm(null)}
                className="px-3.5 py-1.5 rounded-lg bg-slate-900 hover:bg-slate-800 border border-slate-800 text-xs text-slate-300 cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={isExecutingConfirm}
                onClick={async () => {
                  setIsExecutingConfirm(true);
                  try {
                    await pendingConfirm.onConfirm();
                  } finally {
                    setIsExecutingConfirm(false);
                    setPendingConfirm(null);
                  }
                }}
                className={`px-4 py-1.5 rounded-lg text-xs font-semibold text-white cursor-pointer ${
                  pendingConfirm.isDestructive
                    ? "bg-red-600 hover:bg-red-500"
                    : "bg-violet-600 hover:bg-violet-500"
                }`}
              >
                {isExecutingConfirm ? "Working..." : pendingConfirm.confirmLabel}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
