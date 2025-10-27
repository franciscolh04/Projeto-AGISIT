import React from 'react';
import { useAuth } from '../../keycloak/AuthProvider';
import { generateAvatarUrl, getInitials } from '../../utils/avatarUtils';
import type { Chat } from '../../store/chatStore';

interface ChatListProps {
  chats: Chat[];
  activeChat: Chat | null;
  onChatSelect: (chat: Chat) => void;
}

const ChatList: React.FC<ChatListProps> = ({ chats, activeChat, onChatSelect }) => {
  const { userId } = useAuth();
  
  const formatChatTitle = (chat: Chat) => {
    if (chat.type === 'group') {
      return chat.title || 'Grupo sem nome';
    }
    
    // For DM, show the other user's name
    const otherMember = chat.members.find(member => 
      member.keycloak_user_id !== userId
    );
    return otherMember?.display_name || 'Conversa';
  };

  const formatLastMessage = (chat: Chat) => {
    if (!chat.last_message) return 'Sem mensagens';
    
    const sender = chat.last_message.sender_username ? 
      `${chat.last_message.sender_username}: ` : '';
    
    return `${sender}${chat.last_message.body || 'Mensagem'}`;
  };

  const formatTime = (dateString: string) => {
    const date = new Date(dateString);
    const now = new Date();
    const diffInHours = (now.getTime() - date.getTime()) / (1000 * 60 * 60);
    
    if (diffInHours < 24) {
      return date.toLocaleTimeString('pt-PT', { 
        hour: '2-digit', 
        minute: '2-digit' 
      });
    } else {
      return date.toLocaleDateString('pt-PT', { 
        day: '2-digit', 
        month: '2-digit' 
      });
    }
  };

  const getChatAvatar = (chat: Chat) => {
    if (chat.type === 'group') {
      // For groups, use group avatar or generate one from title
      const title = chat.title || 'Grupo';
      const avatarUrl = chat.avatar_url || generateAvatarUrl(title, title);
      const initials = getInitials(title);
      
      return (
        <img 
          src={avatarUrl} 
          alt={title}
          style={{
            width: '100%', 
            height: '100%', 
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
                  font-size: 14px;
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
      // For DM, show the other user's avatar
      const otherMember = chat.members.find(member => 
        member.keycloak_user_id !== userId
      );
      const displayName = otherMember?.display_name || 'Usuário';
      const avatarUrl = otherMember?.avatar_url || generateAvatarUrl(displayName, displayName);
      const initials = getInitials(displayName);
      
      return (
        <img 
          src={avatarUrl} 
          alt={displayName}
          style={{
            width: '100%', 
            height: '100%', 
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
                  font-size: 14px;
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

  if (chats.length === 0) {
    return (
      <div className="empty-state" style={{ padding: '40px 20px' }}>
        <p>Nenhuma conversa encontrada.</p>
      </div>
    );
  }

  return (
    <div className="chat-list">
      {chats.map((chat) => (
        <div
          key={chat.id}
          className={`chat-item ${activeChat?.id === chat.id ? 'active' : ''}`}
          onClick={() => onChatSelect(chat)}
        >
          <div className="chat-avatar">
            {getChatAvatar(chat)}
          </div>
          
          <div className="chat-info">
            <div className="chat-title">
              {formatChatTitle(chat)}
            </div>
            <div className="chat-last-message">
              {formatLastMessage(chat)}
            </div>
          </div>
          
          <div className="chat-meta">
            {chat.last_message && (
              <div className="chat-time">
                {formatTime(chat.last_message.created_at)}
              </div>
            )}
            {chat.unread_count > 0 && (
              <div className="unread-badge">
                {chat.unread_count > 99 ? '99+' : chat.unread_count}
              </div>
            )}
          </div>
        </div>
      ))}
    </div>
  );
};

export default ChatList;