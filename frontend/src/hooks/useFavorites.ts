import { useState, useCallback, useEffect } from 'react';
import type { FavoriteItem } from '../types';

const STORAGE_KEY = 'chonky-favorites';

function loadFavorites(): FavoriteItem[] {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (raw) return JSON.parse(raw);
  } catch {}
  return [];
}

function saveFavorites(items: FavoriteItem[]) {
  localStorage.setItem(STORAGE_KEY, JSON.stringify(items));
}

export function useFavorites() {
  const [favorites, setFavorites] = useState<FavoriteItem[]>(loadFavorites);

  useEffect(() => {
    saveFavorites(favorites);
  }, [favorites]);

  const addFavorite = useCallback((name: string, path: string) => {
    setFavorites((prev) => {
      if (prev.some((f) => f.path === path)) return prev;
      return [...prev, { id: `fav-${Date.now()}`, name, path }];
    });
  }, []);

  const removeFavorite = useCallback((id: string) => {
    setFavorites((prev) => prev.filter((f) => f.id !== id));
  }, []);

  const renameFavorite = useCallback((oldPath: string, newName: string, newPath: string) => {
    setFavorites((prev) =>
      prev.map((f) =>
        f.path === oldPath ? { ...f, name: newName, path: newPath } : f
      )
    );
  }, []);

  // Change the display label of a favorite without changing the underlying path
  const renameFavoriteLabel = useCallback((id: string, newName: string) => {
    setFavorites((prev) =>
      prev.map((f) => (f.id === id ? { ...f, name: newName } : f))
    );
  }, []);

  const isFavorite = useCallback(
    (path: string) => favorites.some((f) => f.path === path),
    [favorites]
  );

  return { favorites, addFavorite, removeFavorite, renameFavorite, renameFavoriteLabel, isFavorite };
}
