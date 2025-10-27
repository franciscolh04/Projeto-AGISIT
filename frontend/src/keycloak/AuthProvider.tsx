import React, { createContext, useContext, useEffect, useRef, useState } from 'react';
import keycloak from './keycloak';

type AuthCtx = {
  authenticated: boolean;
  token?: string;
  userId?: string;
  login: () => void;
  register: () => void;
  logout: () => void;
  loading: boolean;
};

const Ctx = createContext<AuthCtx>({
  authenticated: false,
  login: () => {},
  register: () => {},
  logout: () => {},
  loading: true,
});

export const useAuth = () => useContext(Ctx);

export const AuthProvider: React.FC<{children: React.ReactNode}> = ({ children }) => {
  const [authenticated, setAuthenticated] = useState(false);
  const [token, setToken] = useState<string>();
  const [userId, setUserId] = useState<string>();
  const [loading, setLoading] = useState(true);
  const didInit = useRef(false);

  useEffect(() => {
    if (didInit.current) return;
    didInit.current = true;

    keycloak
      .init({
        onLoad: 'check-sso',
        pkceMethod: 'S256',
        silentCheckSsoRedirectUri: window.location.origin + '/silent-check-sso.html',
      })
      .then(async (auth) => {
        setAuthenticated(!!auth);
        if (!auth) { setLoading(false); return; }

        await keycloak.updateToken(30);
        setToken(keycloak.token!);
        const payload = JSON.parse(atob(keycloak.token!.split('.')[1]));
        setUserId(payload.sub);
        setLoading(false);

        const id = setInterval(async () => {
          try { await keycloak.updateToken(30); setToken(keycloak.token!); } catch {}
        }, 20000);
        return () => clearInterval(id);
      })
      .catch(() => setLoading(false));
  }, []);

  const login = () => keycloak.login();
  const register = () => keycloak.register();
  const logout = () => keycloak.logout({ redirectUri: window.location.origin });

  return (
    <Ctx.Provider value={{ authenticated, token, userId, login, register, logout, loading }}>
      {children}
    </Ctx.Provider>
  );
};