@echo off
cd /d "c:\Users\sirasit\OneDrive\เดสก์ท็อป\manga_src\manga_web"
start "MangaWeb Server" /min cmd /c "node server.js"
timeout /t 2 /nobreak >nul
start "MangaWeb Tunnel" /min cmd /c "cloudflared tunnel --url http://127.0.0.1:3000 > tunnel.log 2>&1"
