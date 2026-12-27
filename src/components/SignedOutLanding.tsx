import { FolderUp, HardDrive, PlaySquare, ShieldCheck } from 'lucide-react';
import { CINEMA_ASSETS } from '../assets';
import { GoogleSignInButton } from './GoogleSignInButton';

interface SignedOutLandingProps {
  onSignIn: () => void;
  isSigningIn: boolean;
  notice: string | null;
}

export function SignedOutLanding({ onSignIn, isSigningIn, notice }: SignedOutLandingProps) {
  return (
    <div className="min-h-screen bg-[#0c0d10] text-[#f4f5f7] relative flex flex-col">
      {/* Background atmospheric cinema photograph with measured scrim */}
      <div className="absolute inset-0 overflow-hidden pointer-events-none">
        <img
          src={CINEMA_ASSETS.connectHero}
          alt="Private cinema screening room"
          referrerPolicy="no-referrer"
          className="w-full h-full object-cover object-center opacity-55"
        />
        <div className="absolute inset-0 bg-gradient-to-t from-[#0c0d10] via-[#0c0d10]/75 to-[#0c0d10]/55" />
        <div className="absolute inset-0 bg-gradient-to-r from-[#0c0d10]/95 via-[#0c0d10]/65 to-transparent" />
      </div>

      {/* Minimal brand header */}
      <header className="relative z-10 max-w-[1360px] w-full mx-auto px-6 md:px-10 h-20 flex items-center justify-between">
        <span className="font-display text-xl font-bold tracking-tight text-[#f4f5f7] whitespace-nowrap shrink-0">
          KinoVault
        </span>
      </header>

      {/* Main centered editorial connect layout */}
      <main className="relative z-10 flex-1 max-w-[1360px] w-full mx-auto px-6 md:px-10 flex items-center py-12">
        <div className="max-w-2xl space-y-8">
          <div className="space-y-4">
            <h1 className="font-display text-[clamp(2.5rem,5vw,4.25rem)] font-bold leading-[1.06] tracking-tight text-balance">
              Your cinema library, stored directly in Google Drive.
            </h1>
            <p className="text-base md:text-lg text-[#c7cbd3] leading-relaxed max-w-xl">
              Stream movies, upload video files straight into chosen Drive folders with live
              transfer tracking, and manage your catalog from one admin dashboard.
            </p>
          </div>

          <div className="flex flex-col sm:flex-row sm:items-center gap-4 pt-2">
            <GoogleSignInButton
              onClick={onSignIn}
              disabled={isSigningIn}
              label={isSigningIn ? 'Connecting…' : 'Sign in with Google'}
            />
            <span className="text-xs text-[#9ea3ae] max-w-xs leading-relaxed">
              Connects to your Google Drive folders and files only with your permission.
            </span>
          </div>

          {notice && (
            <div
              role="alert"
              className="max-w-lg bg-[#1c1416] border border-[#e5484d]/40 text-[#ffd5d6] text-sm px-4 py-3 rounded-lg"
            >
              {notice}
            </div>
          )}

          {/* Clean hairline capability row */}
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-6 pt-8 border-t border-white/10">
            <div className="space-y-1.5">
              <div className="flex items-center gap-2 text-sm font-semibold text-[#f4f5f7]">
                <FolderUp className="w-4 h-4 text-[#e5484d]" />
                <span>Direct Drive Upload</span>
              </div>
              <p className="text-xs text-[#9ea3ae] leading-relaxed">
                Resumable large-file transfers straight into any selected Google Drive folder.
              </p>
            </div>
            <div className="space-y-1.5">
              <div className="flex items-center gap-2 text-sm font-semibold text-[#f4f5f7]">
                <PlaySquare className="w-4 h-4 text-[#e5484d]" />
                <span>Dual-Mode Playback</span>
              </div>
              <p className="text-xs text-[#9ea3ae] leading-relaxed">
                Direct HD HTML5 controls and adaptive Drive streaming with automatic resume.
              </p>
            </div>
            <div className="space-y-1.5">
              <div className="flex items-center gap-2 text-sm font-semibold text-[#f4f5f7]">
                <ShieldCheck className="w-4 h-4 text-[#e5484d]" />
                <span>Admin Control</span>
              </div>
              <p className="text-xs text-[#9ea3ae] leading-relaxed">
                Sync Drive folders, edit metadata, bulk manage visibility, and review storage.
              </p>
            </div>
          </div>
        </div>
      </main>

      <footer className="relative z-10 max-w-[1360px] w-full mx-auto px-6 md:px-10 py-6 flex flex-wrap items-center justify-between gap-4 text-xs text-[#6c727f]">
        <div className="flex items-center gap-2">
          <HardDrive className="w-3.5 h-3.5" />
          <span>Powered by your personal or shared Google Drive storage</span>
        </div>
        <span>KinoVault</span>
      </footer>
    </div>
  );
}
