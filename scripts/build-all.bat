# PutX.cn 一键打包脚本（Windows）
# 产出：前端镜像 + 后端镜像 + Chrome 扩展 zip（release/）
@echo off
setlocal enabledelayedexpansion
cd /d "%~dp0.."

echo ==========================================
echo  PutX.cn 三包打包脚本 (Windows)
echo ==========================================

echo.
echo [1/3] 构建前端 (client)...
pushd client
call npm run build
if errorlevel 1 goto :error
popd

echo.
echo [2/3] 构建 Chrome 扩展...
pushd client
call npm run build:extension
if errorlevel 1 goto :error
popd

if not exist release mkdir release
if exist release\PutX-extension.zip del release\PutX-extension.zip
powershell -NoProfile -Command "Compress-Archive -Path 'client\dist-extension\*' -DestinationPath 'release\PutX-extension.zip' -Force"
if errorlevel 1 goto :error
echo     [扩展包] release\PutX-extension.zip

echo.
echo [3/3] 构建 Docker 镜像 (前端 + 后端)...
docker compose build
if errorlevel 1 goto :error

echo.
echo ==========================================
echo  打包完成！
echo    - 前端镜像: putx/frontend:latest
echo    - 后端镜像: putx/backend:latest
echo    - 扩展包:   release\PutX-extension.zip
echo  部署: docker compose up -d
echo ==========================================
goto :eof

:error
echo.
echo [错误] 打包失败，请检查上方输出。
exit /b 1
