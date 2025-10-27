import React, { useState, useEffect } from 'react';
import { useChatStore } from '../../store/chatStore';
import { userService } from '../../services/apiService';
import { useAuth } from '../../keycloak/AuthProvider';
import LoadingSpinner from '../../shared/loadingSpinner/LoadingSpinner';
import { useWebSocket } from '../../services/websocketService';
import './Profile.css';

const Profile: React.FC = () => {
  const { currentUser, setCurrentUser } = useChatStore();
  const { logout, token, userId } = useAuth();
  const { sendNotification } = useWebSocket();
  
  const [isEditing, setIsEditing] = useState(false);
  const [isLoading, setIsLoading] = useState(false);
  const [isSaving, setIsSaving] = useState(false);
  
  const [formData, setFormData] = useState({
    display_name: '',
    email: '',
    about: '',
    avatar_url: ''
  });

  // Load current user data
  useEffect(() => {
    const loadUserData = async () => {
      if (currentUser) {
        setFormData({
          display_name: currentUser.display_name || '',
          email: currentUser.email || '',
          about: currentUser.about || '',
          avatar_url: currentUser.avatar_url || ''
        });
      } else {
        setIsLoading(true);
        try {
          const user = await userService.getCurrentUser(token, userId);
          setCurrentUser(user);
          setFormData({
            display_name: user.display_name || '',
            email: user.email || '',
            about: user.about || '',
            avatar_url: user.avatar_url || ''
          });
        } catch (error) {
          console.error('Error loading user data:', error);
        } finally {
          setIsLoading(false);
        }
      }
    };

    loadUserData();
  }, [currentUser, token, userId]);

  const handleInputChange = (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => {
    const { name, value } = e.target;
    setFormData(prev => ({
      ...prev,
      [name]: value
    }));
  };

  const handleSave = async () => {
    setIsSaving(true);
    try {
      const updatedUser = await userService.updateProfile(formData, token, userId);
      setCurrentUser(updatedUser);
      
      // After successful update, send a notification via WebSocket
      if (currentUser?.id) {
        sendNotification({
          type: 'user_profile_updated',
          user_id: currentUser.id,
          display_name: formData.display_name,
          avatar_url: formData.avatar_url
        });
      }
      
      setIsEditing(false);
    } catch (error) {
      console.error('Error updating profile:', error);
      alert('Erro ao atualizar perfil. Tenta novamente.');
    } finally {
      setIsSaving(false);
    }
  };

  const handleCancel = () => {
    if (currentUser) {
      setFormData({
        display_name: currentUser.display_name || '',
        email: currentUser.email || '',
        about: currentUser.about || '',
        avatar_url: currentUser.avatar_url || ''
      });
    }
    setIsEditing(false);
  };

  const formatDate = (dateString: string) => {
    return new Date(dateString).toLocaleDateString('pt-PT', {
      year: 'numeric',
      month: 'long',
      day: 'numeric'
    });
  };

  if (isLoading) {
    return <LoadingSpinner />;
  }

  if (!currentUser) {
    return (
      <div className="profile-container">
        <div className="error-state">
          <h3>Erro ao carregar perfil</h3>
          <p>Não foi possível carregar os dados do utilizador.</p>
        </div>
      </div>
    );
  }

  return (
    <div className="profile-container">
      <div className="profile-header">
        <h1>Meu Perfil</h1>
        <div className="profile-actions">
          {!isEditing ? (
            <>
              <button className="edit-btn" onClick={() => setIsEditing(true)}>
                Editar Perfil
              </button>
              <button className="logout-btn" onClick={logout}>
                Sair
              </button>
            </>
          ) : (
            <>
              <button className="cancel-btn" onClick={handleCancel}>
                Cancelar
              </button>
              <button 
                className="save-btn" 
                onClick={handleSave}
                disabled={isSaving}
              >
                {isSaving ? 'A guardar...' : 'Guardar'}
              </button>
            </>
          )}
        </div>
      </div>

      <div className="profile-content">
        <div className="profile-avatar-section">
          <div className="profile-avatar">
            {formData.avatar_url ? (
              <img src={formData.avatar_url} alt="Avatar" />
            ) : (
              <div className="avatar-placeholder">
                {formData.display_name.charAt(0).toUpperCase()}
              </div>
            )}
          </div>
          
          {isEditing && (
            <div className="avatar-input">
              <label>URL do Avatar:</label>
              <input
                type="url"
                name="avatar_url"
                value={formData.avatar_url}
                onChange={handleInputChange}
                placeholder="https://exemplo.com/avatar.jpg"
              />
            </div>
          )}
        </div>

        <div className="profile-fields">
          <div className="field-group">
            <label>Nome de Utilizador:</label>
            <div className="field-value readonly">
              @{currentUser.username}
            </div>
            <div className="field-help">
              O nome de utilizador não pode ser alterado
            </div>
          </div>

          <div className="field-group">
            <label>Nome de Exibição:</label>
            {isEditing ? (
              <input
                type="text"
                name="display_name"
                value={formData.display_name}
                onChange={handleInputChange}
                required
              />
            ) : (
              <div className="field-value">
                {currentUser.display_name}
              </div>
            )}
          </div>

          <div className="field-group">
            <label>Email:</label>
            {isEditing ? (
              <input
                type="email"
                name="email"
                value={formData.email}
                onChange={handleInputChange}
              />
            ) : (
              <div className="field-value">
                {currentUser.email || 'Não informado'}
              </div>
            )}
          </div>

          <div className="field-group">
            <label>Sobre:</label>
            {isEditing ? (
              <textarea
                name="about"
                value={formData.about}
                onChange={handleInputChange}
                placeholder="Conta um pouco sobre ti..."
                rows={4}
              />
            ) : (
              <div className="field-value">
                {currentUser.about || 'Olá! Já estou no AGISIT Chat.'}
              </div>
            )}
          </div>

          <div className="field-group">
            <label>Membro desde:</label>
            <div className="field-value readonly">
              {formatDate(currentUser.created_at)}
            </div>
          </div>

          {currentUser.last_seen && (
            <div className="field-group">
              <label>Última vez online:</label>
              <div className="field-value readonly">
                {formatDate(currentUser.last_seen)}
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};

export default Profile;