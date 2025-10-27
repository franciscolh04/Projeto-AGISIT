import axios from 'axios';
import { useAuth } from './keycloak/AuthProvider';

const apiBase = import.meta.env.VITE_API_URL;

export const useApi = () => {
  const { token, userId } = useAuth();

  const instance = axios.create({ baseURL: apiBase });
  instance.interceptors.request.use((cfg) => {
    if (token) cfg.headers['Authorization'] = `Bearer ${token}`;
    if (userId) cfg.headers['X-User-Id'] = userId;
    return cfg;
  });
  return instance;
};
