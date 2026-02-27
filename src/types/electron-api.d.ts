export interface SftpConfig {
  host: string;
  port: number;
  username: string;
  password: string;
}

export interface SftpResponse {
  success: boolean;
  message: string;
}

export type EntryType = 'file' | 'directory' | 'symlink';

export interface DirectoryEntry {
  name: string;
  type: EntryType;
  size: number;
  modifiedTime: number;
}

export interface ListDirectoryResponse {
  success: boolean;
  message?: string;
  entries?: DirectoryEntry[];
}

export interface TransferResponse {
  success: boolean;
  message?: string;
}

export interface TransferProgress {
  type: 'upload' | 'download';
  transferred: number;
  total: number;
}

export interface FolderProgress {
  type: 'folder';
  currentFile: string;
  fileIndex: number;
  totalFiles: number;
}

export interface ElectronAPI {
  connectSftp: (config: SftpConfig) => Promise<SftpResponse>;
  disconnectSftp: () => Promise<SftpResponse>;
  listDirectory: (directoryPath: string) => Promise<ListDirectoryResponse>;
  downloadFile: (remotePath: string) => Promise<TransferResponse>;
  uploadFile: (remotePath: string) => Promise<TransferResponse>;
  downloadFolder: (remotePath: string) => Promise<TransferResponse>;
  uploadFolder: (remoteDirectoryPath: string) => Promise<TransferResponse>;
  onTransferProgress: (callback: (progress: TransferProgress) => void) => () => void;
  onFolderProgress: (callback: (progress: FolderProgress) => void) => () => void;
}

declare global {
  interface Window {
    electronAPI: ElectronAPI;
  }
}

export {};