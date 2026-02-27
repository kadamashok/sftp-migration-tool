import { contextBridge, ipcRenderer } from 'electron';

interface SftpConfig {
  host: string;
  port: number;
  username: string;
  password: string;
}

interface SftpResponse {
  success: boolean;
  message: string;
}

type EntryType = 'file' | 'directory' | 'symlink';

interface DirectoryEntry {
  name: string;
  type: EntryType;
  size: number;
  modifiedTime: number;
}

interface ListDirectoryResponse {
  success: boolean;
  message?: string;
  entries?: DirectoryEntry[];
}

interface TransferResponse {
  success: boolean;
  message?: string;
}

interface TransferProgress {
  type: 'upload' | 'download';
  transferred: number;
  total: number;
}

interface FolderProgress {
  type: 'folder';
  currentFile: string;
  fileIndex: number;
  totalFiles: number;
}

contextBridge.exposeInMainWorld('electronAPI', {
  connectSftp: (config: SftpConfig): Promise<SftpResponse> => ipcRenderer.invoke('sftp:connect', config),
  disconnectSftp: (): Promise<SftpResponse> => ipcRenderer.invoke('sftp:disconnect'),
  listDirectory: (directoryPath: string): Promise<ListDirectoryResponse> =>
    ipcRenderer.invoke('sftp:listDir', { path: directoryPath }),
  downloadFile: (remotePath: string): Promise<TransferResponse> => ipcRenderer.invoke('sftp:download', remotePath),
  uploadFile: (remotePath: string): Promise<TransferResponse> => ipcRenderer.invoke('sftp:upload', remotePath),
  downloadFolder: (remotePath: string): Promise<TransferResponse> => ipcRenderer.invoke('sftp:downloadFolder', remotePath),
  uploadFolder: (remoteDirectoryPath: string): Promise<TransferResponse> =>
    ipcRenderer.invoke('sftp:uploadFolder', remoteDirectoryPath),
  onTransferProgress: (callback: (progress: TransferProgress) => void): (() => void) => {
    const listener = (_event: Electron.IpcRendererEvent, progress: TransferProgress): void => {
      callback(progress);
    };

    ipcRenderer.on('sftp:transferProgress', listener);

    return () => {
      ipcRenderer.removeListener('sftp:transferProgress', listener);
    };
  },
  onFolderProgress: (callback: (progress: FolderProgress) => void): (() => void) => {
    const listener = (_event: Electron.IpcRendererEvent, progress: FolderProgress): void => {
      callback(progress);
    };

    ipcRenderer.on('sftp:folderProgress', listener);

    return () => {
      ipcRenderer.removeListener('sftp:folderProgress', listener);
    };
  }
});