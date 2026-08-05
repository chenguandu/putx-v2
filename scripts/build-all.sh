#!/usr/bin/env bash
# PutX.cn 一键打包脚本（Linux/macOS）
# 产出：前端镜像 + 后端镜像 + Chrome 扩展 zip（release/）
set -euo pipefail
cd "$(dirname "$0")/.."

echo "=========================================="
echo " PutX.cn 三包打包脚本 (Linux/macOS)"
echo "=========================================="

echo ""
echo "[1/3] 构建前端 (client)..."
(cd client && npm run build)

echo ""
echo "[2/3] 构建 Chrome 扩展..."
(cd client && npm run build:extension)

mkdir -p release
rm -f release/PutX-extension.zip
(cd client/dist-extension && zip -r ../../release/PutX-extension.zip .)
echo "     [扩展包] release/PutX-extension.zip"

echo ""
echo "[3/3] 构建 Docker 镜像 (前端 + 后端)..."
docker compose build

echo ""
echo "=========================================="
echo " 打包完成！"
echo "   - 前端镜像: putx/frontend:latest"
echo "   - 后端镜像: putx/backend:latest"
echo "   - 扩展包:   release/PutX-extension.zip"
echo " 部署: docker compose up -d"
echo "=========================================="
