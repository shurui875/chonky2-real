import type { FavoriteItem } from '../types';

interface FavoritesSidebarProps {
  favorites: FavoriteItem[];
  currentPath: string;
  onNavigate: (path: string) => void;
  onRemove: (id: string) => void;
  onRename: (id: string, newName: string) => void;
}

export function FavoritesSidebar({
  favorites,
  currentPath,
  onNavigate,
  onRemove,
  onRename,
}: FavoritesSidebarProps) {
  return (
    <div className="favorites-sidebar">
      <div className="favorites-header">
        <span>Favorites</span>
        <span style={{ fontSize: 11, color: '#999', fontWeight: 400 }}>
          {favorites.length}
        </span>
      </div>
      <div className="favorites-list">
        {favorites.length === 0 && (
          <div
            style={{
              padding: '12px 16px',
              fontSize: 12,
              color: '#999',
              fontStyle: 'italic',
            }}
          >
            Right-click a folder and select "Add to Favorites" to pin it here.
          </div>
        )}
        {favorites.map((fav) => {
          const isActive = currentPath === fav.path;
          return (
            <div
              key={fav.id}
              className={`favorite-item ${isActive ? 'active' : ''}`}
              onClick={() => onNavigate(fav.path)}
              onContextMenu={(e) => {
                  e.preventDefault();
                  e.stopPropagation();
                  const newName = prompt('Rename favorite:', fav.name);
                  if (newName && newName !== fav.name) {
                    onRename(fav.id, newName);
                  }
                }}
              title={fav.path}
            >
              <svg
                className="favorite-item-icon"
                viewBox="0 0 24 24"
                fill="currentColor"
              >
                <path d="M10 4H4c-1.1 0-1.99.9-1.99 2L2 18c0 1.1.9 2 2 2h16c1.1 0 2-.9 2-2V8c0-1.1-.9-2-2-2h-8l-2-2z" />
              </svg>
              <span className="favorite-item-name">{fav.name}</span>
              <button
                className="favorite-item-remove"
                onClick={(e) => {
                  e.stopPropagation();
                  onRemove(fav.id);
                }}
                title="Remove from favorites"
              >
                &times;
              </button>
            </div>
          );
        })}
      </div>
    </div>
  );
}
