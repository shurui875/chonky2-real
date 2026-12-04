export interface FileEntry {
  name: string;
  path: string;
  is_dir: boolean;
  size: number;
  modified: string;
  extension: string | null;
}

export interface FileData {
  id: string;
  name: string;
  ext?: string;
  isDir?: boolean;
  isHidden?: boolean;
  openable?: boolean;
  size?: number;
  modDate?: string;
  childrenCount?: number;
  icon?: string;
  path?: string;
  [key: string]: any;
}

export type FileArray = (FileData | null)[];

export interface FavoriteItem {
  id: string;
  name: string;
  path: string;
}

export interface RootInfo {
  root: string;
  root_name: string;
}

export interface ReadFileResponse {
  name: string;
  path: string;
  content: string;
  is_base64: boolean;
  mime_type: string;
  size: number;
}
