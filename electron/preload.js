"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
const electron_1 = require("electron");
electron_1.contextBridge.exposeInMainWorld('electronAPI', {
    connectSftp: (config) => electron_1.ipcRenderer.invoke('sftp:connect', config),
    disconnectSftp: () => electron_1.ipcRenderer.invoke('sftp:disconnect'),
    listDirectory: (directoryPath) => electron_1.ipcRenderer.invoke('sftp:listDir', { path: directoryPath }),
    downloadFile: (remotePath) => electron_1.ipcRenderer.invoke('sftp:download', remotePath),
    uploadFile: (remotePath) => electron_1.ipcRenderer.invoke('sftp:upload', remotePath),
    downloadFolder: (remotePath) => electron_1.ipcRenderer.invoke('sftp:downloadFolder', remotePath),
    uploadFolder: (remoteDirectoryPath) => electron_1.ipcRenderer.invoke('sftp:uploadFolder', remoteDirectoryPath),
    onTransferProgress: (callback) => {
        const listener = (_event, progress) => {
            callback(progress);
        };
        electron_1.ipcRenderer.on('sftp:transferProgress', listener);
        return () => {
            electron_1.ipcRenderer.removeListener('sftp:transferProgress', listener);
        };
    },
    onFolderProgress: (callback) => {
        const listener = (_event, progress) => {
            callback(progress);
        };
        electron_1.ipcRenderer.on('sftp:folderProgress', listener);
        return () => {
            electron_1.ipcRenderer.removeListener('sftp:folderProgress', listener);
        };
    }
});
