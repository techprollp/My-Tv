import { ArrowLeft, FolderCheck, Shield } from 'lucide-react';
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
    <div className="min-h-screen bg-[#0c0d10] text-[#f4f5f7] flex flex-col">
      <header className="h-16 px-6 flex items-center justify-between border-b border-white/[0.08]">
        <button
          type="button"
          onClick={onBackPublic}
          className="inline-flex items-center gap-2 text-sm text-[#9ea3ae] hover:text-[#f4f5f7] transition-colors cursor-pointer"
        >
          <ArrowLeft className="w-4 h-4" />
          Back to Public Page
        </button>
        <span className="font-display text-lg font-bold tracking-tight text-[#f4f5f7]">
          KinoVault
        </span>
      </header>

      <main className="flex-1 flex items-center justify-center p-6">
        <div className="w-full max-w-md bg-[#14161b] border border-white/[0.1] rounded-2xl p-8 space-y-6">
          <div className="space-y-2">
            <Shield className="w-8 h-8 text-[#e5484d]" />
            <h1 className="font-display text-2xl font-bold text-[#f4f5f7]">Admin Sign-In</h1>
            <p className="text-sm text-[#9ea3ae] leading-relaxed">
              Sign in with your Google account to manage movies, upload full-quality videos to your
              dedicated Drive folder, and publish titles to the public page.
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
            Public viewers never need to sign in. Only the Admin Console connects to Google Drive
            with your permission.
          </p>
        </div>
      </main>
    </div>
  );
}
