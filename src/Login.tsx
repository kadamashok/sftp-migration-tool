import React from 'react';

const Login: React.FC = () => {
  return (
    <section
      style={{
        width: '100%',
        maxWidth: '420px',
        backgroundColor: '#ffffff',
        borderRadius: '10px',
        boxShadow: '0 6px 18px rgba(0, 0, 0, 0.08)',
        padding: '1.5rem'
      }}
    >
      <h1 style={{ marginTop: 0, marginBottom: '1rem', fontSize: '1.4rem' }}>SFTP Login</h1>
      <form style={{ display: 'grid', gap: '0.75rem' }}>
        <label htmlFor="host" style={{ display: 'grid', gap: '0.35rem' }}>
          <span>Host</span>
          <input id="host" name="host" type="text" placeholder="example.com" required />
        </label>

        <label htmlFor="port" style={{ display: 'grid', gap: '0.35rem' }}>
          <span>Port</span>
          <input id="port" name="port" type="number" placeholder="22" defaultValue={22} required />
        </label>

        <label htmlFor="username" style={{ display: 'grid', gap: '0.35rem' }}>
          <span>Username</span>
          <input id="username" name="username" type="text" placeholder="Enter username" required />
        </label>

        <label htmlFor="password" style={{ display: 'grid', gap: '0.35rem' }}>
          <span>Password</span>
          <input id="password" name="password" type="password" placeholder="Enter password" required />
        </label>

        <button
          type="button"
          style={{
            marginTop: '0.5rem',
            padding: '0.65rem 1rem',
            border: 'none',
            borderRadius: '6px',
            backgroundColor: '#0a66c2',
            color: '#ffffff',
            fontWeight: 600,
            cursor: 'pointer'
          }}
        >
          Connect
        </button>
      </form>
    </section>
  );
};

export default Login;
