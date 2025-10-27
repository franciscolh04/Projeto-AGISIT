import { create } from 'zustand';

export interface User {
  id: string;
  keycloak_user_id: string;
  username: string;
  display_name: string;
  email?: string;
  avatar_url?: string;
  about?: string;
  last_seen?: string;
  created_at: string;
  updated_at: string;
}

export interface Message {
  id: string;
  chat_id: string;
  sender_id?: string;
  sender_username?: string;
  body?: string;
  content_type: string;
  created_at: string;
  edited_at?: string;
}

export interface Chat {
  id: string;
  type: string; // 'dm' or 'group'
  title?: string;
  avatar_url?: string;
  created_by?: string;
  created_at: string;
  updated_at: string;
  members: User[];
  last_message?: Message;
  unread_count: number;
}

interface ChatStore {
  // Current user
  currentUser: User | null;
  setCurrentUser: (user: User | null) => void;

  // Users list (for creating chats)
  users: User[];
  setUsers: (users: User[]) => void;
  
  // Chats
  chats: Chat[];
  setChats: (chats: Chat[]) => void;
  addChat: (chat: Chat) => void;
  updateChat: (chatId: string, updates: Partial<Chat>) => void;
  
  // Current active chat
  activeChat: Chat | null;
  setActiveChat: (chat: Chat | null) => void;
  
  // Messages for active chat
  messages: Message[];
  setMessages: (messages: Message[]) => void;
  addMessage: (message: Message) => void;
  
  // UI state
  isLoading: boolean;
  setLoading: (loading: boolean) => void;
  
  // Online users (from WebSocket)
  onlineUsers: string[];
  setOnlineUsers: (users: string[]) => void;
  addOnlineUser: (userId: string) => void;
  removeOnlineUser: (userId: string) => void;
  
  // Typing indicators
  typingUsers: { [chatId: string]: string[] };
  setTypingInChat: (chatId: string, userId: string, isTyping: boolean) => void;

  // Profile sync functions
  updateUserInStore: (userId: string, updates: { display_name?: string; avatar_url?: string }) => void;
  updateUserInChats: (userId: string, updates: { display_name?: string; avatar_url?: string }) => void;
}

export const useChatStore = create<ChatStore>((set) => ({
  // Current user
  currentUser: null,
  setCurrentUser: (user: User | null) => set({ currentUser: user }),

  // Users
  users: [],
  setUsers: (users: User[]) => set({ users }),
  
  // Chats
  chats: [],
  setChats: (chats: Chat[]) => set({ chats }),
  addChat: (chat: Chat) => set((state) => ({ 
    chats: [chat, ...state.chats] 
  })),
  updateChat: (chatId: string, updates: Partial<Chat>) => set((state) => ({
    chats: state.chats.map(chat => 
      chat.id === chatId ? { ...chat, ...updates } : chat
    )
  })),
  
  // Active chat
  activeChat: null,
  setActiveChat: (chat: Chat | null) => set({ activeChat: chat }),
  
  // Messages
  messages: [],
  setMessages: (messages: Message[]) => set({ messages }),
  addMessage: (message: Message) => set((state) => ({ 
    messages: [...state.messages, message] 
  })),
  
  // UI state
  isLoading: false,
  setLoading: (loading: boolean) => set({ isLoading: loading }),
  
  // Online users
  onlineUsers: [],
  setOnlineUsers: (users: string[]) => set({ onlineUsers: users }),
  addOnlineUser: (userId: string) => set((state) => ({
    onlineUsers: state.onlineUsers.includes(userId) 
      ? state.onlineUsers 
      : [...state.onlineUsers, userId]
  })),
  removeOnlineUser: (userId: string) => set((state) => ({
    onlineUsers: state.onlineUsers.filter(id => id !== userId)
  })),
  
  // Typing indicators
  typingUsers: {},
  setTypingInChat: (chatId: string, userId: string, isTyping: boolean) => set((state) => {
    const chatTyping = state.typingUsers[chatId] || [];
    const newTyping = isTyping
      ? chatTyping.includes(userId) ? chatTyping : [...chatTyping, userId]
      : chatTyping.filter(id => id !== userId);
    
    return {
      typingUsers: {
        ...state.typingUsers,
        [chatId]: newTyping
      }
    };
  }),
  
  // Profile sync functions
  updateUserInStore: (userId: string, updates: { display_name?: string; avatar_url?: string }) => {
    set((state) => ({
      users: state.users.map(user => 
        user.id === userId 
          ? { ...user, ...updates }
          : user
      )
    }));
  },

  updateUserInChats: (userId: string, updates: { display_name?: string; avatar_url?: string }) => {
    set((state) => ({
      chats: state.chats.map(chat => ({
        ...chat,
        members: chat.members.map(member => 
          member.id === userId 
            ? { ...member, ...updates }
            : member
        )
      }))
    }));
  },
}));