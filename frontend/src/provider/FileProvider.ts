import type { FileEntry, RootInfo, ReadFileResponse } from '../types';

const API_BASE = '/api';

async function handleResponse<T>(res: Response): Promise<T> {
  if (!res.ok) {
    const body = await res.json().catch(() => ({ error: res.statusText }));
    throw new Error(body.error || `HTTP ${res.status}`);
  }
  return res.json() as Promise<T>;
}

export async function fetchRoot(): Promise<RootInfo> {
  const res = await fetch(`${API_BASE}/root`);
  return handleResponse(res);
}

export async function listDirectory(path: string): Promise<FileEntry[]> {
  const res = await fetch(`${API_BASE}/list?path=${encodeURIComponent(path)}`);
  return handleResponse(res);
}

export async function mkdir(path: string): Promise<void> {
  await fetch(`${API_BASE}/mkdir`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ path }),
  });
}

export async function createFile(
  path: string,
  content: string,
  contentType: 'text' | 'base64' = 'text'
): Promise<void> {
  await fetch(`${API_BASE}/create-file`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ path, content, content_type: contentType }),
  });
}

export async function writeFile(
  path: string,
  content: string,
  contentType: 'text' | 'base64' = 'text'
): Promise<void> {
  await fetch(`${API_BASE}/write`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ path, content, content_type: contentType }),
  });
}

export async function readFile(path: string): Promise<ReadFileResponse> {
  const res = await fetch(`${API_BASE}/read?path=${encodeURIComponent(path)}`);
  return handleResponse(res);
}

export async function deleteEntry(path: string): Promise<void> {
  await fetch(`${API_BASE}/delete`, {
    method: 'DELETE',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ path }),
  });
}

export async function renameEntry(from: string, to: string): Promise<void> {
  await fetch(`${API_BASE}/rename`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ from, to }),
  });
}

export async function uploadFiles(
  files: File[],
  targetPath: string
): Promise<{ uploaded: { name: string; path: string; size: number }[] }> {
  const formData = new FormData();
  for (const file of files) {
    formData.append('file', file, file.name);
  }
  formData.append('target', targetPath);
  const res = await fetch(`${API_BASE}/upload`, {
    method: 'POST',
    body: formData,
  });
  return handleResponse(res);
}

export function getFileIconName(entry: FileEntry): string {
  if (entry.is_dir) return 'folder';
  if (entry.extension) {
    const ext = entry.extension.toLowerCase();
    const iconMap: Record<string, string> = {
      png: 'fileImage', jpg: 'fileImage', jpeg: 'fileImage', gif: 'fileImage',
      svg: 'fileImage', webp: 'fileImage', bmp: 'fileImage',
      md: 'markdown', markdown: 'markdown',
      yaml: 'yaml', yml: 'yaml',
      json: 'code',
      txt: 'fileText', text: 'fileText',
      js: 'code', ts: 'code', tsx: 'code', jsx: 'code',
      py: 'code', rs: 'code', go: 'code', java: 'code',
      html: 'code', css: 'code', xml: 'code',
      pdf: 'filePDF', zip: 'fileZip', tar: 'fileZip', gz: 'fileZip',
      mp4: 'fileVideo', mkv: 'fileVideo', avi: 'fileVideo',
      mp3: 'fileAudio', wav: 'fileAudio', flac: 'fileAudio',
    };
    return iconMap[ext] || 'file';
  }
  return 'file';
}
