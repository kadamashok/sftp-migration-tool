import { app, BrowserWindow, dialog, ipcMain, type OpenDialogOptions, type SaveDialogOptions } from 'electron';
import fs from 'node:fs/promises';
import path from 'node:path';
import { Client, type SFTPWrapper } from 'ssh2';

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

interface ListDirPayload {
  path: string;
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

interface SftpAttrs {
  size?: number;
  mtime?: number;
  isDirectory?: () => boolean;
  isSymbolicLink?: () => boolean;
}

interface SftpRawEntry {
  filename?: string;
  attrs?: SftpAttrs;
}

interface RemoteFileItem {
  remotePath: string;
  relativePath: string;
}

interface LocalFileItem {
  localPath: string;
  relativePath: string;
}

const isDev = !app.isPackaged;
let mainWindowRef: BrowserWindow | null = null;
let sftpClient: Client | null = null;
let sftpSession: SFTPWrapper | null = null;

const createWindow = (): void => {
  const mainWindow = new BrowserWindow({
    width: 1000,
    height: 720,
    minWidth: 900,
    minHeight: 640,
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false
    }
  });

  mainWindowRef = mainWindow;

  mainWindow.on('closed', () => {
    if (mainWindowRef === mainWindow) {
      mainWindowRef = null;
    }
  });

  if (isDev) {
    const devServerUrl = process.env.VITE_DEV_SERVER_URL ?? 'http://localhost:5173';
    mainWindow.loadURL(devServerUrl);
    mainWindow.webContents.openDevTools({ mode: 'detach' });
    return;
  }

  mainWindow.loadFile(path.join(__dirname, '../dist/index.html'));
};

const broadcastTransferProgress = (progress: TransferProgress): void => {
  BrowserWindow.getAllWindows().forEach((windowInstance) => {
    windowInstance.webContents.send('sftp:transferProgress', progress);
  });
};

const broadcastFolderProgress = (progress: FolderProgress): void => {
  BrowserWindow.getAllWindows().forEach((windowInstance) => {
    windowInstance.webContents.send('sftp:folderProgress', progress);
  });
};

ipcMain.on('sftp:transferProgress', (_event, progress: TransferProgress) => {
  broadcastTransferProgress(progress);
});

ipcMain.on('sftp:folderProgress', (_event, progress: FolderProgress) => {
  broadcastFolderProgress(progress);
});

const emitTransferProgress = (progress: TransferProgress): void => {
  ipcMain.emit('sftp:transferProgress', undefined as unknown as Electron.IpcMainEvent, progress);
};

const emitFolderProgress = (progress: FolderProgress): void => {
  ipcMain.emit('sftp:folderProgress', undefined as unknown as Electron.IpcMainEvent, progress);
};

const disconnectClient = (): void => {
  if (sftpClient) {
    sftpClient.end();
    sftpClient = null;
  }

  sftpSession = null;
};

const validateConfig = (config: SftpConfig): string | null => {
  if (!config.host.trim()) {
    return 'Host is required.';
  }

  if (!Number.isInteger(config.port) || config.port <= 0 || config.port > 65535) {
    return 'Port must be a valid number between 1 and 65535.';
  }

  if (!config.username.trim()) {
    return 'Username is required.';
  }

  if (!config.password) {
    return 'Password is required.';
  }

  return null;
};

const normalizeEntryType = (entry: SftpRawEntry): EntryType => {
  if (entry.attrs?.isDirectory?.()) {
    return 'directory';
  }

  if (entry.attrs?.isSymbolicLink?.()) {
    return 'symlink';
  }

  return 'file';
};

const normalizeEntry = (entry: SftpRawEntry): DirectoryEntry => {
  return {
    name: entry.filename ?? '',
    type: normalizeEntryType(entry),
    size: Number(entry.attrs?.size ?? 0),
    modifiedTime: Number(entry.attrs?.mtime ?? 0)
  };
};

const mapSftpError = (error: unknown): string => {
  const rawCode = (error as { code?: unknown } | null)?.code;
  const code = typeof rawCode === 'number' ? rawCode : Number.NaN;
  const message = error instanceof Error ? error.message : 'SFTP operation failed.';
  const normalizedMessage = message.toLowerCase();

  if (code === 3 || normalizedMessage.includes('permission denied')) {
    return 'Permission denied.';
  }

  if (code === 2 || normalizedMessage.includes('no such file') || normalizedMessage.includes('not found')) {
    return 'Invalid path or file not found.';
  }

  if (normalizedMessage.includes('unexpected end') || normalizedMessage.includes('connection lost')) {
    return 'Transfer interrupted.';
  }

  return message;
};

const ensureSftpSession = (): { ok: true; sftp: SFTPWrapper } | { ok: false; message: string } => {
  if (!sftpClient || !sftpSession) {
    return { ok: false, message: 'No active SFTP connection. Please connect first.' };
  }

  return { ok: true, sftp: sftpSession };
};

const readdirAsync = (sftp: SFTPWrapper, remotePath: string): Promise<SftpRawEntry[]> => {
  return new Promise<SftpRawEntry[]>((resolve, reject) => {
    sftp.readdir(remotePath, (error, list) => {
      if (error) {
        reject(error);
        return;
      }

      resolve((list ?? []) as SftpRawEntry[]);
    });
  });
};

const mkdirAsync = (sftp: SFTPWrapper, remotePath: string): Promise<void> => {
  return new Promise<void>((resolve, reject) => {
    sftp.mkdir(remotePath, (error) => {
      if (error) {
        reject(error);
        return;
      }

      resolve();
    });
  });
};

const ensureRemoteDirectoryRecursive = async (sftp: SFTPWrapper, remoteDirectoryPath: string): Promise<void> => {
  const normalized = remoteDirectoryPath.replace(/\\/g, '/').trim();
  if (!normalized || normalized === '.') {
    return;
  }

  const isAbsolute = normalized.startsWith('/');
  const segments = normalized.split('/').filter(Boolean);

  if (segments.length === 0) {
    return;
  }

  let currentPath = isAbsolute ? '/' : '';

  for (const segment of segments) {
    currentPath = currentPath === '/' ? `/${segment}` : currentPath ? `${currentPath}/${segment}` : segment;

    try {
      await mkdirAsync(sftp, currentPath);
    } catch (error) {
      const errorCode = (error as { code?: unknown } | null)?.code;
      const errorMessage = error instanceof Error ? error.message.toLowerCase() : '';
      const alreadyExists =
        errorCode === 4 || errorMessage.includes('failure') || errorMessage.includes('file already exists');

      if (!alreadyExists) {
        throw error;
      }
    }
  }
};

const fastGetAsync = (
  sftp: SFTPWrapper,
  remotePath: string,
  localPath: string,
  transferType: 'download'
): Promise<void> => {
  return new Promise<void>((resolve, reject) => {
    sftp.fastGet(
      remotePath,
      localPath,
      {
        step: (transferred, _chunk, total) => {
          emitTransferProgress({
            type: transferType,
            transferred,
            total
          });
        }
      },
      (error) => {
        if (error) {
          reject(error);
          return;
        }

        resolve();
      }
    );
  });
};

const fastPutAsync = (
  sftp: SFTPWrapper,
  localPath: string,
  remotePath: string,
  transferType: 'upload'
): Promise<void> => {
  return new Promise<void>((resolve, reject) => {
    sftp.fastPut(
      localPath,
      remotePath,
      {
        step: (transferred, _chunk, total) => {
          emitTransferProgress({
            type: transferType,
            transferred,
            total
          });
        }
      },
      (error) => {
        if (error) {
          reject(error);
          return;
        }

        resolve();
      }
    );
  });
};

const collectRemoteFilesRecursive = async (
  sftp: SFTPWrapper,
  remoteRoot: string
): Promise<{ files: RemoteFileItem[]; warnings: string[] }> => {
  const files: RemoteFileItem[] = [];
  const warnings: string[] = [];

  const walk = async (currentRemotePath: string, relativePrefix: string): Promise<void> => {
    const list = await readdirAsync(sftp, currentRemotePath);

    for (const entry of list) {
      const name = entry.filename ?? '';
      if (!name || name === '.' || name === '..') {
        continue;
      }

      const type = normalizeEntryType(entry);
      const childRemotePath = path.posix.join(currentRemotePath, name);
      const childRelativePath = relativePrefix ? path.posix.join(relativePrefix, name) : name;

      if (type === 'symlink') {
        warnings.push(`Skipped symlink: ${childRemotePath}`);
        continue;
      }

      if (type === 'directory') {
        await walk(childRemotePath, childRelativePath);
        continue;
      }

      files.push({
        remotePath: childRemotePath,
        relativePath: childRelativePath
      });
    }
  };

  await walk(remoteRoot, '');
  return { files, warnings };
};

const collectLocalFilesRecursive = async (
  localRoot: string
): Promise<{ files: LocalFileItem[]; warnings: string[] }> => {
  const files: LocalFileItem[] = [];
  const warnings: string[] = [];

  const walk = async (currentLocalPath: string, relativePrefix: string): Promise<void> => {
    const entries = await fs.readdir(currentLocalPath, { withFileTypes: true });

    for (const entry of entries) {
      const name = entry.name;
      const childLocalPath = path.join(currentLocalPath, name);
      const childRelativePath = relativePrefix ? path.posix.join(relativePrefix, name) : name;

      if (entry.isSymbolicLink()) {
        warnings.push(`Skipped symlink: ${childLocalPath}`);
        continue;
      }

      if (entry.isDirectory()) {
        await walk(childLocalPath, childRelativePath);
        continue;
      }

      if (entry.isFile()) {
        files.push({
          localPath: childLocalPath,
          relativePath: childRelativePath
        });
      }
    }
  };

  await walk(localRoot, '');
  return { files, warnings };
};

ipcMain.handle('sftp:connect', async (_event, config: SftpConfig): Promise<SftpResponse> => {
  const validationError = validateConfig(config);
  if (validationError) {
    return { success: false, message: validationError };
  }

  disconnectClient();

  return new Promise<SftpResponse>((resolve) => {
    const client = new Client();
    let settled = false;

    const finish = (response: SftpResponse): void => {
      if (settled) {
        return;
      }

      settled = true;
      resolve(response);
    };

    const timeout = setTimeout(() => {
      client.end();
      finish({ success: false, message: 'Connection timed out.' });
    }, 15000);

    client.on('ready', () => {
      client.sftp((error, sftp) => {
        clearTimeout(timeout);

        if (error || !sftp) {
          client.end();
          finish({ success: false, message: `SFTP handshake failed: ${error?.message ?? 'Unknown error.'}` });
          return;
        }

        sftpClient = client;
        sftpSession = sftp;
        finish({ success: true, message: 'SFTP connection established successfully.' });
      });
    });

    client.on('error', (error: Error) => {
      clearTimeout(timeout);
      if (sftpClient === client) {
        sftpClient = null;
        sftpSession = null;
      }

      finish({ success: false, message: `Connection failed: ${error.message}` });
    });

    client.on('close', () => {
      clearTimeout(timeout);
      if (sftpClient === client) {
        sftpClient = null;
        sftpSession = null;
      }
    });

    try {
      client.connect({
        host: config.host,
        port: config.port,
        username: config.username,
        password: config.password,
        readyTimeout: 15000
      });
    } catch (error) {
      clearTimeout(timeout);
      const message = error instanceof Error ? error.message : 'Unknown connection error.';
      finish({ success: false, message: `Connection failed: ${message}` });
    }
  });
});

ipcMain.handle('sftp:disconnect', async (): Promise<SftpResponse> => {
  if (!sftpClient) {
    return { success: true, message: 'No active SFTP connection.' };
  }

  disconnectClient();
  return { success: true, message: 'SFTP disconnected successfully.' };
});

ipcMain.handle('sftp:listDir', async (_event, payload: ListDirPayload): Promise<ListDirectoryResponse> => {
  const session = ensureSftpSession();
  if (!session.ok) {
    return { success: false, message: session.message };
  }

  const directoryPath = payload?.path?.trim() || '.';

  return new Promise<ListDirectoryResponse>((resolve) => {
    session.sftp.readdir(directoryPath, (error, list) => {
      if (error) {
        resolve({
          success: false,
          message: mapSftpError(error)
        });
        return;
      }

      const entries = (list ?? [])
        .map((entry) => normalizeEntry(entry as SftpRawEntry))
        .filter((entry) => entry.name.length > 0)
        .sort((a, b) => {
          if (a.type === b.type) {
            return a.name.localeCompare(b.name);
          }

          if (a.type === 'directory') {
            return -1;
          }

          if (b.type === 'directory') {
            return 1;
          }

          return a.name.localeCompare(b.name);
        });

      resolve({ success: true, entries });
    });
  });
});

ipcMain.handle('sftp:download', async (_event, remotePath: string): Promise<TransferResponse> => {
  const session = ensureSftpSession();
  if (!session.ok) {
    return { success: false, message: session.message };
  }

  const cleanRemotePath = remotePath?.trim();
  if (!cleanRemotePath) {
    return { success: false, message: 'Remote path is required.' };
  }

  const windowInstance = mainWindowRef ?? BrowserWindow.getFocusedWindow() ?? undefined;
  const defaultName = path.posix.basename(cleanRemotePath) || 'downloaded-file';

  const saveOptions: SaveDialogOptions = {
    title: 'Save Remote File',
    defaultPath: defaultName
  };

  const saveResult = windowInstance
    ? await dialog.showSaveDialog(windowInstance, saveOptions)
    : await dialog.showSaveDialog(saveOptions);

  if (saveResult.canceled || !saveResult.filePath) {
    return { success: false, message: 'Download canceled by user.' };
  }

  try {
    await fastGetAsync(session.sftp, cleanRemotePath, saveResult.filePath, 'download');
    return { success: true, message: 'Download completed successfully.' };
  } catch (error) {
    return { success: false, message: mapSftpError(error) };
  }
});

ipcMain.handle('sftp:upload', async (_event, remotePath: string): Promise<TransferResponse> => {
  const session = ensureSftpSession();
  if (!session.ok) {
    return { success: false, message: session.message };
  }

  const targetDirectory = remotePath?.trim() || '.';
  const windowInstance = mainWindowRef ?? BrowserWindow.getFocusedWindow() ?? undefined;

  const openOptions: OpenDialogOptions = {
    title: 'Select Local File to Upload',
    properties: ['openFile']
  };

  const openResult = windowInstance
    ? await dialog.showOpenDialog(windowInstance, openOptions)
    : await dialog.showOpenDialog(openOptions);

  if (openResult.canceled || openResult.filePaths.length === 0) {
    return { success: false, message: 'Upload canceled by user.' };
  }

  const localFilePath = openResult.filePaths[0];
  const remoteFilePath = path.posix.join(targetDirectory, path.basename(localFilePath));

  try {
    await fastPutAsync(session.sftp, localFilePath, remoteFilePath, 'upload');
    return { success: true, message: `Upload completed: ${path.basename(localFilePath)}` };
  } catch (error) {
    return { success: false, message: mapSftpError(error) };
  }
});

ipcMain.handle('sftp:downloadFolder', async (_event, remotePath: string): Promise<TransferResponse> => {
  const session = ensureSftpSession();
  if (!session.ok) {
    return { success: false, message: session.message };
  }

  const remoteRoot = remotePath?.trim();
  if (!remoteRoot) {
    return { success: false, message: 'Remote folder path is required.' };
  }

  const windowInstance = mainWindowRef ?? BrowserWindow.getFocusedWindow() ?? undefined;
  const openOptions: OpenDialogOptions = {
    title: 'Select Local Destination Folder',
    properties: ['openDirectory', 'createDirectory']
  };

  const destinationResult = windowInstance
    ? await dialog.showOpenDialog(windowInstance, openOptions)
    : await dialog.showOpenDialog(openOptions);

  if (destinationResult.canceled || destinationResult.filePaths.length === 0) {
    return { success: false, message: 'Folder download canceled by user.' };
  }

  const localParentDirectory = destinationResult.filePaths[0];
  const remoteFolderName = path.posix.basename(remoteRoot) || 'downloaded-folder';
  const localRoot = path.join(localParentDirectory, remoteFolderName);

  try {
    await fs.mkdir(localRoot, { recursive: true });

    const { files, warnings } = await collectRemoteFilesRecursive(session.sftp, remoteRoot);

    for (let index = 0; index < files.length; index += 1) {
      const file = files[index];
      emitFolderProgress({
        type: 'folder',
        currentFile: file.relativePath,
        fileIndex: index + 1,
        totalFiles: files.length
      });

      const localFilePath = path.join(localRoot, ...file.relativePath.split('/'));
      await fs.mkdir(path.dirname(localFilePath), { recursive: true });
      await fastGetAsync(session.sftp, file.remotePath, localFilePath, 'download');
    }

    const warningSuffix = warnings.length > 0 ? ` (${warnings.length} symlink(s) skipped)` : '';
    return {
      success: true,
      message: `Folder download completed.${warningSuffix}`
    };
  } catch (error) {
    return { success: false, message: mapSftpError(error) };
  }
});

ipcMain.handle('sftp:uploadFolder', async (_event, remoteDirectoryPath: string): Promise<TransferResponse> => {
  const session = ensureSftpSession();
  if (!session.ok) {
    return { success: false, message: session.message };
  }

  const targetRemoteDirectory = remoteDirectoryPath?.trim() || '.';
  const windowInstance = mainWindowRef ?? BrowserWindow.getFocusedWindow() ?? undefined;
  const openOptions: OpenDialogOptions = {
    title: 'Select Local Folder to Upload',
    properties: ['openDirectory']
  };

  const folderResult = windowInstance
    ? await dialog.showOpenDialog(windowInstance, openOptions)
    : await dialog.showOpenDialog(openOptions);

  if (folderResult.canceled || folderResult.filePaths.length === 0) {
    return { success: false, message: 'Folder upload canceled by user.' };
  }

  const localRoot = folderResult.filePaths[0];
  const folderName = path.basename(localRoot);
  const remoteRoot = path.posix.join(targetRemoteDirectory, folderName);

  try {
    await ensureRemoteDirectoryRecursive(session.sftp, remoteRoot);

    const { files, warnings } = await collectLocalFilesRecursive(localRoot);

    for (let index = 0; index < files.length; index += 1) {
      const file = files[index];
      emitFolderProgress({
        type: 'folder',
        currentFile: file.relativePath,
        fileIndex: index + 1,
        totalFiles: files.length
      });

      const remoteFilePath = path.posix.join(remoteRoot, file.relativePath);
      const remoteParent = path.posix.dirname(remoteFilePath);
      await ensureRemoteDirectoryRecursive(session.sftp, remoteParent);
      await fastPutAsync(session.sftp, file.localPath, remoteFilePath, 'upload');
    }

    const warningSuffix = warnings.length > 0 ? ` (${warnings.length} symlink(s) skipped)` : '';
    return {
      success: true,
      message: `Folder upload completed.${warningSuffix}`
    };
  } catch (error) {
    const mapped = mapSftpError(error);
    if (mapped.toLowerCase().includes('failure')) {
      return { success: false, message: `Directory creation failure: ${mapped}` };
    }

    return { success: false, message: mapped };
  }
});

app.whenReady().then(() => {
  createWindow();

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) {
      createWindow();
    }
  });
});

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') {
    app.quit();
  }
});

app.on('before-quit', () => {
  disconnectClient();
});