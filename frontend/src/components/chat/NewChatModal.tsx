import React, { useState, useEffect } from 'react';
import { type User } from '../../store/chatStore';
import { userService, chatService } from '../../services/apiService';
import { useAuth } from '../../keycloak/AuthProvider';
import { generateAvatarUrl} from '../../utils/avatarUtils';
import './NewChatModal.css';

interface NewChatModalProps {
  onClose: () => void;
  onChatCreated: (chat: any) => void;
}

const NewChatModal: React.FC<NewChatModalProps> = ({ onClose, onChatCreated }) => {
  const [users, setUsers] = useState<User[]>([]);
  const [selectedUsers, setSelectedUsers] = useState<User[]>([]);
  const [searchQuery, setSearchQuery] = useState('');
  const [chatType, setChatType] = useState<'dm' | 'group'>('dm');
  const [groupTitle, setGroupTitle] = useState('');
  const [groupAvatarUrl, setGroupAvatarUrl] = useState('');
  const [isLoading, setIsLoading] = useState(false);
  const [isCreating, setIsCreating] = useState(false);
  const { token, userId } = useAuth();

  // Load users
  useEffect(() => {
    const loadUsers = async () => {
      setIsLoading(true);
      try {
        const allUsers = await userService.getUsers(searchQuery, token, userId);
        setUsers(allUsers);
      } catch (error) {
        console.error('Error loading users:', error);
      } finally {
        setIsLoading(false);
      }
    };

    const timeoutId = setTimeout(loadUsers, 300); // Debounce search
    return () => clearTimeout(timeoutId);
  }, [searchQuery]);

  const handleUserToggle = (user: User) => {
    setSelectedUsers(prev => {
      const isSelected = prev.some(u => u.id === user.id);
      
      if (isSelected) {
        return prev.filter(u => u.id !== user.id);
      } else {
        const newSelected = [...prev, user];
        
        // Auto-switch to group if more than 1 user selected
        if (newSelected.length > 1) {
          setChatType('group');
        }
        
        return newSelected;
      }
    });
  };

  const handleChatTypeChange = (type: 'dm' | 'group') => {
    setChatType(type);
    
    // If switching to DM and more than 1 user selected, keep only the first
    if (type === 'dm' && selectedUsers.length > 1) {
      setSelectedUsers([selectedUsers[0]]);
    }
  };

  const handleCreateChat = async () => {
    if (selectedUsers.length === 0) return;
    
    if (chatType === 'dm' && selectedUsers.length !== 1) {
      alert('Seleciona exatamente 1 utilizador para conversa direta');
      return;
    }
    
    if (chatType === 'group' && selectedUsers.length < 2) {
      alert('Seleciona pelo menos 2 utilizadores para grupo');
      return;
    }
    
    if (chatType === 'group' && !groupTitle.trim()) {
      alert('Escreve um título para o grupo');
      return;
    }
    
    setIsCreating(true);
    try {
      if (!userId) {
        throw new Error('User not authenticated');
      }

      const chatData = {
        type: chatType,
        title: chatType === 'group' ? groupTitle.trim() : undefined,
        avatar_url: chatType === 'group' && groupAvatarUrl.trim() ? groupAvatarUrl.trim() : undefined,
        member_ids: [userId, ...selectedUsers.map(user => user.keycloak_user_id)]
      };
      
      const newChat = await chatService.createChat(chatData, token, userId);
      onChatCreated(newChat);
      
    } catch (error) {
      console.error('Error creating chat:', error);
      alert('Erro ao criar conversa. Tenta novamente.');
    } finally {
      setIsCreating(false);
    }
  };

  const filteredUsers = users.filter(user =>
    user.keycloak_user_id !== userId &&
    (user.display_name.toLowerCase().includes(searchQuery.toLowerCase()) ||
    user.username.toLowerCase().includes(searchQuery.toLowerCase()))
  );

  return (
    <div className="modal-overlay" onClick={onClose}>
      <div className="modal-content" onClick={e => e.stopPropagation()}>
        <div className="modal-header">
          <h2>Nova Conversa</h2>
          <button className="close-btn" onClick={onClose}>×</button>
        </div>

        <div className="modal-body">
          {/* Chat type selection */}
          <div className="chat-type-selector">
            <label>
              <input
                type="radio"
                name="chatType"
                value="dm"
                checked={chatType === 'dm'}
                onChange={() => handleChatTypeChange('dm')}
              />
              Conversa Direta
            </label>
            <label>
              <input
                type="radio"
                name="chatType"
                value="group"
                checked={chatType === 'group'}
                onChange={() => handleChatTypeChange('group')}
              />
              Grupo
            </label>
          </div>

          {/* Group title input */}
          {chatType === 'group' && (
            <div className="group-title-input">
              <input
                type="text"
                placeholder="Título do grupo"
                value={groupTitle}
                onChange={(e) => setGroupTitle(e.target.value)}
              />
              <input
                type="text"
                placeholder="URL da foto do grupo (opcional)"
                value={groupAvatarUrl}
                onChange={(e) => setGroupAvatarUrl(e.target.value)}
              />
            </div>
          )}

          {/* User search */}
          <div className="user-search">
            <input
              type="text"
              placeholder="Pesquisar utilizadores..."
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
            />
          </div>

          {/* Selected users */}
          {selectedUsers.length > 0 && (
            <div className="selected-users">
              <div className="selected-users-label">Selecionados:</div>
              <div className="selected-users-list">
                {selectedUsers.map(user => (
                  <div key={user.id} className="selected-user">
                    <span>{user.display_name}</span>
                    <button onClick={() => handleUserToggle(user)}>×</button>
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* User list */}
          <div className="user-list">
            {isLoading ? (
              <div className="user-list-loading">
                <div className="loading-spinner-small"></div>
                <span>A carregar utilizadores...</span>
              </div>
            ) : filteredUsers.length === 0 ? (
              <div className="empty">Nenhum utilizador encontrado</div>
            ) : (
              filteredUsers.map(user => {
                const isSelected = selectedUsers.some(u => u.id === user.id);
                const canSelect = chatType === 'group' || selectedUsers.length === 0 || isSelected;
                
                return (
                  <div
                    key={user.id}
                    className={`user-item ${isSelected ? 'selected' : ''} ${!canSelect ? 'disabled' : ''}`}
                    onClick={() => canSelect && handleUserToggle(user)}
                  >
                    <div className="user-avatar">
                      {user.avatar_url ? (
                        <img 
                          src={user.avatar_url}
                          alt={user.display_name} 
                          style={{width: '100%', height: '100%', borderRadius: '50%', objectFit: 'cover'}} 
                        />
                      ) : (
                        <img 
                          src={generateAvatarUrl(user.display_name)}
                          alt={user.display_name} 
                          style={{width: '100%', height: '100%', borderRadius: '50%', objectFit: 'cover'}} 
                          onError={(e) => {
                            // Final fallback to initials
                            const target = e.target as HTMLImageElement;
                            target.style.display = 'none';
                            const parent = target.parentElement;
                            if (parent) {
                              parent.textContent = generateAvatarUrl(user.display_name);
                              parent.style.display = 'flex';
                              parent.style.alignItems = 'center';
                              parent.style.justifyContent = 'center';
                              parent.style.backgroundColor = '#007bff';
                              parent.style.color = 'white';
                              parent.style.fontSize = '12px';
                              parent.style.fontWeight = 'bold';
                            }
                          }}
                        />
                      )}
                    </div>
                    <div className="user-info">
                      <div className="user-name">{user.display_name}</div>
                      <div className="user-username">@{user.username}</div>
                    </div>
                    {isSelected && <div className="check-icon">✓</div>}
                  </div>
                );
              })
            )}
          </div>
        </div>

        <div className="modal-footer">
          <button className="cancel-btn" onClick={onClose}>
            Cancelar
          </button>
          <button
            className="create-btn"
            onClick={handleCreateChat}
            disabled={selectedUsers.length === 0 || isCreating}
          >
            {isCreating ? 'A criar...' : 'Criar Conversa'}
          </button>
        </div>
      </div>
    </div>
  );
};

export default NewChatModal;