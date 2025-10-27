import axios from 'axios';
import type { User, Chat, Message } from '../store/chatStore';

const USER_API_URL = import.meta.env.VITE_API_URL || 'http://localhost:8000';
const CHAT_API_URL = import.meta.env.VITE_CHAT_API_URL || 'http://localhost:8001';

// Helper to create authenticated axios instance
const createApiClient = (baseURL: string, token?: string, userId?: string) => {
  const instance = axios.create({ baseURL });
  
  if (token) {
    instance.defaults.headers['Authorization'] = `Bearer ${token}`;
  }
  if (userId) {
    instance.defaults.headers['X-User-Id'] = userId;
  }
  
  return instance;
};

// User Service (port 8000)
export const userService = {
  getCurrentUser: async (token?: string, userId?: string): Promise<User> => {
    const api = createApiClient(USER_API_URL, token, userId);
    const response = await api.get('/me');
    return response.data;
  },

  updateProfile: async (updates: Partial<User>, token?: string, userId?: string): Promise<User> => {
    const api = createApiClient(USER_API_URL, token, userId);
    const response = await api.put('/me', updates);
    return response.data;
  },

  getUsers: async (search?: string, token?: string, userId?: string): Promise<User[]> => {
    const api = createApiClient(USER_API_URL, token, userId);
    const params = search ? { search } : {};
    const response = await api.get('/users', { params });
    return response.data;
  },

  getUserById: async (userIdParam: string, token?: string, userId?: string): Promise<User> => {
    const api = createApiClient(USER_API_URL, token, userId);
    const response = await api.get(`/users/${userIdParam}`);
    return response.data;
  },
};

// Chat Service (port 8001)
export const chatService = {
  createChat: async (chatData: {
    type: 'dm' | 'group';
    title?: string;
    avatar_url?: string;
    member_ids: string[];
  }, token?: string, userId?: string): Promise<Chat> => {
    const api = createApiClient(CHAT_API_URL, token, userId);
    const response = await api.post('/chats', chatData);
    return response.data;
  },

  getChats: async (token?: string, userId?: string): Promise<Chat[]> => {
    const api = createApiClient(CHAT_API_URL, token, userId);
    const response = await api.get('/chats');
    return response.data;
  },

  sendMessage: async (messageData: {
    chat_id: string;
    content: string;
    content_type?: 'text' | 'system';
  }, token?: string, userId?: string): Promise<Message> => {
    const api = createApiClient(CHAT_API_URL, token, userId);
    const response = await api.post(`/chats/${messageData.chat_id}/messages`, {
      body: messageData.content,
      content_type: messageData.content_type || 'text'
    });
    return response.data;
  },

  getMessages: async (chatId: string, token?: string, userId?: string): Promise<Message[]> => {
    const api = createApiClient(CHAT_API_URL, token, userId);
    const response = await api.get(`/chats/${chatId}/messages`);
    return response.data;
  },

  markAllMessagesRead: async (chatId: string, token?: string, userId?: string): Promise<void> => {
    const api = createApiClient(CHAT_API_URL, token, userId);
    await api.post(`/chats/${chatId}/messages/read-all`);
  },
};
