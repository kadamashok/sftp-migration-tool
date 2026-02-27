import React, { useEffect, useMemo, useState } from 'react';
import type { DirectoryEntry, FolderProgress, TransferProgress } from './types/electron-api';

interface FileBrowserProps {
  initialPath?: string;
}

const formatTimestamp = (unixSeconds: number): string => {
  if (!unixSeconds || Number.isNaN(unixSeconds)) {
    return '-';
  }

  return new Date(unixSeconds * 1000).toLocaleString();
};

const parentPath = (currentPath: string): string | null => {
  const normalized = currentPath.trim();

  if (normalized === '.' || normalized === '/' || normalized.length === 0) {
    return null;
  }

  const parts = normalized.split('/').filter(Boolean);
  if (parts.length === 0) {
    return '/';
  }

  parts.pop();
  if (normalized.startsWith('/')) {
    return parts.length ? `/${parts.join('/')}` : '/';
  }

  return parts.length ? parts.join('/') : '.';
};

const buildChildPath = (currentPath: string, child: string): string => {
  const normalizedCurrent = currentPath.trim();

  if (!normalizedCurrent || normalizedCurrent === '.') {
    return child;
  }

  if (normalizedCurrent === '/') {
    return `/${child}`;
  }

  if (normalizedCurrent.endsWith('/')) {
    return `${normalizedCurrent}${child}`;
  }

  return `${normalizedCurrent}/${child}`;
};

const formatProgressLabel = (progress: TransferProgress | null): string => {
  if (!progress) {
    return '';
  }

  if (progress.total <= 0) {
    return `${progress.type}: ${progress.transferred} bytes`;
  }

  const percent = Math.min(100, Math.round((progress.transferred / progress.total) * 100));
  return `${progress.type}: ${percent}% (${progress.transferred}/${progress.total})`;
};

const formatFolderProgress = (progress: FolderProgress | null): string => {
  if (!progress) {
    return '';
  }

  return `Folder transfer: ${progress.fileIndex}/${progress.totalFiles} - ${progress.currentFile}`;
};

const FileBrowser: React.FC<FileBrowserProps> = ({ initialPath = '.' }) => {
  const [currentPath, setCurrentPath] = useState<string>(initialPath);
  const [entries, setEntries] = useState<DirectoryEntry[]>([]);
  const [isLoading, setIsLoading] = useState<boolean>(false);
  const [errorMessage, setErrorMessage] = useState<string>('');
  const [actionMessage, setActionMessage] = useState<string>('');
  const [transferProgress, setTransferProgress] = useState<TransferProgress | null>(null);
  const [folderProgress, setFolderProgress] = useState<FolderProgress | null>(null);
  const [isFolderTransferActive, setIsFolderTransferActive] = useState<boolean>(false);

  const upPath = useMemo(() => parentPath(currentPath), [currentPath]);

  const loadDirectory = async (directoryPath: string): Promise<void> => {
    if (isFolderTransferActive) {
      return;
    }

    setIsLoading(true);
    setErrorMessage('');

    try {
      const response = await window.electronAPI.listDirectory(directoryPath);
      if (!response.success) {
        setEntries([]);
        setErrorMessage(response.message ?? 'Failed to load directory.');
        return;
      }

      setEntries(response.entries ?? []);
      setCurrentPath(directoryPath);
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Unexpected error while loading directory.';
      setEntries([]);
      setErrorMessage(message);
    } finally {
      setIsLoading(false);
    }
  };

  const handleUpload = async (): Promise<void> => {
    if (isFolderTransferActive) {
      return;
    }

    setActionMessage('');
    setErrorMessage('');
    setTransferProgress({ type: 'upload', transferred: 0, total: 0 });

    try {
      const result = await window.electronAPI.uploadFile(currentPath);
      if (!result.success) {
        setErrorMessage(result.message ?? 'Upload failed.');
      } else {
        setActionMessage(result.message ?? 'Upload completed successfully.');
        await loadDirectory(currentPath);
      }
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Unexpected upload error.';
      setErrorMessage(message);
    } finally {
      setTransferProgress(null);
    }
  };

  const handleUploadFolder = async (): Promise<void> => {
    if (isFolderTransferActive) {
      return;
    }

    setActionMessage('');
    setErrorMessage('');
    setFolderProgress({ type: 'folder', currentFile: '', fileIndex: 0, totalFiles: 0 });
    setIsFolderTransferActive(true);

    try {
      const result = await window.electronAPI.uploadFolder(currentPath);
      if (!result.success) {
        setErrorMessage(result.message ?? 'Folder upload failed.');
      } else {
        setActionMessage(result.message ?? 'Folder upload completed successfully.');
        await loadDirectory(currentPath);
      }
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Unexpected folder upload error.';
      setErrorMessage(message);
    } finally {
      setIsFolderTransferActive(false);
      setFolderProgress(null);
      setTransferProgress(null);
    }
  };

  const handleDownload = async (remotePath: string): Promise<void> => {
    if (isFolderTransferActive) {
      return;
    }

    setActionMessage('');
    setErrorMessage('');
    setTransferProgress({ type: 'download', transferred: 0, total: 0 });

    try {
      const result = await window.electronAPI.downloadFile(remotePath);
      if (!result.success) {
        setErrorMessage(result.message ?? 'Download failed.');
      } else {
        setActionMessage(result.message ?? 'Download completed successfully.');
      }
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Unexpected download error.';
      setErrorMessage(message);
    } finally {
      setTransferProgress(null);
    }
  };

  const handleDownloadFolder = async (remotePath: string): Promise<void> => {
    if (isFolderTransferActive) {
      return;
    }

    setActionMessage('');
    setErrorMessage('');
    setFolderProgress({ type: 'folder', currentFile: '', fileIndex: 0, totalFiles: 0 });
    setIsFolderTransferActive(true);

    try {
      const result = await window.electronAPI.downloadFolder(remotePath);
      if (!result.success) {
        setErrorMessage(result.message ?? 'Folder download failed.');
      } else {
        setActionMessage(result.message ?? 'Folder download completed successfully.');
      }
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Unexpected folder download error.';
      setErrorMessage(message);
    } finally {
      setIsFolderTransferActive(false);
      setFolderProgress(null);
      setTransferProgress(null);
    }
  };

  useEffect(() => {
    void loadDirectory(initialPath);
  }, [initialPath]);

  useEffect(() => {
    const unsubscribeTransfer = window.electronAPI.onTransferProgress((progress) => {
      setTransferProgress(progress);
    });

    const unsubscribeFolder = window.electronAPI.onFolderProgress((progress) => {
      setFolderProgress(progress);
    });

    return () => {
      unsubscribeTransfer();
      unsubscribeFolder();
    };
  }, []);

  return (
    <section
      style={{
        marginTop: '1rem',
        border: '1px solid #d6dde5',
        borderRadius: '8px',
        overflow: 'hidden'
      }}
    >
      <div
        style={{
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          gap: '0.5rem',
          backgroundColor: '#f7f9fb',
          borderBottom: '1px solid #d6dde5',
          padding: '0.75rem'
        }}
      >
        <div style={{ fontSize: '0.9rem' }}>
          <strong>Path:</strong> {currentPath}
        </div>
        <div style={{ display: 'flex', gap: '0.5rem' }}>
          <button
            type="button"
            onClick={() => {
              void handleUpload();
            }}
            disabled={isFolderTransferActive}
            style={{
              padding: '0.4rem 0.65rem',
              border: '1px solid #c7d0d9',
              borderRadius: '6px',
              backgroundColor: '#ffffff',
              cursor: isFolderTransferActive ? 'not-allowed' : 'pointer'
            }}
          >
            Upload File
          </button>
          <button
            type="button"
            onClick={() => {
              void handleUploadFolder();
            }}
            disabled={isFolderTransferActive}
            style={{
              padding: '0.4rem 0.65rem',
              border: '1px solid #c7d0d9',
              borderRadius: '6px',
              backgroundColor: '#ffffff',
              cursor: isFolderTransferActive ? 'not-allowed' : 'pointer'
            }}
          >
            Upload Folder
          </button>
          <button
            type="button"
            onClick={() => {
              void loadDirectory(currentPath);
            }}
            disabled={isLoading || isFolderTransferActive}
            style={{
              padding: '0.4rem 0.65rem',
              border: '1px solid #c7d0d9',
              borderRadius: '6px',
              backgroundColor: '#ffffff',
              cursor: isLoading || isFolderTransferActive ? 'not-allowed' : 'pointer'
            }}
          >
            Refresh
          </button>
          <button
            type="button"
            onClick={() => {
              if (upPath) {
                void loadDirectory(upPath);
              }
            }}
            disabled={isLoading || isFolderTransferActive || !upPath}
            style={{
              padding: '0.4rem 0.65rem',
              border: '1px solid #c7d0d9',
              borderRadius: '6px',
              backgroundColor: '#ffffff',
              cursor: isLoading || isFolderTransferActive || !upPath ? 'not-allowed' : 'pointer'
            }}
          >
            Up
          </button>
        </div>
      </div>

      {folderProgress && (
        <p style={{ margin: 0, padding: '0.65rem 0.75rem', color: '#7a4b00', borderBottom: '1px solid #faebc8' }}>
          {formatFolderProgress(folderProgress)}
        </p>
      )}

      {transferProgress && (
        <p style={{ margin: 0, padding: '0.65rem 0.75rem', color: '#0a66c2', borderBottom: '1px solid #dce6f2' }}>
          {formatProgressLabel(transferProgress)}
        </p>
      )}

      {actionMessage && (
        <p style={{ margin: 0, padding: '0.65rem 0.75rem', color: '#067647', borderBottom: '1px solid #d5f5e3' }}>
          {actionMessage}
        </p>
      )}

      {errorMessage && (
        <p style={{ margin: 0, padding: '0.75rem', color: '#b42318', borderBottom: '1px solid #f3d3d0' }}>{errorMessage}</p>
      )}

      <div style={{ maxHeight: '320px', overflow: 'auto' }}>
        <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: '0.9rem' }}>
          <thead>
            <tr style={{ backgroundColor: '#fbfcfd' }}>
              <th style={{ textAlign: 'left', padding: '0.6rem 0.75rem', borderBottom: '1px solid #e5eaf0' }}>Name</th>
              <th style={{ textAlign: 'left', padding: '0.6rem 0.75rem', borderBottom: '1px solid #e5eaf0' }}>Type</th>
              <th style={{ textAlign: 'right', padding: '0.6rem 0.75rem', borderBottom: '1px solid #e5eaf0' }}>Size (bytes)</th>
              <th style={{ textAlign: 'left', padding: '0.6rem 0.75rem', borderBottom: '1px solid #e5eaf0' }}>Modified</th>
              <th style={{ textAlign: 'left', padding: '0.6rem 0.75rem', borderBottom: '1px solid #e5eaf0' }}>Actions</th>
            </tr>
          </thead>
          <tbody>
            {isLoading ? (
              <tr>
                <td colSpan={5} style={{ padding: '0.9rem 0.75rem', color: '#475467' }}>
                  Loading directory...
                </td>
              </tr>
            ) : entries.length === 0 ? (
              <tr>
                <td colSpan={5} style={{ padding: '0.9rem 0.75rem', color: '#475467' }}>
                  No entries found.
                </td>
              </tr>
            ) : (
              entries.map((entry) => {
                const isDirectory = entry.type === 'directory';
                const remotePath = buildChildPath(currentPath, entry.name);

                return (
                  <tr key={`${entry.name}:${entry.modifiedTime}:${entry.size}`} style={{ borderBottom: '1px solid #eef2f6' }}>
                    <td style={{ padding: '0.65rem 0.75rem' }}>
                      {isDirectory ? (
                        <button
                          type="button"
                          onClick={() => {
                            if (!isFolderTransferActive) {
                              void loadDirectory(remotePath);
                            }
                          }}
                          disabled={isFolderTransferActive}
                          style={{
                            border: 'none',
                            background: 'transparent',
                            color: '#0a66c2',
                            textDecoration: 'underline',
                            cursor: isFolderTransferActive ? 'not-allowed' : 'pointer',
                            padding: 0,
                            fontSize: '0.9rem'
                          }}
                        >
                          {entry.name}
                        </button>
                      ) : (
                        entry.name
                      )}
                    </td>
                    <td style={{ padding: '0.65rem 0.75rem' }}>{entry.type}</td>
                    <td style={{ padding: '0.65rem 0.75rem', textAlign: 'right' }}>{entry.size}</td>
                    <td style={{ padding: '0.65rem 0.75rem' }}>{formatTimestamp(entry.modifiedTime)}</td>
                    <td style={{ padding: '0.65rem 0.75rem', display: 'flex', gap: '0.4rem' }}>
                      {entry.type === 'file' ? (
                        <button
                          type="button"
                          onClick={() => {
                            void handleDownload(remotePath);
                          }}
                          disabled={isFolderTransferActive}
                          style={{
                            padding: '0.3rem 0.55rem',
                            border: '1px solid #0a66c2',
                            borderRadius: '6px',
                            backgroundColor: '#ffffff',
                            color: '#0a66c2',
                            cursor: isFolderTransferActive ? 'not-allowed' : 'pointer'
                          }}
                        >
                          Download
                        </button>
                      ) : null}

                      {entry.type === 'directory' ? (
                        <button
                          type="button"
                          onClick={() => {
                            void handleDownloadFolder(remotePath);
                          }}
                          disabled={isFolderTransferActive}
                          style={{
                            padding: '0.3rem 0.55rem',
                            border: '1px solid #0a66c2',
                            borderRadius: '6px',
                            backgroundColor: '#ffffff',
                            color: '#0a66c2',
                            cursor: isFolderTransferActive ? 'not-allowed' : 'pointer'
                          }}
                        >
                          Download Folder
                        </button>
                      ) : null}
                    </td>
                  </tr>
                );
              })
            )}
          </tbody>
        </table>
      </div>
    </section>
  );
};

export default FileBrowser;