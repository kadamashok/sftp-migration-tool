"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
const electron_1 = require("electron");
const promises_1 = __importDefault(require("node:fs/promises"));
const node_path_1 = __importDefault(require("node:path"));
const ssh2_1 = require("ssh2");
const isDev = !electron_1.app.isPackaged;
let mainWindowRef = null;
let sftpClient = null;
let sftpSession = null;
const createWindow = () => {
    const mainWindow = new electron_1.BrowserWindow({
        width: 1000,
        height: 720,
        minWidth: 900,
        minHeight: 640,
        webPreferences: {
            preload: node_path_1.default.join(__dirname, 'preload.js'),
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
    mainWindow.loadFile(node_path_1.default.join(__dirname, '../dist/index.html'));
};
const broadcastTransferProgress = (progress) => {
    electron_1.BrowserWindow.getAllWindows().forEach((windowInstance) => {
        windowInstance.webContents.send('sftp:transferProgress', progress);
    });
};
const broadcastFolderProgress = (progress) => {
    electron_1.BrowserWindow.getAllWindows().forEach((windowInstance) => {
        windowInstance.webContents.send('sftp:folderProgress', progress);
    });
};
electron_1.ipcMain.on('sftp:transferProgress', (_event, progress) => {
    broadcastTransferProgress(progress);
});
electron_1.ipcMain.on('sftp:folderProgress', (_event, progress) => {
    broadcastFolderProgress(progress);
});
const emitTransferProgress = (progress) => {
    electron_1.ipcMain.emit('sftp:transferProgress', undefined, progress);
};
const emitFolderProgress = (progress) => {
    electron_1.ipcMain.emit('sftp:folderProgress', undefined, progress);
};
const disconnectClient = () => {
    if (sftpClient) {
        sftpClient.end();
        sftpClient = null;
    }
    sftpSession = null;
};
const validateConfig = (config) => {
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
const normalizeEntryType = (entry) => {
    if (entry.attrs?.isDirectory?.()) {
        return 'directory';
    }
    if (entry.attrs?.isSymbolicLink?.()) {
        return 'symlink';
    }
    return 'file';
};
const normalizeEntry = (entry) => {
    return {
        name: entry.filename ?? '',
        type: normalizeEntryType(entry),
        size: Number(entry.attrs?.size ?? 0),
        modifiedTime: Number(entry.attrs?.mtime ?? 0)
    };
};
const mapSftpError = (error) => {
    const rawCode = error?.code;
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
const ensureSftpSession = () => {
    if (!sftpClient || !sftpSession) {
        return { ok: false, message: 'No active SFTP connection. Please connect first.' };
    }
    return { ok: true, sftp: sftpSession };
};
const readdirAsync = (sftp, remotePath) => {
    return new Promise((resolve, reject) => {
        sftp.readdir(remotePath, (error, list) => {
            if (error) {
                reject(error);
                return;
            }
            resolve((list ?? []));
        });
    });
};
const mkdirAsync = (sftp, remotePath) => {
    return new Promise((resolve, reject) => {
        sftp.mkdir(remotePath, (error) => {
            if (error) {
                reject(error);
                return;
            }
            resolve();
        });
    });
};
const ensureRemoteDirectoryRecursive = async (sftp, remoteDirectoryPath) => {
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
        }
        catch (error) {
            const errorCode = error?.code;
            const errorMessage = error instanceof Error ? error.message.toLowerCase() : '';
            const alreadyExists = errorCode === 4 || errorMessage.includes('failure') || errorMessage.includes('file already exists');
            if (!alreadyExists) {
                throw error;
            }
        }
    }
};
const fastGetAsync = (sftp, remotePath, localPath, transferType) => {
    return new Promise((resolve, reject) => {
        sftp.fastGet(remotePath, localPath, {
            step: (transferred, _chunk, total) => {
                emitTransferProgress({
                    type: transferType,
                    transferred,
                    total
                });
            }
        }, (error) => {
            if (error) {
                reject(error);
                return;
            }
            resolve();
        });
    });
};
const fastPutAsync = (sftp, localPath, remotePath, transferType) => {
    return new Promise((resolve, reject) => {
        sftp.fastPut(localPath, remotePath, {
            step: (transferred, _chunk, total) => {
                emitTransferProgress({
                    type: transferType,
                    transferred,
                    total
                });
            }
        }, (error) => {
            if (error) {
                reject(error);
                return;
            }
            resolve();
        });
    });
};
const collectRemoteFilesRecursive = async (sftp, remoteRoot) => {
    const files = [];
    const warnings = [];
    const walk = async (currentRemotePath, relativePrefix) => {
        const list = await readdirAsync(sftp, currentRemotePath);
        for (const entry of list) {
            const name = entry.filename ?? '';
            if (!name || name === '.' || name === '..') {
                continue;
            }
            const type = normalizeEntryType(entry);
            const childRemotePath = node_path_1.default.posix.join(currentRemotePath, name);
            const childRelativePath = relativePrefix ? node_path_1.default.posix.join(relativePrefix, name) : name;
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
const collectLocalFilesRecursive = async (localRoot) => {
    const files = [];
    const warnings = [];
    const walk = async (currentLocalPath, relativePrefix) => {
        const entries = await promises_1.default.readdir(currentLocalPath, { withFileTypes: true });
        for (const entry of entries) {
            const name = entry.name;
            const childLocalPath = node_path_1.default.join(currentLocalPath, name);
            const childRelativePath = relativePrefix ? node_path_1.default.posix.join(relativePrefix, name) : name;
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
electron_1.ipcMain.handle('sftp:connect', async (_event, config) => {
    const validationError = validateConfig(config);
    if (validationError) {
        return { success: false, message: validationError };
    }
    disconnectClient();
    return new Promise((resolve) => {
        const client = new ssh2_1.Client();
        let settled = false;
        const finish = (response) => {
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
        client.on('error', (error) => {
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
        }
        catch (error) {
            clearTimeout(timeout);
            const message = error instanceof Error ? error.message : 'Unknown connection error.';
            finish({ success: false, message: `Connection failed: ${message}` });
        }
    });
});
electron_1.ipcMain.handle('sftp:disconnect', async () => {
    if (!sftpClient) {
        return { success: true, message: 'No active SFTP connection.' };
    }
    disconnectClient();
    return { success: true, message: 'SFTP disconnected successfully.' };
});
electron_1.ipcMain.handle('sftp:listDir', async (_event, payload) => {
    const session = ensureSftpSession();
    if (!session.ok) {
        return { success: false, message: session.message };
    }
    const directoryPath = payload?.path?.trim() || '.';
    return new Promise((resolve) => {
        session.sftp.readdir(directoryPath, (error, list) => {
            if (error) {
                resolve({
                    success: false,
                    message: mapSftpError(error)
                });
                return;
            }
            const entries = (list ?? [])
                .map((entry) => normalizeEntry(entry))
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
electron_1.ipcMain.handle('sftp:download', async (_event, remotePath) => {
    const session = ensureSftpSession();
    if (!session.ok) {
        return { success: false, message: session.message };
    }
    const cleanRemotePath = remotePath?.trim();
    if (!cleanRemotePath) {
        return { success: false, message: 'Remote path is required.' };
    }
    const windowInstance = mainWindowRef ?? electron_1.BrowserWindow.getFocusedWindow() ?? undefined;
    const defaultName = node_path_1.default.posix.basename(cleanRemotePath) || 'downloaded-file';
    const saveOptions = {
        title: 'Save Remote File',
        defaultPath: defaultName
    };
    const saveResult = windowInstance
        ? await electron_1.dialog.showSaveDialog(windowInstance, saveOptions)
        : await electron_1.dialog.showSaveDialog(saveOptions);
    if (saveResult.canceled || !saveResult.filePath) {
        return { success: false, message: 'Download canceled by user.' };
    }
    try {
        await fastGetAsync(session.sftp, cleanRemotePath, saveResult.filePath, 'download');
        return { success: true, message: 'Download completed successfully.' };
    }
    catch (error) {
        return { success: false, message: mapSftpError(error) };
    }
});
electron_1.ipcMain.handle('sftp:upload', async (_event, remotePath) => {
    const session = ensureSftpSession();
    if (!session.ok) {
        return { success: false, message: session.message };
    }
    const targetDirectory = remotePath?.trim() || '.';
    const windowInstance = mainWindowRef ?? electron_1.BrowserWindow.getFocusedWindow() ?? undefined;
    const openOptions = {
        title: 'Select Local File to Upload',
        properties: ['openFile']
    };
    const openResult = windowInstance
        ? await electron_1.dialog.showOpenDialog(windowInstance, openOptions)
        : await electron_1.dialog.showOpenDialog(openOptions);
    if (openResult.canceled || openResult.filePaths.length === 0) {
        return { success: false, message: 'Upload canceled by user.' };
    }
    const localFilePath = openResult.filePaths[0];
    const remoteFilePath = node_path_1.default.posix.join(targetDirectory, node_path_1.default.basename(localFilePath));
    try {
        await fastPutAsync(session.sftp, localFilePath, remoteFilePath, 'upload');
        return { success: true, message: `Upload completed: ${node_path_1.default.basename(localFilePath)}` };
    }
    catch (error) {
        return { success: false, message: mapSftpError(error) };
    }
});
electron_1.ipcMain.handle('sftp:downloadFolder', async (_event, remotePath) => {
    const session = ensureSftpSession();
    if (!session.ok) {
        return { success: false, message: session.message };
    }
    const remoteRoot = remotePath?.trim();
    if (!remoteRoot) {
        return { success: false, message: 'Remote folder path is required.' };
    }
    const windowInstance = mainWindowRef ?? electron_1.BrowserWindow.getFocusedWindow() ?? undefined;
    const openOptions = {
        title: 'Select Local Destination Folder',
        properties: ['openDirectory', 'createDirectory']
    };
    const destinationResult = windowInstance
        ? await electron_1.dialog.showOpenDialog(windowInstance, openOptions)
        : await electron_1.dialog.showOpenDialog(openOptions);
    if (destinationResult.canceled || destinationResult.filePaths.length === 0) {
        return { success: false, message: 'Folder download canceled by user.' };
    }
    const localParentDirectory = destinationResult.filePaths[0];
    const remoteFolderName = node_path_1.default.posix.basename(remoteRoot) || 'downloaded-folder';
    const localRoot = node_path_1.default.join(localParentDirectory, remoteFolderName);
    try {
        await promises_1.default.mkdir(localRoot, { recursive: true });
        const { files, warnings } = await collectRemoteFilesRecursive(session.sftp, remoteRoot);
        for (let index = 0; index < files.length; index += 1) {
            const file = files[index];
            emitFolderProgress({
                type: 'folder',
                currentFile: file.relativePath,
                fileIndex: index + 1,
                totalFiles: files.length
            });
            const localFilePath = node_path_1.default.join(localRoot, ...file.relativePath.split('/'));
            await promises_1.default.mkdir(node_path_1.default.dirname(localFilePath), { recursive: true });
            await fastGetAsync(session.sftp, file.remotePath, localFilePath, 'download');
        }
        const warningSuffix = warnings.length > 0 ? ` (${warnings.length} symlink(s) skipped)` : '';
        return {
            success: true,
            message: `Folder download completed.${warningSuffix}`
        };
    }
    catch (error) {
        return { success: false, message: mapSftpError(error) };
    }
});
electron_1.ipcMain.handle('sftp:uploadFolder', async (_event, remoteDirectoryPath) => {
    const session = ensureSftpSession();
    if (!session.ok) {
        return { success: false, message: session.message };
    }
    const targetRemoteDirectory = remoteDirectoryPath?.trim() || '.';
    const windowInstance = mainWindowRef ?? electron_1.BrowserWindow.getFocusedWindow() ?? undefined;
    const openOptions = {
        title: 'Select Local Folder to Upload',
        properties: ['openDirectory']
    };
    const folderResult = windowInstance
        ? await electron_1.dialog.showOpenDialog(windowInstance, openOptions)
        : await electron_1.dialog.showOpenDialog(openOptions);
    if (folderResult.canceled || folderResult.filePaths.length === 0) {
        return { success: false, message: 'Folder upload canceled by user.' };
    }
    const localRoot = folderResult.filePaths[0];
    const folderName = node_path_1.default.basename(localRoot);
    const remoteRoot = node_path_1.default.posix.join(targetRemoteDirectory, folderName);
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
            const remoteFilePath = node_path_1.default.posix.join(remoteRoot, file.relativePath);
            const remoteParent = node_path_1.default.posix.dirname(remoteFilePath);
            await ensureRemoteDirectoryRecursive(session.sftp, remoteParent);
            await fastPutAsync(session.sftp, file.localPath, remoteFilePath, 'upload');
        }
        const warningSuffix = warnings.length > 0 ? ` (${warnings.length} symlink(s) skipped)` : '';
        return {
            success: true,
            message: `Folder upload completed.${warningSuffix}`
        };
    }
    catch (error) {
        const mapped = mapSftpError(error);
        if (mapped.toLowerCase().includes('failure')) {
            return { success: false, message: `Directory creation failure: ${mapped}` };
        }
        return { success: false, message: mapped };
    }
});
electron_1.app.whenReady().then(() => {
    createWindow();
    electron_1.app.on('activate', () => {
        if (electron_1.BrowserWindow.getAllWindows().length === 0) {
            createWindow();
        }
    });
});
electron_1.app.on('window-all-closed', () => {
    if (process.platform !== 'darwin') {
        electron_1.app.quit();
    }
});
electron_1.app.on('before-quit', () => {
    disconnectClient();
});
