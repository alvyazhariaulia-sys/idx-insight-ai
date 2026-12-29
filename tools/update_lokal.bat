@echo off
REM ============================================================
REM  Update data IDX dari laptop (opsional, melengkapi update cloud)
REM  IDX memblokir server GitHub, tapi biasanya tidak memblokir
REM  jaringan rumah/kampus di Indonesia. Script ini mengambil data
REM  lengkap (frekuensi, asing, broker, Daily Statistics) lalu
REM  mengirimnya ke GitHub. Dashboard online ikut ter-update.
REM
REM  Syarat sekali saja: Python 3 dan Git sudah terpasang, dan folder
REM  repo ini hasil "git clone" (bukan download zip).
REM  Jalankan: klik dua kali file ini, sebaiknya sesudah jam 17.00.
REM ============================================================
cd /d "%~dp0.."
echo [1/4] Mengambil versi terbaru dari GitHub...
git pull --rebase || goto :err
echo [2/4] Memasang library (sekali saja, lalu cepat)...
python -m pip install --quiet --disable-pip-version-check curl_cffi yfinance pandas || goto :err
echo [3/4] Mengambil data IDX + Yahoo...
python tools\update_data.py || goto :err
echo [4/4] Mengirim data ke GitHub...
git add data
git diff --cached --quiet && (echo Tidak ada data baru.) || (git commit -m "Update data dari laptop %date% %time:~0,5%" && git push)
echo Selesai. Dashboard online ter-update 1-2 menit lagi.
pause
exit /b 0
:err
echo Ada langkah yang gagal. Lihat pesan di atas.
pause
exit /b 1
