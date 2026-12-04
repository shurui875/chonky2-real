#!/usr/bin/env bash
set -euo pipefail

# Build script for Chonky File Manager
# Builds both frontend (Vite) and backend (Rust) in the correct order.

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
ROOT_DIR="$(dirname "$SCRIPT_DIR")"

echo "=== Building frontend ==="
cd "$ROOT_DIR/frontend"
npm install
npm run build

echo "=== Building backend ==="
cd "$ROOT_DIR/backend"
export PATH="$HOME/.cargo/bin:$PATH"
cargo build --release

echo "=== Build complete ==="
echo "  Frontend: $ROOT_DIR/frontend/dist/"
echo "  Backend:  $ROOT_DIR/backend/target/release/file-manager"
echo ""
echo "To run:"
echo "  ROOT_DIR=/path/to/root FRONTEND_DIST=$ROOT_DIR/frontend/dist $ROOT_DIR/backend/target/release/file-manager"
