# Chonky File Manager

Web-based file management system with a Windows 11 File Explorer-like experience.

## Tech Stack

- **Frontend**: React 18 + TypeScript + Vite, using [Chonky2](https://chonky.io) file browser component
- **Backend**: Rust + Axum (HTTP) + Tokio (async runtime)
- **Storage**: Direct filesystem access on the host machine

## Project Structure

```
chonky2-ex/
├── backend/                 # Rust backend (axum HTTP server)
│   ├── Cargo.toml
│   └── src/
│       ├── main.rs          # Server bootstrap, static file serving, SPA fallback
│       └── handlers/
│           └── mod.rs       # All API handlers (list, mkdir, create, read, write, delete, rename, upload, download)
├── frontend/               # React frontend (Vite + TypeScript)
│   ├── package.json
│   ├── vite.config.ts
│   └── src/
│       ├── main.tsx         # Entry point
│       ├── App.tsx          # Root component
│       ├── types/           # TypeScript type definitions
│       ├── provider/        # API client (FileProvider.ts)
│       ├── hooks/           # useFavorites hook (localStorage)
│       ├── styles/          # Global CSS (Windows 11 styling)
│       └── components/
│           ├── FileManager.tsx       # Main component (Chonky integration, drag-drop, actions)
│           ├── FavoritesSidebar.tsx  # Favorites sidebar
│           └── ClipboardCreateDialog.tsx  # Create file from clipboard
└── deploy/
    ├── build.sh            # Build script (frontend + backend)
    ├── chonky-file-manager.service  # systemd unit file
    └── README.md           # Deployment guide
```

## Build & Run

```bash
cd deploy && ./build.sh
ROOT_DIR=/path/to/root ./backend/target/release/file-manager
# Open http://localhost:8080
```

See [deploy/README.md](deploy/README.md) for full deployment instructions including systemd and nginx.

> AI生成
