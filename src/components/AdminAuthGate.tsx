import { useState } from 'react';
import { ArrowLeft, Check, Copy, ExternalLink, FolderCheck } from 'lucide-react';
import defaultFirebaseConfig from '../../firebase-applet-config.json';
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
  const [copiedHost, setCopiedHost] = useState(false);

  const currentHost = typeof window !== 'undefined' ? window.location.hostname : '';
  const projectId =
    import.meta.env.VITE_FIREBASE_PROJECT_ID || defaultFirebaseConfig.projectId;
  const isUnauthorizedDomain = Boolean(notice && notice.includes('not authorized for Google Sign-In'));

  const handleCopyDomain = async () => {
    if (!currentHost) return;
    try {
      await navigator.clipboard.writeText(currentHost);
      setCopiedHost(true);
      window.setTimeout(() => setCopiedHost(false), 2000);
    } catch {
      setCopiedHost(false);
    }
  };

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
          className="inline-flex items-center gap-2.5 min-h-[44px] px-4 py-2.5 rounded-lg bg-[#1b1e25] hover:bg-[#272b35] border border-white/[0.08] text-base font-medium text-[#f4f5f7] transition-colors cursor-pointer"
        >
          <ArrowLeft className="w-5 h-5" />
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
              className="bg-[#1c1416] border border-[#e5484d]/40 text-[#ffd5d6] text-xs px-3.5 py-3 rounded-lg space-y-2.5"
            >
              <p>{notice}</p>

              {isUnauthorizedDomain && currentHost && (
                <div className="space-y-2 pt-2 border-t border-[#e5484d]/25">
                  <div className="flex items-center justify-between gap-2 bg-[#0c0d10]/70 border border-white/[0.08] rounded-md px-2.5 py-1.5">
                    <span className="font-mono text-[11px] text-[#f4f5f7] truncate">
                      {currentHost}
                    </span>
                    <button
                      type="button"
                      onClick={() => void handleCopyDomain()}
                      className="inline-flex items-center gap-1 text-[11px] font-medium text-[#f4f5f7] hover:text-white shrink-0 cursor-pointer"
                    >
                      {copiedHost ? (
                        <>
                          <Check className="w-3.5 h-3.5 text-[#46a758]" />
                          Copied
                        </>
                      ) : (
                        <>
                          <Copy className="w-3.5 h-3.5 text-[#9ea3ae]" />
                          Copy
                        </>
                      )}
                    </button>
                  </div>
                  <div className="flex flex-wrap gap-2">
                    <a
                      href={`https://console.firebase.google.com/project/${encodeURIComponent(
                        projectId
                      )}/authentication/settings`}
                      target="_blank"
                      rel="noreferrer"
                      className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-md bg-[#e5484d] hover:bg-[#d63e43] text-white text-[11px] font-medium transition-colors"
                    >
                      Open Firebase Auth Settings
                      <ExternalLink className="w-3 h-3" />
                    </a>
                    <a
                      href={`https://console.cloud.google.com/apis/credentials?project=${encodeURIComponent(
                        projectId
                      )}`}
                      target="_blank"
                      rel="noreferrer"
                      className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-md bg-white/10 hover:bg-white/15 text-[#f4f5f7] text-[11px] font-medium transition-colors"
                    >
                      OAuth Origins
                      <ExternalLink className="w-3 h-3" />
                    </a>
                  </div>
                </div>
              )}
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
