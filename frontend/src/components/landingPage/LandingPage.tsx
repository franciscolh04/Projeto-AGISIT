import './LandingPage.css';
import { useAuth } from '../../keycloak/AuthProvider';
import { useApi } from '../../api';
import { useEffect } from 'react';

export default function LandingPage() {
  const { logout } = useAuth();
  const api = useApi();

  useEffect(() => {
    api.get('/me').catch(() => {
    });
  }, [api]);

  return (
    <div style={{textAlign: 'center', marginTop: 40}}>
      <button onClick={logout} style={{float:'right'}}>Sair</button>
      <h2>Bem-vindo à página principal!</h2>
      <p>Aqui será o dashboard/chat do utilizador.</p>
    </div>
  );
}
