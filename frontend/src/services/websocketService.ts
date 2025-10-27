import { useAuth } from '../keycloak/AuthProvider';
import { useChatStore, type Message } from '../store/chatStore';

const WS_URL = import.meta.env.VITE_NOTIFICATION_API_URL?.replace('http', 'ws') || 'ws://localhost:8002';

export class WebSocketService {
  private ws: WebSocket | null = null;
  private reconnectInterval: number | null = null;
  private reconnectAttempts = 0;
  private maxReconnectAttempts = 5;
  private reconnectDelay = 1000; // Start with 1 second
  private pingInterval: number | null = null;

  private token: string;

  constructor(token: string) {
    this.token = token;
  }

  get isConnected(): boolean {
    return this.ws?.readyState === WebSocket.OPEN;
  }

  connect() {
    if (this.ws?.readyState === WebSocket.OPEN) {
      console.log('🔶 WebSocket already connected');
      return;
    }

    try {
      const wsUrl = `${WS_URL}/ws?token=${encodeURIComponent(this.token)}`;
      console.log('🔵 Attempting WebSocket connection to:', wsUrl);
      this.ws = new WebSocket(wsUrl);

      this.ws.onopen = () => {
        console.log('🟢 WebSocket connected successfully!');
        this.reconnectAttempts = 0;
        this.reconnectDelay = 1000;
        
        // Send ping to keep connection alive
        this.startPingInterval();
      };

      this.ws.onmessage = (event) => {
        try {
          console.log('📨 Received WebSocket message:', event.data);
          const message = JSON.parse(event.data);
          console.log('📨 Parsed message:', message);
          this.handleMessage(message);
        } catch (error) {
          console.error('Error parsing WebSocket message:', error);
        }
      };

      this.ws.onclose = (event) => {
        console.log('WebSocket disconnected:', event.code, event.reason);
        this.stopPingInterval();
        
        // Attempt to reconnect if not closed intentionally
        if (event.code !== 1000 && this.reconnectAttempts < this.maxReconnectAttempts) {
          this.scheduleReconnect();
        }
      };

      this.ws.onerror = (error) => {
        console.error('WebSocket error:', error);
      };

    } catch (error) {
      console.error('Error creating WebSocket connection:', error);
      this.scheduleReconnect();
    }
  }

  disconnect() {
    this.stopPingInterval();
    
    if (this.reconnectInterval) {
      clearTimeout(this.reconnectInterval);
      this.reconnectInterval = null;
    }

    if (this.ws) {
      this.ws.close(1000, 'Client disconnect');
      this.ws = null;
    }
  }

  private handleMessage(message: any) {
    console.log('🔴 WebSocket received message:', message);
    const { 
      addMessage,
      setTypingInChat, 
      addOnlineUser, 
      removeOnlineUser, 
      updateChat,
      updateUserInStore, 
      updateUserInChats 
    } = useChatStore.getState();

    switch (message.type) {
      case 'new_message': {
        console.log('📨 Processing new message:', message.data);
        
        const newMessage: Message = message.data;
        
        // Get the CURRENT state of the active chat at the time of the message
        const currentActiveChat = useChatStore.getState().activeChat;

        // 1. Is the message for the currently open chat?
        if (currentActiveChat && newMessage.chat_id === currentActiveChat.id) {
          console.log('✅ Message is for active chat. Adding to UI.');
          
          // Call the 'addMessage' action defined in the store.
          // This will add to the 'messages' list and make the component re-render.
          addMessage(newMessage);

          // Update the 'last_message' in the chat list (without counting as unread)
          updateChat(newMessage.chat_id, {
            last_message: newMessage,
            unread_count: 0 // Ensure it stays at 0, since the chat is active
          });

        } else {
          // 2. The message is NOT for the active chat (or no chat is active)
          console.log(`📬 Message for inactive chat ${newMessage.chat_id}. Incrementing unread count.`);

          // Get the current state of the chat list
          const currentChats = useChatStore.getState().chats;
          const targetChat = currentChats.find(chat => chat.id === newMessage.chat_id);
          
          if (targetChat) {
            // Increment the unread counter and update the last message
            // This will make the "blue badge" appear.
            updateChat(newMessage.chat_id, {
              last_message: newMessage,
              unread_count: (targetChat.unread_count || 0) + 1
            });
          } else {
            // This can happen if you receive a message from a chat that's not yet
            // in your local list (e.g., a new chat created by another user)
            console.warn(`Received message for chat ${newMessage.chat_id}, but chat is not in local store.`);
          }
        }
        break;
      }

      case 'typing':
        console.log('⌨️ Typing indicator:', message.data);
        // Handle typing indicators
        const { chat_id, user_id, is_typing } = message.data;
        setTypingInChat(chat_id, user_id, is_typing);
        break;

      case 'user_status':
        console.log('👤 User status change:', message.data);
        // Handle user online/offline status
        const { user_id: statusUserId, status } = message.data;
        if (status === 'online') {
          addOnlineUser(statusUserId);
        } else if (status === 'offline') {
          removeOnlineUser(statusUserId);
        }
        break;

      case 'pong':
        // Handle ping response
        break;

      case 'user_profile_updated':
        // Update user in store when profile is changed
        const { user_id: updatedUserId, display_name, avatar_url } = message.data;
        updateUserInStore(updatedUserId, { display_name, avatar_url });
        updateUserInChats(updatedUserId, { display_name, avatar_url });
        break;

      default:
        console.log('❓ Unknown message type:', message.type);
    }
  }

  sendTyping(chatId: string, isTyping: boolean) {
    if (this.ws?.readyState === WebSocket.OPEN) {
      this.ws.send(JSON.stringify({
        type: 'typing',
        chat_id: chatId,
        is_typing: isTyping
      }));
    }
  }

  send(data: any) {
    if (this.ws?.readyState === WebSocket.OPEN) {
      this.ws.send(JSON.stringify(data));
    }
  }

  private startPingInterval() {
    // Send ping every 30 seconds to keep connection alive
    this.pingInterval = setInterval(() => {
      if (this.ws?.readyState === WebSocket.OPEN) {
        this.ws.send(JSON.stringify({ type: 'ping' }));
      }
    }, 30000);
  }

  private stopPingInterval() {
    if (this.pingInterval) {
      clearInterval(this.pingInterval);
      this.pingInterval = null;
    }
  }

  private scheduleReconnect() {
    if (this.reconnectInterval) {
      clearTimeout(this.reconnectInterval);
    }

    this.reconnectAttempts++;
    const delay = Math.min(this.reconnectDelay * Math.pow(2, this.reconnectAttempts - 1), 30000);

    console.log(`Attempting to reconnect in ${delay}ms (attempt ${this.reconnectAttempts})`);

    this.reconnectInterval = setTimeout(() => {
      this.connect();
    }, delay);
  }
}

// Singleton WebSocket service
let wsService: WebSocketService | null = null;

export const useWebSocket = () => {
  const { token } = useAuth();

  const connect = () => {
    if (token && !wsService) {
      wsService = new WebSocketService(token);
      wsService.connect();
    }
  };

  const disconnect = () => {
    if (wsService) {
      wsService.disconnect();
      wsService = null;
    }
  };

  const sendTyping = (chatId: string, isTyping: boolean) => {
    wsService?.sendTyping(chatId, isTyping);
  };

  const sendNotification = (data: any) => {
    if (wsService?.isConnected) {
      wsService.send(data);
    }
  };

  return {
    connect,
    disconnect,
    sendTyping,
    sendNotification,
    isConnected: wsService?.isConnected || false
  };
};