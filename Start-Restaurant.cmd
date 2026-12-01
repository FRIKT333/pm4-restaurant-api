@echo off
setlocal
chcp 65001 >nul
pushd "%~dp0" || exit /b 1

where node.exe >nul 2>&1
if errorlevel 1 (
  echo Требуется Node.js 24 с npm.
  goto failed
)
node -e "process.exit(process.versions.node.split('.')[0] === '24' && process.arch === 'x64' ? 0 : 1)"
if errorlevel 1 (
  echo Требуется Node.js 24 x64.
  goto failed
)

echo Установка зависимостей...
call npm.cmd install --include=dev --include=optional --prefer-offline --no-audit --no-fund --fetch-retries=1 --fetch-timeout=20000
if errorlevel 1 goto failed

if /i "%~1"=="--verify" (
  node scripts\start-local.js --verify
) else (
  node scripts\start-local.js
)
if errorlevel 1 goto failed
popd
exit /b 0

:failed
echo.
echo Запуск остановлен. Причина указана выше.
if /i not "%~1"=="--verify" pause
popd
exit /b 1
