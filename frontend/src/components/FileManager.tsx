import React, { Component, useState, useCallback, useRef, useEffect } from 'react';
import { FullFileBrowser as ChonkyFullFileBrowser, ChonkyActions, defineFileAction, type FileBrowserHandle, type FileAction, type FileData } from 'chonky';
import {
  fetchRoot,
  listDirectory,
  mkdir,
  deleteEntry,
  renameEntry,
  uploadFiles,
  getFileIconName,
  auth,
  setAccessToken,
  hasAccessToken,
} from '../provider/FileProvider';
import type { FileEntry } from '../types';
import { FavoritesSidebar } from './FavoritesSidebar';
import { ClipboardCreateDialog } from './ClipboardCreateDialog';
import { ChonkyIcon } from './ChonkyIcon';
import { useFavorites } from '../hooks/useFavorites';

// ── Error Boundary ─────────────────────────────────────────────────────

class ErrorBoundary extends Component<
  { children: React.ReactNode },
  { error: Error | null }
> {
  state = { error: null as Error | null };

  static getDerivedStateFromError(error: Error) {
    return { error };
  }

  render() {
    if (this.state.error) {
      return (
        <div style={{ padding: 40, fontFamily: 'monospace', fontSize: 13 }}>
          <h3 style={{ color: '#d13438', marginBottom: 12 }}>Runtime Error</h3>
          <pre style={{ whiteSpace: 'pre-wrap', background: '#f5f5f5', padding: 12, borderRadius: 4 }}>
            {this.state.error.message}
          </pre>
          <details style={{ marginTop: 12 }}>
            <summary>Stack trace</summary>
            <pre style={{ marginTop: 8, whiteSpace: 'pre-wrap' }}>
              {this.state.error.stack}
            </pre>
          </details>
        </div>
      );
    }
    return this.props.children;
  }
}

// ── Wrapper to bypass Chonky's React 17 type incompatibility with React 18 ──

const ChonkyBrowser = ChonkyFullFileBrowser as unknown as React.FC<any>;

// ── Custom file actions ─────────────────────────────────────────────────

const copyPathAction = defineFileAction({
  id: 'copy_path',
  requiresSelection: true,
  button: {
    name: 'Copy full path',
    toolbar: false,
    contextMenu: true,
    group: 'Actions',
    icon: 'copy',
  },
});

const createFromClipboardAction = defineFileAction({
  id: 'create_from_clipboard',
  button: {
    name: 'Create file from clipboard',
    toolbar: true,
    contextMenu: true,
    group: 'Create',
    icon: 'clipboard',
  },
});

const addToFavoritesAction = defineFileAction({
  id: 'add_to_favorites',
  requiresSelection: true,
  button: {
    name: 'Add to Favorites',
    toolbar: false,
    contextMenu: true,
    group: 'Favorites',
    icon: 'star',
  },
});

const renameAction = defineFileAction({
  id: 'rename_file',
  requiresSelection: true,
  button: {
    name: 'Rename',
    toolbar: false,
    contextMenu: true,
    group: 'Actions',
    icon: 'copy',
  },
});

// ── Conversion helpers ──────────────────────────────────────────────────

function entryToFileData(entry: FileEntry): FileData {
  return {
    id: entry.path,
    name: entry.name,
    ext: entry.extension || undefined,
    isDir: entry.is_dir,
    // Directories have no meaningful size — omit so Chonky hides the column
    size: entry.is_dir ? undefined : entry.size,
    modDate: entry.modified,
    openable: true,
    icon: getFileIconName(entry),
    path: entry.path,
    isHidden: entry.name.startsWith('.'),
  };
}

function filesToFolderChain(files: FileData[]): FileData[] {
  return files.filter((f) => f !== null) as FileData[];
}

// ── Component ───────────────────────────────────────────────────────────

const TOKEN_KEY = 'fm_access_token';

export function FileManager() {
  return (
    <ErrorBoundary>
      <AuthGate />
    </ErrorBoundary>
  );
}

/// On page load, request an access token from the user (login screen).
/// A previously stored token is re-validated first; if invalid, the
/// login screen shows again.
function AuthGate() {
  const [authed, setAuthed] = useState<boolean | null>(null);
  const [tokenInput, setTokenInput] = useState('');
  const [loginError, setLoginError] = useState('');

  useEffect(() => {
    let cancelled = false;
    const stored = sessionStorage.getItem(TOKEN_KEY);
    if (stored && hasAccessToken() === false) {
      setAccessToken(stored);
    }
    (async () => {
      if (stored) {
        try {
          await auth(stored);
          if (!cancelled) setAuthed(true);
        } catch {
          if (!cancelled) {
            sessionStorage.removeItem(TOKEN_KEY);
            setAuthed(false);
          }
        }
      } else {
        if (!cancelled) setAuthed(false);
      }
    })();
    return () => { cancelled = true; };
  }, []);

  const handleLogin = useCallback(async () => {
    setLoginError('');
    if (!tokenInput.trim()) {
      setLoginError('Please enter the access token.');
      return;
    }
    try {
      await auth(tokenInput.trim());
      sessionStorage.setItem(TOKEN_KEY, tokenInput.trim());
      setAccessToken(tokenInput.trim());
      setAuthed(true);
    } catch (e) {
      setLoginError(e instanceof Error ? e.message : 'Invalid access token');
    }
  }, [tokenInput]);

  if (authed === null) {
    return (
      <div style={{ display: 'flex', height: '100%', alignItems: 'center', justifyContent: 'center', fontSize: 14, color: '#666' }}>
          Verifying access token...
        </div>
    );
  }

  if (!authed) {
    return (
      <div style={{ display: 'flex', height: '100%', alignItems: 'center', justifyContent: 'center', background: '#f3f3f3' }}>
        <div style={{ width: 380, background: '#fff', borderRadius: 8, boxShadow: '0 2px 12px rgba(0,0,0,0.12)', overflow: 'hidden' }}>
          <div style={{ padding: '20px 24px', borderBottom: '1px solid #e5e5e5', fontSize: 16, fontWeight: 600 }}>
            File Manager — Sign in
          </div>
          <div style={{ padding: 24 }}>
            <p style={{ fontSize: 13, color: '#666', marginBottom: 16 }}>
              Enter the access token to connect to this server.
            </p>
            <input
              type="password"
              value={tokenInput}
              onChange={(e) => setTokenInput(e.target.value)}
              onKeyDown={(e) => { if (e.key === 'Enter') handleLogin(); }}
              placeholder="Access token"
              autoFocus
              style={{
                width: '100%',
                padding: '8px 12px',
                border: '1px solid #ccc',
                borderRadius: 4,
                fontSize: 14,
                boxSizing: 'border-box',
                outline: 'none',
              }}
            />
            {loginError && (
              <div style={{ color: '#d13438', fontSize: 13, marginTop: 8 }}>{loginError}</div>
            )}
            <button
              onClick={handleLogin}
              style={{
                marginTop: 16,
                width: '100%',
                padding: '8px 0',
                background: '#0078d4',
                color: '#fff',
                border: 'none',
                borderRadius: 4,
                fontSize: 14,
                cursor: 'pointer',
              }}
            >
              Connect
            </button>
          </div>
        </div>
      </div>
    );
  }

  return <FileManagerInner />;
}

function FileManagerInner() {
  const [rootPath, setRootPath] = useState<string>('');
  const [rootName, setRootName] = useState<string>('');
  const [currentPath, setCurrentPath] = useState<string>('.');
  const [files, setFiles] = useState<FileData[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [showClipDialog, setShowClipDialog] = useState(false);
  const [toast, setToast] = useState('');
  const [isDragging, setIsDragging] = useState(false);

  const browserRef = useRef<FileBrowserHandle>(null);
  const favorites = useFavorites();

  // ── Fetch directory listing ───────────────────────────────────────────

  const refresh = useCallback(
    async (path: string) => {
      setLoading(true);
      setError('');
      try {
        const entries = await listDirectory(path);
        const fileData = entries.map(entryToFileData);
        setFiles(fileData);
      } catch (e) {
        setError(e instanceof Error ? e.message : 'Failed to list directory');
      } finally {
        setLoading(false);
      }
    },
    []
  );

  // ── Initialize ────────────────────────────────────────────────────────

  useEffect(() => {
    fetchRoot()
      .then((info) => {
        setRootPath(info.root);
        setRootName(info.root_name);
        setCurrentPath('.');
        refresh('.');
      })
      .catch((e) => setError(e instanceof Error ? e.message : 'Failed to connect'));
  }, [refresh]);

  // ── Navigation ───────────────────────────────────────────────────────

  const navigateTo = useCallback(
    (path: string) => {
      setCurrentPath(path);
      refresh(path);
    },
    [refresh]
  );

  const navigateUp = useCallback(() => {
    if (currentPath === '.') return;
    const parts = currentPath.split('/').filter(Boolean);
    parts.pop();
    const parent = parts.length > 0 ? parts.join('/') : '.';
    setCurrentPath(parent);
    refresh(parent);
  }, [currentPath, refresh]);

  // ── Toast helper ─────────────────────────────────────────────────────

  const showToast = useCallback((msg: string) => {
    setToast(msg);
    setTimeout(() => setToast(''), 2500);
  }, []);

  // ── File action handler ──────────────────────────────────────────────

  const onFileAction = useCallback(
    async (data: any) => {
      const { action, state } = data;
      const selectedFiles: FileData[] = state?.selectedFiles || [];
      const triggerFile = state?.contextMenuTriggerFile || null;

      switch (action.id) {
        case 'open_files': {
          const target = (data.payload?.targetFile || data.payload?.files?.[0] || triggerFile) as FileData | undefined;
          if (!target) return;
          if (target.isDir) {
            const newPath = target.path || target.name;
            navigateTo(newPath);
          } else {
            const path = target.path || target.name;
            window.open(`/api/download?path=${encodeURIComponent(path)}`, '_blank');
          }
          break;
        }

        case 'open_parent_folder':
          navigateUp();
          break;

        case 'create_folder': {
          const folderName = prompt('Folder name:', 'new-folder');
          if (!folderName) return;
          const fullPath = currentPath === '.' || currentPath === ''
            ? folderName
            : `${currentPath}/${folderName}`;
          try {
            await mkdir(fullPath);
            showToast(`Created folder: ${folderName}`);
            refresh(currentPath);
          } catch (e) {
            showToast(e instanceof Error ? e.message : 'Failed to create folder');
          }
          break;
        }

        case 'delete_files': {
          const paths = selectedFiles.map((f) => f.path || f.name);
          if (paths.length === 0) return;
          if (!confirm(`Delete ${paths.length} item(s)?`)) return;
          try {
            for (const p of paths) {
              await deleteEntry(p);
            }
            showToast(`Deleted ${paths.length} item(s)`);
            refresh(currentPath);
          } catch (e) {
            showToast(e instanceof Error ? e.message : 'Failed to delete');
          }
          break;
        }

        case 'rename_file': {
          const file = selectedFiles[0] || triggerFile;
          if (!file) return;
          const oldPath = file.path || file.name;
          const newName = prompt('New name:', file.name);
          if (!newName || newName === file.name) return;
          // Build new relative path: replace last segment
          const parts = oldPath.split('/');
          parts[parts.length - 1] = newName;
          const newPath = parts.join('/');
          try {
            await renameEntry(oldPath, newPath);
            // Update favorites if this item is pinned
            favorites.renameFavorite(oldPath, newName, newPath);
            showToast(`Renamed to "${newName}"`);
            refresh(currentPath);
          } catch (e) {
            showToast(e instanceof Error ? e.message : 'Failed to rename');
          }
          break;
        }

        case 'copy_path': {
          const rootPrefix = rootPath || '';
          const paths = selectedFiles.map((f) => {
            const rel = f.path || f.name;
            return rootPrefix ? `${rootPrefix}/${rel}` : rel;
          });
          const text = paths.join('\n');
          try {
            await navigator.clipboard.writeText(text);
            showToast('Path(s) copied to clipboard');
          } catch {
            const textarea = document.createElement('textarea');
            textarea.value = text;
            document.body.appendChild(textarea);
            textarea.select();
            document.execCommand('copy');
            document.body.removeChild(textarea);
            showToast('Path(s) copied to clipboard');
          }
          break;
        }

        case 'create_from_clipboard': {
          setShowClipDialog(true);
          break;
        }

        case 'add_to_favorites': {
          const dirs = selectedFiles.filter((f) => f.isDir);
          if (dirs.length === 0) {
            showToast('Select a folder to add to favorites');
            return;
          }
          for (const dir of dirs) {
            favorites.addFavorite(dir.name, dir.path || dir.name);
          }
          showToast(`Added ${dirs.length} folder(s) to favorites`);
          break;
        }

        case 'upload_files': {
          const input = document.createElement('input');
          input.type = 'file';
          input.multiple = true;
          input.onchange = async () => {
            const fileList = Array.from(input.files || []);
            if (fileList.length > 0) {
              try {
                setLoading(true);
                await uploadFiles(fileList, currentPath);
                showToast(`Uploaded ${fileList.length} file(s)`);
                refresh(currentPath);
              } catch (e) {
                showToast(e instanceof Error ? e.message : 'Upload failed');
              } finally {
                setLoading(false);
              }
            }
          };
          input.click();
          break;
        }

        default:
          break;
      }
    },
    [currentPath, rootPath, refresh, navigateTo, navigateUp, favorites, showToast]
  );

  // ── Drag and drop from OS ────────────────────────────────────────────

  const onDragOver = useCallback((e: React.DragEvent) => {
    e.preventDefault();
    e.stopPropagation();
    if (e.dataTransfer.types.includes('Files')) {
      setIsDragging(true);
    }
  }, []);

  const onDragLeave = useCallback((e: React.DragEvent) => {
    e.preventDefault();
    e.stopPropagation();
    if (e.currentTarget === e.target) {
      setIsDragging(false);
    }
  }, []);

  const onDrop = useCallback(
    async (e: React.DragEvent) => {
      e.preventDefault();
      e.stopPropagation();
      setIsDragging(false);

      const droppedFiles = Array.from(e.dataTransfer.files);
      if (droppedFiles.length === 0) return;

      try {
        setLoading(true);
        await uploadFiles(droppedFiles, currentPath);
        showToast(`Uploaded ${droppedFiles.length} file(s)`);
        refresh(currentPath);
      } catch (err) {
        showToast(err instanceof Error ? err.message : 'Upload failed');
      } finally {
        setLoading(false);
      }
    },
    [currentPath, refresh, showToast]
  );

  // ── Path bar segments ────────────────────────────────────────────────

  const pathSegments = ((): { name: string; path: string }[] => {
    if (currentPath === '.' || currentPath === '') return [{ name: rootName || 'Root', path: '.' }];
    const parts = currentPath.split('/').filter(Boolean);
    const segs: { name: string; path: string }[] = [{ name: rootName || 'Root', path: '.' }];
    let accumulated = '';
    for (const part of parts) {
      accumulated = accumulated ? `${accumulated}/${part}` : part;
      segs.push({ name: part, path: accumulated });
    }
    return segs;
  })();

  // ── Render ───────────────────────────────────────────────────────────

  const customActions: FileAction[] = [
    copyPathAction as FileAction,
    createFromClipboardAction as FileAction,
    addToFavoritesAction as FileAction,
    renameAction as FileAction,
    // Default Chonky actions not included in DefaultFileActions
    ChonkyActions.CreateFolder as FileAction,
    ChonkyActions.UploadFiles as FileAction,
    ChonkyActions.DeleteFiles as FileAction,
  ];

  return (
    <div
      style={{ display: 'flex', height: '100%', width: '100%' }}
      onDragOver={onDragOver}
      onDragLeave={onDragLeave}
      onDrop={onDrop}
    >
      {/* Favorites sidebar */}
      <FavoritesSidebar
        favorites={favorites.favorites}
        currentPath={currentPath}
        onNavigate={navigateTo}
        onRemove={favorites.removeFavorite}
        onRename={favorites.renameFavoriteLabel}
      />

      {/* Main file browser area */}
      <div style={{ flex: 1, display: 'flex', flexDirection: 'column', overflow: 'hidden' }}>
        {/* Path bar */}
        <div className="path-bar">
          {pathSegments.map((seg, i) => (
            <span key={i} style={{ display: 'inline-flex', alignItems: 'center' }}>
              <span
                className={`path-segment ${i === pathSegments.length - 1 ? 'path-current' : ''}`}
                onClick={() => navigateTo(seg.path)}
              >
                {seg.name}
              </span>
              {i < pathSegments.length - 1 && (
                <span className="path-separator">{' ▸'}</span>
              )}
            </span>
          ))}
        </div>

        {/* Chonky file browser */}
        <div style={{ flex: 1, overflow: 'hidden', position: 'relative' }}>
          {error && (
            <div style={{ padding: 20, color: '#d13438', fontSize: 14 }}>
              Error: {error}
            </div>
          )}
          <ChonkyBrowser
            ref={browserRef}
            files={files.map((f) => f || null)}
            folderChain={null}
            onFileAction={onFileAction}
            fileActions={customActions}
            iconComponent={ChonkyIcon}
            disableDefaultFileActions={false}
            defaultFileViewActionId="enable_list_view"
            defaultSortActionId="sort_files_by_name"
            clearSelectionOnOutsideClick={true}
          />
        </div>
      </div>

      {/* Drag overlay */}
      {isDragging && (
        <div className="drag-overlay">
          <div className="drag-overlay-content">
            <svg width="24" height="24" viewBox="0 0 24 24" fill="currentColor">
              <path d="M19 13h-6v6h-2v-6H5v-2h6V5h2v6h6v2z" />
            </svg>
            Drop files to upload
          </div>
        </div>
      )}

      {/* Clipboard create dialog */}
      {showClipDialog && (
        <ClipboardCreateDialog
          currentPath={currentPath}
          onClose={() => setShowClipDialog(false)}
          onCreated={() => refresh(currentPath)}
        />
      )}

      {/* Toast */}
      {toast && <div className="toast">{toast}</div>}
    </div>
  );
}
