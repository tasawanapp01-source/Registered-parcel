@echo off
chcp 65001 >nul
echo ============================================================================
echo   ระบบติดตั้ง GitHub Pages และ GitHub Actions อัตโนมัติ (Parcel Registration System)
echo ============================================================================
echo.

if not exist ".github\workflows" mkdir ".github\workflows"
if not exist "public" mkdir "public"
type nul > "public\.nojekyll"

(
echo name: Deploy Student Parcel System to GitHub Pages
echo.
echo on:
echo   push:
echo     branches:
echo       - main
echo       - master
echo   workflow_dispatch:
echo.
echo permissions:
echo   contents: read
echo   pages: write
echo   id-token: write
echo.
echo concurrency:
echo   group: "pages"
echo   cancel-in-progress: false
echo.
echo jobs:
echo   build:
echo     runs-on: ubuntu-latest
echo     steps:
echo       - name: 1. Checkout Source Code
echo         uses: actions/checkout@v4
echo.
echo       - name: 2. Setup Node.js Environment
echo         uses: actions/setup-node@v4
echo         with:
echo           node-version: 22
echo.
echo       - name: 3. Ensure Firebase Config Exists
echo         run: ^|
echo           if [ ! -f "firebase-applet-config.json" ]; then
echo             cat ^<^< 'EOF' ^> firebase-applet-config.json
echo           {
echo             "projectId": "gen-lang-client-0068612636",
echo             "appId": "1:294915648858:web:b83089c20ab24a27505763",
echo             "apiKey": "AIzaSyAXCabVQnk0VqfCglvmiFSHeEtucZou3Mc",
echo             "authDomain": "gen-lang-client-0068612636.firebaseapp.com",
echo             "firestoreDatabaseId": "ai-studio-studentparcelman-0e2e98b1-248f-4518-ba3e-e8f8df5fc899",
echo             "storageBucket": "gen-lang-client-0068612636.firebasestorage.app",
echo             "messagingSenderId": "294915648858",
echo             "measurementId": "",
echo             "oAuthClientId": "294915648858-pl0knt6ddl6s9mj1i1qm76e9pp7fgq5m.apps.googleusercontent.com",
echo             "recaptchaSiteKey": ""
echo           }
echo           EOF
echo           fi
echo.
echo       - name: 4. Install Dependencies
echo         run: npm install --legacy-peer-deps ^|^| npm install --force
echo.
echo       - name: 5. Build Production Bundle ^(Vite + React + Tailwind^)
echo         env:
echo           VITE_SUPABASE_URL: ${{ secrets.VITE_SUPABASE_URL ^|^| secrets.SUPABASE_URL ^|^| vars.VITE_SUPABASE_URL ^|^| vars.SUPABASE_URL ^|^| 'https://dfzucqnxvncbfnmtugcd.supabase.co' }}
echo           VITE_SUPABASE_PUBLISHABLE_KEY: ${{ secrets.VITE_SUPABASE_PUBLISHABLE_KEY ^|^| secrets.SUPABASE_PUBLISHABLE_KEY ^|^| vars.VITE_SUPABASE_PUBLISHABLE_KEY ^|^| vars.SUPABASE_PUBLISHABLE_KEY ^|^| secrets.VITE_SUPABASE_ANON_KEY ^|^| 'sb_publishable_7ItOEOro10cg2SBlK1RFHg_eV166am5' }}
echo         run: ^|
echo           npm run build
echo           touch dist/.nojekyll
echo           cp dist/index.html dist/404.html
echo.
echo       - name: 6. Configure GitHub Pages
echo         id: pages
echo         uses: actions/configure-pages@v5
echo         with:
echo           enablement: true
echo.
echo       - name: 7. Upload Build Artifact ^(dist/^)
echo         uses: actions/upload-pages-artifact@v3
echo         with:
echo           path: './dist'
echo.
echo   deploy:
echo     environment:
echo       name: github-pages
echo       url: ${{ steps.deployment.outputs.page_url }}
echo     runs-on: ubuntu-latest
echo     needs: build
echo     steps:
echo       - name: Deploy to GitHub Pages
echo         id: deployment
echo         uses: actions/deploy-pages@v4
echo.
echo   deploy-supabase-auth:
echo     runs-on: ubuntu-latest
echo     steps:
echo       - name: 1. Checkout Source Code
echo         uses: actions/checkout@v4
echo.
echo       - name: 2. Setup Supabase CLI
echo         uses: supabase/setup-cli@v1
echo         with:
echo           version: latest
echo.
echo       - name: 3. Deploy auth-api Edge Function ^(if SUPABASE_ACCESS_TOKEN secret is set^)
echo         env:
echo           SUPABASE_ACCESS_TOKEN: ${{ secrets.SUPABASE_ACCESS_TOKEN }}
echo           SUPABASE_PROJECT_REF: ${{ secrets.SUPABASE_PROJECT_REF ^|^| vars.SUPABASE_PROJECT_REF ^|^| 'dfzucqnxvncbfnmtugcd' }}
echo         run: ^|
echo           if [ -z "$SUPABASE_ACCESS_TOKEN" ]; then
echo             echo "Skipping Edge Function deploy ^(SUPABASE_ACCESS_TOKEN not configured in GitHub Secrets^)."
echo             exit 0
echo           fi
echo           supabase functions deploy auth-api --project-ref "$SUPABASE_PROJECT_REF" --no-verify-jwt
) > ".github\workflows\deploy.yml"

echo [สำเร็จ] สร้างไฟล์ .github\workflows\deploy.yml และ public\.nojekyll เรียบร้อยแล้ว!
echo.

set /p REPO_URL="กรุณาวาง URL ของ GitHub Repository (เช่น https://github.com/username/parcel-system.git หรือกด Enter เพื่อข้าม): "

if "%REPO_URL%"=="" (
    goto END
)

if not exist ".git" git init
git add .
git commit -m "Fix GitHub Actions workflow for GitHub Pages"
git branch -M main
git remote remove origin 2>nul
git remote add origin %REPO_URL%
git push -u origin main
if errorlevel 1 (
    echo.
    echo [คำแนะนำ] หาก Repository บน GitHub เพิ่งกู้คืนและมีประวัติเดิมอยู่แล้ว
    echo กำลังดึงประวัติมาผสานและ Push ใหม่อีกครั้ง...
    git pull origin main --allow-unrelated-histories --no-edit
    git push -u origin main
)

echo.
echo ============================================================================
echo   ขั้นตอนสำคัญบน GitHub (สำหรับ Repository ที่สร้างใหม่หรือเพิ่งกู้คืน):
echo   1. ไปที่ Settings ^> Pages ^> Source เลือกเป็น "GitHub Actions"
echo   2. ไปที่แท็บ Actions ^> เลือก Workflow และกด "Run workflow"
echo ============================================================================

:END
pause
