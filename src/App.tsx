import React from 'react';
import Login from './Login';

const App: React.FC = () => {
  return (
    <main
      style={{
        minHeight: '100vh',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        backgroundColor: '#f4f6f8',
        fontFamily: 'Arial, sans-serif',
        padding: '1rem'
      }}
    >
      <Login />
    </main>
  );
};

export default App;
