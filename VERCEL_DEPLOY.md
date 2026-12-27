# Deploying My TV Drive to Vercel + Google Sign-In Setup

## 1. Deploy to Vercel
1. Push this repository to GitHub (or import it directly in the [Vercel Dashboard](https://vercel.com/new)).
2. Vercel automatically detects `vercel.json`:
   - **Framework Preset**: `Vite`
   - **Build Command**: `npm run build`
   - **Output Directory**: `dist`
   - **Headers**: `Cross-Origin-Opener-Policy: same-origin-allow-popups` is already configured so Google Sign-In popups work cleanly.
   - **Rewrites**: SPA routing rewrite is already configured so direct movie watch URLs (`?watch=...`) load without 404 errors.
3. Click **Deploy** and copy your live Vercel domain (currently `my-tv-vert.vercel.app`).

> **Environment Variables (optional)**: The app works immediately with `firebase-applet-config.json`. If you prefer setting variables in **Vercel → Project Settings → Environment Variables**, copy the `VITE_FIREBASE_*` keys listed in `.env.example` using the values from your Firebase project `room-803-mess`.

## 2. Enable Google Mail Sign-In on Your Vercel Domain
After deploying, authorize `my-tv-vert.vercel.app` so Admin Google Sign-In succeeds:

### A. Firebase Authorized Domains
1. Open [Firebase Console](https://console.firebase.google.com/project/room-803-mess/authentication/settings).
2. Go to **Authentication → Settings → Authorized domains**.
3. Click **Add domain** and add `my-tv-vert.vercel.app` (without `https://`).
4. Confirm **Google** is enabled under **Authentication → Sign-in method**.

### B. Google Cloud OAuth Origins (for Google Drive Upload & Folders)
1. Open [Google Cloud Credentials](https://console.cloud.google.com/apis/credentials?project=room-803-mess).
2. Open the **OAuth 2.0 Client ID** used by your app (`759223218911-b5o2t3rjumj21tjdaielsvf2a6b635et.apps.googleusercontent.com`).
3. Under **Authorized JavaScript origins**, add:
   - `https://my-tv-vert.vercel.app`
   - (and your custom domain if you connect one later)
4. Click **Save**.

### C. Google Drive API & Consent Screen
1. Confirm **Google Drive API** is enabled in [Google Cloud APIs Library](https://console.cloud.google.com/apis/library/drive.googleapis.com?project=room-803-mess).
2. If your OAuth consent screen is still in **Testing** mode, add your admin Gmail address (`craftsnap2026@gmail.com`) under **OAuth consent screen → Test users**.

## 3. First Admin Login on Vercel
1. Visit `https://my-tv-vert.vercel.app` — public visitors immediately see the YouTube-style **published movies** page without signing in.
2. Open **More → Admin Sign-In & Console** and sign in with `craftsnap2026@gmail.com`.
3. The app remembers your default Gmail ID and automatically creates/links the dedicated **`My TV Drive Movies`** folder in your Google Drive.
