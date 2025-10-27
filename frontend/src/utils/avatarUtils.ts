export const generateAvatarUrl = (displayName: string, userId?: string): string => {
  // Use DiceBear API to generate consistent avatars based on user ID or name
  const seed = userId || displayName;
  return `https://api.dicebear.com/7.x/initials/svg?seed=${encodeURIComponent(seed)}&backgroundColor=007bff&textColor=ffffff`;
};

export const getInitials = (displayName: string): string => {
  return displayName
    .split(' ')
    .map(word => word.charAt(0))
    .join('')
    .substring(0, 2)
    .toUpperCase();
};