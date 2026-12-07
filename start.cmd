@echo off
chcp 65001 >nul
cd /d "%~dp0"

echo Starting Travel Route Agent Backend (http://127.0.0.1:8000)...
start "TravelAgent-Backend" cmd /k "python -m uvicorn backend.main:app --host 127.0.0.1 --port 8000 --reload"

echo Starting Travel Route Agent Frontend (http://127.0.0.1:5173)...
start "TravelAgent-Frontend" cmd /k "npm --prefix frontend run dev"

echo.
echo Web UI:   http://127.0.0.1:5173
echo API Docs: http://127.0.0.1:8000/docs
echo.
echo Both services are starting in separate windows. Close those windows to stop.
