# SFTP Migration Tool

Electron desktop application for connecting to SFTP servers, browsing remote directories, and transferring files/folders.

## Overview

This project is built with Electron + Vite + React + TypeScript and uses `ssh2` in the Electron main process for all SFTP operations.

Current capabilities:

- Connect / disconnect SFTP session
- Browse remote directories recursively (UI navigation)
- Download single file
- Upload single file
- Download folder recursively
- Upload folder recursively
- Real-time transfer progress and folder-level progress

## Tech Stack

- Electron
- Vite
- React
- TypeScript
- ssh2

## Security Model

- `contextIsolation: true`
- `nodeIntegration: false`
- Renderer has no direct Node.js/fs access
- All SFTP + filesystem I/O happens in `electron/main.ts`
- Renderer interacts only through typed preload API (`window.electronAPI`)

## Implemented Features

### 1. Session Management

- `sftp:connect` opens SSH/SFTP session using host, port, username, password
- `sftp:disconnect` closes active session
- Connection/session state managed in Electron main process only

### 2. Directory Listing & Navigation

- `sftp:listDir` lists entries for a remote path
- Entry shape:
  - `name`
  - `type`: `file | directory | symlink`
  - `size`
  - `modifiedTime`
- UI supports:
  - Open folder (click directory name)
  - Up (parent directory)
  - Refresh current directory

### 3. Single File Transfer

- Download uses `sftp.fastGet`
- Upload uses `sftp.fastPut`
- Native dialogs in main process:
  - Download: `showSaveDialog`
  - Upload: `showOpenDialog`

### 4. Recursive Folder Transfer

- Download folder: recursive `readdir` traversal from remote path
- Upload folder: recursive local folder traversal
- Files transferred sequentially (no parallel transfer yet)
- Remote directory creation before upload (`mkdir` recursive strategy)
- Symlinks are skipped and reported as warnings

### 5. Progress Reporting

#### Per-file progress

```ts
{
  type: 'upload' | 'download',
  transferred: number,
  total: number
}
```

#### Folder-level progress

```ts
{
  type: 'folder',
  currentFile: string,
  fileIndex: number,
  totalFiles: number
}
```

UI shows both current file progress and folder queue progress.

## Error Handling

Handled scenarios include:

- No active SFTP session
- Permission denied
- Invalid path / not found
- Transfer interrupted / connection lost
- Directory creation failure during folder upload
- User canceled file/folder dialog

## Project Structure

```text
sftp-migration-tool/
|-- electron/
|   |-- main.ts
|   |-- preload.ts
|   `-- package.json
|-- scripts/
|   `-- run-electron.cjs
|-- src/
|   |-- types/
|   |   `-- electron-api.d.ts
|   |-- App.tsx
|   |-- FileBrowser.tsx
|   |-- Login.tsx
|   `-- main.tsx
|-- index.html
|-- package.json
|-- tsconfig.json
`-- vite.config.ts
```

Generated runtime files after Electron TS build:

- `electron/main.js`
- `electron/preload.js`

## Prerequisites

- Node.js 18+ (Node 20+ recommended)
- npm 9+

## Installation

```bash
npm install
```

## Development Run

```bash
npm run dev
```

This command starts:

1. Vite dev server
2. Electron TypeScript compile (`build:electron`)
3. Electron app window

## Build

```bash
npm run build
npm run build:electron
```

## Run Electron Only

```bash
npm run electron
```

## How To Use

### 1. Connect

In the login form fill:

- Host (server IP/hostname)
- Port (usually `22`)
- Username
- Password

Click **Connect**.

### 2. Browse Remote Files

After successful connection, `FileBrowser` appears.

- Click folder names to enter directories
- Click **Up** to go to parent
- Click **Refresh** to reload

### 3. Download Single File

- In a file row, click **Download**
- Select local destination in save dialog

### 4. Upload Single File

- Navigate to target remote directory
- Click **Upload File**
- Choose local file in open dialog

### 5. Download Folder (Recursive)

- In a directory row, click **Download Folder**
- Choose local destination folder
- App recreates folder structure and downloads files sequentially

### 6. Upload Folder (Recursive)

- Navigate to target remote parent directory
- Click **Upload Folder**
- Choose a local folder
- App creates remote folder tree and uploads files sequentially

### 7. Disconnect

Click **Disconnect** when done.

## UI Behavior During Folder Transfer

- Navigation and folder-sensitive actions are disabled while folder transfer is active
- Progress area shows:
  - current file progress
  - current item index / total items

## Renderer API (Preload)

```ts
window.electronAPI.connectSftp(config)
window.electronAPI.disconnectSftp()
window.electronAPI.listDirectory(path)
window.electronAPI.downloadFile(remotePath)
window.electronAPI.uploadFile(remoteDirectoryPath)
window.electronAPI.downloadFolder(remotePath)
window.electronAPI.uploadFolder(remoteDirectoryPath)
window.electronAPI.onTransferProgress(callback)
window.electronAPI.onFolderProgress(callback)
```

## Current Limitations

Not implemented yet:

- Parallel transfer queue
- Pause/resume/retry
- Conflict resolution policies
- Delete/move/rename operations
- Bulk migration job orchestration

## Troubleshooting

### No active SFTP connection

Reconnect first using login form.

### Permission denied

Your server account lacks access for selected path.

### Invalid path or not found

Verify path exists and you have visibility permissions.

### Folder transfer canceled

This usually means file/folder chooser dialog was closed without selecting a path.

### Environment variable issue (`ELECTRON_RUN_AS_NODE`)

Project uses `scripts/run-electron.cjs`, which clears `ELECTRON_RUN_AS_NODE` before launching Electron.