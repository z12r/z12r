@echo off
setlocal EnableExtensions
chcp 65001 >nul
title ZZUE Party — Discord Activity Prototype

rem Always run from this .bat file's directory.
cd /d "%~dp0"
set "ROOT=%~dp0"
set "NODE_EXE="
set "NODE_DIR="
set "NPM_CMD="

 echo ==================================================
 echo   ZZUE Party — Discord Activity (Prototype)
 echo ==================================================
 echo.

rem Prefer a portable Node bundled with the project.
for %%D in ("%ROOT%node" "%ROOT%nodejs" "%ROOT%tools\node") do (
    if not defined NODE_EXE if exist "%%~D\node.exe" (
        set "NODE_EXE=%%~D\node.exe"
        set "NODE_DIR=%%~D"
    )
)

if defined NODE_EXE (
    set "PATH=%NODE_DIR%;%PATH%"
    if exist "%NODE_DIR%\npm.cmd" set "NPM_CMD=%NODE_DIR%\npm.cmd"
) else (
    where node >nul 2>nul
    if errorlevel 1 (
        echo [خطأ] لم يتم العثور على Node.js محمول داخل المشروع أو عالميًا.
        echo ثبّت Node.js LTS من https://nodejs.org/ أو ضع نسخة محمولة في node\node.exe.
        goto :fail
    )
    set "NODE_EXE=node.exe"
    set "NPM_CMD=npm.cmd"
)

if not defined NPM_CMD (
    where npm >nul 2>nul
    if errorlevel 1 (
        echo [خطأ] تم العثور على Node.js لكن npm غير موجود أو غير موجود في PATH.
        goto :fail
    )
    set "NPM_CMD=npm.cmd"
)

"%NODE_EXE%" --version >nul 2>nul
if errorlevel 1 (
    echo [خطأ] تعذر تشغيل Node.js المختار.
    goto :fail
)
call "%NPM_CMD%" --version >nul 2>nul
if errorlevel 1 (
    echo [خطأ] تعذر تشغيل npm.
    goto :fail
)

if not exist "%ROOT%package.json" (
    echo [خطأ] لم يتم العثور على package.json في مجلد المشروع.
    goto :fail
)

if not exist "%ROOT%.env" (
    if not exist "%ROOT%.env.example" (
        echo [خطأ] لا يوجد .env ولا .env.example.
        goto :fail
    )
    copy /Y "%ROOT%.env.example" "%ROOT%.env" >nul
    if errorlevel 1 (
        echo [خطأ] تعذر إنشاء .env من القالب.
        goto :fail
    )
    echo [خطوة مطلوبة] أُنشئ .env من القالب. ضع القيم محليًا ثم أعد التشغيل.
    echo لا تُدخل الأسرار في هذا الملف إن كان سيُرفع إلى Git أو يُشارك.
    start "تحرير .env" notepad.exe "%ROOT%.env"
    goto :done
)

rem Refuse to start with untouched placeholders; no credential is generated here.
findstr /C:"YOUR_ZZUE_CLIENT_ID_HERE" "%ROOT%.env" >nul 2>nul
if not errorlevel 1 (
    echo [خطأ] ما زالت قيمة Client ID الافتراضية موجودة في .env.
    echo راجع .env محليًا باستخدام بيانات التطبيق الموجود، ولا تنشئ تطبيقًا جديدًا.
    goto :fail
)
findstr /C:"YOUR_ZZUE_CLIENT_SECRET_HERE" "%ROOT%.env" >nul 2>nul
if not errorlevel 1 (
    echo [خطأ] ما زالت قيمة Client Secret الافتراضية موجودة في .env.
    echo لا تضغط Reset Secret تلقائيًا؛ قد يؤدي ذلك إلى كسر تكاملات قائمة.
    goto :fail
)

if not exist "%ROOT%server\node_modules" goto :install_deps
if not exist "%ROOT%client\node_modules" goto :install_deps
goto :deps_ok

:install_deps
echo [1/3] تثبيت اعتماديات الخادم والواجهة...
call "%NPM_CMD%" run install:all
if errorlevel 1 (
    echo [خطأ] فشل تثبيت الاعتماديات. لن نتابع إلى البناء.
    goto :fail
)

:deps_ok

if not exist "%ROOT%server\node_modules" (
    echo [خطأ] اعتماديات الخادم غير موجودة بعد التثبيت.
    goto :fail
)
if not exist "%ROOT%client\node_modules" (
    echo [خطأ] اعتماديات الواجهة غير موجودة بعد التثبيت.
    goto :fail
)

if not exist "%ROOT%client\dist\index.html" (
    echo [2/3] بناء واجهة Activity...
    call "%NPM_CMD%" run build
    if errorlevel 1 (
        echo [خطأ] فشل البناء. لن نبدأ الخادم.
        goto :fail
    )
)
if not exist "%ROOT%client\dist\index.html" (
    echo [خطأ] انتهى البناء دون إنشاء client\dist\index.html.
    goto :fail
)

echo [3/3] بدء الخادم المحلي فقط (هذا لا يثبت اتصال Discord).
echo العنوان المتوقع: http://localhost:3001
findstr /R /I /C:"^[ ]*ENABLE_BROWSER_DEMO[ ]*=[ ]*true[ ]*$" "%ROOT%.env" >nul 2>nul
if not errorlevel 1 echo [تحذير] ENABLE_BROWSER_DEMO=true. أوقفه إلى false قبل تشغيل أي نفق أو رابط عام.
echo لا تجعل Demo أو النفق عامًا؛ شغّل Quick Tunnel فقط للاختبار المقصود.
 echo لإيقاف الخادم استخدم Ctrl+C.
call "%NPM_CMD%" start
if errorlevel 1 (
    echo [خطأ] انتهى npm start برمز خطأ.
    goto :fail
)
goto :done

:fail
echo.
echo لم تكتمل العملية. راجع الرسالة أعلاه ثم أصلح السبب قبل إعادة المحاولة.
set "EXIT_CODE=1"
goto :finish

:done
set "EXIT_CODE=0"

:finish
pause
exit /b %EXIT_CODE%
