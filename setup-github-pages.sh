#!/usr/bin/env bash
set -e

mkdir -p .github/workflows
mkdir -p public
touch public/.nojekyll

cat << 'EOF' > .github/workflows/deploy.yml
name: Deploy Student Parcel System to GitHub Pages

on:
  push:
    branches:
      - main
      - master
  workflow_dispatch:

permissions:
  contents: read
  pages: write
  id-token: write

concurrency:
  group: "pages"
  cancel-in-progress: false

jobs:
  build:
    runs-on: ubuntu-latest
    steps:
      - name: 1. Checkout Source Code
        uses: actions/checkout@v4

      - name: 2. Setup Node.js Environment
        uses: actions/setup-node@v4
        with:
          node-version: 22

      - name: 3. Ensure Firebase Config Exists
        run: |
          if [ ! -f "firebase-applet-config.json" ]; then
            cat << 'CONFIG_EOF' > firebase-applet-config.json
          {
            "projectId": "gen-lang-client-0068612636",
            "appId": "1:294915648858:web:b83089c20ab24a27505763",
            "apiKey": "AIzaSyAXCabVQnk0VqfCglvmiFSHeEtucZou3Mc",
            "authDomain": "gen-lang-client-0068612636.firebaseapp.com",
            "firestoreDatabaseId": "ai-studio-studentparcelman-0e2e98b1-248f-4518-ba3e-e8f8df5fc899",
            "storageBucket": "gen-lang-client-0068612636.firebasestorage.app",
            "messagingSenderId": "294915648858",
            "measurementId": "",
            "oAuthClientId": "294915648858-pl0knt6ddl6s9mj1i1qm76e9pp7fgq5m.apps.googleusercontent.com",
            "recaptchaSiteKey": ""
          }
          CONFIG_EOF
          fi

      - name: 4. Install Dependencies
        run: npm install --legacy-peer-deps || npm install --force

      - name: 5. Build Production Bundle (Vite + React + Tailwind)
        env:
          VITE_SUPABASE_URL: ${{ secrets.VITE_SUPABASE_URL || secrets.SUPABASE_URL || vars.VITE_SUPABASE_URL || vars.SUPABASE_URL || 'https://dfzucqnxvncbfnmtugcd.supabase.co' }}
          VITE_SUPABASE_PUBLISHABLE_KEY: ${{ secrets.VITE_SUPABASE_PUBLISHABLE_KEY || secrets.SUPABASE_PUBLISHABLE_KEY || vars.VITE_SUPABASE_PUBLISHABLE_KEY || vars.SUPABASE_PUBLISHABLE_KEY || secrets.VITE_SUPABASE_ANON_KEY || 'sb_publishable_7ItOEOro10cg2SBlK1RFHg_eV166am5' }}
        run: |
          npm run build
          touch dist/.nojekyll
          cp dist/index.html dist/404.html

      - name: 6. Configure GitHub Pages
        id: pages
        uses: actions/configure-pages@v5
        with:
          enablement: true

      - name: 7. Upload Build Artifact (dist/)
        uses: actions/upload-pages-artifact@v3
        with:
          path: './dist'

  deploy:
    environment:
      name: github-pages
      url: ${{ steps.deployment.outputs.page_url }}
    runs-on: ubuntu-latest
    needs: build
    steps:
      - name: Deploy to GitHub Pages
        id: deployment
        uses: actions/deploy-pages@v4

  deploy-supabase-auth:
    runs-on: ubuntu-latest
    steps:
      - name: 1. Checkout Source Code
        uses: actions/checkout@v4

      - name: 2. Setup Supabase CLI
        uses: supabase/setup-cli@v1
        with:
          version: latest

      - name: 3. Deploy auth-api Edge Function (if SUPABASE_ACCESS_TOKEN secret is set)
        env:
          SUPABASE_ACCESS_TOKEN: ${{ secrets.SUPABASE_ACCESS_TOKEN }}
          SUPABASE_PROJECT_REF: ${{ secrets.SUPABASE_PROJECT_REF || vars.SUPABASE_PROJECT_REF || 'dfzucqnxvncbfnmtugcd' }}
        run: |
          if [ -z "$SUPABASE_ACCESS_TOKEN" ]; then
            echo "Skipping Edge Function deploy (SUPABASE_ACCESS_TOKEN not configured in GitHub Secrets)."
            exit 0
          fi
          supabase functions deploy auth-api --project-ref "$SUPABASE_PROJECT_REF" --no-verify-jwt
EOF

echo "[สำเร็จ] อัปเดตไฟล์ .github/workflows/deploy.yml เรียบร้อยแล้ว!"
