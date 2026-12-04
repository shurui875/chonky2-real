import { useState, useEffect, useCallback, useRef } from 'react';
import { createFile } from '../provider/FileProvider';

interface ClipboardCreateDialogProps {
  currentPath: string;
  onClose: () => void;
  onCreated: () => void;
}

type FileType = 'text' | 'markdown' | 'yaml' | 'json' | 'png';

const FILE_TYPE_CONFIG: Record<FileType, { ext: string; label: string }> = {
  text: { ext: 'txt', label: 'Plain Text' },
  markdown: { ext: 'md', label: 'Markdown' },
  yaml: { ext: 'yaml', label: 'YAML' },
  json: { ext: 'json', label: 'JSON' },
  png: { ext: 'png', label: 'PNG Image' },
};

// ── Auto-detection ─────────────────────────────────────────────────────

function detectFileType(raw: string): FileType {
  const text = raw.trim();

  // PNG: data URL or raw base64 with PNG header
  if (text.startsWith('data:image/png;base64,')) return 'png';
  if (/^iVBORw0KGgo/.test(text)) return 'png';

  // JSON
  if (text.startsWith('{') || text.startsWith('[')) {
    try {
      JSON.parse(text);
      return 'json';
    } catch {
      // not valid JSON, fall through
    }
  }

  // YAML heuristic: key: value lines (allow leading indentation)
  if (!text.startsWith('{') && !text.startsWith('[')) {
    const lines = text.split('\n').filter((l) => l.trim());
    const kvLines = lines.filter((l) => /^\s*[A-Za-z_][\w\-]*\s*:/.test(l));
    if (lines.length > 0 && kvLines.length / lines.length > 0.6) {
      return 'yaml';
    }
  }

  // Markdown heuristic: headings, bold, lists, code fences
  if (
    /^#{1,6}\s/m.test(text) ||
    /\*\*.+\*\*/.test(text) ||
    /^[-*+]\s/m.test(text) ||
    /^```/.test(text) ||
    /\[.+?\]\(.+?\)/.test(text)
  ) {
    return 'markdown';
  }

  return 'text';
}

// ── Component ─────────────────────────────────────────────────────────

export function ClipboardCreateDialog({
  currentPath,
  onClose,
  onCreated,
}: ClipboardCreateDialogProps) {
  const [detectedType, setDetectedType] = useState<FileType | null>(null);
  const [fileName, setFileName] = useState('untitled');
  const [rawContent, setRawContent] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const autoFilledRef = useRef(false);

  // Read clipboard on mount: prefer image items (real copied images),
  // fall back to plain text.
  useEffect(() => {
    let cancelled = false;

    const readClipboard = async () => {
      // Try image items first (screenshot / copy-image scenarios)
      if (navigator.clipboard.read) {
        try {
          const items = await navigator.clipboard.read();
          for (const item of items) {
            const imgType = item.types.find((t) => t.startsWith('image/'));
            if (imgType && item.getType) {
              const blob = await item.getType(imgType);
              if (cancelled) return;
              // Convert blob to a data URL (proper base64 encoding)
              const dataUrl = await new Promise<string>((resolve, reject) => {
                const reader = new FileReader();
                reader.onload = () => resolve(reader.result as string);
                reader.onerror = () => reject(new Error('FileReader failed'));
                reader.readAsDataURL(blob);
              });
              if (cancelled) return;
              setRawContent(dataUrl);
              setDetectedType('png');
              setFileName('untitled.png');
              autoFilledRef.current = true;
              return;
            }
          }
        } catch {
          // read() not permitted or unsupported — fall through to text
        }
      }

      // Fall back to text
      try {
        const text = await navigator.clipboard.readText();
        if (cancelled) return;
        setRawContent(text);
        const type = detectFileType(text);
        setDetectedType(type);
        const ext = FILE_TYPE_CONFIG[type].ext;
        setFileName(`untitled.${ext}`);
        autoFilledRef.current = true;
      } catch {
        if (!cancelled) {
          setError('Could not read clipboard. You can still enter a file name and paste content.');
        }
      }
    };

    readClipboard();
    return () => { cancelled = true; };
  }, []);

  // When type is detected, keep file name extension in sync (unless user edited it)
  useEffect(() => {
    if (detectedType && autoFilledRef.current) {
      const ext = FILE_TYPE_CONFIG[detectedType].ext;
      setFileName((prev) => {
        const dot = prev.lastIndexOf('.');
        if (dot > 0) return prev.substring(0, dot) + '.' + ext;
        return prev + '.' + ext;
      });
    }
  }, [detectedType]);

  const handleCreate = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const type = detectedType || 'text';
      const config = FILE_TYPE_CONFIG[type];
      const fullPath =
        currentPath === '.' || currentPath === ''
          ? fileName
          : `${currentPath}/${fileName}`;

      // Ensure file name has the right extension
      const finalName = fileName.includes('.')
        ? fileName
        : `${fileName}.${config.ext}`;
      const finalPath =
        currentPath === '.' || currentPath === ''
          ? finalName
          : `${currentPath}/${finalName}`;

      const contentType = type === 'png' ? 'base64' : 'text';
      const finalContent =
        type === 'png' && rawContent.startsWith('data:image/png;base64,')
          ? rawContent.split(',')[1] || ''
          : rawContent;

      if (!finalContent && type !== 'png') {
        setError('Content is empty. Please paste some content first.');
        setLoading(false);
        return;
      }

      await createFile(finalPath, finalContent, contentType);
      onCreated();
      onClose();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Failed to create file');
    } finally {
      setLoading(false);
    }
  }, [detectedType, fileName, currentPath, rawContent, onCreated, onClose]);

  // ── Render helpers ──────────────────────────────────────────────────

  const isPng = detectedType === 'png';
  const imagePreview =
    isPng && rawContent.startsWith('data:image/png;base64,')
      ? rawContent
      : isPng && /^iVBORw0KGgo/.test(rawContent.trim())
        ? `data:image/png;base64,${rawContent.trim()}`
        : null;

  return (
    <div className="clip-dialog-overlay" onClick={onClose}>
      <div className="clip-dialog" onClick={(e) => e.stopPropagation()}>
          <div className="clip-dialog-header">
            <span>Create File from Clipboard</span>
            <button
              className="favorite-item-remove"
              style={{ opacity: 1, fontSize: 18 }}
              onClick={onClose}
            >
              &times;
            </button>
          </div>
          <div className="clip-dialog-body">
            {/* Detected type badge */}
            <div className="clip-dialog-row">
              <label className="clip-dialog-label">Detected Type</label>
              <div
                style={{
                  display: 'inline-block',
                  padding: '6px 12px',
                  borderRadius: 4,
                  background: '#e5f0ff',
                  color: '#0078d4',
                  fontSize: 13,
                  fontWeight: 500,
                }}
              >
                {detectedType
                  ? `${FILE_TYPE_CONFIG[detectedType].label} (.${FILE_TYPE_CONFIG[detectedType].ext})`
                  : 'Detecting clipboard...'}
              </div>
            </div>

            {/* File name — editable */}
            <div className="clip-dialog-row">
              <label className="clip-dialog-label">File Name</label>
              <input
                className="clip-dialog-input"
                value={fileName}
                onChange={(e) => {
                  autoFilledRef.current = false;
                  setFileName(e.target.value);
                }}
                placeholder="untitled"
                autoFocus
              />
            </div>

            {/* Content — read-only preview */}
            <div className="clip-dialog-row">
              <label className="clip-dialog-label">
                Content {detectedType ? '(read-only preview)' : ''}
              </label>
              {imagePreview ? (
                <img
                  src={imagePreview}
                  alt="Clipboard preview"
                  style={{
                    maxWidth: '100%',
                    maxHeight: 240,
                    border: '1px solid #e0e0e0',
                    borderRadius: 4,
                    display: 'block',
                  }}
                />
              ) : (
                <pre
                  className="clip-dialog-content-preview"
                >
                  {rawContent || '(clipboard is empty — paste content manually)'}
                </pre>
              )}
            </div>

            {error && (
              <div style={{ color: '#d13438', fontSize: 13, marginBottom: 12 }}>
                  {error}
                </div>
            )}
            <div style={{ fontSize: 12, color: '#666', marginBottom: 12 }}>
              Will be created at:{' '}
              <strong>
                {currentPath === '.' || currentPath === ''
                  ? '/' + fileName
                  : `${currentPath}/${fileName}`}
              </strong>
            </div>
          </div>
          <div className="clip-dialog-footer">
            <button className="btn btn-secondary" onClick={onClose} disabled={loading}>
              Cancel
            </button>
            <button className="btn btn-primary" onClick={handleCreate} disabled={loading}>
              {loading ? 'Creating...' : 'Create File'}
            </button>
          </div>
        </div>
    </div>
  );
}
