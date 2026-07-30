import { theme } from './theme';

export const fetchThumbnailFromURL = async (url) => {
  if (!url) return null;
  try {
    const response = await fetch(url);
    const html = await response.text();
    const match = html.match(/<meta[^>]*property="og:image"[^>]*content="([^"]*)"[^>]*>/i) ||
                  html.match(/<meta[^>]*content="([^"]*)"[^>]*property="og:image"[^>]*>/i);
    return match ? match[1] : null;
  } catch (e) {
    return null;
  }
};

export const getStatusBadgeStyle = (status) => {
  switch (status) {
    case '발송 완료':
      return { bg: '#dcfce7', text: theme.success, border: '#86efac' };
    case '처리 중':
      return { bg: '#dbeafe', text: theme.accent, border: '#93c5fd' };
    case '접수 완료':
      return { bg: '#fef3c7', text: theme.warning, border: '#fcd34d' };
    case '취소/거절':
      return { bg: '#fee2e2', text: theme.danger, border: '#fca5a5' };
    default:
      return { bg: theme.bg, text: theme.textLight, border: theme.border };
  }
};