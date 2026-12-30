@echo off
chcp 65001 > nul
title 歡樂派對桌遊屋 - 伺服器啟動中
echo ==========================================
echo   歡樂派對桌遊屋 (9款多人同樂小遊戲)
echo ==========================================
echo.
echo 正在啟動本機伺服器 (http://localhost:3000)...
echo 同網段夥伴可使用您的區網 IP:3000 一同連線遊玩！
echo.
start "" "http://localhost:3000"
node "%~dp0server.js"
pause
