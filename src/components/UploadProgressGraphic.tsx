import { CheckCircle2, Cloud, Film, Pause, RefreshCw, Sparkles } from 'lucide-react';
import { formatBytes, formatEta } from '../lib/format';
import type { UploadProgressInfo } from '../lib/driveApi';

interface UploadProgressGraphicProps {
  fileName: string;
  folderName: string;
  status: 'uploading' | 'paused' | 'poster' | 'publishing' | 'done' | 'error';
  progress: UploadProgressInfo | null;
  uploadedBytes: number;
  totalBytes: number;
}

export function UploadProgressGraphic({
  fileName,
  folderName,
  status,
  progress,
  uploadedBytes,
  totalBytes,
}: UploadProgressGraphicProps) {
  const percent =
    status === 'poster' || status === 'publishing' || status === 'done'
      ? 100
      : Math.min(100, Math.max(0, progress?.percent ?? (totalBytes > 0 ? Math.round((uploadedBytes / totalBytes) * 100) : 0)));

  const isRetrying = Boolean(progress?.retryingAttempt && status === 'uploading');
  const isActive = status === 'uploading' || status === 'poster' || status === 'publishing';

  const ringRadius = 38;
  const ringCircumference = 2 * Math.PI * ringRadius;
  const strokeOffset = ringCircumference - (percent / 100) * ringCircumference;

  const accentStroke =
    status === 'done'
      ? '#46a758'
      : status === 'paused' || isRetrying
      ? '#e6a23c'
      : '#e5484d';

  const stageLabel =
    status === 'done'
      ? 'Uploaded & Published'
      : status === 'publishing'
      ? 'Publishing live to My TV Drive…'
      : status === 'poster'
      ? 'Uploading poster thumbnail…'
      : status === 'paused'
      ? 'Transfer paused — ready to resume'
      : status === 'error'
      ? 'Transfer interrupted'
      : isRetrying
      ? progress?.statusMessage || 'Reconnecting to Google Drive…'
      : `Streaming chunks to ${folderName}`;

  const steps: { id: string; label: string; done: boolean; active: boolean }[] = [
    {
      id: 'drive',
      label: 'Drive Upload',
      done: status === 'poster' || status === 'publishing' || status === 'done',
      active: status === 'uploading',
    },
    {
      id: 'poster',
      label: 'Poster',
      done: status === 'publishing' || status === 'done',
      active: status === 'poster',
    },
    {
      id: 'publish',
      label: 'Publish',
      done: status === 'done',
      active: status === 'publishing',
    },
  ];

  return (
    <div className="relative overflow-hidden rounded-xl border border-white/[0.1] bg-gradient-to-br from-[#161922] via-[#12141a] to-[#1a1315] p-5 shadow-2xl">
      {/* Subtle ambient glow */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute -top-12 -right-12 w-40 h-40 rounded-full blur-3xl opacity-20"
        style={{ backgroundColor: accentStroke }}
      />

      <div className="relative flex flex-col sm:flex-row sm:items-center gap-5">
        {/* Animated circular progress gauge */}
        <div className="relative w-24 h-24 shrink-0 mx-auto sm:mx-0 flex items-center justify-center">
          {isActive && (
            <span
              className="upload-pulse-ring absolute inset-1 rounded-full border-2"
              style={{ borderColor: accentStroke }}
            />
          )}
          <svg className="w-24 h-24 -rotate-90" viewBox="0 0 96 96" aria-hidden="true">
            <circle
              cx="48"
              cy="48"
              r={ringRadius}
              fill="none"
              stroke="rgba(255,255,255,0.08)"
              strokeWidth="7"
            />
            <circle
              cx="48"
              cy="48"
              r={ringRadius}
              fill="none"
              stroke={accentStroke}
              strokeWidth="7"
              strokeLinecap="round"
              strokeDasharray={ringCircumference}
              strokeDashoffset={strokeOffset}
              className="transition-all duration-300 ease-out"
            />
          </svg>
          <div className="absolute inset-0 flex flex-col items-center justify-center">
            {status === 'done' ? (
              <CheckCircle2 className="w-8 h-8 text-[#46a758]" />
            ) : status === 'paused' ? (
              <Pause className="w-7 h-7 text-[#e6a23c]" />
            ) : isRetrying ? (
              <RefreshCw className="w-7 h-7 text-[#e6a23c] animate-spin" />
            ) : (
              <>
                <span className="font-display text-xl font-bold text-[#f4f5f7] tabular-nums leading-none">
                  {percent}%
                </span>
                <span className="text-[10px] font-mono text-[#9ea3ae] mt-0.5 tabular-nums">
                  {progress?.chunkIndex && progress?.totalChunks
                    ? `${progress.chunkIndex}/${progress.totalChunks}`
                    : status === 'poster'
                    ? 'ART'
                    : status === 'publishing'
                    ? 'LIVE'
                    : 'WAIT'}
                </span>
              </>
            )}
          </div>
        </div>

        {/* Center animated stream diagram + telemetry */}
        <div className="flex-1 min-w-0 space-y-3">
          <div className="space-y-0.5">
            <p className="text-sm font-semibold text-[#f4f5f7] truncate">{fileName}</p>
            <p
              className={`text-xs font-medium flex items-center gap-1.5 ${
                status === 'done'
                  ? 'text-[#6bd381]'
                  : status === 'paused' || isRetrying
                  ? 'text-[#f3c36e]'
                  : status === 'error'
                  ? 'text-[#ffb3b5]'
                  : 'text-[#c7cbd3]'
              }`}
            >
              {status === 'done' && <Sparkles className="w-3.5 h-3.5" />}
              <span>{stageLabel}</span>
            </p>
          </div>

          {/* Animated Device -> Data Stream -> Drive Cloud Graphic */}
          <div className="flex items-center gap-3">
            <div className="w-9 h-9 rounded-lg bg-[#1e222b] border border-white/10 flex items-center justify-center shrink-0">
              <Film className={`w-4 h-4 ${isActive ? 'text-[#e5484d] upload-float' : 'text-[#9ea3ae]'}`} />
            </div>

            <div className="relative flex-1 h-2 rounded-full bg-white/[0.08] overflow-hidden">
              <div
                className={`h-full rounded-full transition-all duration-300 ${
                  isActive ? 'upload-progress-striped' : ''
                }`}
                style={{
                  width: `${percent}%`,
                  backgroundColor: accentStroke,
                }}
              />
              {isActive && (
                <div className="pointer-events-none absolute inset-0 overflow-hidden">
                  <span
                    className="upload-stream-dot absolute top-1/2 -mt-1 w-2 h-2 rounded-full bg-white shadow-[0_0_8px_rgba(255,255,255,0.85)]"
                    style={{ animationDelay: '0s' }}
                  />
                  <span
                    className="upload-stream-dot absolute top-1/2 -mt-1 w-1.5 h-1.5 rounded-full bg-white/80"
                    style={{ animationDelay: '0.55s' }}
                  />
                  <span
                    className="upload-stream-dot absolute top-1/2 -mt-1 w-1.5 h-1.5 rounded-full bg-white/60"
                    style={{ animationDelay: '1.1s' }}
                  />
                </div>
              )}
            </div>

            <div
              className={`w-9 h-9 rounded-lg border flex items-center justify-center shrink-0 transition-colors ${
                status === 'done'
                  ? 'bg-[#173021] border-[#46a758]/50 text-[#6bd381]'
                  : 'bg-[#1e222b] border-white/10 text-[#f4f5f7]'
              }`}
            >
              <Cloud className={`w-4 h-4 ${isActive ? 'upload-float' : ''}`} />
            </div>
          </div>

          {/* Metrics & stage stepper */}
          <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] font-mono tabular-nums text-[#9ea3ae]">
            <span>
              {formatBytes(uploadedBytes)} / {formatBytes(totalBytes)}
              {progress?.speedBytesPerSec && status === 'uploading' && progress.speedBytesPerSec > 0
                ? ` · ${formatBytes(progress.speedBytesPerSec)}/s · ${formatEta(progress.etaSeconds)}`
                : ''}
            </span>
            <div className="flex items-center gap-2">
              {steps.map((step, i) => (
                <span key={step.id} className="inline-flex items-center gap-1">
                  {i > 0 && <span className="text-[#4a4f5a]">›</span>}
                  <span
                    className={
                      step.done
                        ? 'text-[#6bd381]'
                        : step.active
                        ? 'text-[#f4f5f7] font-semibold'
                        : 'text-[#6c727f]'
                    }
                  >
                    {step.label}
                  </span>
                </span>
              ))}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
