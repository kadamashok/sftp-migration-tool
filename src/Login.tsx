import React, { useState } from 'react';
import FileBrowser from './FileBrowser';

const inputStyle: React.CSSProperties = {
  padding: '0.6rem 0.7rem',
  border: '1px solid #c7d0d9',
  borderRadius: '6px',
  fontSize: '0.95rem'
};

const Login: React.FC = () => {
  const [host, setHost] = useState<string>('');
  const [port, setPort] = useState<number>(22);
  const [username, setUsername] = useState<string>('');
  const [password, setPassword] = useState<string>('');
  const [message, setMessage] = useState<string>('');
  const [isError, setIsError] = useState<boolean>(false);
  const [isLoading, setIsLoading] = useState<boolean>(false);
  const [isConnected, setIsConnected] = useState<boolean>(false);

  const handleConnect = async (): Promise<void> => {
    setIsLoading(true);
    setMessage('Connecting...');
    setIsError(false);

    try {
      const response = await window.electronAPI.connectSftp({
        host,
        port,
        username,
        password
      });

      setMessage(response.message);
      setIsError(!response.success);
      setIsConnected(response.success);
    } catch (error) {
      const errorMessage = error instanceof Error ? error.message : 'Unexpected error while connecting.';
      setMessage(errorMessage);
      setIsError(true);
      setIsConnected(false);
    } finally {
      setPassword('');
      setIsLoading(false);
    }
  };

  const handleDisconnect = async (): Promise<void> => {
    setIsLoading(true);
    setMessage('Disconnecting...');
    setIsError(false);

    try {
      const response = await window.electronAPI.disconnectSftp();
      setMessage(response.message);
      setIsError(!response.success);
      setIsConnected(false);
    } catch (error) {
      const errorMessage = error instanceof Error ? error.message : 'Unexpected error while disconnecting.';
      setMessage(errorMessage);
      setIsError(true);
    } finally {
      setIsLoading(false);
    }
  };

  const handleSubmit = (event: React.FormEvent<HTMLFormElement>): void => {
    event.preventDefault();
    void handleConnect();
  };

  return (
    <section
      style={{
        width: '100%',
        maxWidth: '860px',
        backgroundColor: '#ffffff',
        borderRadius: '10px',
        boxShadow: '0 6px 18px rgba(0, 0, 0, 0.08)',
        padding: '1.5rem'
      }}
    >
      <h1 style={{ marginTop: 0, marginBottom: '1rem', fontSize: '1.4rem' }}>SFTP Login</h1>
      <form style={{ display: 'grid', gap: '0.75rem' }} onSubmit={handleSubmit}>
        <label htmlFor="host" style={{ display: 'grid', gap: '0.35rem' }}>
          <span>Host</span>
          <input
            id="host"
            name="host"
            type="text"
            placeholder="example.com"
            required
            value={host}
            onChange={(event) => setHost(event.target.value)}
            style={inputStyle}
          />
        </label>

        <label htmlFor="port" style={{ display: 'grid', gap: '0.35rem' }}>
          <span>Port</span>
          <input
            id="port"
            name="port"
            type="number"
            required
            min={1}
            max={65535}
            value={port}
            onChange={(event) => setPort(Number(event.target.value))}
            style={inputStyle}
          />
        </label>

        <label htmlFor="username" style={{ display: 'grid', gap: '0.35rem' }}>
          <span>Username</span>
          <input
            id="username"
            name="username"
            type="text"
            placeholder="Enter username"
            required
            value={username}
            onChange={(event) => setUsername(event.target.value)}
            style={inputStyle}
          />
        </label>

        <label htmlFor="password" style={{ display: 'grid', gap: '0.35rem' }}>
          <span>Password</span>
          <input
            id="password"
            name="password"
            type="password"
            placeholder="Enter password"
            required
            value={password}
            onChange={(event) => setPassword(event.target.value)}
            style={inputStyle}
          />
        </label>

        <div style={{ display: 'flex', gap: '0.5rem', marginTop: '0.5rem' }}>
          <button
            type="submit"
            disabled={isLoading}
            style={{
              flex: 1,
              padding: '0.65rem 1rem',
              border: 'none',
              borderRadius: '6px',
              backgroundColor: '#0a66c2',
              color: '#ffffff',
              fontWeight: 600,
              cursor: isLoading ? 'not-allowed' : 'pointer',
              opacity: isLoading ? 0.7 : 1
            }}
          >
            {isLoading ? 'Please wait...' : 'Connect'}
          </button>

          <button
            type="button"
            disabled={isLoading}
            onClick={() => {
              void handleDisconnect();
            }}
            style={{
              flex: 1,
              padding: '0.65rem 1rem',
              border: '1px solid #0a66c2',
              borderRadius: '6px',
              backgroundColor: '#ffffff',
              color: '#0a66c2',
              fontWeight: 600,
              cursor: isLoading ? 'not-allowed' : 'pointer',
              opacity: isLoading ? 0.7 : 1
            }}
          >
            Disconnect
          </button>
        </div>

        {message && (
          <p
            style={{
              margin: '0.5rem 0 0 0',
              fontSize: '0.9rem',
              color: isError ? '#b42318' : '#067647'
            }}
          >
            {message}
          </p>
        )}
      </form>

      {isConnected && <FileBrowser initialPath="." />}
    </section>
  );
};

export default Login;