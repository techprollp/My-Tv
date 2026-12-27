import { ArrowLeft, FolderCheck } from 'lucide-react';
import { CINEMA_ASSETS } from '../assets';
import { GoogleSignInButton } from './GoogleSignInButton';

interface AdminAuthGateProps {
  defaultEmail: string | null;
  isSigningIn: boolean;
  notice: string | null;
  onSignIn: () => void;
  onBackPublic: () => void;
}

export function AdminAuthGate({
  defaultEmail,
  isSigningIn,
  notice,
  onSignIn,
  onBackPublic,
}: AdminAuthGateProps) {
  return (
    <div className="min-h-screen bg-[#0c0d10] text-[#f4f5f7] relative flex flex-col">
      <div className="fixed inset-0 pointer-events-none">
        <img
          src={CINEMA_ASSETS.homeAmbientBg}
          alt=""
          referrerPolicy="no-referrer"
          className="w-full h-full object-cover opacity-55"
        />
        <div className="absolute inset-0 bg-[#0c0d10]/60" />
      </div>

      <header className="relative z-10 h-16 px-6 flex items-center justify-between border-b border-white/[0.08] backdrop-blur-md">
        <button
          type="button"
          onClick={onBackPublic}
          className="inline-flex items-center gap-2 text-sm text-[#9ea3ae] hover:text-[#f4f5f7] transition-colors cursor-pointer"
        >
          <ArrowLeft className="w-4 h-4" />
          Back to Home
        </button>
        <div className="flex items-center gap-2">
          <img
            src={CINEMA_ASSETS.appIcon}
            alt="My TV Drive"
            referrerPolicy="no-referrer"
            className="w-7 h-7 rounded-lg object-cover border border-white/10"
          />
          <span className="font-display text-base font-bold tracking-tight text-[#f4f5f7]">
            My TV Drive
          </span>
        </div>
      </header>

      <main className="relative z-10 flex-1 flex items-center justify-center p-6">
        <div className="w-full max-w-md bg-[#14161b]/95 backdrop-blur-xl border border-white/[0.1] rounded-2xl p-8 space-y-6 shadow-2xl">
          <div className="space-y-3 text-center">
            <img
              src={CINEMA_ASSETS.appIcon}
              alt="My TV Drive"
              referrerPolicy="no-referrer"
              className="w-14 h-14 rounded-2xl object-cover mx-auto border border-white/10 shadow-lg"
            />
            <h1 className="font-display text-2xl font-bold text-[#f4f5f7]">Admin Sign-In</h1>
            <p className="text-sm text-[#9ea3ae] leading-relaxed">
              Connect your Google account to manage movies, upload full-quality videos to Drive, and
              publish titles to My TV Drive.
            </p>
          </div>

          {defaultEmail && (
            <div className="flex items-start gap-2.5 px-3.5 py-3 rounded-lg bg-[#0c0d10] border border-white/[0.08] text-xs">
              <FolderCheck className="w-4 h-4 text-[#46a758] shrink-0 mt-0.5" />
              <div className="min-w-0">
                <p className="text-[#9ea3ae]">Default connected Gmail</p>
                <p className="text-[#f4f5f7] font-medium truncate mt-0.5">{defaultEmail}</p>
              </div>
            </div>
          )}

          <div className="flex justify-center pt-1">
            <GoogleSignInButton
              onClick={onSignIn}
              disabled={isSigningIn}
              label={
                isSigningIn
                  ? 'Connecting…'
                  : defaultEmail
                  ? 'Continue with Google'
                  : 'Sign in with Google'
              }
            />
          </div>

          {notice && (
            <div
              role="alert"
              className="bg-[#1c1416] border border-[#e5484d]/40 text-[#ffd5d6] text-xs px-3.5 py-2.5 rounded-lg"
            >
              {notice}
            </div>
          )}

          <p className="text-[11px] text-[#6c727f] leading-relaxed text-center">
            Public viewers never need to sign in. Admin tools are accessed inside More → Admin.
          </p>
        </div>
      </main>
    </div>
  );
}
