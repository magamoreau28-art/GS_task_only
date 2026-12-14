@echo off
rem Double-click to test the new task locally: starts a small web server and opens the task in the browser.
rem Close this window to stop the server.
cd /d "%~dp0"
rem the browser opens 2 s later, once the server is running (opened earlier, it showed the task from its cache and
rem then failed to download the images)
start "" /min cmd /c "timeout /t 2 /nobreak >nul & start "" http://127.0.0.1:8000/goal_task.html"
python -m http.server 8000 --bind 127.0.0.1
