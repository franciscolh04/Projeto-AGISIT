import { AuthProvider, useAuth } from './keycloak/AuthProvider';
import { useState } from 'react';
import { BrowserRouter as Router, Routes, Route, Navigate } from 'react-router-dom';
import LoadingSpinner from './shared/loadingSpinner/LoadingSpinner';
import Chat from './components/chat/Chat';
import Profile from './components/profile/Profile';
import Navigation from './components/navigation/Navigation';
import './App.css';

export default function App() {
  return (
    <AuthProvider>
      <Shell />
    </AuthProvider>
  );
}

function Shell() {
  const { authenticated, login, register, loading } = useAuth();
  const [error, setError] = useState<string | null>(null);

  if (loading) {
    return <LoadingSpinner />;
  }

  if (!authenticated) {
    return (
      <div className="login-screen">
        <div className="login-box">
          <h1>AGISIT Chat</h1>
          <p>Bem-vindo! Faça login ou crie uma conta para começar a conversar.</p>
          {error && <div style={{color: 'red', marginBottom: '1rem'}}>{error}</div>}
          <div className="login-actions">
            <button className="login-btn" onClick={async () => { try { await login(); } catch (e) { setError('Erro ao redirecionar para o Keycloak.'); } }}>Entrar</button>
            <button className="register-btn" onClick={async () => { try { await register(); } catch (e) { setError('Erro ao redirecionar para o Keycloak.'); } }}>Criar conta</button>
          </div>
        </div>
      </div>
    );
  }

  return (
    <Router>
      <div className="app-container">
        <Navigation />
        <main className="app-main">
          <Routes>
            <Route path="/" element={<Navigate to="/chat" replace />} />
            <Route path="/chat" element={<Chat />} />
            <Route path="/profile" element={<Profile />} />
          </Routes>
        </main>
      </div>
    </Router>
  );
}