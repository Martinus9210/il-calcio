@echo off
cd /d "%~dp0"
where node >nul 2>nul
if errorlevel 1 (
 echo Instala Node.js 24 para iniciar el servidor o abre la demo en entregas.
 pause
 exit /b 1
)
start "" /b cmd /c "timeout /t 2 >nul & start http://127.0.0.1:38752"
node app.cjs
pause
