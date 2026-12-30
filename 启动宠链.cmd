@echo off
chcp 65001 >nul
cd /d "%~dp0"
where node >nul 2>nul
if errorlevel 1 (
  echo 未找到 Node.js。请安装 Node.js 22 或更新版本后重试。
  pause
  exit /b 1
)
title 宠链工作台
echo 正在启动宠链工作台，请稍候...
node server.mjs --open
if errorlevel 1 (
  echo.
  echo 启动失败，请查看上面的错误信息。
  pause
)
