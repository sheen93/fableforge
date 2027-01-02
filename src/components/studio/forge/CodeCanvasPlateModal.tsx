'use client';

import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import {
  AlertCircle,
  CheckCircle2,
  Download,
  Loader2,
  Play,
  RotateCcw,
  Sparkles,
  Square,
  Upload,
  Video,
  X,
} from 'lucide-react';
import {
  CODE_CANVAS_TEMPLATES,
  R2_VAULT_MAX_CODE_CANVAS_BYTES,
  type CodeCanvasTemplateSlug,
} from '@/lib/forge/nidavellir-contract';
import { formatR2VaultMegabytes } from '@/lib/forge/r2-vault-contract';
import type { ForgeShotCard } from '@/lib/types/phase5-episodic-forge.types';
import type { ForgeShotTake } from '@/lib/types/phase6-odin-bridge.types';
import { isSafeExternalHttpUrl } from '@/lib/video/providers';

export interface CodeCanvasPlateModalProps {
  isOpen: boolean;
  onClose: () => void;
  seriesId: string;
  shot: ForgeShotCard | null;
  episodeLabel?: string;
  onPlateUploaded?: (params: {
    shotId: string;
    take?: ForgeShotTake | null;
    objectKey?: string | null;
    notice?: string;
  }) => void;
}

type PlateAspect = '16:9' | '9:16';

const PLATE_DIMS: Record<PlateAspect, { width: number; height: number; cssRatio: string }> = {
  '16:9': { width: 1280, height: 720, cssRatio: '16 / 9' },
  '9:16': { width: 720, height: 1280, cssRatio: '9 / 16' },
};

const ACCENT_SWATCHES: ReadonlyArray<{ label: string; hex: string }> = [
  { label: 'Terracotta', hex: '#C84B31' },
  { label: 'Sage', hex: '#3B6E5C' },
  { label: 'Charcoal', hex: '#191817' },
  { label: 'Alabaster', hex: '#FAF9F6' },
];

interface PresignVaultResponse {
  ok?: boolean;
  uploadUrl?: string;
  objectKey?: string;
  takeId?: string;
  take?: ForgeShotTake | null;
  error?: string;
  notice?: string;
}

interface PlateImageState {
  status: 'none' | 'cors_clean' | 'tainted_preview' | 'fallback';
  element: HTMLImageElement | null;
}

function sanitizeMessage(raw: string, fallback: string): string {
  const trimmed = raw.trim();
  if (!trimmed) return fallback;
  const cleaned = trimmed.replace(
    /\b[A-Z0-9_]*(?:API_KEY|SERVICE_ROLE_KEY|SECRET_KEY|ACCESS_TOKEN|WEBHOOK_SECRET|R2_[A-Z0-9_]+|MODAL_[A-Z0-9_]+)\b/g,
    'storage configuration'
  );
  return cleaned || fallback;
}

function pickCanvasRecorderMime(): { mimeType: string; contentType: string; ext: string } {
  if (
    typeof MediaRecorder !== 'undefined' &&
    typeof MediaRecorder.isTypeSupported === 'function'
  ) {
    if (MediaRecorder.isTypeSupported('video/mp4')) {
      return { mimeType: 'video/mp4', contentType: 'video/mp4', ext: 'mp4' };
    }
    if (MediaRecorder.isTypeSupported('video/webm;codecs=vp9')) {
      return { mimeType: 'video/webm;codecs=vp9', contentType: 'video/webm', ext: 'webm' };
    }
    if (MediaRecorder.isTypeSupported('video/webm')) {
      return { mimeType: 'video/webm', contentType: 'video/webm', ext: 'webm' };
    }
  }
  return { mimeType: '', contentType: 'video/webm', ext: 'webm' };
}

function easeOutCubic(t: number): number {
  const clamped = Math.max(0, Math.min(1, t));
  return 1 - Math.pow(1 - clamped, 3);
}

function easeInOutQuad(t: number): number {
  const clamped = Math.max(0, Math.min(1, t));
  return clamped < 0.5 ? 2 * clamped * clamped : 1 - Math.pow(-2 * clamped + 2, 2) / 2;
}

function drawWrappedText(
  ctx: CanvasRenderingContext2D,
  text: string,
  x: number,
  y: number,
  maxWidth: number,
  lineHeight: number,
  maxLines: number
): void {
  const words = text.trim().split(/\s+/).filter(Boolean);
  if (words.length === 0) return;

  const lines: string[] = [];
  let current = '';

  for (const word of words) {
    const candidate = current ? `${current} ${word}` : word;
    if (ctx.measureText(candidate).width <= maxWidth || !current) {
      current = candidate;
    } else {
      lines.push(current);
      current = word;
      if (lines.length === maxLines - 1) break;
    }
  }
  if (current) lines.push(current);

  const totalHeight = lines.length * lineHeight;
  let drawY = y - totalHeight / 2 + lineHeight / 2;
  for (const line of lines.slice(0, maxLines)) {
    ctx.fillText(line, x, drawY, maxWidth);
    drawY += lineHeight;
  }
}

function renderCodeCanvasFrame(params: {
  ctx: CanvasRenderingContext2D;
  width: number;
  height: number;
  template: CodeCanvasTemplateSlug;
  title: string;
  subtitle: string;
  callout: string;
  accentHex: string;
  progress: number;
  elapsedSec: number;
  imageState: PlateImageState;
  allowExternalImage: boolean;
}): void {
  const {
    ctx,
    width,
    height,
    template,
    title,
    subtitle,
    callout,
    accentHex,
    progress,
    elapsedSec,
    imageState,
    allowExternalImage,
  } = params;

  const isPortrait = height > width;
  const minDim = Math.min(width, height);
  const safeTitle = title.trim() || 'ACT I · CHAPTER SLATE';
  const safeSubtitle = subtitle.trim() || 'FableForge Production Plate';
  const safeCallout = callout.trim() || '24 FPS · $0 PLATE';
  const intro = easeOutCubic(Math.min(1, progress / 0.35));

  ctx.save();
  ctx.clearRect(0, 0, width, height);

  if (template === 'episode_title_slate') {
    // Editorial dark gallery slate with warm alabaster typography and expanding rule
    ctx.fillStyle = '#161514';
    ctx.fillRect(0, 0, width, height);

    // Subtle warm paper corner registration marks
    const inset = Math.round(minDim * 0.06);
    const arm = Math.round(minDim * 0.055);
    ctx.strokeStyle = 'rgba(250, 249, 246, 0.25)';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(inset, inset + arm);
    ctx.lineTo(inset, inset);
    ctx.lineTo(inset + arm, inset);
    ctx.moveTo(width - inset - arm, inset);
    ctx.lineTo(width - inset, inset);
    ctx.lineTo(width - inset, inset + arm);
    ctx.moveTo(inset, height - inset - arm);
    ctx.lineTo(inset, height - inset);
    ctx.lineTo(inset + arm, height - inset);
    ctx.moveTo(width - inset - arm, height - inset);
    ctx.lineTo(width - inset, height - inset);
    ctx.lineTo(width - inset, height - inset - arm);
    ctx.stroke();

    // Accent eyebrow
    ctx.globalAlpha = intro;
    ctx.fillStyle = accentHex;
    ctx.font = `700 ${Math.round(minDim * 0.028)}px "Plus Jakarta Sans", system-ui, sans-serif`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(safeCallout.toUpperCase(), width / 2, height * 0.34);

    // Animated hairline reveal
    const ruleHalf = (width * 0.28) * easeOutCubic(Math.min(1, progress / 0.48));
    ctx.strokeStyle = accentHex;
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.moveTo(width / 2 - ruleHalf, height * 0.39);
    ctx.lineTo(width / 2 + ruleHalf, height * 0.39);
    ctx.stroke();

    // Main serif title
    const titleYOffset = (1 - intro) * 18;
    ctx.fillStyle = '#FAF9F6';
    ctx.font = `500 ${Math.round(minDim * (isPortrait ? 0.088 : 0.092))}px "Newsreader", Georgia, serif`;
    drawWrappedText(
      ctx,
      safeTitle,
      width / 2,
      height * 0.51 + titleYOffset,
      width * 0.78,
      Math.round(minDim * 0.105),
      2
    );

    // Subtitle
    const subAlpha = easeOutCubic(Math.max(0, (progress - 0.16) / 0.38));
    ctx.globalAlpha = subAlpha;
    ctx.fillStyle = 'rgba(250, 249, 246, 0.72)';
    ctx.font = `500 ${Math.round(minDim * 0.032)}px "Plus Jakarta Sans", system-ui, sans-serif`;
    drawWrappedText(
      ctx,
      safeSubtitle,
      width / 2,
      height * 0.68,
      width * 0.72,
      Math.round(minDim * 0.044),
      2
    );

    // Subtle film timecode bottom bar
    ctx.globalAlpha = 0.55;
    ctx.font = `600 ${Math.round(minDim * 0.022)}px "Plus Jakarta Sans", system-ui, sans-serif`;
    const tcFrame = Math.floor(elapsedSec * 24) % 24;
    ctx.fillText(
      `00:00:${String(Math.floor(elapsedSec)).padStart(2, '0')}:${String(tcFrame).padStart(2, '0')}`,
      width / 2,
      height - inset - 8
    );
  } else if (template === 'tactical_hud_lore_map') {
    // Blueprint / lore map surface with animated radar rings and telemetry callouts
    ctx.fillStyle = '#161514';
    ctx.fillRect(0, 0, width, height);

    // Subtle coordinate grid
    const step = Math.round(minDim * 0.09);
    ctx.strokeStyle = 'rgba(236, 233, 225, 0.09)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    for (let x = 0; x <= width; x += step) {
      ctx.moveTo(x, 0);
      ctx.lineTo(x, height);
    }
    for (let y = 0; y <= height; y += step) {
      ctx.moveTo(0, y);
      ctx.lineTo(width, y);
    }
    ctx.stroke();

    // Sweeping topographic arcs
    const cx = width * (isPortrait ? 0.5 : 0.56);
    const cy = height * 0.5;
    const baseR = minDim * 0.24;
    for (let i = 1; i <= 3; i += 1) {
      ctx.strokeStyle = `rgba(250, 249, 246, ${0.18 - i * 0.04})`;
      ctx.lineWidth = i === 1 ? 2 : 1.25;
      ctx.setLineDash(i === 2 ? [10, 8] : []);
      ctx.beginPath();
      ctx.arc(cx, cy, baseR * (0.55 + i * 0.36), 0, Math.PI * 2);
      ctx.stroke();
    }
    ctx.setLineDash([]);

    // Radar sweep angle
    const sweepAngle = progress * Math.PI * 2 - Math.PI / 2;
    ctx.strokeStyle = accentHex;
    ctx.lineWidth = 2.5;
    ctx.beginPath();
    ctx.moveTo(cx, cy);
    ctx.lineTo(cx + Math.cos(sweepAngle) * baseR * 1.62, cy + Math.sin(sweepAngle) * baseR * 1.62);
    ctx.stroke();

    // Animated pulsing target pin
    const pulse = (elapsedSec * 1.2) % 1;
    ctx.strokeStyle = accentHex;
    ctx.globalAlpha = 1 - pulse;
    ctx.lineWidth = 2.5;
    ctx.beginPath();
    ctx.arc(cx, cy, 12 + pulse * 44, 0, Math.PI * 2);
    ctx.stroke();
    ctx.globalAlpha = 1;
    ctx.fillStyle = accentHex;
    ctx.beginPath();
    ctx.arc(cx, cy, 9, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = '#FAF9F6';
    ctx.lineWidth = 2;
    ctx.stroke();

    // Callout panel
    const pad = Math.round(minDim * 0.06);
    const panelW = isPortrait ? width - pad * 2 : Math.min(width * 0.44, 480);
    const panelH = Math.round(minDim * 0.32);
    const px = pad;
    const py = isPortrait ? pad : height - panelH - pad;

    ctx.fillStyle = 'rgba(25, 24, 23, 0.88)';
    ctx.beginPath();
    ctx.roundRect(px, py, panelW, panelH, 16);
    ctx.fill();
    ctx.strokeStyle = accentHex;
    ctx.lineWidth = 2;
    ctx.stroke();

    ctx.textAlign = 'left';
    ctx.textBaseline = 'top';
    ctx.fillStyle = accentHex;
    ctx.font = `700 ${Math.round(minDim * 0.025)}px "Plus Jakarta Sans", system-ui, sans-serif`;
    ctx.fillText(safeCallout.toUpperCase(), px + 24, py + 22, panelW - 48);

    ctx.fillStyle = '#FAF9F6';
    ctx.font = `600 ${Math.round(minDim * 0.052)}px "Newsreader", Georgia, serif`;
    ctx.fillText(safeTitle.slice(0, 32), px + 24, py + 58, panelW - 48);

    ctx.fillStyle = 'rgba(250, 249, 246, 0.72)';
    ctx.font = `500 ${Math.round(minDim * 0.026)}px "Plus Jakarta Sans", system-ui, sans-serif`;
    ctx.fillText(safeSubtitle.slice(0, 44), px + 24, py + Math.round(panelH * 0.62), panelW - 48);

    // Telemetry progress bar
    ctx.fillStyle = 'rgba(250, 249, 246, 0.16)';
    ctx.fillRect(px + 24, py + panelH - 26, panelW - 48, 6);
    ctx.fillStyle = accentHex;
    ctx.fillRect(px + 24, py + panelH - 26, (panelW - 48) * progress, 6);
  } else if (template === 'manga_impact_cutaway') {
    // High-contrast gallery ink burst cutaway with speed-lines at 24fps
    ctx.fillStyle = '#F6F4EF';
    ctx.fillRect(0, 0, width, height);

    const frameTick = Math.floor(elapsedSec * 12);
    const shakeX = progress < 0.25 ? Math.sin(frameTick * 7.3) * 8 : 0;
    const shakeY = progress < 0.25 ? Math.cos(frameTick * 5.7) * 6 : 0;

    ctx.save();
    ctx.translate(width / 2 + shakeX, height / 2 + shakeY);

    // Radial ink speed-lines
    const rayCount = 42;
    const maxR = Math.hypot(width, height) * 0.65;
    for (let i = 0; i < rayCount; i += 1) {
      const baseAngle = (i / rayCount) * Math.PI * 2;
      const jitter = Math.sin(i * 12.9898 + frameTick * 1.9) * 0.025;
      const innerR = minDim * (0.28 + ((i + frameTick) % 3) * 0.06);
      const spread = 0.015 + ((i * 7 + frameTick) % 4) * 0.008;
      ctx.fillStyle = i % 5 === 0 ? accentHex : '#191817';
      ctx.beginPath();
      ctx.moveTo(Math.cos(baseAngle + jitter) * innerR, Math.sin(baseAngle + jitter) * innerR);
      ctx.lineTo(Math.cos(baseAngle - spread) * maxR, Math.sin(baseAngle - spread) * maxR);
      ctx.lineTo(Math.cos(baseAngle + spread) * maxR, Math.sin(baseAngle + spread) * maxR);
      ctx.closePath();
      ctx.fill();
    }

    // Center white punch plate
    const scalePop = 0.92 + 0.08 * easeOutCubic(Math.min(1, progress / 0.2));
    ctx.scale(scalePop, scalePop);
    const boxW = width * (isPortrait ? 0.8 : 0.66);
    const boxH = minDim * 0.36;
    ctx.fillStyle = '#FFFFFF';
    ctx.fillRect(-boxW / 2, -boxH / 2, boxW, boxH);
    ctx.strokeStyle = '#191817';
    ctx.lineWidth = 8;
    ctx.strokeRect(-boxW / 2, -boxH / 2, boxW, boxH);

    // Top-left callout stamp
    ctx.fillStyle = accentHex;
    ctx.fillRect(-boxW / 2 + 18, -boxH / 2 - 22, Math.min(boxW * 0.56, 260), 42);
    ctx.fillStyle = '#FAF9F6';
    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';
    ctx.font = `700 ${Math.round(minDim * 0.028)}px "Plus Jakarta Sans", system-ui, sans-serif`;
    ctx.fillText(safeCallout.toUpperCase().slice(0, 22), -boxW / 2 + 32, -boxH / 2 - 1);

    // Bold title
    ctx.textAlign = 'center';
    ctx.fillStyle = '#191817';
    ctx.font = `700 ${Math.round(minDim * 0.088)}px "Newsreader", Georgia, serif`;
    drawWrappedText(ctx, safeTitle.toUpperCase(), 0, -10, boxW * 0.88, Math.round(minDim * 0.095), 2);

    ctx.fillStyle = '#57534E';
    ctx.font = `600 ${Math.round(minDim * 0.032)}px "Plus Jakarta Sans", system-ui, sans-serif`;
    ctx.fillText(safeSubtitle.slice(0, 48), 0, boxH / 2 - 38, boxW * 0.86);

    ctx.restore();
  } else {
    // 2.5D Ken-Burns Keyframe Drift
    const drift = easeInOutQuad(progress);
    const scale = 1.0 + drift * 0.13;
    const panX = (drift - 0.5) * width * 0.06;
    const panY = (0.5 - drift) * height * 0.04;

    ctx.fillStyle = '#161514';
    ctx.fillRect(0, 0, width, height);

    ctx.save();
    ctx.translate(width / 2 + panX, height / 2 + panY);
    ctx.scale(scale, scale);

    if (
      allowExternalImage &&
      imageState.element &&
      (imageState.status === 'cors_clean' || imageState.status === 'tainted_preview')
    ) {
      const img = imageState.element;
      const imgRatio = (img.naturalWidth || width) / (img.naturalHeight || height);
      const canvasRatio = width / height;
      const drawW = imgRatio > canvasRatio ? height * imgRatio : width;
      const drawH = imgRatio > canvasRatio ? height : width / imgRatio;
      ctx.drawImage(img, -drawW / 2, -drawH / 2, drawW, drawH);
    } else {
      // Calibrated horizon fallback plate
      const sky = ctx.createLinearGradient(0, -height / 2, 0, height / 2);
      sky.addColorStop(0, '#2C2A28');
      sky.addColorStop(0.58, '#4F4942');
      sky.addColorStop(1, '#191817');
      ctx.fillStyle = sky;
      ctx.fillRect(-width / 2, -height / 2, width, height);

      // Soft sun disc
      ctx.fillStyle = 'rgba(200, 75, 49, 0.35)';
      ctx.beginPath();
      ctx.arc(width * 0.18, -height * 0.08, minDim * 0.16, 0, Math.PI * 2);
      ctx.fill();

      // Layered parallax hills
      ctx.fillStyle = 'rgba(25, 24, 23, 0.65)';
      ctx.beginPath();
      ctx.moveTo(-width * 0.6, height * 0.55);
      ctx.quadraticCurveTo(-width * 0.2, -height * 0.06, width * 0.12, height * 0.14);
      ctx.quadraticCurveTo(width * 0.38, -height * 0.02, width * 0.6, height * 0.18);
      ctx.lineTo(width * 0.6, height * 0.6);
      ctx.closePath();
      ctx.fill();
    }
    ctx.restore();

    // Subtle editorial lower-third gradient & caption
    const scrim = ctx.createLinearGradient(0, height * 0.62, 0, height);
    scrim.addColorStop(0, 'rgba(22, 21, 20, 0)');
    scrim.addColorStop(1, 'rgba(22, 21, 20, 0.78)');
    ctx.fillStyle = scrim;
    ctx.fillRect(0, height * 0.62, width, height * 0.38);

    const pad = Math.round(minDim * 0.06);
    ctx.textAlign = 'left';
    ctx.textBaseline = 'bottom';
    ctx.fillStyle = accentHex;
    ctx.font = `700 ${Math.round(minDim * 0.024)}px "Plus Jakarta Sans", system-ui, sans-serif`;
    ctx.fillText(safeCallout.toUpperCase(), pad, height - pad - Math.round(minDim * 0.092), width - pad * 2);
    ctx.fillStyle = '#FAF9F6';
    ctx.font = `500 ${Math.round(minDim * 0.056)}px "Newsreader", Georgia, serif`;
    ctx.fillText(safeTitle.slice(0, 42), pad, height - pad - Math.round(minDim * 0.036), width - pad * 2);
    ctx.fillStyle = 'rgba(250, 249, 246, 0.78)';
    ctx.font = `500 ${Math.round(minDim * 0.028)}px "Plus Jakarta Sans", system-ui, sans-serif`;
    ctx.fillText(safeSubtitle.slice(0, 62), pad, height - pad, width - pad * 2);
  }

  ctx.restore();
}

function CodeCanvasPlateDialogInner({
  onClose,
  seriesId,
  shot,
  episodeLabel,
  onPlateUploaded,
}: Omit<CodeCanvasPlateModalProps, 'isOpen'>) {
  const defaultAspect: PlateAspect = shot?.aspect_ratio === '9:16' ? '9:16' : '16:9';
  const defaultTemplate: CodeCanvasTemplateSlug = 'episode_title_slate';

  const [template, setTemplate] = useState<CodeCanvasTemplateSlug>(defaultTemplate);
  const [title, setTitle] = useState<string>(
    shot?.scene_slugline?.trim() || `Shot ${String(shot?.shot_number ?? 1).padStart(2, '0')} Title`
  );
  const [subtitle, setSubtitle] = useState<string>(
    shot?.dialogue_line?.trim() || episodeLabel?.trim() || 'Opening Sequence Plate'
  );
  const [callout, setCallout] = useState<string>(
    episodeLabel?.trim() || `SH. ${String(shot?.shot_number ?? 1).padStart(2, '0')} · $0 PLATE`
  );
  const [accentHex, setAccentHex] = useState<string>('#C84B31');
  const [aspect, setAspect] = useState<PlateAspect>(defaultAspect);
  const [durationSeconds, setDurationSeconds] = useState<number>(4);

  const [recording, setRecording] = useState<boolean>(false);
  const [recordPct, setRecordPct] = useState<number>(0);
  const [recordedBlob, setRecordedBlob] = useState<Blob | null>(null);
  const [recordedMime, setRecordedMime] = useState<{ contentType: string; ext: string }>({
    contentType: 'video/webm',
    ext: 'webm',
  });
  const [previewObjectUrl, setPreviewObjectUrl] = useState<string | null>(null);
  const [uploading, setUploading] = useState<boolean>(false);
  const [uploadPct, setUploadPct] = useState<number>(0);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [noticeMessage, setNoticeMessage] = useState<string | null>(null);
  const [imageState, setImageState] = useState<PlateImageState>({
    status: 'none',
    element: null,
  });

  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const rafPreviewRef = useRef<number | null>(null);
  const rafRecordRef = useRef<number | null>(null);
  const recorderRef = useRef<MediaRecorder | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const previewUrlRef = useRef<string | null>(null);
  const downloadUrlsRef = useRef<Set<string>>(new Set());
  const downloadTimersRef = useRef<Set<ReturnType<typeof setTimeout>>>(new Set());
  const mountedRef = useRef<boolean>(true);
  const cancelRecordRef = useRef<boolean>(false);
  const uploadXhrAbortRef = useRef<(() => void) | null>(null);

  const dims = PLATE_DIMS[aspect];

  const safeFirstFrameUrl = useMemo(() => {
    const raw = shot?.first_frame_url?.trim() ?? '';
    return isSafeExternalHttpUrl(raw) ? raw : null;
  }, [shot?.first_frame_url]);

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

  const stopRecordingResources = useCallback((cancel: boolean) => {
    cancelRecordRef.current = cancel;
    if (rafRecordRef.current !== null) {
      cancelAnimationFrame(rafRecordRef.current);
      rafRecordRef.current = null;
    }
    if (recorderRef.current && recorderRef.current.state !== 'inactive') {
      try {
        recorderRef.current.stop();
      } catch (err) {
        console.warn('[CodeCanvasPlateModal] MediaRecorder stop skipped:', err);
      }
    }
    recorderRef.current = null;
    if (streamRef.current) {
      for (const track of streamRef.current.getTracks()) {
        try {
          track.stop();
        } catch (err) {
          console.warn('[CodeCanvasPlateModal] Track stop skipped:', err);
        }
      }
      streamRef.current = null;
    }
  }, []);

  // Body scroll lock & Escape handler
  useEffect(() => {
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        onClose();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => {
      document.body.style.overflow = prevOverflow;
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, [onClose]);

  // Full cleanup on unmount
  useEffect(() => {
    mountedRef.current = true;
    const downloadUrls = downloadUrlsRef.current;
    const downloadTimers = downloadTimersRef.current;

    return () => {
      mountedRef.current = false;
      if (rafPreviewRef.current !== null) {
        cancelAnimationFrame(rafPreviewRef.current);
        rafPreviewRef.current = null;
      }
      stopRecordingResources(true);
      if (uploadXhrAbortRef.current) {
        uploadXhrAbortRef.current();
        uploadXhrAbortRef.current = null;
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
  }, [stopRecordingResources]);

  // Load Start Keyframe image for Ken-Burns 2.5D Drift
  useEffect(() => {
    let cancelled = false;
    if (!safeFirstFrameUrl) {
      const raf = requestAnimationFrame(() => {
        if (!cancelled) setImageState({ status: 'none', element: null });
      });
      return () => {
        cancelled = true;
        cancelAnimationFrame(raf);
      };
    }

    const corsImg = new Image();
    corsImg.crossOrigin = 'anonymous';
    corsImg.decoding = 'async';
    corsImg.onload = () => {
      if (!cancelled) setImageState({ status: 'cors_clean', element: corsImg });
    };
    corsImg.onerror = () => {
      if (cancelled) return;
      const previewImg = new Image();
      previewImg.decoding = 'async';
      previewImg.onload = () => {
        if (!cancelled) setImageState({ status: 'tainted_preview', element: previewImg });
      };
      previewImg.onerror = () => {
        if (!cancelled) setImageState({ status: 'fallback', element: null });
      };
      previewImg.src = safeFirstFrameUrl;
    };
    corsImg.src = safeFirstFrameUrl;
    return () => {
      cancelled = true;
    };
  }, [safeFirstFrameUrl]);

  // Live 24fps preview loop while not recording & not showing recorded video
  useEffect(() => {
    if (!shot || recording || previewObjectUrl) return;
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const startMs = performance.now();
    let lastFrameIdx = -1;
    const durationMs = Math.max(2000, Math.min(8000, durationSeconds * 1000));

    const tick = (nowMs: number) => {
      const elapsedMs = (nowMs - startMs) % durationMs;
      const frameIdx = Math.floor((elapsedMs / 1000) * 24);
      if (frameIdx !== lastFrameIdx) {
        lastFrameIdx = frameIdx;
        renderCodeCanvasFrame({
          ctx,
          width: dims.width,
          height: dims.height,
          template,
          title,
          subtitle,
          callout,
          accentHex,
          progress: elapsedMs / durationMs,
          elapsedSec: elapsedMs / 1000,
          imageState,
          allowExternalImage: true,
        });
      }
      rafPreviewRef.current = requestAnimationFrame(tick);
    };

    rafPreviewRef.current = requestAnimationFrame(tick);
    return () => {
      if (rafPreviewRef.current !== null) {
        cancelAnimationFrame(rafPreviewRef.current);
        rafPreviewRef.current = null;
      }
    };
  }, [
    shot,
    recording,
    previewObjectUrl,
    dims.width,
    dims.height,
    template,
    title,
    subtitle,
    callout,
    accentHex,
    durationSeconds,
    imageState,
  ]);

  const handleSelectTemplate = (slug: CodeCanvasTemplateSlug) => {
    setTemplate(slug);
    const meta = CODE_CANVAS_TEMPLATES.find((item) => item.slug === slug);
    if (meta) {
      setDurationSeconds(meta.defaultDurationSeconds);
    }
    setErrorMessage(null);
    setNoticeMessage(null);
  };

  const handleRecordClip = () => {
    if (!shot) return;
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    if (
      typeof canvas.captureStream !== 'function' ||
      typeof MediaRecorder === 'undefined'
    ) {
      setErrorMessage(
        'Your browser does not support in-browser canvas recording. Try Chrome, Edge, or Safari 17+.'
      );
      return;
    }

    if (rafPreviewRef.current !== null) {
      cancelAnimationFrame(rafPreviewRef.current);
      rafPreviewRef.current = null;
    }

    replacePreviewUrl(null);
    setRecordedBlob(null);
    setErrorMessage(null);
    setNoticeMessage(null);
    setRecordPct(0);
    cancelRecordRef.current = false;

    const allowExternalInRecording =
      template !== 'ken_burns_2_5d_drift' || imageState.status === 'cors_clean';
    if (template === 'ken_burns_2_5d_drift' && imageState.status === 'tainted_preview') {
      setNoticeMessage(
        'Reference image host restricts pixel capture; rendering calibrated stylized drift horizon so recording succeeds cleanly.'
      );
    }

    const mimeChoice = pickCanvasRecorderMime();
    let stream: MediaStream;
    try {
      stream = canvas.captureStream(24);
    } catch (err) {
      console.warn('[CodeCanvasPlateModal] captureStream failed:', err);
      setErrorMessage('Could not capture canvas frames in this browser.');
      return;
    }
    streamRef.current = stream;

    let recorder: MediaRecorder;
    try {
      recorder = mimeChoice.mimeType
        ? new MediaRecorder(stream, {
            mimeType: mimeChoice.mimeType,
            videoBitsPerSecond: 3_500_000,
          })
        : new MediaRecorder(stream, { videoBitsPerSecond: 3_500_000 });
    } catch (err) {
      console.warn('[CodeCanvasPlateModal] MediaRecorder fallback init:', err);
      recorder = new MediaRecorder(stream);
    }

    const chunks: BlobPart[] = [];
    recorder.ondataavailable = (event) => {
      if (event.data && event.data.size > 0) {
        chunks.push(event.data);
      }
    };

    recorder.onstop = () => {
      if (rafRecordRef.current !== null) {
        cancelAnimationFrame(rafRecordRef.current);
        rafRecordRef.current = null;
      }
      if (streamRef.current) {
        for (const track of streamRef.current.getTracks()) {
          track.stop();
        }
        streamRef.current = null;
      }
      recorderRef.current = null;
      if (!mountedRef.current) return;
      setRecording(false);

      if (cancelRecordRef.current || chunks.length === 0) {
        return;
      }

      const rawType = (recorder.mimeType || mimeChoice.contentType).split(';')[0]?.trim().toLowerCase();
      const contentType = rawType === 'video/mp4' ? 'video/mp4' : 'video/webm';
      const ext = contentType === 'video/mp4' ? 'mp4' : 'webm';
      const blob = new Blob(chunks, { type: contentType });

      if (blob.size > R2_VAULT_MAX_CODE_CANVAS_BYTES) {
        setErrorMessage(
          `Rendered plate (${formatR2VaultMegabytes(blob.size)}) exceeds the 50 MB limit. Lower the duration and retry.`
        );
        return;
      }

      setRecordedMime({ contentType, ext });
      setRecordedBlob(blob);
      setRecordPct(100);
      replacePreviewUrl(blob);
      setNoticeMessage(
        `Rendered ${durationSeconds}s 24fps plate (${formatR2VaultMegabytes(blob.size)}) at $0.00.`
      );
    };

    // Draw initial frame synchronously before starting capture
    renderCodeCanvasFrame({
      ctx,
      width: dims.width,
      height: dims.height,
      template,
      title,
      subtitle,
      callout,
      accentHex,
      progress: 0,
      elapsedSec: 0,
      imageState,
      allowExternalImage: allowExternalInRecording,
    });

    recorderRef.current = recorder;
    setRecording(true);
    recorder.start(250);

    const startMs = performance.now();
    const durationMs = Math.max(2000, Math.min(8000, durationSeconds * 1000));

    const driveFrame = (nowMs: number) => {
      const elapsedMs = Math.min(durationMs, nowMs - startMs);
      const progress = elapsedMs / durationMs;

      renderCodeCanvasFrame({
        ctx,
        width: dims.width,
        height: dims.height,
        template,
        title,
        subtitle,
        callout,
        accentHex,
        progress,
        elapsedSec: elapsedMs / 1000,
        imageState,
        allowExternalImage: allowExternalInRecording,
      });

      if (mountedRef.current) {
        setRecordPct(Math.round(progress * 100));
      }

      if (elapsedMs >= durationMs) {
        if (recorderRef.current && recorderRef.current.state !== 'inactive') {
          try {
            recorderRef.current.stop();
          } catch (stopErr) {
            console.warn('[CodeCanvasPlateModal] Final stop warning:', stopErr);
          }
        }
        return;
      }

      rafRecordRef.current = requestAnimationFrame(driveFrame);
    };

    rafRecordRef.current = requestAnimationFrame(driveFrame);
  };

  const handleDownloadClip = () => {
    if (!recordedBlob || !shot) return;
    const filename = `shot-${String(shot.shot_number).padStart(2, '0')}-${template}.${recordedMime.ext}`;
    const url = URL.createObjectURL(recordedBlob);
    downloadUrlsRef.current.add(url);
    const link = document.createElement('a');
    link.href = url;
    link.download = filename;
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

  const handleUploadTake = async () => {
    if (!shot || !recordedBlob) return;
    if (!seriesId.trim()) {
      setErrorMessage('Save this series first before uploading a plate take to R2 Vault.');
      return;
    }

    setUploading(true);
    setUploadPct(0);
    setErrorMessage(null);
    setNoticeMessage(null);

    const fileName = `shot-${String(shot.shot_number).padStart(2, '0')}-${template}.${recordedMime.ext}`;

    try {
      const presignRes = await fetch('/api/forge/r2-vault', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'presign_scoped_upload',
          scope: 'code_canvas_take',
          seriesId,
          shotId: shot.id,
          contentType: recordedMime.contentType,
          sizeBytes: recordedBlob.size,
          fileName,
        }),
      });

      const presignJson = (await presignRes.json().catch((err: unknown) => {
        console.warn('[CodeCanvasPlateModal] Presign JSON parse fallback:', err);
        return {};
      })) as PresignVaultResponse;

      if (!presignRes.ok || presignJson.ok === false || !presignJson.uploadUrl || !presignJson.objectKey) {
        setErrorMessage(
          sanitizeMessage(
            presignJson.error ?? presignJson.notice ?? '',
            presignRes.status === 503
              ? 'Vault storage is not configured yet. Download the rendered clip locally to use it immediately.'
              : 'Could not prepare vault upload for this plate.'
          )
        );
        return;
      }

      await new Promise<void>((resolve, reject) => {
        const xhr = new XMLHttpRequest();
        uploadXhrAbortRef.current = () => {
          try {
            xhr.abort();
          } catch (abortErr) {
            console.warn('[CodeCanvasPlateModal] XHR abort skipped:', abortErr);
          }
        };
        xhr.open('PUT', presignJson.uploadUrl as string, true);
        xhr.setRequestHeader('Content-Type', recordedMime.contentType);
        xhr.upload.onprogress = (event) => {
          if (event.lengthComputable && event.total > 0 && mountedRef.current) {
            setUploadPct(Math.round((event.loaded / event.total) * 100));
          }
        };
        xhr.onload = () => {
          if (xhr.status >= 200 && xhr.status < 300) {
            resolve();
          } else {
            reject(new Error(`Direct vault upload failed (${xhr.status}).`));
          }
        };
        xhr.onerror = () => reject(new Error('Network error while uploading plate.'));
        xhr.onabort = () => reject(new Error('Plate upload cancelled.'));
        xhr.send(recordedBlob);
      });
      uploadXhrAbortRef.current = null;

      if (!mountedRef.current) return;
      const finalizeRes = await fetch('/api/forge/r2-vault', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'finalize_scoped_upload',
          scope: 'code_canvas_take',
          seriesId,
          shotId: shot.id,
          objectKey: presignJson.objectKey,
          contentType: recordedMime.contentType,
          sizeBytes: recordedBlob.size,
          takeId: presignJson.takeId,
          durationSeconds,
        }),
      });

      const finalizeJson = (await finalizeRes.json().catch((err: unknown) => {
        console.warn('[CodeCanvasPlateModal] Finalize JSON parse fallback:', err);
        return {};
      })) as PresignVaultResponse;

      if (!finalizeRes.ok || finalizeJson.ok === false) {
        setErrorMessage(
          sanitizeMessage(
            finalizeJson.error ?? finalizeJson.notice ?? '',
            'Plate uploaded, but creating the take record failed. Please retry or download locally.'
          )
        );
        return;
      }

      if (!mountedRef.current) return;
      const msg = 'Uploaded $0.00 / 0 ⚡ Code-Canvas Plate take to R2 Vault.';
      setUploadPct(100);
      setNoticeMessage(msg);
      onPlateUploaded?.({
        shotId: shot.id,
        take: finalizeJson.take ?? null,
        objectKey: presignJson.objectKey,
        notice: msg,
      });
    } catch (err) {
      if (!mountedRef.current) return;
      const msg = err instanceof Error ? err.message : 'Plate upload failed.';
      setErrorMessage(sanitizeMessage(msg, 'Plate upload failed.'));
    } finally {
      uploadXhrAbortRef.current = null;
      if (mountedRef.current) {
        setUploading(false);
      }
    }
  };

  const handleResetToLivePreview = () => {
    stopRecordingResources(true);
    replacePreviewUrl(null);
    setRecordedBlob(null);
    setRecording(false);
    setRecordPct(0);
    setErrorMessage(null);
    setNoticeMessage(null);
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="code-canvas-modal-title"
      onClick={(e) => {
        if (e.target === e.currentTarget && !recording && !uploading) {
          onClose();
        }
      }}
      className="fixed inset-0 z-[70] flex items-center justify-center bg-[#191817]/60 p-2 sm:p-5 backdrop-blur-sm"
    >
      <div className="flex max-h-[94vh] w-full max-w-5xl min-w-0 flex-col overflow-hidden rounded-2xl border border-[#E2DFD7] bg-[#F6F4EF] text-[#191817] shadow-[0_24px_60px_rgba(25,24,23,0.24)]">
        {/* Header */}
        <header className="shrink-0 border-b border-[#E2DFD7] bg-[#FFFFFF] px-4 py-3 sm:px-6">
          <div className="flex items-center justify-between gap-3">
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-1.5">
                <span className="inline-flex shrink-0 items-center gap-1 rounded-full border border-[#3B6E5C]/30 bg-[#E6EFEA] px-2.5 py-0.5 text-[11px] font-semibold text-[#3B6E5C] tabular-nums">
                  <Sparkles className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                  <span>$0.00 / 0 ⚡ · 24fps Local</span>
                </span>
                <span className="inline-flex shrink-0 items-center rounded-full bg-[#ECE9E1] px-2.5 py-0.5 text-[11px] font-semibold text-[#191817] tabular-nums">
                  {dims.width} × {dims.height}
                </span>
              </div>
              <h2
                id="code-canvas-modal-title"
                className="mt-1 truncate font-serif text-base sm:text-xl font-medium text-[#191817]"
              >
                {shot
                  ? `Code-Canvas Plate — Sh. ${String(shot.shot_number).padStart(2, '0')}`
                  : 'Code-Canvas Plate Studio'}
              </h2>
            </div>

            <button
              type="button"
              onClick={onClose}
              aria-label="Close Code-Canvas Plate Studio"
              className="inline-flex min-h-[44px] min-w-[44px] shrink-0 items-center justify-center gap-1.5 rounded-full border border-[#DCD9D0] bg-[#FFFFFF] px-3.5 text-xs font-semibold text-[#191817] hover:bg-[#ECE9E1]"
            >
              <X className="h-4 w-4" aria-hidden="true" />
              <span className="hidden sm:inline">Close</span>
            </button>
          </div>
        </header>

        {/* Body */}
        {!shot ? (
          <div className="flex flex-1 flex-col items-center justify-center gap-3 p-8 text-center">
            <p className="font-serif text-lg text-[#191817]">
              Select a shot card to render a $0 Code-Canvas plate.
            </p>
            <button
              type="button"
              onClick={onClose}
              className="inline-flex min-h-[44px] items-center rounded-full bg-[#191817] px-5 text-xs font-semibold text-[#FAF9F6]"
            >
              Return to Shot Inspector
            </button>
          </div>
        ) : (
          <div className="flex-1 min-h-0 overflow-y-auto p-3 sm:p-5 space-y-4">
            {/* Cinema Stage */}
            <div className="rounded-2xl border border-[#DCD9D0] bg-[#ECEAE4] p-2 sm:p-3">
              <div className="flex items-center justify-center rounded-xl bg-[#161514] p-2 sm:p-4">
                <div
                  style={{
                    aspectRatio: dims.cssRatio,
                    width: aspect === '9:16' ? 'min(100%, 300px)' : 'min(100%, 720px)',
                  }}
                  className="relative max-w-full overflow-hidden rounded-lg border border-[#FAF9F6]/15 bg-[#161514]"
                >
                  {previewObjectUrl ? (
                    <video
                      src={previewObjectUrl}
                      controls
                      playsInline
                      className="block h-full w-full object-contain bg-[#161514]"
                    />
                  ) : (
                    <canvas
                      ref={canvasRef}
                      width={dims.width}
                      height={dims.height}
                      aria-label="Live 24fps Code-Canvas plate preview"
                      className="block h-full w-full"
                    />
                  )}

                  {recording && (
                    <div className="absolute bottom-3 left-3 right-3 rounded-xl bg-[#191817]/88 px-3 py-2 text-xs font-semibold text-[#FAF9F6]">
                      <div className="flex items-center justify-between gap-2 tabular-nums">
                        <span className="inline-flex items-center gap-1.5">
                          <span className="h-2 w-2 rounded-full bg-[#C84B31]" aria-hidden="true" />
                          <span>Recording {durationSeconds}s plate @ 24fps…</span>
                        </span>
                        <span>{recordPct}%</span>
                      </div>
                      <div className="mt-1.5 h-1.5 w-full overflow-hidden rounded-full bg-[#FAF9F6]/20">
                        <div
                          className="h-full rounded-full bg-[#C84B31]"
                          style={{ width: `${recordPct}%` }}
                        />
                      </div>
                    </div>
                  )}
                </div>
              </div>
            </div>

            {/* Template Cards */}
            <div className="space-y-2 rounded-2xl border border-[#E2DFD7] bg-[#FFFFFF] p-3.5">
              <span className="block text-[11px] font-semibold uppercase tracking-[0.06em] text-[#57534E]">
                Studio Templates
              </span>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 min-w-0">
                {CODE_CANVAS_TEMPLATES.map((item) => {
                  const isActive = template === item.slug;
                  return (
                    <button
                      key={item.slug}
                      type="button"
                      aria-pressed={isActive}
                      onClick={() => handleSelectTemplate(item.slug)}
                      disabled={recording || uploading}
                      className={`min-h-[44px] min-w-0 rounded-xl border px-3.5 py-2.5 text-left transition-colors disabled:opacity-50 ${
                        isActive
                          ? 'border-[#191817] bg-[#191817] text-[#FAF9F6]'
                          : 'border-[#E2DFD7] bg-[#F6F4EF] text-[#191817] hover:bg-[#ECE9E1]'
                      }`}
                    >
                      <span className="block text-xs font-semibold">{item.label}</span>
                      <span
                        className={`mt-0.5 block text-[11px] leading-snug ${
                          isActive ? 'text-[#FAF9F6]/75' : 'text-[#57534E]'
                        }`}
                      >
                        {item.description}
                      </span>
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Editable Fields */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 rounded-2xl border border-[#E2DFD7] bg-[#FFFFFF] p-3.5 min-w-0">
              <label className="block min-w-0 space-y-1">
                <span className="block text-[11px] font-semibold uppercase tracking-[0.06em] text-[#57534E]">
                  Plate Title
                </span>
                <input
                  type="text"
                  value={title}
                  maxLength={72}
                  disabled={recording || uploading}
                  onChange={(e) => setTitle(e.target.value)}
                  className="min-h-[44px] w-full min-w-0 rounded-xl border border-[#DCD9D0] bg-[#FAF9F6] px-3 text-base sm:text-xs font-medium text-[#191817] focus:border-[#191817] focus:bg-white focus:outline-none disabled:opacity-60"
                />
              </label>

              <label className="block min-w-0 space-y-1">
                <span className="block text-[11px] font-semibold uppercase tracking-[0.06em] text-[#57534E]">
                  Subtitle / Caption
                </span>
                <input
                  type="text"
                  value={subtitle}
                  maxLength={96}
                  disabled={recording || uploading}
                  onChange={(e) => setSubtitle(e.target.value)}
                  className="min-h-[44px] w-full min-w-0 rounded-xl border border-[#DCD9D0] bg-[#FAF9F6] px-3 text-base sm:text-xs font-medium text-[#191817] focus:border-[#191817] focus:bg-white focus:outline-none disabled:opacity-60"
                />
              </label>

              <label className="block min-w-0 space-y-1">
                <span className="block text-[11px] font-semibold uppercase tracking-[0.06em] text-[#57534E]">
                  Callout / Episode Code
                </span>
                <input
                  type="text"
                  value={callout}
                  maxLength={40}
                  disabled={recording || uploading}
                  onChange={(e) => setCallout(e.target.value)}
                  className="min-h-[44px] w-full min-w-0 rounded-xl border border-[#DCD9D0] bg-[#FAF9F6] px-3 text-base sm:text-xs font-medium text-[#191817] focus:border-[#191817] focus:bg-white focus:outline-none disabled:opacity-60"
                />
              </label>

              <div className="min-w-0 space-y-1">
                <span className="block text-[11px] font-semibold uppercase tracking-[0.06em] text-[#57534E]">
                  Accent Ink
                </span>
                <div className="flex flex-wrap items-center gap-2">
                  {ACCENT_SWATCHES.map((swatch) => {
                    const selected = accentHex === swatch.hex;
                    return (
                      <button
                        key={swatch.hex}
                        type="button"
                        aria-pressed={selected}
                        aria-label={`Accent ${swatch.label}`}
                        disabled={recording || uploading}
                        onClick={() => setAccentHex(swatch.hex)}
                        className={`inline-flex min-h-[44px] items-center gap-1.5 rounded-full border px-3 text-xs font-semibold transition-colors ${
                          selected
                            ? 'border-[#191817] bg-[#ECE9E1] text-[#191817]'
                            : 'border-[#DCD9D0] bg-[#FFFFFF] text-[#57534E] hover:bg-[#F6F4EF]'
                        }`}
                      >
                        <span
                          className="h-3 w-3 rounded-full border border-[#DCD9D0]"
                          style={{ backgroundColor: swatch.hex }}
                          aria-hidden="true"
                        />
                        <span>{swatch.label}</span>
                      </button>
                    );
                  })}
                </div>
              </div>

              <div className="min-w-0 space-y-1">
                <span className="block text-[11px] font-semibold uppercase tracking-[0.06em] text-[#57534E]">
                  Aspect Ratio
                </span>
                <div className="grid grid-cols-2 gap-2">
                  {(['16:9', '9:16'] as const).map((ratio) => {
                    const active = aspect === ratio;
                    return (
                      <button
                        key={ratio}
                        type="button"
                        aria-pressed={active}
                        disabled={recording || uploading || Boolean(previewObjectUrl)}
                        onClick={() => setAspect(ratio)}
                        className={`min-h-[44px] rounded-xl border text-xs font-semibold tabular-nums transition-colors disabled:opacity-50 ${
                          active
                            ? 'border-[#191817] bg-[#191817] text-[#FAF9F6]'
                            : 'border-[#DCD9D0] bg-[#F6F4EF] text-[#191817] hover:bg-[#ECE9E1]'
                        }`}
                      >
                        {ratio}
                      </button>
                    );
                  })}
                </div>
              </div>

              <label className="block min-w-0 space-y-1">
                <span className="flex items-center justify-between text-[11px] font-semibold uppercase tracking-[0.06em] text-[#57534E]">
                  <span>Duration</span>
                  <span className="tabular-nums text-[#191817]">{durationSeconds}s</span>
                </span>
                <input
                  type="range"
                  min={2}
                  max={8}
                  step={1}
                  value={durationSeconds}
                  disabled={recording || uploading}
                  onChange={(e) => setDurationSeconds(Number(e.target.value))}
                  className="min-h-[44px] w-full accent-[#191817]"
                />
              </label>
            </div>

            {uploading && (
              <div className="space-y-1.5 rounded-xl border border-[#E2DFD7] bg-[#FFFFFF] p-3">
                <div className="flex items-center justify-between text-xs font-semibold text-[#191817]">
                  <span className="inline-flex items-center gap-1.5">
                    <Loader2 className="h-4 w-4 animate-spin text-[#C84B31]" aria-hidden="true" />
                    <span>Uploading plate take to R2 Vault…</span>
                  </span>
                  <span className="tabular-nums">{uploadPct}%</span>
                </div>
                <div className="h-1.5 w-full overflow-hidden rounded-full bg-[#ECE9E1]">
                  <div className="h-full rounded-full bg-[#3B6E5C]" style={{ width: `${uploadPct}%` }} />
                </div>
              </div>
            )}

            {errorMessage && (
              <p
                role="alert"
                className="flex items-start gap-2 rounded-xl border border-[#C84B31]/30 bg-[#FBF1EE] px-3.5 py-2.5 text-xs font-medium leading-relaxed text-[#A63A22]"
              >
                <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
                <span>{errorMessage}</span>
              </p>
            )}

            {noticeMessage && !errorMessage && (
              <p className="flex items-center gap-1.5 rounded-xl border border-[#3B6E5C]/30 bg-[#E6EFEA] px-3.5 py-2.5 text-xs font-medium text-[#3B6E5C]">
                <CheckCircle2 className="h-4 w-4 shrink-0" aria-hidden="true" />
                <span>{noticeMessage}</span>
              </p>
            )}
          </div>
        )}

        {/* Footer */}
        {shot && (
          <footer className="shrink-0 border-t border-[#E2DFD7] bg-[#FFFFFF] px-4 pt-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] sm:px-6">
            {!previewObjectUrl ? (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                <button
                  type="button"
                  onClick={onClose}
                  className="inline-flex min-h-[44px] items-center justify-center gap-2 rounded-full border border-[#DCD9D0] bg-[#ECE9E1] px-4 text-xs font-semibold text-[#191817] hover:bg-[#E2DFD7]"
                >
                  <span>Cancel</span>
                </button>

                {recording ? (
                  <button
                    type="button"
                    onClick={() => stopRecordingResources(true)}
                    className="inline-flex min-h-[44px] items-center justify-center gap-2 rounded-full bg-[#A63A22] px-5 text-xs font-semibold text-[#FAF9F6]"
                  >
                    <Square className="h-4 w-4 shrink-0 fill-current" aria-hidden="true" />
                    <span>Cancel Recording</span>
                  </button>
                ) : (
                  <button
                    type="button"
                    onClick={handleRecordClip}
                    className="inline-flex min-h-[44px] items-center justify-center gap-2 rounded-full bg-[#191817] px-5 text-xs font-semibold text-[#FAF9F6] hover:bg-[#191817]/90"
                  >
                    <Video className="h-4 w-4 shrink-0" aria-hidden="true" />
                    <span className="tabular-nums">Record {durationSeconds}s Plate ($0.00)</span>
                  </button>
                )}
              </div>
            ) : (
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                <button
                  type="button"
                  onClick={handleResetToLivePreview}
                  disabled={uploading}
                  className="inline-flex min-h-[44px] items-center justify-center gap-1.5 rounded-full border border-[#DCD9D0] bg-[#ECE9E1] px-4 text-xs font-semibold text-[#191817] hover:bg-[#E2DFD7] disabled:opacity-50"
                >
                  <RotateCcw className="h-4 w-4 shrink-0" aria-hidden="true" />
                  <span>Re-Record</span>
                </button>

                <button
                  type="button"
                  onClick={handleDownloadClip}
                  disabled={uploading}
                  className="inline-flex min-h-[44px] items-center justify-center gap-1.5 rounded-full border border-[#DCD9D0] bg-[#FFFFFF] px-4 text-xs font-semibold text-[#191817] hover:bg-[#F6F4EF] disabled:opacity-50"
                >
                  <Download className="h-4 w-4 shrink-0" aria-hidden="true" />
                  <span>Download .{recordedMime.ext}</span>
                </button>

                <button
                  type="button"
                  onClick={() => void handleUploadTake()}
                  disabled={uploading}
                  className="inline-flex min-h-[44px] items-center justify-center gap-1.5 rounded-full bg-[#191817] px-4 text-xs font-semibold text-[#FAF9F6] hover:bg-[#191817]/90 disabled:opacity-50"
                >
                  {uploading ? (
                    <Loader2 className="h-4 w-4 shrink-0 animate-spin" aria-hidden="true" />
                  ) : (
                    <Upload className="h-4 w-4 shrink-0" aria-hidden="true" />
                  )}
                  <span className="tabular-nums">Upload Take ($0.00 / 0 ⚡)</span>
                </button>
              </div>
            )}
            {previewObjectUrl && recordedBlob && (
              <p className="mt-2 flex items-center justify-center gap-1.5 text-[11px] font-medium text-[#57534E] tabular-nums">
                <Play className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                <span>
                  {formatR2VaultMegabytes(recordedBlob.size)} · {durationSeconds}s · {aspect} · ready to crown as a take
                </span>
              </p>
            )}
          </footer>
        )}
      </div>
    </div>
  );
}

export function CodeCanvasPlateModal(props: CodeCanvasPlateModalProps) {
  if (!props.isOpen) {
    return null;
  }

  return (
    <CodeCanvasPlateDialogInner
      key={`${props.shot?.id ?? 'no-shot'}:${props.seriesId}`}
      seriesId={props.seriesId}
      shot={props.shot}
      episodeLabel={props.episodeLabel}
      onClose={props.onClose}
      onPlateUploaded={props.onPlateUploaded}
    />
  );
}

export default CodeCanvasPlateModal;
