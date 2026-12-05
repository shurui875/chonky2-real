# Chonky File Manager - Deployment Guide for Ubuntu 22

## Prerequisites

- Rust 1.70+ (install via rustup: `curl --proto '=https' --tlsv1.2 -sSf https://sh.rustup.rs | sh`)
- Node.js 18+ and npm
- Ubuntu 22.04 LTS

## Quick Build & Run

```bash
# 1. Build everything
cd deploy
chmod +x build.sh
./build.sh

# 2. Run (defaults to $HOME as root directory)
./backend/target/release/file-manager

# 3. Open browser
# http://localhost:8080
```

## Configuration

| Environment Variable | Default | Description |
|---|---|---|
| `ROOT_DIR` | `$HOME` | Root directory for file operations |
| `FRONTEND_DIST` | `../frontend/dist` (relative to exe) | Path to built frontend |
| `ACCESS_TOKEN` | auto-generated (`openssl rand -hex 24`) | Access token; the web page asks the user for it on load (login screen) and validates it against `/api/auth` |
| `RUST_LOG` | `info` | Log level (error, warn, info, debug, trace) |
| `PORT` | `8080` | (Not yet configurable; edit main.rs to change) |

> **How auth works:** when the page loads, the frontend shows a login
> screen and asks for the access token. The token is validated against
> the backend (`POST /api/auth`) and stored in `sessionStorage` — the app
> then works normally until the session expires or the backend restarts
> with a different token. Retrieve the generated token from the server
> logs at startup, or set `ACCESS_TOKEN` explicitly for a stable secret.

## Systemd Service (Production)

```bash
# 1. Copy project to /opt
sudo cp -r /home/zhengsr/projects/chonky2-ex /opt/chonky-file-manager

# 2. Build
cd /opt/chonky-file-manager/deploy && ./build.sh

# 3. Edit service file paths
sudo nano /opt/chonky-file-manager/deploy/chonky-file-manager.service
# Adjust User, WorkingDirectory, ExecStart, Environment paths

# 4. Install and enable
sudo cp /opt/chonky-file-manager/deploy/chonky-file-manager.service /etc/systemd/system/
sudo systemctl daemon-reload
sudo systemctl enable chonky-file-manager
sudo systemctl start chonky-file-manager

# 5. Check status
sudo systemctl status chonky-file-manager
sudo journalctl -u chonky-file-manager -f
```

## Nginx Reverse Proxy (Optional)

```nginx
server {
    listen 80;
    server_name your-domain.com;

    location / {
        proxy_pass http://127.0.0.1:8080;
        proxy_set_header Host $host;
        proxy_set_header X-Real-IP $remote_addr;
        proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
        proxy_set_header X-Forwarded-Proto $scheme;

        # WebSocket support (if needed)
        proxy_http_version 1.1;
        proxy_set_header Upgrade $http_upgrade;
        proxy_set_header Connection "upgrade";

        # File upload size
        client_max_body_size 100M;
    }
}
```

## Features

- **Directory browsing** with Chonky2 React component (Windows 11 File Explorer-like)
- **Create file from clipboard** supporting PNG, Markdown, YAML, JSON, and plain text
- **Drag-and-drop file upload** directly into the file list area
- **Copy full path** of any file entry via context menu
- **Favorites** sidebar with localStorage persistence for quick directory access
- **List/Compact/Grid view modes** (built-in Chonky actions)
- **Sort by name/size/date** (built-in Chonky actions)
- **Create folders, delete, rename** entries
- **Read and download** files
- Path bar with clickable breadcrumb navigation

## API Endpoints

| Method | Path | Description |
|---|---|---|
| GET | `/api/root` | Get root directory info |
| GET | `/api/list?path=.` | List directory contents |
| POST | `/api/mkdir` | Create directory `{path}` |
| POST | `/api/create-file` | Create file `{path, content, content_type}` |
| POST | `/api/write` | Write/overwrite file |
| GET | `/api/read?path=` | Read file content |
| DELETE | `/api/delete` | Delete file/directory |
| POST | `/api/rename` | Rename `{from, to}` |
| POST | `/api/upload` | Multipart file upload |
| GET | `/api/download?path=` | Download file |

> AI生成
