import React from 'react';
import { Link, useLocation } from 'react-router-dom';
import { useAuth } from '../../keycloak/AuthProvider';
import './Navigation.css';

const Navigation: React.FC = () => {
  const { logout } = useAuth();
  const location = useLocation();

  const isActive = (path: string) => {
    return location.pathname === path;
  };

  return (
    <nav className="navigation">
      <div className="nav-brand">
        <h2>AGISIT Chat</h2>
      </div>
      
      <div className="nav-links">
        <Link 
          to="/chat" 
          className={`nav-link ${isActive('/chat') ? 'active' : ''}`}
        >
          💬 Chat
        </Link>
        <Link 
          to="/profile" 
          className={`nav-link ${isActive('/profile') ? 'active' : ''}`}
        >
          👤 Perfil
        </Link>
      </div>
      
      <div className="nav-actions">
        <button className="logout-btn" onClick={logout}>
          Sair
        </button>
      </div>
    </nav>
  );
};

export default Navigation;