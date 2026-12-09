@echo off
rem Ortak Zeka arayuzu: cift tiklayinca sunucuyu kucultulmus pencerede baslatir ve tarayicida acar.
rem Sunucu zaten aciksa yalniz tarayiciyi acar. Kucultulmus pencereyi kapatinca arayuz durur.
cd /d "%~dp0"
where node >nul 2>&1
if errorlevel 1 (
  echo Node.js bulunamadi. https://nodejs.org adresinden kurup tekrar deneyin.
  pause
  exit /b 1
)
start "Ortak Zeka arayuzu" /min node arayuz\sunucu.mjs --ac
