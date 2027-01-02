'use client';

import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ChangeEvent,
} from 'react';
import {
  AlertCircle,
  Camera,
  CheckCircle2,
  Download,
  Film,
  Loader2,
  Play,
  Sparkles,
  Square,
  Trash2,
  Upload,
  Video,
  X,
} from 'lucide-react';
import {
  BUILTIN_ODIN_MOTION_RIGS,
  R2_VAULT_MAX_DRIVING_VIDEO_BYTES,
} from '@/lib/forge/nidavellir-contract';
import { formatR2VaultMegabytes } from '@/lib/forge/r2-vault-contract';
import type { ForgeShotCard } from '@/lib/types/phase5-episodic-forge.types';
import type { DrivingMotionSource } from '@/lib/types/phase6-odin-bridge.types';

export interface DrivingMotionSlotProps {
  seriesId: string;
  shot: ForgeShotCard;
  onUpdateShot: (shotId: string, patch: Partial<ForgeShotCard>) => void;
  onOpenCodeCanvas?: () => void;
  economyBadgeLabel?: string | null;
}

interface PresignScopedResponse {
  ok?: boolean;
  uploadUrl?: string;
  objectKey?: string;
  takeId?: string;
  method?: string;
  error?: string;
  notice?: string;
  code?: string;
}

const MIN_RECORD_SECONDS = 3;
const MAX_RECORD_SECONDS = 15;

const ALLOWED_DRIVING_TYPES = new Set([
  'video/mp4',
  'video/webm',
  'video/quicktime',
]);

function sanitizeMessage(raw: string, fallback: string): string {
  const trimmed = raw.trim();
  if (!trimmed) return fallback;
  const cleaned = trimmed.replace(
    /\b[A-Z0-9_]*(?:API_KEY|SERVICE_ROLE_KEY|SECRET_KEY|ACCESS_TOKEN|WEBHOOK_SECRET|R2_[A-Z0-9_]+|MODAL_[A-Z0-9_]+)\b/g,
    'storage configuration'
  );
  return cleaned || fallback;
}

function normalizeVideoContentType(rawType: string, filename?: string): string {
  const clean = (rawType || '').split(';')[0]?.trim().toLowerCase() ?? '';
  if (ALLOWED_DRIVING_TYPES.has(clean)) return clean;
  const lowerName = (filename ?? '').toLowerCase();
  if (lowerName.endsWith('.webm')) return 'video/webm';
  if (lowerName.endsWith('.mov')) return 'video/quicktime';
  return 'video/mp4';
}

function pickSupportedRecorderMime(): { mimeType: string; contentType: string; ext: string } {
  if (
    typeof MediaRecorder !== 'undefined' &&
    typeof MediaRecorder.isTypeSupported === 'function'
  ) {
    if (MediaRecorder.isTypeSupported('video/mp4')) {
      return { mimeType: 'video/mp4', contentType: 'video/mp4', ext: 'mp4' };
    }
    if (MediaRecorder.isTypeSupported('video/webm;codecs=vp9,opus')) {
      return { mimeType: 'video/webm;codecs=vp9,opus', contentType: 'video/webm', ext: 'webm' };
    }
    if (MediaRecorder.isTypeSupported('video/webm;codecs=vp8,opus')) {
      return { mimeType: 'video/webm;codecs=vp8,opus', contentType: 'video/webm', ext: 'webm' };
    }
    if (MediaRecorder.isTypeSupported('video/webm')) {
      return { mimeType: 'video/webm', contentType: 'video/webm', ext: 'webm' };
    }
  }
  return { mimeType: '', contentType: 'video/webm', ext: 'webm' };
}

function sourceLabel(source: DrivingMotionSource | null | undefined): string {
  switch (source) {
    case 'webcam_acting':
      return 'Webcam Acting';
    case 'uploaded_clip':
      return 'Uploaded Clip';
    case 'odin_motion_rig':
      return 'Odin Motion Rig';
    default:
      return 'Motion Reference';
  }
}

function formatKeyLeaf(key: string): string {
  const parts = key.split('/').filter(Boolean);
  return parts.length > 0 ? parts[parts.length - 1] : key;
}

function startPresignedPut(params: {
  uploadUrl: string;
  body: Blob;
  contentType: string;
  onProgress: (pct: number) => void;
}): { promise: Promise<void>; abort: () => void } {
  const xhr = new XMLHttpRequest();
  const promise = new Promise<void>((resolve, reject) => {
    xhr.open('PUT', params.uploadUrl, true);
    xhr.setRequestHeader('Content-Type', params.contentType);
    xhr.upload.onprogress = (event) => {
      if (event.lengthComputable && event.total > 0) {
        params.onProgress(
          Math.max(0, Math.min(100, Math.round((event.loaded / event.total) * 100)))
        );
      }
    };
    xhr.onload = () => {
      if (xhr.status >= 200 && xhr.status < 300) {
        params.onProgress(100);
        resolve();
      } else {
        reject(new Error(`Direct upload returned status ${xhr.status}.`));
      }
    };
    xhr.onerror = () => {
      reject(new Error('Network error while uploading video to vault storage.'));
    };
    xhr.onabort = () => {
      reject(new Error('Upload cancelled.'));
    };
    xhr.send(params.body);
  });

  return {
    promise,
    abort: () => {
      try {
        xhr.abort();
      } catch (err) {
        console.warn('[DrivingMotionSlot] XHR abort skipped:', err);
      }
    },
  };
}

export function DrivingMotionSlot({
  seriesId,
  shot,
  onUpdateShot,
  onOpenCodeCanvas,
  economyBadgeLabel,
}: DrivingMotionSlotProps) {
  const [recorderOpen, setRecorderOpen] = useState<boolean>(false);
  const [isStartingCam, setIsStartingCam] = useState<boolean>(false);
  const [isRecording, setIsRecording] = useState<boolean>(false);
  const [recordSeconds, setRecordSeconds] = useState<number>(0);
  const [recordedBlob, setRecordedBlob] = useState<Blob | null>(null);
  const [recordedMeta, setRecordedMeta] = useState<{
    contentType: string;
    ext: string;
    durationSeconds: number;
    source: DrivingMotionSource;
    fileName: string;
  } | null>(null);
  const [previewObjectUrl, setPreviewObjectUrl] = useState<string | null>(null);
  const [uploading, setUploading] = useState<boolean>(false);
  const [uploadPhase, setUploadPhase] = useState<'presigning' | 'uploading' | 'finalizing' | null>(null);
  const [uploadPct, setUploadPct] = useState<number>(0);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [noticeMessage, setNoticeMessage] = useState<string | null>(null);

  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const liveVideoRef = useRef<HTMLVideoElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const chunksRef = useRef<BlobPart[]>([]);
  const timerRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const recordElapsedRef = useRef<number>(0);
  const abortUploadRef = useRef<(() => void) | null>(null);
  const previewUrlRef = useRef<string | null>(null);
  const downloadUrlsRef = useRef<Set<string>>(new Set());
  const downloadTimersRef = useRef<Set<ReturnType<typeof setTimeout>>>(new Set());
  const mountedRef = useRef<boolean>(true);
  const discardOnStopRef = useRef<boolean>(false);

  const replacePreviewUrl = useCallback((nextBlob: Blob | null) => {
    if (previewUrlRef.current) {
      URL.revokeObjectURL(previewUrlRef.current);
      previewUrlRef.current = null;
    }
    if (!nextBlob) {
      setPreviewObjectUrl(null);
      return;
    }
    const created = URL.createObjectURL(nextBlob);
    previewUrlRef.current = created;
    setPreviewObjectUrl(created);
  }, []);

  const clearRecordTimer = useCallback(() => {
    if (timerRef.current) {
      clearInterval(timerRef.current);
      timerRef.current = null;
    }
  }, []);

  const stopCameraStream = useCallback(() => {
    const stream = streamRef.current;
    if (stream) {
      for (const track of stream.getTracks()) {
        try {
          track.stop();
        } catch (err) {
          console.warn('[DrivingMotionSlot] Track stop warning:', err);
        }
      }
      streamRef.current = null;
    }
    if (liveVideoRef.current) {
      liveVideoRef.current.srcObject = null;
    }
  }, []);

  const stopRecorderAndStream = useCallback((discard: boolean) => {
    discardOnStopRef.current = discard;
    clearRecordTimer();
    const rec = mediaRecorderRef.current;
    if (rec && rec.state !== 'inactive') {
      try {
        rec.stop();
      } catch (err) {
        console.warn('[DrivingMotionSlot] MediaRecorder stop warning:', err);
      }
    }
    mediaRecorderRef.current = null;
    stopCameraStream();
    if (discard) {
      chunksRef.current = [];
    }
  }, [clearRecordTimer, stopCameraStream]);

  useEffect(() => {
    mountedRef.current = true;
    const downloadUrls = downloadUrlsRef.current;
    const downloadTimers = downloadTimersRef.current;

    return () => {
      mountedRef.current = false;
      stopRecorderAndStream(true);
      if (abortUploadRef.current) {
        abortUploadRef.current();
        abortUploadRef.current = null;
      }
      if (previewUrlRef.current) {
        URL.revokeObjectURL(previewUrlRef.current);
        previewUrlRef.current = null;
      }
      for (const timer of downloadTimers) {
        clearTimeout(timer);
      }
      downloadTimers.clear();
      for (const url of downloadUrls) {
        URL.revokeObjectURL(url);
      }
      downloadUrls.clear();
    };
  }, [stopRecorderAndStream]);

  // Reset transient feedback when switching shots
  const prevShotIdRef = useRef<string>(shot.id);
  useEffect(() => {
    if (prevShotIdRef.current !== shot.id) {
      prevShotIdRef.current = shot.id;
      stopRecorderAndStream(true);
      if (abortUploadRef.current) {
        abortUploadRef.current();
        abortUploadRef.current = null;
      }
      replacePreviewUrl(null);
      setRecordedBlob(null);
      setRecordedMeta(null);
      setRecorderOpen(false);
      setIsRecording(false);
      setRecordSeconds(0);
      setUploading(false);
      setUploadPhase(null);
      setUploadPct(0);
      setErrorMessage(null);
      setNoticeMessage(null);
    }
  }, [shot.id, replacePreviewUrl, stopRecorderAndStream]);

  const attachedRig = useMemo(
    () =>
      shot.driving_motion_r2_key
        ? BUILTIN_ODIN_MOTION_RIGS.find((rig) => rig.r2Key === shot.driving_motion_r2_key) ?? null
        : null,
    [shot.driving_motion_r2_key]
  );

  const isFreeTierRecommended = Boolean(
    economyBadgeLabel && economyBadgeLabel.includes('$0')
  );

  const handleDownloadLocal = () => {
    if (!recordedBlob || !recordedMeta) return;
    const url = URL.createObjectURL(recordedBlob);
    downloadUrlsRef.current.add(url);
    const link = document.createElement('a');
    link.href = url;
    link.download = recordedMeta.fileName;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    const timer = setTimeout(() => {
      downloadTimersRef.current.delete(timer);
      downloadUrlsRef.current.delete(url);
      URL.revokeObjectURL(url);
    }, 1000);
    downloadTimersRef.current.add(timer);
  };

  const uploadBlobToR2 = useCallback(
    async (params: {
      blob: Blob;
      contentType: string;
      fileName: string;
      durationSeconds: number;
      source: DrivingMotionSource;
    }) => {
      if (!seriesId.trim()) {
        setErrorMessage('Save this series first before uploading a driving clip to vault storage.');
        return;
      }
      if (params.blob.size <= 0) {
        setErrorMessage('The selected video clip is empty.');
        return;
      }
      if (params.blob.size > R2_VAULT_MAX_DRIVING_VIDEO_BYTES) {
        setErrorMessage(
          `Driving clip exceeds the 80 MB limit (${formatR2VaultMegabytes(params.blob.size)}). Trim or compress the clip and try again.`
        );
        return;
      }

      setUploading(true);
      setUploadPhase('presigning');
      setUploadPct(0);
      setErrorMessage(null);
      setNoticeMessage(null);

      try {
        const presignRes = await fetch('/api/forge/r2-vault', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            action: 'presign_scoped_upload',
            scope: 'driving_motion',
            seriesId,
            shotId: shot.id,
            contentType: params.contentType,
            sizeBytes: params.blob.size,
            fileName: params.fileName,
          }),
        });

        const presignJson = (await presignRes.json().catch((err: unknown) => {
          console.warn('[DrivingMotionSlot] Presign JSON parse fallback:', err);
          return {};
        })) as PresignScopedResponse;

        if (!presignRes.ok || presignJson.ok === false || !presignJson.uploadUrl || !presignJson.objectKey) {
          const fallbackMsg =
            presignRes.status === 503
              ? 'Vault storage is not configured yet. Your clip remains ready for local preview and download.'
              : 'Could not prepare vault upload for this driving clip.';
          setErrorMessage(
            sanitizeMessage(presignJson.error ?? presignJson.notice ?? '', fallbackMsg)
          );
          return;
        }

        if (!mountedRef.current) return;
        setUploadPhase('uploading');
        const putTask = startPresignedPut({
          uploadUrl: presignJson.uploadUrl,
          body: params.blob,
          contentType: params.contentType,
          onProgress: (pct) => {
            if (mountedRef.current) {
              setUploadPct(pct);
            }
          },
        });
        abortUploadRef.current = putTask.abort;
        await putTask.promise;
        abortUploadRef.current = null;

        if (!mountedRef.current) return;
        setUploadPhase('finalizing');

        const finalizeRes = await fetch('/api/forge/r2-vault', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            action: 'finalize_scoped_upload',
            scope: 'driving_motion',
            seriesId,
            shotId: shot.id,
            objectKey: presignJson.objectKey,
            contentType: params.contentType,
            sizeBytes: params.blob.size,
            takeId: presignJson.takeId,
            drivingMotionSource: params.source,
            durationSeconds: params.durationSeconds > 0 ? params.durationSeconds : undefined,
          }),
        });

        const finalizeJson = (await finalizeRes.json().catch((err: unknown) => {
          console.warn('[DrivingMotionSlot] Finalize JSON parse fallback:', err);
          return {};
        })) as PresignScopedResponse;

        if (!finalizeRes.ok || finalizeJson.ok === false) {
          setErrorMessage(
            sanitizeMessage(
              finalizeJson.error ?? finalizeJson.notice ?? '',
              'Video uploaded, but finalizing shot metadata failed. Please retry.'
            )
          );
          return;
        }

        if (!mountedRef.current) return;
        onUpdateShot(shot.id, {
          driving_motion_r2_key: presignJson.objectKey,
          driving_motion_source: params.source,
        });
        setNoticeMessage(
          `Attached ${sourceLabel(params.source)} (${formatR2VaultMegabytes(params.blob.size)}).`
        );
      } catch (err) {
        if (!mountedRef.current) return;
        const msg = err instanceof Error ? err.message : 'Driving video upload failed.';
        setErrorMessage(sanitizeMessage(msg, 'Driving video upload failed.'));
      } finally {
        abortUploadRef.current = null;
        if (mountedRef.current) {
          setUploading(false);
          setUploadPhase(null);
        }
      }
    },
    [seriesId, shot.id, onUpdateShot]
  );

  const handleOpenRecorder = async () => {
    setErrorMessage(null);
    setNoticeMessage(null);
    replacePreviewUrl(null);
    setRecordedBlob(null);
    setRecordedMeta(null);
    setRecordSeconds(0);
    recordElapsedRef.current = 0;

    if (
      typeof navigator === 'undefined' ||
      !navigator.mediaDevices ||
      typeof navigator.mediaDevices.getUserMedia !== 'function'
    ) {
      setErrorMessage(
        'Camera recording is unavailable in this browser. Upload an .mp4 clip or pick an Odin Motion Rig instead.'
      );
      return;
    }

    if (typeof MediaRecorder === 'undefined') {
      setErrorMessage(
        'Video recording is not supported in this browser. Upload an .mp4 clip instead.'
      );
      return;
    }

    setRecorderOpen(true);
    setIsStartingCam(true);

    try {
      let stream: MediaStream;
      try {
        stream = await navigator.mediaDevices.getUserMedia({
          video: { facingMode: 'user', width: { ideal: 1280 }, height: { ideal: 720 } },
          audio: true,
        });
      } catch (firstErr) {
        const errName = firstErr instanceof Error ? firstErr.name : '';
        if (errName === 'NotAllowedError' || errName === 'SecurityError') {
          throw firstErr;
        }
        // Fallback to video-only when microphone is unavailable
        stream = await navigator.mediaDevices.getUserMedia({
          video: { facingMode: 'user', width: { ideal: 1280 }, height: { ideal: 720 } },
          audio: false,
        });
      }

      if (!mountedRef.current) {
        for (const track of stream.getTracks()) {
          track.stop();
        }
        return;
      }

      streamRef.current = stream;
      if (liveVideoRef.current) {
        liveVideoRef.current.srcObject = stream;
        void liveVideoRef.current.play().catch((playErr: unknown) => {
          console.warn('[DrivingMotionSlot] Live preview play skipped:', playErr);
        });
      }
    } catch (err) {
      if (!mountedRef.current) return;
      const errName = err instanceof Error ? err.name : '';
      if (errName === 'NotAllowedError' || errName === 'PermissionDeniedError') {
        setErrorMessage('Camera permission denied. Allow camera access or upload an .mp4 clip instead.');
      } else if (errName === 'NotFoundError' || errName === 'DevicesNotFoundError') {
        setErrorMessage('No camera detected on this device. Upload an .mp4 clip or pick a Motion Rig.');
      } else {
        setErrorMessage('Unable to start camera preview. Upload an .mp4 clip instead.');
      }
      setRecorderOpen(false);
    } finally {
      if (mountedRef.current) {
        setIsStartingCam(false);
      }
    }
  };

  const handleStartRecording = () => {
    const stream = streamRef.current;
    if (!stream) return;

    setErrorMessage(null);
    setNoticeMessage(null);
    chunksRef.current = [];
    discardOnStopRef.current = false;
    recordElapsedRef.current = 0;
    setRecordSeconds(0);

    const mimeChoice = pickSupportedRecorderMime();
    let recorder: MediaRecorder;
    try {
      recorder = mimeChoice.mimeType
        ? new MediaRecorder(stream, { mimeType: mimeChoice.mimeType })
        : new MediaRecorder(stream);
    } catch (err) {
      console.warn('[DrivingMotionSlot] Recorder mime init fallback:', err);
      recorder = new MediaRecorder(stream);
    }

    recorder.ondataavailable = (event) => {
      if (event.data && event.data.size > 0) {
        chunksRef.current.push(event.data);
      }
    };

    recorder.onstop = () => {
      clearRecordTimer();
      const wasDiscarded = discardOnStopRef.current;
      discardOnStopRef.current = false;
      const chunks = chunksRef.current;
      chunksRef.current = [];
      stopCameraStream();

      if (!mountedRef.current) return;
      setIsRecording(false);

      if (wasDiscarded || chunks.length === 0) {
        return;
      }

      const finalType = normalizeVideoContentType(
        recorder.mimeType || mimeChoice.contentType
      );
      const ext = finalType === 'video/mp4' ? 'mp4' : finalType === 'video/quicktime' ? 'mov' : 'webm';
      const blob = new Blob(chunks, { type: finalType });
      const duration = Math.max(1, Math.min(MAX_RECORD_SECONDS, recordElapsedRef.current));
      const fileName = `shot-${String(shot.shot_number).padStart(2, '0')}-acting.${ext}`;

      setRecordedBlob(blob);
      setRecordedMeta({
        contentType: finalType,
        ext,
        durationSeconds: duration,
        source: 'webcam_acting',
        fileName,
      });
      replacePreviewUrl(blob);
      setNoticeMessage(
        `Recorded ${duration}s acting clip (${formatR2VaultMegabytes(blob.size)}). Preview or upload to vault.`
      );
    };

    mediaRecorderRef.current = recorder;
    recorder.start(250);
    setIsRecording(true);

    timerRef.current = setInterval(() => {
      recordElapsedRef.current += 1;
      if (mountedRef.current) {
        setRecordSeconds(recordElapsedRef.current);
      }
      if (recordElapsedRef.current >= MAX_RECORD_SECONDS) {
        clearRecordTimer();
        if (mediaRecorderRef.current && mediaRecorderRef.current.state !== 'inactive') {
          try {
            mediaRecorderRef.current.stop();
          } catch (stopErr) {
            console.warn('[DrivingMotionSlot] Auto-stop warning:', stopErr);
          }
        }
      }
    }, 1000);
  };

  const handleStopRecording = () => {
    clearRecordTimer();
    const rec = mediaRecorderRef.current;
    if (rec && rec.state !== 'inactive') {
      try {
        rec.stop();
      } catch (err) {
        console.warn('[DrivingMotionSlot] Stop recording warning:', err);
        stopCameraStream();
        setIsRecording(false);
      }
    }
  };

  const handleCancelRecorder = () => {
    stopRecorderAndStream(true);
    setIsRecording(false);
    setRecorderOpen(false);
    setRecordSeconds(0);
    recordElapsedRef.current = 0;
  };

  const handleFileSelected = async (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file) return;

    setErrorMessage(null);
    setNoticeMessage(null);

    const lowerName = file.name.toLowerCase();
    const extOk =
      lowerName.endsWith('.mp4') ||
      lowerName.endsWith('.webm') ||
      lowerName.endsWith('.mov');
    const declaredType = (file.type || '').split(';')[0]?.trim().toLowerCase() ?? '';
    if (!ALLOWED_DRIVING_TYPES.has(declaredType) && !extOk) {
      setErrorMessage('Unsupported file type. Upload an .mp4, .webm, or .mov clip.');
      return;
    }

    if (file.size > R2_VAULT_MAX_DRIVING_VIDEO_BYTES) {
      setErrorMessage(
        `File is ${formatR2VaultMegabytes(file.size)}, exceeding the 80 MB driving clip limit.`
      );
      return;
    }

    const contentType = normalizeVideoContentType(file.type, file.name);
    const ext = contentType === 'video/mp4' ? 'mp4' : contentType === 'video/quicktime' ? 'mov' : 'webm';
    setRecorderOpen(false);
    stopRecorderAndStream(true);
    setRecordedBlob(file);
    setRecordedMeta({
      contentType,
      ext,
      durationSeconds: shot.duration_seconds,
      source: 'uploaded_clip',
      fileName: file.name || `shot-${String(shot.shot_number).padStart(2, '0')}-stunt.${ext}`,
    });
    replacePreviewUrl(file);

    await uploadBlobToR2({
      blob: file,
      contentType,
      fileName: file.name || `shot-${String(shot.shot_number).padStart(2, '0')}-stunt.${ext}`,
      durationSeconds: shot.duration_seconds,
      source: 'uploaded_clip',
    });
  };

  const handlePickMotionRig = (event: ChangeEvent<HTMLSelectElement>) => {
    const rigKey = event.target.value;
    setErrorMessage(null);
    setNoticeMessage(null);
    if (!rigKey) {
      onUpdateShot(shot.id, {
        driving_motion_r2_key: null,
        driving_motion_source: null,
      });
      return;
    }
    const rig = BUILTIN_ODIN_MOTION_RIGS.find((entry) => entry.r2Key === rigKey);
    replacePreviewUrl(null);
    setRecordedBlob(null);
    setRecordedMeta(null);
    setRecorderOpen(false);
    stopRecorderAndStream(true);
    onUpdateShot(shot.id, {
      driving_motion_r2_key: rigKey,
      driving_motion_source: 'odin_motion_rig',
    });
    if (rig) {
      setNoticeMessage(`Selected Odin rig "${rig.label}".`);
    }
  };

  const handleClearDrivingMotion = () => {
    if (abortUploadRef.current) {
      abortUploadRef.current();
      abortUploadRef.current = null;
    }
    stopRecorderAndStream(true);
    replacePreviewUrl(null);
    setRecordedBlob(null);
    setRecordedMeta(null);
    setRecorderOpen(false);
    setIsRecording(false);
    setRecordSeconds(0);
    setErrorMessage(null);
    setNoticeMessage('Cleared driving motion reference.');
    onUpdateShot(shot.id, {
      driving_motion_r2_key: null,
      driving_motion_source: null,
    });
  };

  return (
    <div className="min-w-0 rounded-xl border border-[#E2DFD7] bg-[#FFFFFF] p-3 space-y-2.5">
      <div className="flex flex-wrap items-center justify-between gap-2 min-w-0">
        <div className="flex min-w-0 items-center gap-2">
          <Film className="h-4 w-4 shrink-0 text-[#C84B31]" aria-hidden="true" />
          <span className="truncate text-[11px] font-semibold uppercase tracking-[0.06em] text-[#57534E]">
            Driving Motion Slot
          </span>
          {shot.driving_motion_r2_key ? (
            <span className="inline-flex shrink-0 items-center gap-1 rounded-full border border-[#3B6E5C]/30 bg-[#E6EFEA] px-2 py-0.5 text-[10px] font-semibold text-[#3B6E5C]">
              <CheckCircle2 className="h-3 w-3 shrink-0" aria-hidden="true" />
              <span>Attached</span>
            </span>
          ) : (
            <span className="inline-flex shrink-0 items-center rounded-full border border-[#DCD9D0] bg-[#ECE9E1] px-2 py-0.5 text-[10px] font-semibold text-[#57534E]">
              Empty
            </span>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          {economyBadgeLabel && (
            <span className="inline-flex shrink-0 items-center rounded-full border border-[#3B6E5C]/25 bg-[#E6EFEA] px-2.5 py-0.5 text-[10px] font-semibold text-[#3B6E5C] tabular-nums">
              {economyBadgeLabel}
            </span>
          )}
          {(shot.driving_motion_r2_key || recordedBlob) && (
            <button
              type="button"
              onClick={handleClearDrivingMotion}
              className="inline-flex min-h-[44px] items-center gap-1 rounded-full border border-[#DCD9D0] bg-[#F6F4EF] px-3 text-xs font-semibold text-[#191817] transition-colors hover:bg-[#ECE9E1]"
            >
              <Trash2 className="h-3.5 w-3.5 shrink-0 text-[#A63A22]" aria-hidden="true" />
              <span>Clear</span>
            </button>
          )}
        </div>
      </div>

      {/* Populated Summary Card */}
      {shot.driving_motion_r2_key && (
        <div className="flex min-w-0 flex-wrap items-center justify-between gap-2 rounded-lg border border-[#3B6E5C]/25 bg-[#E6EFEA]/55 px-3 py-2">
          <div className="min-w-0 space-y-0.5">
            <div className="flex flex-wrap items-center gap-1.5">
              <span className="inline-flex shrink-0 items-center rounded-full bg-[#FFFFFF] px-2 py-0.5 text-[10px] font-semibold text-[#3B6E5C]">
                {sourceLabel(shot.driving_motion_source)}
              </span>
              <span className="truncate text-xs font-semibold text-[#191817]">
                {attachedRig ? attachedRig.label : formatKeyLeaf(shot.driving_motion_r2_key)}
              </span>
            </div>
            {attachedRig && (
              <p className="text-[11px] leading-snug text-[#57534E]">
                {attachedRig.summary}
              </p>
            )}
          </div>
          {attachedRig && (
            <span className="shrink-0 text-[11px] font-semibold text-[#3B6E5C] tabular-nums">
              {attachedRig.durationSeconds}s
            </span>
          )}
        </div>
      )}

      {/* Action Controls Grid (Explicit Mobile Columns) */}
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 min-w-0">
        <button
          type="button"
          onClick={handleOpenRecorder}
          disabled={uploading || isStartingCam}
          className="inline-flex min-h-[44px] w-full min-w-0 items-center justify-center gap-1.5 rounded-xl border border-[#DCD9D0] bg-[#ECE9E1] px-3 text-xs font-semibold text-[#191817] transition-colors hover:bg-[#E2DFD7] disabled:opacity-50"
        >
          {isStartingCam ? (
            <Loader2 className="h-4 w-4 shrink-0 animate-spin" aria-hidden="true" />
          ) : (
            <Camera className="h-4 w-4 shrink-0 text-[#C84B31]" aria-hidden="true" />
          )}
          <span className="truncate tabular-nums">Record Acting (3–15s)</span>
        </button>

        <button
          type="button"
          onClick={() => fileInputRef.current?.click()}
          disabled={uploading}
          className="inline-flex min-h-[44px] w-full min-w-0 items-center justify-center gap-1.5 rounded-xl border border-[#DCD9D0] bg-[#FFFFFF] px-3 text-xs font-semibold text-[#191817] transition-colors hover:bg-[#F6F4EF] disabled:opacity-50"
        >
          <Upload className="h-4 w-4 shrink-0 text-[#57534E]" aria-hidden="true" />
          <span className="truncate tabular-nums">Upload Stunt .mp4 (&lt;=80MB)</span>
        </button>

        <input
          ref={fileInputRef}
          type="file"
          accept="video/mp4,video/webm,video/quicktime"
          onChange={handleFileSelected}
          aria-label="Upload stunt driving video clip"
          className="hidden"
        />

        <label className="block min-w-0">
          <span className="sr-only">Pick Odin Motion Rig</span>
          <select
            value={attachedRig ? attachedRig.r2Key : ''}
            onChange={handlePickMotionRig}
            disabled={uploading}
            aria-label="Pick Odin Motion Rig"
            className="min-h-[44px] w-full min-w-0 rounded-xl border border-[#DCD9D0] bg-[#FAF9F6] px-3 text-base sm:text-xs font-semibold text-[#191817] focus:border-[#191817] focus:bg-white focus:outline-none disabled:opacity-50"
          >
            <option value="">Pick Odin Motion Rig...</option>
            {BUILTIN_ODIN_MOTION_RIGS.map((rig) => (
              <option key={rig.slug} value={rig.r2Key}>
                {rig.label}
              </option>
            ))}
          </select>
        </label>

        {onOpenCodeCanvas && (
          <button
            type="button"
            onClick={onOpenCodeCanvas}
            className={`inline-flex min-h-[44px] w-full min-w-0 items-center justify-center gap-1.5 rounded-xl border px-3 text-xs font-semibold transition-colors ${
              isFreeTierRecommended
                ? 'border-[#3B6E5C]/35 bg-[#E6EFEA] text-[#3B6E5C] hover:bg-[#D8E7DE]'
                : 'border-[#DCD9D0] bg-[#F6F4EF] text-[#191817] hover:bg-[#ECE9E1]'
            }`}
          >
            <Sparkles className="h-4 w-4 shrink-0" aria-hidden="true" />
            <span className="truncate">Render $0 Code-Canvas Plate</span>
          </button>
        )}
      </div>

      {/* Live Webcam Recorder Panel */}
      {recorderOpen && !previewObjectUrl && (
        <div className="space-y-2.5 rounded-xl border border-[#E2DFD7] bg-[#F6F4EF] p-2.5">
          <div className="relative overflow-hidden rounded-lg bg-[#161514] aspect-video">
            <video
              ref={liveVideoRef}
              muted
              playsInline
              autoPlay
              className="h-full w-full object-cover"
            />
            {isRecording && (
              <span className="absolute left-2.5 top-2.5 inline-flex items-center gap-1.5 rounded-full bg-[#A63A22] px-2.5 py-1 text-[11px] font-semibold text-[#FAF9F6] tabular-nums">
                <span className="h-2 w-2 rounded-full bg-[#FAF9F6]" aria-hidden="true" />
                <span>
                  REC {String(recordSeconds).padStart(2, '0')}s / {MAX_RECORD_SECONDS}s
                </span>
              </span>
            )}
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="text-[11px] font-medium text-[#57534E] tabular-nums">
              {isRecording
                ? recordSeconds < MIN_RECORD_SECONDS
                  ? `Hold at least ${MIN_RECORD_SECONDS}s for clean pose transfer`
                  : 'Ready to stop & preview'
                : 'Frame head & torso clearly in good light'}
            </span>
            <div className="flex items-center gap-2">
              {!isRecording ? (
                <button
                  type="button"
                  onClick={handleStartRecording}
                  disabled={isStartingCam}
                  className="inline-flex min-h-[44px] items-center gap-1.5 rounded-full bg-[#A63A22] px-4 text-xs font-semibold text-[#FAF9F6] transition-opacity hover:opacity-90 disabled:opacity-50"
                >
                  <Video className="h-4 w-4 shrink-0" aria-hidden="true" />
                  <span>Start Recording</span>
                </button>
              ) : (
                <button
                  type="button"
                  onClick={handleStopRecording}
                  className="inline-flex min-h-[44px] items-center gap-1.5 rounded-full bg-[#191817] px-4 text-xs font-semibold text-[#FAF9F6]"
                >
                  <Square className="h-3.5 w-3.5 shrink-0 fill-current" aria-hidden="true" />
                  <span>Stop ({recordSeconds}s)</span>
                </button>
              )}
              <button
                type="button"
                onClick={handleCancelRecorder}
                aria-label="Cancel webcam recording"
                className="inline-flex min-h-[44px] min-w-[44px] items-center justify-center rounded-full border border-[#DCD9D0] bg-[#FFFFFF] text-[#191817] hover:bg-[#ECE9E1]"
              >
                <X className="h-4 w-4" aria-hidden="true" />
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Recorded / Uploaded Local Preview */}
      {previewObjectUrl && recordedBlob && recordedMeta && (
        <div className="space-y-2 rounded-xl border border-[#E2DFD7] bg-[#F6F4EF] p-2.5">
          <div className="overflow-hidden rounded-lg bg-[#161514] aspect-video">
            <video
              src={previewObjectUrl}
              controls
              playsInline
              className="h-full w-full object-contain"
            />
          </div>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="inline-flex min-w-0 max-w-full items-center gap-1.5 text-[11px] font-medium text-[#57534E] tabular-nums">
              <Play className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
              <span className="min-w-0 truncate">
                {recordedMeta.fileName} · {formatR2VaultMegabytes(recordedBlob.size)}
              </span>
            </span>
            <div className="flex flex-wrap items-center gap-1.5">
              <button
                type="button"
                onClick={handleDownloadLocal}
                className="inline-flex min-h-[44px] items-center gap-1.5 rounded-full border border-[#DCD9D0] bg-[#FFFFFF] px-3 text-xs font-semibold text-[#191817] hover:bg-[#ECE9E1]"
              >
                <Download className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                <span>Download</span>
              </button>
              <button
                type="button"
                onClick={() =>
                  void uploadBlobToR2({
                    blob: recordedBlob,
                    contentType: recordedMeta.contentType,
                    fileName: recordedMeta.fileName,
                    durationSeconds: recordedMeta.durationSeconds,
                    source: recordedMeta.source,
                  })
                }
                disabled={uploading}
                className="inline-flex min-h-[44px] items-center gap-1.5 rounded-full bg-[#191817] px-4 text-xs font-semibold text-[#FAF9F6] disabled:opacity-50"
              >
                {uploading ? (
                  <Loader2 className="h-3.5 w-3.5 shrink-0 animate-spin" aria-hidden="true" />
                ) : (
                  <Upload className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                )}
                <span>Upload to R2 Vault</span>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Upload Progress State */}
      {uploading && (
        <div className="space-y-1.5 rounded-lg border border-[#E2DFD7] bg-[#FAF9F6] p-2.5">
          <div className="flex items-center justify-between gap-2 text-xs font-semibold text-[#191817]">
            <span className="inline-flex items-center gap-1.5">
              <Loader2 className="h-3.5 w-3.5 shrink-0 animate-spin text-[#C84B31]" aria-hidden="true" />
              <span>
                {uploadPhase === 'presigning' && 'Preparing secure upload link…'}
                {uploadPhase === 'uploading' && 'Uploading driving clip…'}
                {uploadPhase === 'finalizing' && 'Attaching clip to shot card…'}
              </span>
            </span>
            <span className="tabular-nums">{uploadPct}%</span>
          </div>
          <div className="h-1.5 w-full overflow-hidden rounded-full bg-[#ECE9E1]">
            <div
              className="h-full rounded-full bg-[#C84B31] transition-all"
              style={{ width: `${uploadPct}%` }}
            />
          </div>
        </div>
      )}

      {/* Error State */}
      {errorMessage && (
        <p
          role="alert"
          className="flex items-start gap-2 rounded-lg border border-[#C84B31]/30 bg-[#FBF1EE] px-3 py-2 text-xs font-medium leading-relaxed text-[#A63A22]"
        >
          <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
          <span>{errorMessage}</span>
        </p>
      )}

      {/* Success / Info Notice */}
      {noticeMessage && !errorMessage && (
        <p className="flex items-center gap-1.5 text-xs font-medium text-[#3B6E5C]">
          <CheckCircle2 className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
          <span>{noticeMessage}</span>
        </p>
      )}

      {/* Empty Hint */}
      {!shot.driving_motion_r2_key && !recorderOpen && !previewObjectUrl && !uploading && !errorMessage && (
        <p className="text-[11px] leading-relaxed text-[#6E6A63]">
          Attach acting footage, a stunt clip, or an Odin Motion Rig to drive Wan 2.2 motion transfer — or render a $0 Code-Canvas plate.
        </p>
      )}
    </div>
  );
}

export default DrivingMotionSlot;
