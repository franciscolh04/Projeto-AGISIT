import React, { useEffect, useState } from 'react';
import { useChatStore } from '../../store/chatStore';
import { chatService, userService } from '../../services/apiService';
import { useWebSocket } from '../../services/websocketService';
import { useAuth } from '../../keycloak/AuthProvider';
import LoadingSpinner from '../../shared/loadingSpinner/LoadingSpinner';
import ChatList from './ChatList';
import ChatWindow from './ChatWindow';
import NewChatModal from './NewChatModal';
import './Chat.css';

const Chat: React.FC = () => {
  const { 
    setCurrentUser, 
    chats, 
    setChats, 
    activeChat, 
    setActiveChat,
    isLoading,
    setLoading 
  } = useChatStore();
  
  const [showNewChatModal, setShowNewChatModal] = useState(false);
  const { connect: connectWS } = useWebSocket();
  const { token, userId } = useAuth();

  // Initialize chat data
  useEffect(() => {
    const initializeChat = async () => {
      if (!token) return;
      
      setLoading(true);
      try {
        // Load current user
        const user = await userService.getCurrentUser(token, userId);
        setCurrentUser(user);
        
        // Load chats
        const userChats = await chatService.getChats(token, userId);
        setChats(userChats);
        
        // Connect WebSocket
        connectWS();
        
      } catch (error) {
        console.error('Error initializing chat:', error);
      } finally {
        setLoading(false);
      }
    };

    initializeChat();
  }, [token, userId]);

  const handleChatSelect = (chat: any) => {
    console.log('🎯 Selecting chat:', chat.id, 'Previous active:', activeChat?.id);
    setActiveChat(chat);
  };

  const handleNewChat = () => {
    setShowNewChatModal(true);
  };

  const handleNewChatClose = () => {
    setShowNewChatModal(false);
  };

  const handleNewChatCreated = (newChat: any) => {
    setChats([newChat, ...chats]);
    setActiveChat(newChat);
    setShowNewChatModal(false);
  };

  if (isLoading) {
    return <LoadingSpinner />;
  }

  return (
    <div className="chat-container">
      <div className="chat-sidebar">
        <div className="chat-header">
          <h2>Mensagens</h2>
          <button className="new-chat-btn" onClick={handleNewChat}>
            Nova Conversa
          </button>
        </div>
        
        <ChatList 
          chats={chats}
          activeChat={activeChat}
          onChatSelect={handleChatSelect}
        />
      </div>

      <div className="chat-main">
        {activeChat ? (
          <ChatWindow chat={activeChat} />
        ) : (
          <div className="empty-state">
            <h3>Bem-vindo ao AGISIT Chat!</h3>
            <p>Selecione uma conversa ou crie uma nova para começar.</p>
          </div>
        )}
      </div>

      {showNewChatModal && (
        <NewChatModal
          onClose={handleNewChatClose}
          onChatCreated={handleNewChatCreated}
        />
      )}
    </div>
  );
};

export default Chat;