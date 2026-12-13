import React, { useState, useEffect, useMemo } from "react";
import { useCampaignStore } from "../../store/CampaignStore";
import { LoreSource, CharacterProfile } from "../../types";
import { GooglePickerButton, PickedGoogleFile } from "../GooglePickerButton";
import { safeFetchJson } from "../../utils/apiClient";
import {
  X,
  Upload,
  FileText,
  Search,
  RefreshCw,
  Loader2,
  Sparkles,
  Cpu,
  Info
} from "lucide-react";
import { fetchGoogleFile } from "../../utils/googleWorkspace";

// Google Drive SVG Icon
const GoogleDriveIcon = ({ size = 16, className = "" }: { size?: number; className?: string }) => (
  <svg
    style={{ width: size, height: size }}
    className={`shrink-0 ${className}`}
    viewBox="0 0 24 24"
    fill="none"
    xmlns="http://www.w3.org/2000/svg"
  >
    <path d="M8.33 3.5h7.34l5.33 9.25H13.66L8.33 3.5z" fill="#FFCC00" />
    <path d="M1.66 15h10.66l5.33-9.25H7L1.66 15z" fill="#1A73E8" />
    <path d="M7 15l5.33 9.25h10.67L17.67 15H7z" fill="#0F9D58" />
  </svg>
);

interface DriveFileItem {
  id: string;
  name: string;
  mimeType: string;
  modifiedTime?: string;
  webViewLink?: string;
}

type ModelRoutingPreference = "auto" | "gemini-3.8-flash" | "gemini-4-neon";

// Client-side instant preview of how Smart Auto will route a text document
export function previewDocumentRouting(rawText: string): {
  documentType: "narrative" | "structured";
  recommendedModel: "gemini-4-neon" | "gemini-3.8-flash";
  label: string;
} {
  const trimmed = (rawText || "").trim();
  if (!trimmed) {
    return {
      documentType: "narrative",
      recommendedModel: "gemini-4-neon",
      label: "Auto-routes Structured Profiles → 3.8 Flash · Story Narratives → 4.0 Neon"
    };
  }

  if (
    (trimmed.startsWith("{") && trimmed.endsWith("}")) ||
    (trimmed.startsWith("[") && trimmed.endsWith("]"))
  ) {
    return {
      documentType: "structured",
      recommendedModel: "gemini-3.8-flash",
      label: "Structured JSON detected → Routing to 3.8 Flash"
    };
  }

  const lines = trimmed
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean);
  const totalLines = Math.max(1, lines.length);

  let kvCount = 0;
  let headerOrBulletCount = 0;
  let proseCount = 0;

  for (const line of lines) {
    const isKv = /^(?:[*-]|\d+\.)?\s*[A-Za-z0-9 _/&()'-]{2,38}:\s+\S+/.test(line);
    const isHeaderOrBullet =
      /^(#{1,6}\s+|\* |- |• |\d+(?:\.\d+)*\.\s+|\[[A-Za-z0-9 _-]+\]|PART\s+[IVX\d]+|SECTION\s+[IVX\d]+)/i.test(
        line
      );
    if (isKv) kvCount++;
    if (isHeaderOrBullet) headerOrBulletCount++;
    if (!isKv && !isHeaderOrBullet && line.length > 140 && /[.!?]\s+[A-Z"“']/.test(line)) {
      proseCount++;
    }
  }

  const dialogueCount = (trimmed.match(/(?:"[^"\n]{8,}"|“[^”\n]{8,}”)/g) || []).length;
  const structuralRatio = (kvCount + headerOrBulletCount) / totalLines;

  if (
    (structuralRatio >= 0.3 && (kvCount >= 2 || headerOrBulletCount >= 3) && dialogueCount < 4) ||
    (kvCount >= 5 && proseCount <= 2)
  ) {
    return {
      documentType: "structured",
      recommendedModel: "gemini-3.8-flash",
      label: `Structured Data (${kvCount} fields, ${headerOrBulletCount} headers) → Routing to 3.8 Flash`
    };
  }

  return {
    documentType: "narrative",
    recommendedModel: "gemini-4-neon",
    label: `Literary Narrative Prose (${dialogueCount} dialogue quotes, ${proseCount || lines.length} passages) → Routing to 4.0 Neon`
  };
}

interface LoreDocImportModalProps {
  isOpen: boolean;
  onClose: () => void;
  onImportComplete?: () => void;
}

export const LoreDocImportModal: React.FC<LoreDocImportModalProps> = ({
  isOpen,
  onClose,
  onImportComplete
}) => {
  const {
    activeProject,
    characters,
    bulkUpsertCharacters,
    upsertLoreSource,
    googleAccessToken,
    connectGoogleWorkspace,
    addSyncLog,
    showToast
  } = useCampaignStore();

  const [activeTab, setActiveTab] = useState<"drive" | "upload" | "paste">("drive");
  const [modelPreference, setModelPreference] = useState<ModelRoutingPreference>("auto");

  // Google Drive tab states
  const [driveFiles, setDriveFiles] = useState<DriveFileItem[]>([]);
  const [isLoadingDrive, setIsLoadingDrive] = useState(false);
  const [driveSearchQuery, setDriveSearchQuery] = useState("");
  const [importingFileId, setImportingFileId] = useState<string | null>(null);

  // Manual / Paste tab states
  const [pasteTitle, setPasteTitle] = useState("");
  const [pasteUrlOrId, setPasteUrlOrId] = useState("");
  const [pasteContent, setPasteContent] = useState("");
  const [isIngestingPaste, setIsIngestingPaste] = useState(false);

  // Distillation state
  const [isDistilling, setIsDistilling] = useState(false);
  const [distillProgressText, setDistillProgressText] = useState("");

  // Local file upload input ref
  const fileInputRef = React.useRef<HTMLInputElement>(null);

  const liveRoutingPreview = useMemo(() => {
    return previewDocumentRouting(pasteContent);
  }, [pasteContent]);

  useEffect(() => {
    if (isOpen && activeTab === "drive" && googleAccessToken && driveFiles.length === 0) {
      fetchGoogleDriveFiles();
    }
  }, [isOpen, activeTab, googleAccessToken]);

  if (!isOpen) return null;

  // Format a scannable changelog toast from the server response
  const reportReconciliationToast = (sourceName: string, data: any) => {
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
      : modelPreference === "auto"
      ? "Smart Auto"
      : modelPreference;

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
        : data.changelogSummary || `Grounded "${sourceName}" in campaign memory.`;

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

  // Helper to distill & reconcile a LoreSource against existing Codex profiles
  const distillSourceIntoCodex = async (source: LoreSource) => {
    try {
      const routing = previewDocumentRouting(source.content || "");
      const activeModelLabel =
        modelPreference === "auto"
          ? routing.recommendedModel === "gemini-4-neon"
            ? "4.0 Neon (Narrative Auto-Selected)"
            : "3.8 Flash (Structured Auto-Selected)"
          : modelPreference === "gemini-4-neon"
          ? "4.0 Neon"
          : "3.8 Flash";

      setDistillProgressText(
        `Reconciling "${source.name}" with ${characters.length} existing Codex profiles using ${activeModelLabel}...`
      );

      const data = await safeFetchJson<any>("/api/lore/distill-sources", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          sources: [source],
          setting: activeProject.setting,
          existingCharacters: characters,
          modelPreference
        })
      });

      reportReconciliationToast(source.name, data);
    } catch (err: any) {
      console.warn("Distillation non-critical error:", err);
      showToast("Source Grounded", `Grounded "${source.name}" in campaign memory.`, "info");
    }
  };

  // Google Drive Browser API call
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
        throw new Error(`Google Drive API returned HTTP ${res.status}.`);
      }
      const data = await res.json();
      setDriveFiles(Array.isArray(data.files) ? data.files : []);
    } catch (err: any) {
      showToast("Drive Error", err?.message || "Could not list Google Drive files.", "error");
    } finally {
      setIsLoadingDrive(false);
    }
  };

  // Import a file selected from the Drive list
  const handleImportDriveItem = async (file: DriveFileItem) => {
    if (!googleAccessToken) {
      await connectGoogleWorkspace();
      return;
    }

    setImportingFileId(file.id);
    setIsDistilling(true);
    setDistillProgressText(`Downloading "${file.name}" from Google Drive...`);

    try {
      let textContent = "";
      if (file.mimeType === "application/vnd.google-apps.document") {
        const res = await fetch(
          `https://www.googleapis.com/drive/v3/files/${file.id}/export?mimeType=text/plain`,
          { headers: { Authorization: `Bearer ${googleAccessToken}` } }
        );
        if (!res.ok) throw new Error(`Export failed with HTTP ${res.status}`);
        textContent = await res.text();
      } else if (file.mimeType === "application/vnd.google-apps.spreadsheet") {
        const res = await fetch(
          `https://www.googleapis.com/drive/v3/files/${file.id}/export?mimeType=text/csv`,
          { headers: { Authorization: `Bearer ${googleAccessToken}` } }
        );
        if (!res.ok) throw new Error(`CSV export failed with HTTP ${res.status}`);
        textContent = await res.text();
      } else {
        const res = await fetch(
          `https://www.googleapis.com/drive/v3/files/${file.id}?alt=media`,
          { headers: { Authorization: `Bearer ${googleAccessToken}` } }
        );
        if (!res.ok) throw new Error(`Download failed with HTTP ${res.status}`);
        textContent = await res.text();
      }

      if (!textContent.trim()) {
        showToast("Empty File", `"${file.name}" has no readable text content.`, "error");
        return;
      }

      const source: LoreSource = {
        id: `src-drive-${Date.now()}`,
        name: file.name,
        type: "gdoc",
        category: "world_lore",
        content: textContent,
        summary: textContent.slice(0, 320),
        gdocId: file.id,
        url: file.webViewLink,
        addedAt: new Date().toLocaleDateString(),
        isActive: true
      };

      upsertLoreSource(source);
      await distillSourceIntoCodex(source);
      onImportComplete?.();
      onClose();
    } catch (err: any) {
      showToast("Import Failed", err?.message || "Could not import Google Drive document.", "error");
    } finally {
      setImportingFileId(null);
      setIsDistilling(false);
      setDistillProgressText("");
    }
  };

  // Handle files picked via GooglePickerButton
  const handlePickerFilesPicked = async (files: PickedGoogleFile[]) => {
    if (!files || files.length === 0) return;

    setIsDistilling(true);
    try {
      for (const file of files) {
        const textContent = file.text || file.data || "";
        if (!textContent.trim()) continue;

        const source: LoreSource = {
          id: `src-picker-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
          name: file.name,
          type: "gdoc",
          category: "world_lore",
          content: textContent,
          summary: textContent.slice(0, 320),
          addedAt: new Date().toLocaleDateString(),
          isActive: true
        };

        upsertLoreSource(source);
        await distillSourceIntoCodex(source);
      }

      onImportComplete?.();
      onClose();
    } catch (err: any) {
      showToast("Import Error", err?.message || "Failed to process picked Google Drive files.", "error");
    } finally {
      setIsDistilling(false);
      setDistillProgressText("");
    }
  };

  // Local file upload handler
  const handleLocalFileUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    setIsDistilling(true);
    setDistillProgressText(`Reading "${file.name}"...`);

    const reader = new FileReader();
    reader.onload = async () => {
      const content = String(reader.result || "").trim();
      if (!content) {
        showToast("Empty Document", "The selected file contains no readable text.", "error");
        setIsDistilling(false);
        return;
      }

      // Smart check: if user uploaded a .gdoc file or Google Docs link
      const docMatch = content.match(/docs\.google\.com\/document\/d\/([a-zA-Z0-9_-]+)/);
      if (docMatch && docMatch[1] && googleAccessToken) {
        const docId = docMatch[1];
        setDistillProgressText(`Fetching live Google Doc "${file.name}"...`);
        try {
          const fetched = await fetchGoogleFile(googleAccessToken, docId, "application/vnd.google-apps.document");
          if (fetched?.text && !fetched.text.startsWith("[Mock Mode")) {
            const source: LoreSource = {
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
            upsertLoreSource(source);
            await distillSourceIntoCodex(source);
            setIsDistilling(false);
            setDistillProgressText("");
            onImportComplete?.();
            onClose();
            return;
          }
        } catch (fetchErr) {
          console.warn("Could not auto-fetch Google Doc pointer:", fetchErr);
        }
      }

      const source: LoreSource = {
        id: `src-local-${Date.now()}`,
        name: file.name,
        type: "local_file",
        category: "world_lore",
        content,
        summary: content.slice(0, 300),
        size: `${(file.size / 1024).toFixed(1)} KB`,
        addedAt: new Date().toLocaleDateString(),
        isActive: true
      };

      upsertLoreSource(source);
      await distillSourceIntoCodex(source);
      setIsDistilling(false);
      setDistillProgressText("");
      onImportComplete?.();
      onClose();
    };

    reader.onerror = () => {
      showToast("Read Error", "Could not read local document.", "error");
      setIsDistilling(false);
      setDistillProgressText("");
    };

    reader.readAsText(file);
    e.target.value = "";
  };

  // Paste / URL handler
  const handlePasteSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!pasteContent.trim() && !pasteUrlOrId.trim()) return;

    setIsIngestingPaste(true);
    setIsDistilling(true);
    setDistillProgressText(
      `Reconciling document with ${characters.length} existing Codex profiles (updating & creating entries)...`
    );

    try {
      const data = await safeFetchJson<any>("/api/ingest-gdoc-lore", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          ...(googleAccessToken ? { Authorization: `Bearer ${googleAccessToken}` } : {})
        },
        body: JSON.stringify({
          docUrlOrId: pasteUrlOrId.trim() || undefined,
          docText: pasteContent.trim() || undefined,
          sourceName: pasteTitle.trim() || undefined,
          accessToken: googleAccessToken || undefined,
          existingCharacters: characters,
          setting: activeProject.setting,
          modelPreference
        })
      });

      const finalContent = data.content || data.rawText || pasteContent.trim();
      const finalTitle =
        pasteTitle.trim() || data.title || (pasteUrlOrId.trim() ? "Google Doc Lore" : "Imported Narrative Lore");

      if (!finalContent) {
        showToast("Empty Source", "Please provide readable text or a valid Google Doc URL.", "error");
        return;
      }

      const source: LoreSource = {
        id: `src-paste-${Date.now()}`,
        name: finalTitle,
        type: data.docId ? "gdoc" : pasteUrlOrId.trim() ? "url" : "text_snippet",
        category: "world_lore",
        content: finalContent,
        summary: finalContent.slice(0, 320),
        url: pasteUrlOrId.trim() || undefined,
        gdocId: data.docId,
        addedAt: new Date().toLocaleDateString(),
        isActive: true
      };

      upsertLoreSource(source);
      reportReconciliationToast(finalTitle, data);
      onImportComplete?.();
      onClose();
    } catch (err: any) {
      showToast("Ingestion Failed", err?.message || "Could not ingest lore content.", "error");
    } finally {
      setIsIngestingPaste(false);
      setIsDistilling(false);
      setDistillProgressText("");
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-6 bg-slate-950/80 backdrop-blur-sm animate-fade-in">
      <div className="relative w-full max-w-2xl bg-[#0f172a] border border-slate-800 rounded-2xl shadow-2xl flex flex-col max-h-[90vh] overflow-hidden">
        {/* Header */}
        <div className="flex items-center justify-between px-5 py-4 border-b border-slate-800 shrink-0">
          <div className="flex items-center gap-2.5">
            <div className="w-8 h-8 rounded-lg bg-violet-600/20 border border-violet-500/30 flex items-center justify-center">
              <GoogleDriveIcon size={18} />
            </div>
            <div>
              <h2 className="text-base font-bold text-slate-100 font-display">
                Smart Lore Ingestion &amp; Profile Synthesizer
              </h2>
              <p className="text-xs text-slate-400">
                Updates existing Codex profiles (hair, backstory, locations, relationships) &amp; creates new NPCs in one pass
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-lg text-slate-400 hover:text-white hover:bg-slate-800/80 transition-colors cursor-pointer"
          >
            <X size={18} />
          </button>
        </div>

        {/* Smart Auto-Routing Model Selector Bar */}
        <div className="flex flex-wrap items-center justify-between gap-2 px-5 py-2.5 bg-slate-950/90 border-b border-slate-800/80 shrink-0">
          <div className="flex items-center gap-2 text-xs text-slate-300">
            <Cpu size={14} className="text-violet-400 shrink-0" />
            <span className="font-medium">Extraction Brain:</span>
            <span className="text-[11px] text-slate-400 hidden sm:inline">
              {modelPreference === "auto"
                ? "Narrative → 4.0 Neon · Organized Profile → 3.8 Flash"
                : modelPreference === "gemini-4-neon"
                ? "Forced 4.0 Neon (Deep Literary Subtext)"
                : "Forced 3.8 Flash (Fast Structured Mapping)"}
            </span>
          </div>

          <div className="flex items-center gap-1 p-0.5 bg-slate-900 border border-slate-800 rounded-lg">
            <button
              type="button"
              onClick={() => setModelPreference("auto")}
              className={`px-2.5 py-1 rounded-md text-[11px] font-medium transition-colors cursor-pointer whitespace-nowrap ${
                modelPreference === "auto"
                  ? "bg-violet-600 text-white"
                  : "text-slate-400 hover:text-slate-200"
              }`}
              title="Automatically uses 4.0 Neon for story narratives and 3.8 Flash for organized profiles"
            >
              Smart Auto
            </button>
            <button
              type="button"
              onClick={() => setModelPreference("gemini-3.8-flash")}
              className={`px-2.5 py-1 rounded-md text-[11px] font-medium transition-colors cursor-pointer whitespace-nowrap ${
                modelPreference === "gemini-3.8-flash"
                  ? "bg-violet-600 text-white"
                  : "text-slate-400 hover:text-slate-200"
              }`}
              title="Always use Gemini 3.8 Flash (High Thinking)"
            >
              3.8 Flash
            </button>
            <button
              type="button"
              onClick={() => setModelPreference("gemini-4-neon")}
              className={`px-2.5 py-1 rounded-md text-[11px] font-medium transition-colors cursor-pointer whitespace-nowrap ${
                modelPreference === "gemini-4-neon"
                  ? "bg-violet-600 text-white"
                  : "text-slate-400 hover:text-slate-200"
              }`}
              title="Always use Gemini 4.0 Neon with automatic 3.8 Flash fallback"
            >
              4.0 Neon
            </button>
          </div>
        </div>

        {/* Tab Switcher */}
        <div className="flex items-center gap-1 px-5 pt-2.5 border-b border-slate-800/60 bg-[#090d16]/50 shrink-0">
          <button
            type="button"
            onClick={() => setActiveTab("drive")}
            className={`flex items-center gap-2 px-3.5 py-2 rounded-t-lg text-xs font-medium transition-colors cursor-pointer border-b-2 ${
              activeTab === "drive"
                ? "border-violet-500 text-violet-300 bg-slate-900/60 font-semibold"
                : "border-transparent text-slate-400 hover:text-slate-200"
            }`}
          >
            <GoogleDriveIcon size={14} />
            <span>Google Drive</span>
          </button>
          <button
            type="button"
            onClick={() => setActiveTab("upload")}
            className={`flex items-center gap-2 px-3.5 py-2 rounded-t-lg text-xs font-medium transition-colors cursor-pointer border-b-2 ${
              activeTab === "upload"
                ? "border-violet-500 text-violet-300 bg-slate-900/60 font-semibold"
                : "border-transparent text-slate-400 hover:text-slate-200"
            }`}
          >
            <Upload size={14} className="text-violet-400" />
            <span>Upload Narrative / File</span>
          </button>
          <button
            type="button"
            onClick={() => setActiveTab("paste")}
            className={`flex items-center gap-2 px-3.5 py-2 rounded-t-lg text-xs font-medium transition-colors cursor-pointer border-b-2 ${
              activeTab === "paste"
                ? "border-violet-500 text-violet-300 bg-slate-900/60 font-semibold"
                : "border-transparent text-slate-400 hover:text-slate-200"
            }`}
          >
            <FileText size={14} className="text-violet-400" />
            <span>Paste Narrative / Link</span>
          </button>
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto p-5 space-y-4">
          {/* Ongoing Distillation Progress Banner */}
          {isDistilling && (
            <div className="p-3.5 rounded-xl bg-violet-950/40 border border-violet-700/50 flex items-center gap-3">
              <Loader2 size={16} className="animate-spin text-violet-400 shrink-0" />
              <div className="text-xs text-violet-200 font-medium leading-relaxed">
                {distillProgressText}
              </div>
            </div>
          )}

          {/* TAB 1: Google Drive */}
          {activeTab === "drive" && (
            <div className="space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-3 p-3.5 rounded-xl bg-slate-950 border border-slate-800">
                <div className="space-y-0.5">
                  <div className="text-xs font-semibold text-slate-200 flex items-center gap-1.5">
                    <GoogleDriveIcon size={14} />
                    <span>Google Drive Integration ({characters.length} Codex profiles active for matching)</span>
                  </div>
                  <p className="text-[11px] text-slate-400">
                    {googleAccessToken
                      ? "Select a story doc or character sheet below—existing profiles will be updated and new NPCs/locations created automatically."
                      : "Sign in with Google to browse and import your Google Docs & Sheets directly into your Codex."}
                  </p>
                </div>
                <div className="flex items-center gap-2">
                  <GooglePickerButton
                    googleToken={googleAccessToken}
                    onGoogleSignIn={connectGoogleWorkspace}
                    onFilesPicked={handlePickerFilesPicked}
                    onShowToast={showToast}
                    mode="document"
                    label="Open Drive Picker"
                    buttonSize="sm"
                  />
                  {!googleAccessToken && (
                    <button
                      type="button"
                      onClick={() => connectGoogleWorkspace()}
                      className="px-3 py-1.5 rounded-lg bg-violet-600 hover:bg-violet-500 text-white text-xs font-medium cursor-pointer"
                    >
                      Connect Drive
                    </button>
                  )}
                </div>
              </div>

              {googleAccessToken && (
                <div className="space-y-3">
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-2 flex-1 px-3 py-1.5 rounded-lg bg-slate-950 border border-slate-800">
                      <Search size={14} className="text-slate-400" />
                      <input
                        type="text"
                        value={driveSearchQuery}
                        onChange={(e) => setDriveSearchQuery(e.target.value)}
                        onKeyDown={(e) => e.key === "Enter" && fetchGoogleDriveFiles()}
                        placeholder="Search Google Docs & Sheets..."
                        className="w-full bg-transparent text-xs text-slate-100 placeholder-slate-500 outline-none"
                      />
                    </div>
                    <button
                      type="button"
                      disabled={isLoadingDrive}
                      onClick={() => fetchGoogleDriveFiles()}
                      className="p-2 rounded-lg bg-slate-900 border border-slate-800 text-slate-300 hover:text-white cursor-pointer"
                      title="Refresh files"
                    >
                      <RefreshCw size={13} className={isLoadingDrive ? "animate-spin text-violet-400" : ""} />
                    </button>
                  </div>

                  {/* Drive File List */}
                  <div className="border border-slate-800 rounded-xl bg-slate-950/60 divide-y divide-slate-800/60 max-h-64 overflow-y-auto">
                    {isLoadingDrive ? (
                      <div className="p-8 text-center text-xs text-slate-400 flex items-center justify-center gap-2">
                        <Loader2 size={15} className="animate-spin text-violet-400" />
                        <span>Querying Google Drive documents...</span>
                      </div>
                    ) : driveFiles.length === 0 ? (
                      <div className="p-6 text-center text-xs text-slate-400 space-y-2">
                        <p>No Google Docs or Sheets found matching query.</p>
                        <p className="text-[11px] text-slate-500">
                          Try searching by filename or use the &quot;Open Drive Picker&quot; button above.
                        </p>
                      </div>
                    ) : (
                      driveFiles.map((file) => (
                        <div
                          key={file.id}
                          className="flex items-center justify-between gap-3 p-3 hover:bg-slate-900/80 transition-colors"
                        >
                          <div className="flex items-center gap-2.5 min-w-0">
                            <FileText size={16} className="text-violet-400 shrink-0" />
                            <div className="min-w-0">
                              <div className="text-xs font-medium text-slate-200 truncate">
                                {file.name}
                              </div>
                              <div className="text-[10px] text-slate-500">
                                {file.mimeType.includes("document")
                                  ? "Google Doc"
                                  : file.mimeType.includes("spreadsheet")
                                  ? "Google Sheet"
                                  : "Text File"}
                              </div>
                            </div>
                          </div>
                          <button
                            type="button"
                            disabled={importingFileId === file.id || isDistilling}
                            onClick={() => handleImportDriveItem(file)}
                            className="px-3 py-1 rounded-lg bg-violet-600/20 hover:bg-violet-600/35 border border-violet-500/40 text-xs font-medium text-violet-200 hover:text-white transition-colors cursor-pointer shrink-0 disabled:opacity-40"
                          >
                            {importingFileId === file.id ? "Synthesizing..." : "Ingest & Sync"}
                          </button>
                        </div>
                      ))
                    )}
                  </div>
                </div>
              )}
            </div>
          )}

          {/* TAB 2: Upload Local File */}
          {activeTab === "upload" && (
            <div className="space-y-4">
              <input
                ref={fileInputRef}
                type="file"
                accept=".txt,.md,.json,.csv,.doc,.docx,.pdf,.gdoc,text/*,*/*"
                onChange={handleLocalFileUpload}
                className="hidden"
              />

              {/* Android & Google Docs Helper Alert */}
              <div className="p-3.5 rounded-xl bg-violet-950/40 border border-violet-500/25 text-xs text-violet-200 flex items-start gap-2.5">
                <Info size={15} className="text-violet-400 shrink-0 mt-0.5" />
                <div className="leading-relaxed">
                  <span className="font-semibold text-slate-100">Looking for Google Docs on Android/Mobile? </span>
                  <span className="text-slate-300">Android's system file picker prevents direct selection of cloud Google Docs (they appear greyed out like Minnie Vex v2). Switch to the </span>
                  <button
                    type="button"
                    onClick={() => setActiveTab("drive")}
                    className="font-semibold text-violet-300 underline hover:text-white inline cursor-pointer"
                  >
                    Google Drive tab
                  </button>
                  <span className="text-slate-300"> above to select and import your documents directly with one tap!</span>
                </div>
              </div>

              <div
                onClick={() => fileInputRef.current?.click()}
                className="p-8 border-2 border-dashed border-slate-700 hover:border-violet-500 rounded-2xl bg-slate-950/50 hover:bg-slate-900/50 flex flex-col items-center justify-center text-center gap-3 cursor-pointer transition-colors"
              >
                <div className="w-12 h-12 rounded-xl bg-violet-600/20 border border-violet-500/30 flex items-center justify-center text-violet-400">
                  <Upload size={22} />
                </div>
                <div>
                  <div className="text-sm font-semibold text-slate-200">
                    Click to upload a Story Narrative or Character Profile Document
                  </div>
                  <div className="text-xs text-slate-400 mt-1">
                    Supports Markdown (.md), Plain Text (.txt), Word (.docx), JSON, or CSV
                  </div>
                </div>
                <div className="text-[11px] text-violet-300 font-mono">
                  Smart Auto: Story narratives route to 4.0 Neon · Organized profiles route to 3.8 Flash
                </div>
              </div>
            </div>
          )}

          {/* TAB 3: Paste Link / Text */}
          {activeTab === "paste" && (
            <form onSubmit={handlePasteSubmit} className="space-y-3.5">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-slate-300 mb-1">
                    Document / Chapter Title (Optional)
                  </label>
                  <input
                    type="text"
                    value={pasteTitle}
                    onChange={(e) => setPasteTitle(e.target.value)}
                    placeholder="e.g. Chapter 4: Late Night at the Office"
                    className="w-full px-3 py-2 rounded-lg bg-slate-950 border border-slate-800 text-xs text-slate-100 placeholder-slate-500 outline-none focus:border-violet-500"
                  />
                </div>

                <div>
                  <label className="block text-xs font-medium text-slate-300 mb-1">
                    Google Doc URL or Share Link (Optional)
                  </label>
                  <input
                    type="text"
                    value={pasteUrlOrId}
                    onChange={(e) => setPasteUrlOrId(e.target.value)}
                    placeholder="https://docs.google.com/document/d/..."
                    className="w-full px-3 py-2 rounded-lg bg-slate-950 border border-slate-800 text-xs text-slate-100 placeholder-slate-500 outline-none focus:border-violet-500 font-mono"
                  />
                </div>
              </div>

              <div>
                <div className="flex items-center justify-between gap-2 mb-1">
                  <label className="block text-xs font-medium text-slate-300">
                    Paste Story Narrative or Lore Profile Text
                  </label>
                  {modelPreference === "auto" && pasteContent.trim().length > 20 && (
                    <span className="text-[11px] text-violet-300 font-mono">
                      {liveRoutingPreview.label}
                    </span>
                  )}
                </div>
                <textarea
                  value={pasteContent}
                  onChange={(e) => setPasteContent(e.target.value)}
                  rows={6}
                  placeholder="Paste a story scene (e.g. mentioning Ashley's hair color, a memory from her past, details about the Office, and a new NPC) or a structured character sheet..."
                  className="w-full p-3 rounded-lg bg-slate-950 border border-slate-800 text-xs text-slate-100 placeholder-slate-500 outline-none focus:border-violet-500 resize-y leading-relaxed"
                />
              </div>

              <div className="flex items-center justify-between gap-2 pt-2">
                <div className="text-[11px] text-slate-400">
                  Cross-referencing against <span className="text-slate-200 font-mono">{characters.length}</span> active Codex profiles
                </div>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={onClose}
                    className="px-3.5 py-1.5 rounded-lg text-xs text-slate-400 hover:text-slate-200 cursor-pointer"
                  >
                    Cancel
                  </button>
                  <button
                    type="submit"
                    disabled={(!pasteContent.trim() && !pasteUrlOrId.trim()) || isIngestingPaste || isDistilling}
                    className="px-4 py-1.5 rounded-lg bg-violet-600 hover:bg-violet-500 disabled:opacity-40 text-white text-xs font-semibold flex items-center gap-1.5 cursor-pointer transition-colors"
                  >
                    {isIngestingPaste ? <Loader2 size={13} className="animate-spin" /> : <Sparkles size={13} />}
                    <span>Synthesize &amp; Update Codex</span>
                  </button>
                </div>
              </div>
            </form>
          )}
        </div>
      </div>
    </div>
  );
};
