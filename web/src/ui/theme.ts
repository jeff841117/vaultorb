// 白天／夜間模式：記在 localStorage，沒選過時跟隨系統設定。
// index.html 有一段相同邏輯的內嵌程式，在畫面出現前先設好 data-theme，避免閃一下錯的主題。
import {useCallback, useState} from 'react';

export type Theme = 'light' | 'dark';
const KEY = 'vaultorb:theme';

export function currentTheme(): Theme {
  return document.documentElement.dataset.theme === 'light' ? 'light' : 'dark';
}

export function useTheme(): [Theme, () => void] {
  const [theme, setTheme] = useState<Theme>(currentTheme);
  const toggle = useCallback(() => {
    const next: Theme = currentTheme() === 'light' ? 'dark' : 'light';
    document.documentElement.dataset.theme = next;
    try { localStorage.setItem(KEY, next); } catch { /* 無法記錄時只影響這次瀏覽 */ }
    setTheme(next);
  }, []);
  return [theme, toggle];
}
