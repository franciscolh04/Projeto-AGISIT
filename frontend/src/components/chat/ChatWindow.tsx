import React, { useEffect, useState, useRef } from 'react';
import { useChatStore, type Chat, type Message } from '../../store/chatStore';
import { chatService, userService } from '../../services/apiService';
import { useWebSocket } from '../../services/websocketService';
import { useAuth } from '../../keycloak/AuthProvider';
import { generateAvatarUrl, getInitials } from '../../utils/avatarUtils';

interface ChatWindowProps {
  chat: Chat;
}

const ChatWindow: React.FC<ChatWindowProps> = ({ chat }) => {
  const { 
    messages, 
    setMessages, 
    addMessage, 
    currentUser, 
    typingUsers,
    users,
    setUsers,
    updateChat,
    chats
  } = useChatStore();
  
  const [newMessage, setNewMessage] = useState('');
  const [isLoading, setIsLoading] = useState(false);
  const [isSending, setIsSending] = useState(false);
  const messagesEndRef = useRef<HTMLDivElement>(null);
  const { sendTyping } = useWebSocket();
  const typingTimeoutRef = useRef<number | null>(null);
  const { token, userId } = useAuth();

  // Load users if not already loaded
  useEffect(() => {
    const loadUsers = async () => {
      if (users.length === 0 && token) {
        try {
          const allUsers = await userService.getUsers(undefined, token, userId);
          setUsers(allUsers);
        } catch (error) {
          console.error('Error loading users:', error);
        }
      }
    };

    loadUsers();
  }, [users.length, token, setUsers]);

  useEffect(() => {
    const loadMessages = async () => {
      setIsLoading(true);
      try {
        const chatMessages = await chatService.getMessages(chat.id, token, userId);
        setMessages(chatMessages.reverse()); // Keep newest first (as received from API)
        
        // Mark all messages as read when chat is opened
        await chatService.markAllMessagesRead(chat.id, token, userId);
        
        // Update unread count to 0 in the store
        updateChat(chat.id, { unread_count: 0 });
        
        // Scroll to bottom after loading messages
        setTimeout(() => {
          messagesEndRef.current?.scrollIntoView({ behavior: 'auto' });
        }, 100);
      } catch (error) {
        console.error('Error loading messages:', error);
      } finally {
        setIsLoading(false);
      }
    };

    loadMessages();
  }, [chat.id, token, userId, updateChat]);

  // Scroll to bottom when messages change
  useEffect(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages]);

  // Handle typing indicators
  const handleTyping = () => {
    sendTyping(chat.id, true);
    
    // Clear previous timeout
    if (typingTimeoutRef.current) {
      clearTimeout(typingTimeoutRef.current);
    }
    
    // Stop typing after 2 seconds of inactivity
    typingTimeoutRef.current = setTimeout(() => {
      sendTyping(chat.id, false);
    }, 2000);
  };

  const handleSendMessage = async (e: React.FormEvent) => {
    e.preventDefault();
    
    if (!newMessage.trim() || isSending) return;
    
    setIsSending(true);
    const messageText = newMessage.trim();
    setNewMessage('');
    
    // Stop typing indicator
    sendTyping(chat.id, false);
    if (typingTimeoutRef.current) {
      clearTimeout(typingTimeoutRef.current);
    }
    
    try {
      const sentMessage = await chatService.sendMessage({
        chat_id: chat.id,
        content: messageText,
        content_type: 'text'
      }, token, userId);
      
      addMessage(sentMessage);
      
    } catch (error) {
      console.error('Error sending message:', error);
      // Restore message on error
      setNewMessage(messageText);
    } finally {
      setIsSending(false);
    }
  };

  const formatChatTitle = () => {
    if (chat.type === 'group') {
      return chat.title || 'Grupo sem nome';
    }
    
    // For DM, show the other user's name
    const otherMember = chat.members.find(member => 
      member.keycloak_user_id !== currentUser?.keycloak_user_id
    );
    return otherMember?.display_name || 'Conversa';
  };

  const formatChatSubtitle = () => {
    if (chat.type === 'group') {
      return `${chat.members.length} membros`;
    }
    return '';
  };

  const formatMessageTime = (dateString: string) => {
    const date = new Date(dateString);
    return date.toLocaleTimeString('pt-PT', { 
      hour: '2-digit', 
      minute: '2-digit' 
    });
  };

  const getMessageAvatar = (message: Message) => {
    // Try to find the user from the users store first, then from chat members
    let user = users.find(u => u.keycloak_user_id === message.sender_id);
    
    if (!user) {
      user = chat.members.find(member => 
        member.keycloak_user_id === message.sender_id
      );
    }
    
    const displayName = user?.display_name || user?.username || message.sender_username || 'Unknown';
    const avatarUrl = user?.avatar_url || generateAvatarUrl(displayName, displayName);
    const initials = getInitials(displayName);
    
    // Return image with fallback to initials
    return (
      <img 
        src={avatarUrl} 
        alt={displayName} 
        style={{
          borderRadius: '50%', 
          objectFit: 'cover'
        }} 
        onError={(e) => {
          // Fallback to initials if image fails to load
          const target = e.target as HTMLImageElement;
          const parent = target.parentElement;
          if (parent) {
            parent.innerHTML = `
              <div style="
                width: 100%; 
                height: 100%; 
                border-radius: 50%; 
                background-color: #007bff;
                color: white;
                display: flex;
                align-items: center;
                justify-content: center;
                font-size: 12px;
                font-weight: bold;
              ">
                ${initials}
              </div>
            `;
          }
        }}
      />
    );
  };

  const getChatHeaderAvatar = () => {
    if (chat.type === 'group') {
      const title = chat.title || 'Grupo';
      const avatarUrl = chat.avatar_url || generateAvatarUrl(title, title);
      const initials = getInitials(title);
      
      return (
        <img 
          src={avatarUrl} 
          alt={title}
          style={{
            borderRadius: '50%', 
            objectFit: 'cover'
          }}
          onError={(e) => {
            const target = e.target as HTMLImageElement;
            const parent = target.parentElement;
            if (parent) {
              parent.innerHTML = `
                <div style="
                  width: 100%; 
                  height: 100%; 
                  border-radius: 50%; 
                  background-color: #28a745;
                  color: white;
                  display: flex;
                  align-items: center;
                  justify-content: center;
                  font-size: 18px;
                  font-weight: bold;
                ">
                  ${initials}
                </div>
              `;
            }
          }}
        />
      );
    } else {
      const currentChat = chats.find(c => c.id === chat.id);
      const otherMember = currentChat?.members.find(member => 
        member.keycloak_user_id !== currentUser?.keycloak_user_id
      ) || chat.members.find(member => 
        member.keycloak_user_id !== currentUser?.keycloak_user_id
      );
      const displayName = otherMember?.display_name || 'Utilizador';
      const avatarUrl = otherMember?.avatar_url || generateAvatarUrl(displayName, displayName);
      const initials = getInitials(displayName);
      
      return (
        <img 
          src={avatarUrl} 
          alt={displayName}
          style={{
            borderRadius: '50%', 
            objectFit: 'cover'
          }}
          onError={(e) => {
            const target = e.target as HTMLImageElement;
            const parent = target.parentElement;
            if (parent) {
              parent.innerHTML = `
                <div style="
                  width: 100%; 
                  height: 100%; 
                  border-radius: 50%; 
                  background-color: #007bff;
                  color: white;
                  display: flex;
                  align-items: center;
                  justify-content: center;
                  font-size: 18px;
                  font-weight: bold;
                ">
                  ${initials}
                </div>
              `;
            }
          }}
        />
      );
    }
  };

  const isOwnMessage = (message: Message) => {
    const isOwn = message.sender_id === currentUser?.keycloak_user_id;
    return isOwn;
  };

  const currentTypingUsers = typingUsers[chat.id] || [];
  const typingText = currentTypingUsers.length > 0 
    ? `${currentTypingUsers.join(', ')} ${currentTypingUsers.length === 1 ? 'está' : 'estão'} a escrever...`
    : '';

  return (
    <>
      <div className="chat-main-header">
        <div className="chat-header-avatar">
          {getChatHeaderAvatar()}
        </div>
        <div>
          <div className="chat-main-title">{formatChatTitle()}</div>
          <div className="chat-main-subtitle">{formatChatSubtitle()}</div>
        </div>
      </div>

      <div className="chat-messages">
        {isLoading ? (
          <div className="messages-loading">
            <div className="loading-spinner-small"></div>
            <span>A carregar mensagens...</span>
          </div>
        ) : messages.length === 0 ? (
          <div className="empty-state">
            <p>Ainda não há mensagens. Sê o primeiro a enviar!</p>
          </div>
        ) : (
          messages.map((message) => {
            const isOwn = isOwnMessage(message);
            const cssClass = `message ${isOwn ? 'own' : ''}`;
            
            return (
              <div
                key={message.id}
                className={cssClass}
              >
                {!isOwn && chat.type === 'group' && (
                  <div className="message-avatar">
                    {getMessageAvatar(message)}
                  </div>
                )}
                
                <div className="message-content">
                  <div className="message-header">
                    <span className="message-username">
                      {isOwn ? 'Tu' : message.sender_username}
                    </span>
                    <span className="message-time">
                      {formatMessageTime(message.created_at)}
                    </span>
                  </div>
                  <div className="message-body">
                    {message.body}
                  </div>
                </div>
              </div>
            );
          })
        )}
        <div ref={messagesEndRef} />
      </div>

      {typingText && (
        <div className="typing-indicator">
          {typingText}
        </div>
      )}

      <div className="chat-input-container">
        <form className="chat-input-form" onSubmit={handleSendMessage}>
          <textarea
            className="chat-input"
            placeholder="Escreve a tua mensagem..."
            value={newMessage}
            onChange={(e) => {
              setNewMessage(e.target.value);
              handleTyping();
            }}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && !e.shiftKey) {
                e.preventDefault();
                handleSendMessage(e);
              }
            }}
            disabled={isSending}
          />
          <button
            type="submit"
            className="send-btn"
            disabled={!newMessage.trim() || isSending}
          >
            {isSending ? 'A enviar...' : 'Enviar'}
          </button>
        </form>
      </div>
    </>
  );
};

export default ChatWindow;