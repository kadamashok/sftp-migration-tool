# SFTP Migration Tool

Desktop UI scaffold for an SFTP migration workflow, built with:

- Vite
- React
- TypeScript
- Electron

This project currently provides a desktop shell plus a frontend login screen. No backend SFTP logic is implemented yet.

## Current Project Status

Implemented so far:

- Vite + React + TypeScript frontend scaffold
- `Login` screen UI with fields:
  - Host
  - Port
  - Username
  - Password
  - Connect button (UI only)
- Electron integration with:
  - Main process (`electron/main.ts`)
  - Preload script (`electron/preload.ts`)
  - Secure renderer bridge placeholder: `window.electronAPI.ping()`
- Dev workflow where Vite and Electron run together
- Build workflow for frontend and Electron TypeScript

## Project Structure

```text
sftp-migration-tool/
|-- electron/
|   |-- main.ts
|   `-- preload.ts
|-- src/
|   |-- App.tsx
|   |-- Login.tsx
|   `-- main.tsx
|-- index.html
|-- package.json
|-- tsconfig.json
`-- vite.config.ts
```

Note: Electron compiles TypeScript files in-place for runtime entry points:

- `electron/main.ts` -> `electron/main.js`
- `electron/preload.ts` -> `electron/preload.js`

## Prerequisites

- Node.js 18+ (Node 20+ recommended)
- npm 9+

## Install

```bash
npm install
```

## Run In Development

```bash
npm run dev
```

What this does:

- Starts Vite dev server on `http://localhost:5173`
- Compiles Electron TypeScript main/preload files
- Launches Electron window and loads Vite URL

## Build

Build React frontend:

```bash
npm run build
```

Build Electron TypeScript files:

```bash
npm run build:electron
```

## Run Electron Directly

After compiling Electron TS at least once:

```bash
npm run electron
```

In production mode (`app.isPackaged`), Electron loads `dist/index.html`.

## NPM Scripts

- `npm run dev` - run Vite + Electron together
- `npm run dev:vite` - run Vite only
- `npm run dev:electron` - compile Electron TS, wait for Vite, then launch Electron
- `npm run build` - build Vite frontend
- `npm run build:electron` - compile Electron TS files
- `npm run electron` - start Electron using `electron/main.js`
- `npm run preview` - preview built Vite app

## Security Notes

- `contextIsolation` is enabled
- `nodeIntegration` is disabled
- Renderer gets only a minimal safe API via preload:

```ts
window.electronAPI = {
  ping: () => 'pong'
};
```

## Next Steps (Not Implemented Yet)

- Add IPC channels for connect/auth actions
- Add backend SFTP connection logic
- Add validation and error handling in the login form
- Package installers for Windows/macOS/Linux