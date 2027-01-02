'use client';

import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type PointerEvent as ReactPointerEvent,
} from 'react';
import {
  AlertCircle,
  ArrowUpRight,
  Check,
  Compass,
  Crosshair,
  Download,
  Eraser,
  Frame,
  Grid3X3,
  Loader2,
  MoveRight,
  Paintbrush,
  Sparkles,
  Square,
  Trash2,
  Undo2,
  Upload,
  X,
} from 'lucide-react';
import { summarizeCanvasVectorsToPromptDirective } from '@/lib/forge/finishing-look-engine';
import {
  NIDAVELLIR_PASS_META_BY_TYPE,
  R2_VAULT_MAX_MASK_BYTES,
} from '@/lib/forge/nidavellir-contract';
import {
  compileKeyframeMotionVectors,
  EXTREME_ACTION_ANGLE_PRESETS,
  type ExtremeActionAnglePreset,
} from '@/lib/forge/odin-sequence-compiler';
import { formatR2VaultMegabytes } from '@/lib/forge/r2-vault-contract';
import type { AspectRatio } from '@/lib/types/database.types';
import type {
  ForgeShotCard,
  ForgeWorldAsset,
} from '@/lib/types/phase5-episodic-forge.types';
import type {
  ForgeShotTake,
  KeyframeMotionVectorKind,
  KeyframeMotionVectorPoint,
  KeyframeMotionVectorV1,
} from '@/lib/types/phase6-odin-bridge.types';
import type {
  CanvasVectorKind,
  CanvasVectorShape,
  KeyframeCanvasModalProps,
} from '@/lib/types/phase8-finishing-nle.types';
import { isSafeExternalHttpUrl } from '@/lib/video/providers';

interface CanvasDimensionSpec {
  width: number;
  height: number;
  cssRatio: string;
  numeric: number;
}

const CANVAS_DIMENSIONS_BY_RATIO: Record<AspectRatio, CanvasDimensionSpec> = {
  '2.35:1': { width: 1410, height: 600, cssRatio: '2.35 / 1', numeric: 2.35 },
  '16:9': { width: 1280, height: 720, cssRatio: '16 / 9', numeric: 16 / 9 },
  '4:3': { width: 1080, height: 810, cssRatio: '4 / 3', numeric: 4 / 3 },
  '9:16': { width: 675, height: 1200, cssRatio: '9 / 16', numeric: 9 / 16 },
  '1:1': { width: 960, height: 960, cssRatio: '1 / 1', numeric: 1 },
};

const MAX_SHAPES_PER_SHOT = 32;
const MAX_MOTION_VECTORS = 16;
const MAX_POINTS_PER_VECTOR = 40;
const MAX_MASK_UNDO_SNAPSHOTS = 5;

type CanvasLayerMode = 'blocking' | 'motion_vectors' | 'repair_mask';

interface PresignMaskResponse {
  ok?: boolean;
  uploadUrl?: string;
  objectKey?: string;
  error?: string;
  notice?: string;
}

interface NidavellirInpaintResponse {
  ok?: boolean;
  jobId?: string;
  newTake?: ForgeShotTake | null;
  code?: string;
  error?: string;
  notice?: string;
}

function sanitizeCanvasError(raw: string, fallback: string): string {
  const trimmed = raw.trim();
  if (!trimmed) return fallback;
  const cleaned = trimmed.replace(
    /\b[A-Z0-9_]*(?:API_KEY|SERVICE_ROLE_KEY|SECRET_KEY|ACCESS_TOKEN|WEBHOOK_SECRET|R2_[A-Z0-9_]+|MODAL_[A-Z0-9_]+)\b/g,
    'storage configuration'
  );
  return cleaned || fallback;
}

function resolveMaskTakePosterUrl(
  take: ForgeShotTake | null | undefined,
  fallbackUrl: string | null
): string | null {
  const meta = take?.provider_meta;
  if (meta && typeof meta === 'object') {
    const candidateKeys = ['poster_url', 'posterUrl', 'thumbnail_url', 'thumbnailUrl'];
    for (const key of candidateKeys) {
      const value = meta[key];
      if (typeof value === 'string' && isSafeExternalHttpUrl(value.trim())) {
        return value.trim();
      }
    }
  }
  return fallbackUrl && isSafeExternalHttpUrl(fallbackUrl) ? fallbackUrl : null;
}

function drawMotionVectorPolyline(
  ctx: CanvasRenderingContext2D,
  vector: KeyframeMotionVectorV1,
  width: number,
  height: number,
  isDraft = false
): void {
  if (!vector.points || vector.points.length < 2) return;
  const color = vector.kind === 'camera_move' ? '#C84B31' : '#3B6E5C';
  const pts = vector.points.map((p) => ({ x: p.x * width, y: p.y * height }));
  const first = pts[0];
  const last = pts[pts.length - 1];
  const prev = pts[pts.length - 2];

  ctx.save();
  if (isDraft) {
    ctx.globalAlpha = 0.88;
  }

  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';

  // Contrast halo underneath polyline
  ctx.strokeStyle = 'rgba(22, 21, 20, 0.72)';
  ctx.lineWidth = 8;
  ctx.beginPath();
  ctx.moveTo(first.x, first.y);
  for (let i = 1; i < pts.length; i += 1) {
    ctx.lineTo(pts[i].x, pts[i].y);
  }
  ctx.stroke();

  // Foreground vector stroke
  ctx.strokeStyle = color;
  ctx.lineWidth = 4.5;
  ctx.beginPath();
  ctx.moveTo(first.x, first.y);
  for (let i = 1; i < pts.length; i += 1) {
    ctx.lineTo(pts[i].x, pts[i].y);
  }
  ctx.stroke();

  // Origin node
  ctx.beginPath();
  ctx.arc(first.x, first.y, 7, 0, Math.PI * 2);
  ctx.fillStyle = '#FAF9F6';
  ctx.fill();
  ctx.lineWidth = 3;
  ctx.strokeStyle = color;
  ctx.stroke();

  // Directional arrowhead tangent to final segment
  const dx = last.x - prev.x;
  const dy = last.y - prev.y;
  const segLen = Math.hypot(dx, dy);
  if (segLen > 1) {
    const angle = Math.atan2(dy, dx);
    const headLen = 24;
    ctx.beginPath();
    ctx.moveTo(last.x, last.y);
    ctx.lineTo(
      last.x - headLen * Math.cos(angle - Math.PI / 6),
      last.y - headLen * Math.sin(angle - Math.PI / 6)
    );
    ctx.lineTo(
      last.x - headLen * Math.cos(angle + Math.PI / 6),
      last.y - headLen * Math.sin(angle + Math.PI / 6)
    );
    ctx.closePath();
    ctx.fillStyle = color;
    ctx.fill();
    ctx.lineWidth = 2;
    ctx.strokeStyle = '#FAF9F6';
    ctx.stroke();
  }

  const labelText =
    vector.kind === 'camera_move'
      ? vector.label?.trim() || 'Camera Move'
      : vector.characterTag?.trim()
        ? vector.characterTag.trim().startsWith('@')
          ? vector.characterTag.trim()
          : `@${vector.characterTag.trim()}`
        : vector.label?.trim() || '@Character Path';
  drawRoundedPill(
    ctx,
    first.x + 10,
    first.y - 34,
    labelText,
    color,
    '#FAF9F6',
    'rgba(250, 249, 246, 0.45)'
  );

  ctx.restore();
}

interface ToolDefinition {
  kind: CanvasVectorKind;
  label: string;
  shortHint: string;
  defaultShapeLabel: string;
  colorHex: '#C84B31' | '#3B6E5C' | '#FAF9F6';
}

const TOOL_DEFINITIONS: ReadonlyArray<ToolDefinition> = [
  {
    kind: 'camera_arrow',
    label: 'Camera Motion Arrow',
    shortHint: 'Drag vector path',
    defaultShapeLabel: 'Dolly In',
    colorHex: '#C84B31',
  },
  {
    kind: 'subject_box',
    label: 'Subject Staging Box',
    shortHint: 'Drag framing box',
    defaultShapeLabel: 'Hero',
    colorHex: '#FAF9F6',
  },
  {
    kind: 'inpaint_mask',
    label: 'Inpaint / Fix Mask',
    shortHint: 'Drag fix region',
    defaultShapeLabel: 'Fix Hands',
    colorHex: '#3B6E5C',
  },
  {
    kind: 'eyeline_axis',
    label: 'Eyeline Axis',
    shortHint: 'Drag 180° sightline',
    defaultShapeLabel: 'Eyeline Lock',
    colorHex: '#C84B31',
  },
];

const QUICK_LABEL_PILLS: ReadonlyArray<{
  label: string;
  suggestedTool: CanvasVectorKind;
}> = [
  { label: 'Hero', suggestedTool: 'subject_box' },
  { label: 'Dolly In', suggestedTool: 'camera_arrow' },
  { label: 'Fix Hands', suggestedTool: 'inpaint_mask' },
  { label: 'Relight', suggestedTool: 'inpaint_mask' },
];

interface GuideState {
  thirds: boolean;
  anamorphicSafe: boolean;
  eyeline180: boolean;
  centerCrosshair: boolean;
}

interface ImageLoadState {
  url: string | null;
  status: 'none' | 'loading' | 'cors_clean' | 'tainted_preview' | 'fallback';
  element: HTMLImageElement | null;
}

function clamp01(value: number): number {
  if (!Number.isFinite(value)) return 0;
  return Math.min(1, Math.max(0, value));
}

function buildShapeId(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  return `vec-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
}

function drawRoundedPill(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  text: string,
  bgColor: string,
  textColor: string,
  borderColor?: string
): void {
  ctx.save();
  ctx.font = '600 18px "Plus Jakarta Sans", system-ui, -apple-system, sans-serif';
  const metrics = ctx.measureText(text);
  const padX = 12;
  const pillHeight = 30;
  const pillWidth = Math.ceil(metrics.width + padX * 2);
  const safeX = Math.max(8, Math.min(ctx.canvas.width - pillWidth - 8, x));
  const safeY = Math.max(8, Math.min(ctx.canvas.height - pillHeight - 8, y));
  const radius = 15;

  ctx.beginPath();
  ctx.roundRect(safeX, safeY, pillWidth, pillHeight, radius);
  ctx.fillStyle = bgColor;
  ctx.fill();
  if (borderColor) {
    ctx.lineWidth = 1.5;
    ctx.strokeStyle = borderColor;
    ctx.stroke();
  }

  ctx.fillStyle = textColor;
  ctx.textBaseline = 'middle';
  ctx.fillText(text, safeX + padX, safeY + pillHeight / 2 + 0.5);
  ctx.restore();
}

function drawImageCover(
  ctx: CanvasRenderingContext2D,
  img: HTMLImageElement,
  canvasWidth: number,
  canvasHeight: number
): void {
  const imgW = img.naturalWidth || canvasWidth;
  const imgH = img.naturalHeight || canvasHeight;
  const imgRatio = imgW / imgH;
  const canvasRatio = canvasWidth / canvasHeight;

  let drawW = canvasWidth;
  let drawH = canvasHeight;
  let offsetX = 0;
  let offsetY = 0;

  if (imgRatio > canvasRatio) {
    drawH = canvasHeight;
    drawW = canvasHeight * imgRatio;
    offsetX = (canvasWidth - drawW) / 2;
  } else {
    drawW = canvasWidth;
    drawH = canvasWidth / imgRatio;
    offsetY = (canvasHeight - drawH) / 2;
  }

  ctx.drawImage(img, offsetX, offsetY, drawW, drawH);
}

function drawMatteEspressoSlate(
  ctx: CanvasRenderingContext2D,
  shot: ForgeShotCard,
  width: number,
  height: number
): void {
  ctx.fillStyle = '#161514';
  ctx.fillRect(0, 0, width, height);

  // Subtle editorial slate framing ticks
  const inset = Math.round(Math.min(width, height) * 0.045);
  const cornerLen = Math.round(Math.min(width, height) * 0.06);
  ctx.strokeStyle = 'rgba(250, 249, 246, 0.24)';
  ctx.lineWidth = 2;

  // Top-left bracket
  ctx.beginPath();
  ctx.moveTo(inset, inset + cornerLen);
  ctx.lineTo(inset, inset);
  ctx.lineTo(inset + cornerLen, inset);
  // Top-right bracket
  ctx.moveTo(width - inset - cornerLen, inset);
  ctx.lineTo(width - inset, inset);
  ctx.lineTo(width - inset, inset + cornerLen);
  // Bottom-left bracket
  ctx.moveTo(inset, height - inset - cornerLen);
  ctx.lineTo(inset, height - inset);
  ctx.lineTo(inset + cornerLen, height - inset);
  // Bottom-right bracket
  ctx.moveTo(width - inset - cornerLen, height - inset);
  ctx.lineTo(width - inset, height - inset);
  ctx.lineTo(width - inset, height - inset - cornerLen);
  ctx.stroke();

  ctx.save();
  ctx.fillStyle = 'rgba(250, 249, 246, 0.72)';
  ctx.font = '500 22px "Newsreader", Georgia, serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  const titleText = `Sh. ${String(shot.shot_number).padStart(2, '0')} · ${
    shot.scene_slugline || 'Framing & Blocking Slate'
  }`;
  ctx.fillText(titleText.slice(0, 56), width / 2, height / 2 - 14);

  ctx.fillStyle = 'rgba(250, 249, 246, 0.45)';
  ctx.font = '600 15px "Plus Jakarta Sans", system-ui, -apple-system, sans-serif';
  ctx.fillText(
    `${shot.aspect_ratio} · ${shot.target_model || 'Multi-Model'} · Matte Blocking Slate`,
    width / 2,
    height / 2 + 18
  );
  ctx.restore();
}

function drawFramingGuides(
  ctx: CanvasRenderingContext2D,
  guides: GuideState,
  width: number,
  height: number
): void {
  ctx.save();

  if (guides.thirds) {
    ctx.strokeStyle = 'rgba(250, 249, 246, 0.34)';
    ctx.lineWidth = 1.5;
    ctx.setLineDash([6, 6]);
    const x1 = width / 3;
    const x2 = (width * 2) / 3;
    const y1 = height / 3;
    const y2 = (height * 2) / 3;

    ctx.beginPath();
    ctx.moveTo(x1, 0);
    ctx.lineTo(x1, height);
    ctx.moveTo(x2, 0);
    ctx.lineTo(x2, height);
    ctx.moveTo(0, y1);
    ctx.lineTo(width, y1);
    ctx.moveTo(0, y2);
    ctx.lineTo(width, y2);
    ctx.stroke();

    ctx.setLineDash([]);
    ctx.fillStyle = 'rgba(250, 249, 246, 0.55)';
    for (const px of [x1, x2]) {
      for (const py of [y1, y2]) {
        ctx.beginPath();
        ctx.arc(px, py, 3.5, 0, Math.PI * 2);
        ctx.fill();
      }
    }
  }

  if (guides.anamorphicSafe) {
    const targetRatio = 2.35;
    const currentRatio = width / height;
    ctx.setLineDash([]);
    if (currentRatio < targetRatio - 0.05) {
      const scopeHeight = width / targetRatio;
      const barH = (height - scopeHeight) / 2;
      ctx.fillStyle = 'rgba(22, 21, 20, 0.48)';
      ctx.fillRect(0, 0, width, barH);
      ctx.fillRect(0, height - barH, width, barH);

      ctx.strokeStyle = 'rgba(250, 249, 246, 0.65)';
      ctx.lineWidth = 2;
      ctx.strokeRect(1, barH, width - 2, scopeHeight);
      drawRoundedPill(
        ctx,
        16,
        barH + 12,
        '2.35:1 ANAMORPHIC SAFE',
        'rgba(25, 24, 23, 0.85)',
        '#FAF9F6',
        'rgba(250, 249, 246, 0.35)'
      );
    } else {
      const safeW = width * 0.9;
      const safeH = height * 0.86;
      const sx = (width - safeW) / 2;
      const sy = (height - safeH) / 2;
      ctx.strokeStyle = 'rgba(250, 249, 246, 0.55)';
      ctx.lineWidth = 2;
      ctx.setLineDash([10, 6]);
      ctx.strokeRect(sx, sy, safeW, safeH);
      ctx.setLineDash([]);
      drawRoundedPill(
        ctx,
        sx + 10,
        sy + 10,
        '2.35:1 ACTION SAFE',
        'rgba(25, 24, 23, 0.85)',
        '#FAF9F6',
        'rgba(250, 249, 246, 0.35)'
      );
    }
  }

  if (guides.eyeline180) {
    const lineY = Math.round(height * 0.38);
    ctx.strokeStyle = 'rgba(200, 75, 49, 0.78)';
    ctx.lineWidth = 2;
    ctx.setLineDash([12, 8]);
    ctx.beginPath();
    ctx.moveTo(24, lineY);
    ctx.lineTo(width - 24, lineY);
    ctx.stroke();

    // 180-degree camera hemisphere arc at bottom center of line
    ctx.setLineDash([]);
    ctx.beginPath();
    ctx.arc(width / 2, lineY, 34, 0, Math.PI, false);
    ctx.stroke();

    drawRoundedPill(
      ctx,
      width - 178,
      lineY - 38,
      '180° EYELINE AXIS',
      'rgba(200, 75, 49, 0.9)',
      '#FCFBF9'
    );
  }

  if (guides.centerCrosshair) {
    const cx = width / 2;
    const cy = height / 2;
    const arm = Math.max(18, Math.round(Math.min(width, height) * 0.035));
    ctx.strokeStyle = 'rgba(250, 249, 246, 0.75)';
    ctx.lineWidth = 2;
    ctx.setLineDash([]);
    ctx.beginPath();
    ctx.moveTo(cx - arm, cy);
    ctx.lineTo(cx + arm, cy);
    ctx.moveTo(cx, cy - arm);
    ctx.lineTo(cx, cy + arm);
    ctx.stroke();

    ctx.beginPath();
    ctx.arc(cx, cy, Math.round(arm * 0.45), 0, Math.PI * 2);
    ctx.stroke();
  }

  ctx.restore();
}

function drawVectorShape(
  ctx: CanvasRenderingContext2D,
  shape: CanvasVectorShape,
  width: number,
  height: number,
  isDraft = false
): void {
  const x1 = shape.x1 * width;
  const y1 = shape.y1 * height;
  const x2 = shape.x2 * width;
  const y2 = shape.y2 * height;

  ctx.save();
  if (isDraft) {
    ctx.globalAlpha = 0.85;
  }

  if (shape.kind === 'camera_arrow') {
    const dx = x2 - x1;
    const dy = y2 - y1;
    const len = Math.hypot(dx, dy);
    const angle = Math.atan2(dy, dx);
    const headLen = Math.min(28, Math.max(16, len * 0.2));

    // Contrast halo underneath terracotta vector
    ctx.strokeStyle = 'rgba(22, 21, 20, 0.65)';
    ctx.lineWidth = 7;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(x1, y1);
    ctx.lineTo(x2, y2);
    ctx.stroke();

    ctx.strokeStyle = '#C84B31';
    ctx.fillStyle = '#C84B31';
    ctx.lineWidth = 4;
    ctx.beginPath();
    ctx.moveTo(x1, y1);
    ctx.lineTo(x2, y2);
    ctx.stroke();

    // Origin anchor
    ctx.beginPath();
    ctx.arc(x1, y1, 6, 0, Math.PI * 2);
    ctx.fillStyle = '#FAF9F6';
    ctx.fill();
    ctx.lineWidth = 2.5;
    ctx.strokeStyle = '#C84B31';
    ctx.stroke();

    // Arrowhead
    if (len > 8) {
      ctx.beginPath();
      ctx.moveTo(x2, y2);
      ctx.lineTo(
        x2 - headLen * Math.cos(angle - Math.PI / 6),
        y2 - headLen * Math.sin(angle - Math.PI / 6)
      );
      ctx.lineTo(
        x2 - headLen * Math.cos(angle + Math.PI / 6),
        y2 - headLen * Math.sin(angle + Math.PI / 6)
      );
      ctx.closePath();
      ctx.fillStyle = '#C84B31';
      ctx.fill();
    }

    if (shape.label.trim()) {
      drawRoundedPill(
        ctx,
        (x1 + x2) / 2 - 42,
        (y1 + y2) / 2 - 36,
        shape.label.trim(),
        '#C84B31',
        '#FCFBF9',
        'rgba(250, 249, 246, 0.4)'
      );
    }
  } else if (shape.kind === 'subject_box') {
    const left = Math.min(x1, x2);
    const top = Math.min(y1, y2);
    const boxW = Math.abs(x2 - x1);
    const boxH = Math.abs(y2 - y1);

    ctx.fillStyle = 'rgba(250, 249, 246, 0.08)';
    ctx.fillRect(left, top, boxW, boxH);

    ctx.strokeStyle = 'rgba(22, 21, 20, 0.65)';
    ctx.lineWidth = 5;
    ctx.strokeRect(left, top, boxW, boxH);

    ctx.strokeStyle = '#FAF9F6';
    ctx.lineWidth = 2.5;
    ctx.strokeRect(left, top, boxW, boxH);

    if (shape.label.trim()) {
      drawRoundedPill(
        ctx,
        left,
        top - 34,
        shape.label.trim(),
        '#191817',
        '#FAF9F6',
        '#FAF9F6'
      );
    }
  } else if (shape.kind === 'inpaint_mask') {
    const left = Math.min(x1, x2);
    const top = Math.min(y1, y2);
    const boxW = Math.abs(x2 - x1);
    const boxH = Math.abs(y2 - y1);

    ctx.fillStyle = 'rgba(59, 110, 92, 0.34)';
    ctx.fillRect(left, top, boxW, boxH);

    ctx.strokeStyle = '#E6EFEA';
    ctx.lineWidth = 3;
    ctx.setLineDash([8, 6]);
    ctx.strokeRect(left, top, boxW, boxH);
    ctx.setLineDash([]);

    ctx.strokeStyle = '#3B6E5C';
    ctx.lineWidth = 2;
    ctx.strokeRect(left, top, boxW, boxH);

    if (shape.label.trim()) {
      drawRoundedPill(
        ctx,
        left,
        top - 34,
        shape.label.trim(),
        '#3B6E5C',
        '#E6EFEA',
        '#E6EFEA'
      );
    }
  } else if (shape.kind === 'eyeline_axis') {
    ctx.strokeStyle = 'rgba(22, 21, 20, 0.7)';
    ctx.lineWidth = 6;
    ctx.setLineDash([12, 8]);
    ctx.beginPath();
    ctx.moveTo(x1, y1);
    ctx.lineTo(x2, y2);
    ctx.stroke();

    ctx.strokeStyle = '#FAF9F6';
    ctx.lineWidth = 2.5;
    ctx.setLineDash([12, 8]);
    ctx.beginPath();
    ctx.moveTo(x1, y1);
    ctx.lineTo(x2, y2);
    ctx.stroke();
    ctx.setLineDash([]);

    // Sightline anchor nodes
    for (const [px, py] of [
      [x1, y1],
      [x2, y2],
    ] as const) {
      ctx.beginPath();
      ctx.arc(px, py, 6, 0, Math.PI * 2);
      ctx.fillStyle = '#C84B31';
      ctx.fill();
      ctx.lineWidth = 2;
      ctx.strokeStyle = '#FAF9F6';
      ctx.stroke();
    }

    const labelText = shape.label.trim()
      ? `180° · ${shape.label.trim()}`
      : '180° Eyeline';
    drawRoundedPill(
      ctx,
      (x1 + x2) / 2 - 48,
      (y1 + y2) / 2 - 36,
      labelText,
      '#191817',
      '#FAF9F6',
      '#C84B31'
    );
  }

  ctx.restore();
}

function renderCanvasScene(params: {
  ctx: CanvasRenderingContext2D;
  shot: ForgeShotCard;
  dims: CanvasDimensionSpec;
  imageState: ImageLoadState;
  guides: GuideState;
  shapes: CanvasVectorShape[];
  draftShape: CanvasVectorShape | null;
  includeExternalImage: boolean;
  layerMode?: CanvasLayerMode;
  motionVectors?: KeyframeMotionVectorV1[];
  draftMotionVector?: KeyframeMotionVectorV1 | null;
  maskCanvas?: HTMLCanvasElement | null;
}): void {
  const {
    ctx,
    shot,
    dims,
    imageState,
    guides,
    shapes,
    draftShape,
    includeExternalImage,
    layerMode = 'blocking',
    motionVectors = [],
    draftMotionVector = null,
    maskCanvas = null,
  } = params;

  ctx.clearRect(0, 0, dims.width, dims.height);

  if (
    includeExternalImage &&
    imageState.element &&
    (imageState.status === 'cors_clean' || imageState.status === 'tainted_preview')
  ) {
    ctx.fillStyle = '#161514';
    ctx.fillRect(0, 0, dims.width, dims.height);
    drawImageCover(ctx, imageState.element, dims.width, dims.height);
  } else {
    drawMatteEspressoSlate(ctx, shot, dims.width, dims.height);
  }

  if (layerMode === 'blocking') {
    drawFramingGuides(ctx, guides, dims.width, dims.height);
    for (const shape of shapes) {
      drawVectorShape(ctx, shape, dims.width, dims.height, false);
    }
    if (draftShape) {
      drawVectorShape(ctx, draftShape, dims.width, dims.height, true);
    }
    return;
  }

  if (layerMode === 'motion_vectors') {
    ctx.save();
    ctx.globalAlpha = 0.45;
    drawFramingGuides(ctx, guides, dims.width, dims.height);
    ctx.restore();

    for (const vec of motionVectors) {
      drawMotionVectorPolyline(ctx, vec, dims.width, dims.height, false);
    }
    if (draftMotionVector) {
      drawMotionVectorPolyline(ctx, draftMotionVector, dims.width, dims.height, true);
    }
    return;
  }

  // repair_mask: composite translucent terracotta rgba(200, 75, 49, 0.48) from offscreen solid RGBA mask canvas
  if (maskCanvas) {
    ctx.save();
    ctx.globalAlpha = 0.48;
    ctx.drawImage(maskCanvas, 0, 0, dims.width, dims.height);
    ctx.restore();
  }
}

interface KeyframeCanvasDialogInnerProps {
  shot: ForgeShotCard | null;
  initialShapes: CanvasVectorShape[];
  seriesId?: string;
  characters?: ForgeWorldAsset[];
  initialMotionVectors?: KeyframeMotionVectorV1[];
  initialCanvasLayerMode?: CanvasLayerMode;
  maskTargetTake?: ForgeShotTake | null;
  onClose: () => void;
  onApplyBlockingToShot: KeyframeCanvasModalProps['onApplyBlockingToShot'];
  onApplyMotionVectors?: KeyframeCanvasModalProps['onApplyMotionVectors'];
  onMaskInpaintCreated?: KeyframeCanvasModalProps['onMaskInpaintCreated'];
}

function KeyframeCanvasDialogInner({
  shot,
  initialShapes,
  seriesId = '',
  characters = [],
  initialMotionVectors,
  initialCanvasLayerMode = 'blocking',
  maskTargetTake = null,
  onClose,
  onApplyBlockingToShot,
  onApplyMotionVectors,
  onMaskInpaintCreated,
}: KeyframeCanvasDialogInnerProps) {
  const [layerMode, setLayerMode] = useState<CanvasLayerMode>(initialCanvasLayerMode);
  const [shapes, setShapes] = useState<CanvasVectorShape[]>(() =>
    initialShapes.slice(0, MAX_SHAPES_PER_SHOT)
  );
  const [activeTool, setActiveTool] = useState<CanvasVectorKind>('camera_arrow');
  const [activeLabel, setActiveLabel] = useState<string>('Dolly In');
  const [appendToPrompt, setAppendToPrompt] = useState<boolean>(true);
  const [guides, setGuides] = useState<GuideState>({
    thirds: true,
    anamorphicSafe: false,
    eyeline180: false,
    centerCrosshair: false,
  });
  const [draftShape, setDraftShape] = useState<CanvasVectorShape | null>(null);
  const [selectedAngleSlug, setSelectedAngleSlug] = useState<string | null>(
    shot?.extreme_angle_preset ?? null
  );
  const [exportNotice, setExportNotice] = useState<string | null>(null);
  const [layerError, setLayerError] = useState<string | null>(null);
  const [imageState, setImageState] = useState<ImageLoadState>({
    url: null,
    status: 'none',
    element: null,
  });

  // Motion Vectors state
  const [motionVectors, setMotionVectors] = useState<KeyframeMotionVectorV1[]>(() =>
    Array.isArray(initialMotionVectors)
      ? initialMotionVectors.slice(0, MAX_MOTION_VECTORS)
      : Array.isArray(shot?.keyframe_vectors_json)
        ? shot.keyframe_vectors_json.slice(0, MAX_MOTION_VECTORS)
        : []
  );
  const [activeVectorKind, setActiveVectorKind] =
    useState<KeyframeMotionVectorKind>('camera_move');
  const [selectedVectorCharTag, setSelectedVectorCharTag] = useState<string>('');
  const [vectorLabelDraft, setVectorLabelDraft] = useState<string>('');
  const [draftMotionVector, setDraftMotionVector] =
    useState<KeyframeMotionVectorV1 | null>(null);

  // Repair Mask state
  const [maskBrushMode, setMaskBrushMode] = useState<'brush' | 'eraser'>('brush');
  const [maskBrushSize, setMaskBrushSize] = useState<number>(32);
  const [maskHasStrokes, setMaskHasStrokes] = useState<boolean>(false);
  const [maskUndoCount, setMaskUndoCount] = useState<number>(0);
  const [maskPrompt, setMaskPrompt] = useState<string>('');
  const [maskBillingMode, setMaskBillingMode] = useState<'spark_credits' | 'byok'>(
    'spark_credits'
  );
  const [maskBusyAction, setMaskBusyAction] = useState<'upload' | 'inpaint' | null>(null);
  const [maskUploadedR2Key, setMaskUploadedR2Key] = useState<string | null>(null);
  const [maskPreviewUrl, setMaskPreviewUrl] = useState<string | null>(null);

  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const maskCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const maskUndoStackRef = useRef<ImageData[]>([]);
  const lastMaskPointRef = useRef<{ x: number; y: number } | null>(null);
  const maskDrawVersionRef = useRef<number>(0);
  const [maskRevision, setMaskRevision] = useState<number>(0);
  const activePointerIdRef = useRef<number | null>(null);
  const draftShapeRef = useRef<CanvasVectorShape | null>(null);
  const draftMotionVectorRef = useRef<KeyframeMotionVectorV1 | null>(null);
  const downloadUrlsRef = useRef<Set<string>>(new Set());
  const downloadTimersRef = useRef<Set<ReturnType<typeof setTimeout>>>(new Set());
  const maskPreviewUrlRef = useRef<string | null>(null);
  const mountedRef = useRef<boolean>(true);

  const dims = useMemo<CanvasDimensionSpec>(() => {
    const ratio = shot?.aspect_ratio ?? '16:9';
    return CANVAS_DIMENSIONS_BY_RATIO[ratio] ?? CANVAS_DIMENSIONS_BY_RATIO['16:9'];
  }, [shot?.aspect_ratio]);

  const characterAssets = useMemo(
    () => characters.filter((asset) => asset.asset_type === 'character'),
    [characters]
  );

  const safeFrameUrl = useMemo(() => {
    if (layerMode === 'repair_mask') {
      return resolveMaskTakePosterUrl(maskTargetTake, shot?.first_frame_url ?? null);
    }
    const raw = shot?.first_frame_url?.trim() ?? '';
    return isSafeExternalHttpUrl(raw) ? raw : null;
  }, [layerMode, maskTargetTake, shot?.first_frame_url]);

  const ensureMaskCanvas = useCallback((): HTMLCanvasElement | null => {
    if (typeof document === 'undefined') return null;
    if (!maskCanvasRef.current) {
      const offscreen = document.createElement('canvas');
      offscreen.width = dims.width;
      offscreen.height = dims.height;
      maskCanvasRef.current = offscreen;
    } else if (
      maskCanvasRef.current.width !== dims.width ||
      maskCanvasRef.current.height !== dims.height
    ) {
      maskCanvasRef.current.width = dims.width;
      maskCanvasRef.current.height = dims.height;
      maskUndoStackRef.current = [];
    }
    return maskCanvasRef.current;
  }, [dims.width, dims.height]);

  const replaceMaskPreviewUrl = useCallback((blob: Blob | null) => {
    if (maskPreviewUrlRef.current) {
      URL.revokeObjectURL(maskPreviewUrlRef.current);
      maskPreviewUrlRef.current = null;
    }
    if (!blob) {
      setMaskPreviewUrl(null);
      return;
    }
    const next = URL.createObjectURL(blob);
    maskPreviewUrlRef.current = next;
    setMaskPreviewUrl(next);
  }, []);

  // Track unmount cleanup for all object URLs & pending download revoke timers
  useEffect(() => {
    mountedRef.current = true;
    const downloadUrls = downloadUrlsRef.current;
    const downloadTimers = downloadTimersRef.current;
    return () => {
      mountedRef.current = false;
      if (maskPreviewUrlRef.current) {
        URL.revokeObjectURL(maskPreviewUrlRef.current);
        maskPreviewUrlRef.current = null;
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
  }, []);

  // Body scroll lock & Escape key close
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

  // Load keyframe image with crossOrigin = 'anonymous' first, gracefully degrading on CORS block
  useEffect(() => {
    let cancelled = false;
    if (!safeFrameUrl) {
      const raf = window.requestAnimationFrame(() => {
        if (!cancelled) {
          setImageState({ url: null, status: 'none', element: null });
        }
      });
      return () => {
        cancelled = true;
        window.cancelAnimationFrame(raf);
      };
    }

    const corsImg = new Image();
    corsImg.crossOrigin = 'anonymous';
    corsImg.decoding = 'async';

    corsImg.onload = () => {
      if (cancelled) return;
      setImageState({
        url: safeFrameUrl,
        status: 'cors_clean',
        element: corsImg,
      });
    };

    corsImg.onerror = () => {
      if (cancelled) return;
      // Retry without crossOrigin purely for visual canvas preview; PNG export will safely render clean slate
      const previewImg = new Image();
      previewImg.decoding = 'async';
      previewImg.onload = () => {
        if (cancelled) return;
        setImageState({
          url: safeFrameUrl,
          status: 'tainted_preview',
          element: previewImg,
        });
      };
      previewImg.onerror = () => {
        if (cancelled) return;
        setImageState({
          url: safeFrameUrl,
          status: 'fallback',
          element: null,
        });
      };
      previewImg.src = safeFrameUrl;
    };

    corsImg.src = safeFrameUrl;
    return () => {
      cancelled = true;
    };
  }, [safeFrameUrl]);

  // Re-render HTML5 canvas whenever scene state updates
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas || !shot) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    renderCanvasScene({
      ctx,
      shot,
      dims,
      imageState,
      guides,
      shapes,
      draftShape,
      includeExternalImage: true,
      layerMode,
      motionVectors,
      draftMotionVector,
      maskCanvas: layerMode === 'repair_mask' ? ensureMaskCanvas() : null,
    });
  }, [
    shot,
    dims,
    imageState,
    guides,
    shapes,
    draftShape,
    layerMode,
    motionVectors,
    draftMotionVector,
    maskRevision,
    ensureMaskCanvas,
  ]);

  const spatialDirective = useMemo(
    () => summarizeCanvasVectorsToPromptDirective(shapes),
    [shapes]
  );

  const compiledMotion = useMemo(
    () => compileKeyframeMotionVectors(motionVectors),
    [motionVectors]
  );

  const getNormalizedCoords = useCallback(
    (clientX: number, clientY: number): { x: number; y: number } | null => {
      const canvas = canvasRef.current;
      if (!canvas) return null;
      const rect = canvas.getBoundingClientRect();
      if (rect.width <= 0 || rect.height <= 0) return null;
      return {
        x: clamp01((clientX - rect.left) / rect.width),
        y: clamp01((clientY - rect.top) / rect.height),
      };
    },
    []
  );

  const handleSelectTool = (tool: ToolDefinition) => {
    setActiveTool(tool.kind);
    const matchingDefaults = TOOL_DEFINITIONS.map((t) => t.defaultShapeLabel);
    if (!activeLabel.trim() || matchingDefaults.includes(activeLabel.trim())) {
      setActiveLabel(tool.defaultShapeLabel);
    }
  };

  const handleStampExtremeAngle = (preset: ExtremeActionAnglePreset) => {
    const stamped: CanvasVectorShape[] = preset.vectorOverlays.map((overlay) => ({
      ...overlay,
      id: buildShapeId(),
    }));
    if (stamped.length === 0) return;

    setSelectedAngleSlug(preset.slug);
    if (shapes.length >= MAX_SHAPES_PER_SHOT) {
      setExportNotice(
        `Maximum ${MAX_SHAPES_PER_SHOT} vector overlays reached. Undo or Clear before stamping "${preset.shortLabel}".`
      );
      return;
    }

    const available = MAX_SHAPES_PER_SHOT - shapes.length;
    const toAppend = stamped.slice(0, available);
    setShapes((prev) => [...prev, ...toAppend].slice(0, MAX_SHAPES_PER_SHOT));
    setExportNotice(
      toAppend.length < stamped.length
        ? `Stamped ${toAppend.length} of ${stamped.length} overlays from "${preset.label}" (canvas limit ${MAX_SHAPES_PER_SHOT}).`
        : `Stamped "${preset.label}" blocking template (${toAppend.length} overlays).`
    );
  };

  const pushMaskUndoSnapshot = useCallback(() => {
    const maskCanvas = ensureMaskCanvas();
    if (!maskCanvas) return;
    const maskCtx = maskCanvas.getContext('2d');
    if (!maskCtx) return;
    try {
      const snap = maskCtx.getImageData(0, 0, maskCanvas.width, maskCanvas.height);
      maskUndoStackRef.current.push(snap);
      if (maskUndoStackRef.current.length > MAX_MASK_UNDO_SNAPSHOTS) {
        maskUndoStackRef.current.shift();
      }
      setMaskUndoCount(maskUndoStackRef.current.length);
    } catch (err) {
      console.warn('[KeyframeCanvasModal] Mask snapshot skipped:', err);
    }
  }, [ensureMaskCanvas]);

  const paintMaskSegment = useCallback(
    (from: { x: number; y: number }, to: { x: number; y: number }) => {
      const maskCanvas = ensureMaskCanvas();
      if (!maskCanvas) return;
      const maskCtx = maskCanvas.getContext('2d');
      if (!maskCtx) return;
      const x1 = from.x * dims.width;
      const y1 = from.y * dims.height;
      const x2 = to.x * dims.width;
      const y2 = to.y * dims.height;
      const scaledSize = Math.max(8, maskBrushSize * (dims.width / 720));

      maskCtx.save();
      maskCtx.lineCap = 'round';
      maskCtx.lineJoin = 'round';
      maskCtx.lineWidth = scaledSize;
      if (maskBrushMode === 'eraser') {
        maskCtx.globalCompositeOperation = 'destination-out';
        maskCtx.strokeStyle = 'rgba(0,0,0,1)';
        maskCtx.fillStyle = 'rgba(0,0,0,1)';
      } else {
        maskCtx.globalCompositeOperation = 'source-over';
        maskCtx.strokeStyle = '#C84B31';
        maskCtx.fillStyle = '#C84B31';
      }

      maskCtx.beginPath();
      if (Math.hypot(x2 - x1, y2 - y1) < 0.5) {
        maskCtx.arc(x1, y1, scaledSize / 2, 0, Math.PI * 2);
        maskCtx.fill();
      } else {
        maskCtx.moveTo(x1, y1);
        maskCtx.lineTo(x2, y2);
        maskCtx.stroke();
      }
      maskCtx.restore();

      maskDrawVersionRef.current += 1;
      setMaskRevision(maskDrawVersionRef.current);
      if (maskBrushMode === 'brush') {
        setMaskHasStrokes(true);
      }
    },
    [ensureMaskCanvas, dims.width, dims.height, maskBrushSize, maskBrushMode]
  );

  const handleUndoMaskStroke = () => {
    const maskCanvas = ensureMaskCanvas();
    if (!maskCanvas) return;
    const maskCtx = maskCanvas.getContext('2d');
    if (!maskCtx) return;
    const prev = maskUndoStackRef.current.pop();
    if (!prev) return;
    maskCtx.putImageData(prev, 0, 0);
    setMaskUndoCount(maskUndoStackRef.current.length);
    let hasPaintedPixel = false;
    const data = prev.data;
    for (let i = 3; i < data.length; i += 16) {
      if (data[i] > 0) {
        hasPaintedPixel = true;
        break;
      }
    }
    setMaskHasStrokes(hasPaintedPixel);
    maskDrawVersionRef.current += 1;
    setMaskRevision(maskDrawVersionRef.current);
    setMaskUploadedR2Key(null);
    replaceMaskPreviewUrl(null);
  };

  const handleClearMask = () => {
    const maskCanvas = ensureMaskCanvas();
    if (!maskCanvas) return;
    const maskCtx = maskCanvas.getContext('2d');
    if (!maskCtx) return;
    pushMaskUndoSnapshot();
    maskCtx.clearRect(0, 0, maskCanvas.width, maskCanvas.height);
    setMaskHasStrokes(false);
    setMaskUploadedR2Key(null);
    replaceMaskPreviewUrl(null);
    maskDrawVersionRef.current += 1;
    setMaskRevision(maskDrawVersionRef.current);
  };

  const handlePointerDown = (e: ReactPointerEvent<HTMLCanvasElement>) => {
    if (!shot) return;
    const pt = getNormalizedCoords(e.clientX, e.clientY);
    if (!pt) return;

    try {
      e.currentTarget.setPointerCapture(e.pointerId);
    } catch (err) {
      console.warn('[KeyframeCanvasModal] setPointerCapture skipped:', err);
    }
    activePointerIdRef.current = e.pointerId;
    setExportNotice(null);
    setLayerError(null);

    if (layerMode === 'repair_mask') {
      pushMaskUndoSnapshot();
      lastMaskPointRef.current = pt;
      paintMaskSegment(pt, pt);
      setMaskUploadedR2Key(null);
      return;
    }

    if (layerMode === 'motion_vectors') {
      if (motionVectors.length >= MAX_MOTION_VECTORS) {
        setExportNotice(
          `Maximum ${MAX_MOTION_VECTORS} motion vectors reached. Undo or Clear to draw more.`
        );
        activePointerIdRef.current = null;
        return;
      }
      const nextVec: KeyframeMotionVectorV1 = {
        id: buildShapeId(),
        kind: activeVectorKind,
        points: [pt],
        characterTag:
          activeVectorKind === 'character_path'
            ? selectedVectorCharTag.trim() || null
            : null,
        label:
          vectorLabelDraft.trim() ||
          (activeVectorKind === 'camera_move'
            ? 'Camera Move'
            : selectedVectorCharTag.trim()
              ? `@${selectedVectorCharTag.trim().replace(/^@/, '')}`
              : '@Character Path'),
      };
      draftMotionVectorRef.current = nextVec;
      setDraftMotionVector(nextVec);
      return;
    }

    if (shapes.length >= MAX_SHAPES_PER_SHOT) {
      setExportNotice(
        `Maximum ${MAX_SHAPES_PER_SHOT} vector overlays reached. Undo or Clear to add more.`
      );
      activePointerIdRef.current = null;
      return;
    }

    const toolMeta =
      TOOL_DEFINITIONS.find((t) => t.kind === activeTool) ?? TOOL_DEFINITIONS[0];
    const nextDraft: CanvasVectorShape = {
      id: buildShapeId(),
      kind: activeTool,
      x1: pt.x,
      y1: pt.y,
      x2: pt.x,
      y2: pt.y,
      label: activeLabel.trim() || toolMeta.defaultShapeLabel,
      colorHex: toolMeta.colorHex,
    };
    draftShapeRef.current = nextDraft;
    setDraftShape(nextDraft);
  };

  const handlePointerMove = (e: ReactPointerEvent<HTMLCanvasElement>) => {
    if (activePointerIdRef.current !== e.pointerId) return;
    const pt = getNormalizedCoords(e.clientX, e.clientY);
    if (!pt) return;

    if (layerMode === 'repair_mask') {
      const prevPt = lastMaskPointRef.current ?? pt;
      paintMaskSegment(prevPt, pt);
      lastMaskPointRef.current = pt;
      return;
    }

    if (layerMode === 'motion_vectors') {
      const current = draftMotionVectorRef.current;
      if (!current) return;
      const lastPt = current.points[current.points.length - 1];
      if (Math.hypot(pt.x - lastPt.x, pt.y - lastPt.y) < 0.012) return;
      if (current.points.length >= MAX_POINTS_PER_VECTOR) return;
      const nextPoints: KeyframeMotionVectorPoint[] = [...current.points, pt];
      const updated: KeyframeMotionVectorV1 = {
        ...current,
        points: nextPoints,
      };
      draftMotionVectorRef.current = updated;
      setDraftMotionVector(updated);
      return;
    }

    if (!draftShapeRef.current) return;
    const updated: CanvasVectorShape = {
      ...draftShapeRef.current,
      x2: pt.x,
      y2: pt.y,
    };
    draftShapeRef.current = updated;
    setDraftShape(updated);
  };

  const finalizePointerStroke = (e: ReactPointerEvent<HTMLCanvasElement>) => {
    if (activePointerIdRef.current !== e.pointerId) return;
    try {
      if (e.currentTarget.hasPointerCapture(e.pointerId)) {
        e.currentTarget.releasePointerCapture(e.pointerId);
      }
    } catch (err) {
      console.warn('[KeyframeCanvasModal] releasePointerCapture skipped:', err);
    }

    activePointerIdRef.current = null;

    if (layerMode === 'repair_mask') {
      lastMaskPointRef.current = null;
      return;
    }

    if (layerMode === 'motion_vectors') {
      const finished = draftMotionVectorRef.current;
      draftMotionVectorRef.current = null;
      setDraftMotionVector(null);
      if (!finished || finished.points.length < 2) return;
      const first = finished.points[0];
      const last = finished.points[finished.points.length - 1];
      if (Math.hypot(last.x - first.x, last.y - first.y) < 0.015 && finished.points.length < 3) {
        return;
      }
      setMotionVectors((prev) =>
        prev.length >= MAX_MOTION_VECTORS ? prev : [...prev, finished]
      );
      return;
    }

    const currentDraft = draftShapeRef.current;
    draftShapeRef.current = null;
    setDraftShape(null);

    if (!currentDraft) return;
    const distance = Math.hypot(
      currentDraft.x2 - currentDraft.x1,
      currentDraft.y2 - currentDraft.y1
    );
    if (distance < 0.015) {
      return;
    }

    setShapes((prev) => {
      if (prev.length >= MAX_SHAPES_PER_SHOT) return prev;
      return [...prev, currentDraft];
    });
  };

  const triggerPngDownload = useCallback((blob: Blob, filename: string) => {
    const objectUrl = URL.createObjectURL(blob);
    downloadUrlsRef.current.add(objectUrl);
    const link = document.createElement('a');
    link.href = objectUrl;
    link.download = filename;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    const timer = setTimeout(() => {
      downloadTimersRef.current.delete(timer);
      downloadUrlsRef.current.delete(objectUrl);
      URL.revokeObjectURL(objectUrl);
    }, 1000);
    downloadTimersRef.current.add(timer);
  }, []);

  const exportMaskPngBlob = useCallback(async (): Promise<Blob | null> => {
    const maskCanvas = ensureMaskCanvas();
    if (!maskCanvas) return null;
    return await new Promise<Blob | null>((resolve) => {
      try {
        maskCanvas.toBlob((blob) => resolve(blob), 'image/png');
      } catch (err) {
        console.warn('[KeyframeCanvasModal] Mask toBlob failed:', err);
        resolve(null);
      }
    });
  }, [ensureMaskCanvas]);

  const handleDownloadMaskPng = async () => {
    if (!shot) return;
    const blob = await exportMaskPngBlob();
    if (!blob) {
      setLayerError('Could not export RGBA mask PNG in this browser.');
      return;
    }
    replaceMaskPreviewUrl(blob);
    const filename = `shot-${String(shot.shot_number).padStart(2, '0')}-repair-mask.png`;
    triggerPngDownload(blob, filename);
    setLayerError(null);
    setExportNotice(
      `Exported pure RGBA mask ${filename} (${formatR2VaultMegabytes(blob.size)}).`
    );
  };

  const uploadMaskAndMaybeInpaint = async (triggerInpaint: boolean) => {
    if (!shot) return;
    if (!maskHasStrokes) {
      setLayerError('Paint the area you want to repair before uploading.');
      return;
    }
    if (!seriesId.trim()) {
      setLayerError(
        'Save this series first before uploading a repair mask. You can still download the .png mask locally.'
      );
      return;
    }

    setMaskBusyAction(triggerInpaint ? 'inpaint' : 'upload');
    setLayerError(null);
    setExportNotice(null);

    try {
      const blob = await exportMaskPngBlob();
      if (!blob) {
        setLayerError('Could not render mask canvas to RGBA PNG.');
        return;
      }
      if (blob.size > R2_VAULT_MAX_MASK_BYTES) {
        setLayerError(
          `Mask PNG (${formatR2VaultMegabytes(blob.size)}) exceeds the 5 MB limit.`
        );
        return;
      }
      replaceMaskPreviewUrl(blob);

      const fileName = `shot-${String(shot.shot_number).padStart(2, '0')}-repair-mask.png`;
      const presignRes = await fetch('/api/forge/r2-vault', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'presign_scoped_upload',
          scope: 'repair_mask',
          seriesId,
          shotId: shot.id,
          contentType: 'image/png',
          sizeBytes: blob.size,
          fileName,
        }),
      });

      const presignJson = (await presignRes.json().catch((err: unknown) => {
        console.warn('[KeyframeCanvasModal] Mask presign parse skipped:', err);
        return {};
      })) as PresignMaskResponse;

      if (!presignRes.ok || presignJson.ok === false || !presignJson.uploadUrl || !presignJson.objectKey) {
        setLayerError(
          sanitizeCanvasError(
            presignJson.error ?? presignJson.notice ?? '',
            presignRes.status === 503
              ? 'Vault storage is not configured yet. Download the pure RGBA mask (.png) locally as a fallback.'
              : 'Could not prepare repair mask upload.'
          )
        );
        return;
      }

      const putRes = await fetch(presignJson.uploadUrl, {
        method: 'PUT',
        headers: { 'Content-Type': 'image/png' },
        body: blob,
      });
      if (!putRes.ok) {
        setLayerError(`Mask upload returned status ${putRes.status}. Use Download Mask (.png) as fallback.`);
        return;
      }

      const finalizeRes = await fetch('/api/forge/r2-vault', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'finalize_scoped_upload',
          scope: 'repair_mask',
          seriesId,
          shotId: shot.id,
          objectKey: presignJson.objectKey,
          contentType: 'image/png',
          sizeBytes: blob.size,
        }),
      });

      const finalizeJson = (await finalizeRes.json().catch((err: unknown) => {
        console.warn('[KeyframeCanvasModal] Mask finalize parse skipped:', err);
        return {};
      })) as PresignMaskResponse;

      if (!finalizeRes.ok || finalizeJson.ok === false) {
        setLayerError(
          sanitizeCanvasError(
            finalizeJson.error ?? finalizeJson.notice ?? '',
            'Mask uploaded, but metadata finalization failed.'
          )
        );
        return;
      }

      if (!mountedRef.current) return;
      const uploadedKey = presignJson.objectKey;
      setMaskUploadedR2Key(uploadedKey);

      if (!triggerInpaint || !maskTargetTake?.id) {
        const notice = `Uploaded repair mask to vault (${formatR2VaultMegabytes(blob.size)}).`;
        setExportNotice(notice);
        onMaskInpaintCreated?.({
          shotId: shot.id,
          maskR2Key: uploadedKey,
          notice,
        });
        return;
      }

      const inpaintRes = await fetch('/api/forge/nidavellir', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          seriesId,
          shotCardId: shot.id,
          parentTakeId: maskTargetTake.id,
          passType: 'masked_inpaint',
          maskR2Key: uploadedKey,
          prompt: maskPrompt.trim() || undefined,
          billingMode: maskBillingMode,
        }),
      });

      const inpaintJson = (await inpaintRes.json().catch((err: unknown) => {
        console.warn('[KeyframeCanvasModal] Nidavellir JSON parse skipped:', err);
        return {};
      })) as NidavellirInpaintResponse;

      if (!mountedRef.current) return;

      if (!inpaintRes.ok || inpaintJson.ok === false) {
        const isNotConfigured = inpaintJson.code === 'NIDAVELLIR_POD_NOT_CONFIGURED';
        const fallbackMsg = isNotConfigured
          ? 'Mask saved to vault. Serverless GPU repair worker is not configured yet — you can download the mask .png or run repair once connected.'
          : 'Mask saved to vault, but triggering repair pass failed.';
        const notice = sanitizeCanvasError(
          inpaintJson.error ?? inpaintJson.notice ?? '',
          fallbackMsg
        );
        setLayerError(notice);
        onMaskInpaintCreated?.({
          shotId: shot.id,
          maskR2Key: uploadedKey,
          notice,
        });
        return;
      }

      const successMsg = inpaintJson.jobId
        ? `Repair mask queued on Nidavellir (Job ${inpaintJson.jobId.slice(0, 8)}).`
        : 'Repair mask queued cleanly.';
      setExportNotice(successMsg);
      onMaskInpaintCreated?.({
        shotId: shot.id,
        maskR2Key: uploadedKey,
        newTake: inpaintJson.newTake ?? null,
        notice: successMsg,
      });
    } catch (err) {
      if (!mountedRef.current) return;
      const msg = err instanceof Error ? err.message : 'Mask upload failed.';
      setLayerError(sanitizeCanvasError(msg, 'Mask upload failed.'));
    } finally {
      if (mountedRef.current) {
        setMaskBusyAction(null);
      }
    }
  };

  const handleSaveMotionVectors = () => {
    if (!shot) return;
    onApplyMotionVectors?.({
      shotId: shot.id,
      vectors: motionVectors,
      trajectoryDirective: compiledMotion.summaryText,
    });
    if (onApplyMotionVectors) {
      onClose();
    } else {
      setExportNotice(
        `Prepared ${motionVectors.length} motion vector${motionVectors.length === 1 ? '' : 's'} for this shot.`
      );
    }
  };

  const exportCleanVectorSlatePng = useCallback(
    (targetShot: ForgeShotCard, filename: string, reasonNotice: string) => {
      const offscreen = document.createElement('canvas');
      offscreen.width = dims.width;
      offscreen.height = dims.height;
      const offCtx = offscreen.getContext('2d');
      if (!offCtx) {
        setExportNotice('Could not initialize offscreen slate canvas.');
        return;
      }

      renderCanvasScene({
        ctx: offCtx,
        shot: targetShot,
        dims,
        imageState: { url: null, status: 'fallback', element: null },
        guides,
        shapes,
        draftShape: null,
        includeExternalImage: false,
      });

      try {
        offscreen.toBlob((blob) => {
          if (!blob) {
            setExportNotice('Guide slate PNG export could not be generated.');
            return;
          }
          triggerPngDownload(blob, filename);
          setExportNotice(reasonNotice);
        }, 'image/png');
      } catch (err) {
        console.warn('[KeyframeCanvasModal] Offscreen toBlob failed:', err);
        setExportNotice('Unable to export guide slate PNG in this browser.');
      }
    },
    [dims, guides, shapes, triggerPngDownload]
  );

  const handleExportGuideSlatePng = () => {
    if (!shot) return;
    const canvas = canvasRef.current;
    const filename = `shot-${String(shot.shot_number).padStart(2, '0')}-guide-slate.png`;

    if (!canvas) {
      exportCleanVectorSlatePng(
        shot,
        filename,
        'Exported clean vector + matte aspect guide slate (.png).'
      );
      return;
    }

    try {
      canvas.toBlob((blob) => {
        if (!blob) {
          exportCleanVectorSlatePng(
            shot,
            filename,
            'Cross-origin frame protected; exported clean vector + matte aspect guide slate (.png).'
          );
          return;
        }
        triggerPngDownload(blob, filename);
        setExportNotice(
          imageState.status === 'cors_clean'
            ? `Exported ${filename} with reference frame and blocking vectors.`
            : `Exported clean ${filename} guide slate.`
        );
      }, 'image/png');
    } catch (err) {
      console.warn(
        '[KeyframeCanvasModal] canvas.toBlob blocked by CORS SecurityError, falling back to clean slate:',
        err
      );
      exportCleanVectorSlatePng(
        shot,
        filename,
        'CORS blocked pixel read on reference image; exported clean vector + matte aspect guide slate (.png).'
      );
    }
  };

  const handleApplyBlocking = () => {
    if (!shot) return;
    onApplyBlockingToShot({
      shotId: shot.id,
      shapes,
      spatialDirective,
      appendToPrompt,
    });
    onClose();
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="keyframe-canvas-modal-title"
      onClick={(e) => {
        if (e.target === e.currentTarget && maskBusyAction === null) {
          onClose();
        }
      }}
      className="fixed inset-0 z-[60] flex items-center justify-center bg-[#191817]/60 p-2 sm:p-5 backdrop-blur-sm"
    >
      <div className="flex max-h-[94vh] w-full max-w-6xl min-w-0 flex-col overflow-hidden rounded-2xl border border-[#E2DFD7] bg-[#F6F4EF] text-[#191817] shadow-[0_24px_60px_rgba(25,24,23,0.22)]">
        {/* Warm Gallery Header */}
        <header className="shrink-0 border-b border-[#E2DFD7] bg-[#FFFFFF] px-3 py-2 sm:px-6 sm:py-3">
          <div className="flex items-center justify-between gap-2.5 sm:gap-3">
            <div className="min-w-0">
              <div className="flex flex-nowrap items-center gap-1.5 overflow-x-auto [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
                <span className="inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded-full bg-[#ECE9E1] px-2.5 py-0.5 text-[11px] font-semibold text-[#191817] tabular-nums">
                  <Frame className="h-3.5 w-3.5 shrink-0 text-[#C84B31]" aria-hidden="true" />
                  <span>
                    {shot
                      ? `Sh. ${String(shot.shot_number).padStart(2, '0')} · ${shot.aspect_ratio}`
                      : 'Keyframe Canvas'}
                  </span>
                </span>
                <span className="inline-flex shrink-0 items-center whitespace-nowrap rounded-full border border-[#3B6E5C]/25 bg-[#E6EFEA] px-2.5 py-0.5 text-[11px] font-semibold text-[#3B6E5C] tabular-nums">
                  {layerMode === 'blocking' && `${shapes.length}/${MAX_SHAPES_PER_SHOT} Vectors`}
                  {layerMode === 'motion_vectors' && `${motionVectors.length}/${MAX_MOTION_VECTORS} Paths`}
                  {layerMode === 'repair_mask' && (maskHasStrokes ? 'Mask Painted' : 'Mask Ready')}
                </span>
              </div>
              <h2
                id="keyframe-canvas-modal-title"
                className="mt-0.5 sm:mt-1 truncate font-serif text-base sm:text-xl font-medium text-[#191817]"
              >
                {shot
                  ? `Keyframe Framing & Blocking — ${shot.scene_slugline || 'Untitled Shot'}`
                  : 'Keyframe Framing & Blocking Canvas'}
              </h2>
            </div>

            <button
              type="button"
              onClick={onClose}
              aria-label="Close Keyframe Framing & Blocking Canvas"
              className="inline-flex min-h-[44px] min-w-[44px] shrink-0 items-center justify-center gap-1.5 rounded-full border border-[#DCD9D0] bg-[#FFFFFF] px-3.5 text-xs font-semibold text-[#191817] transition-colors hover:bg-[#ECE9E1]"
            >
              <X className="h-4 w-4" aria-hidden="true" />
              <span className="hidden sm:inline">Close</span>
            </button>
          </div>

          {/* Phase 26 Dual-Layer Mode Tabs */}
          {shot && (
            <div
              role="tablist"
              aria-label="Keyframe canvas layer mode"
              className="mt-2.5 grid grid-cols-1 sm:grid-cols-3 gap-2 min-w-0"
            >
              {(
                [
                  { id: 'blocking', label: 'Framing & Blocking' },
                  { id: 'motion_vectors', label: '↗ Motion Vectors' },
                  { id: 'repair_mask', label: '🖌 Repair Mask' },
                ] as const
              ).map((tab) => {
                const isActive = layerMode === tab.id;
                return (
                  <button
                    key={tab.id}
                    type="button"
                    role="tab"
                    aria-selected={isActive}
                    onClick={() => {
                      setLayerMode(tab.id);
                      setLayerError(null);
                      setExportNotice(null);
                    }}
                    className={`inline-flex min-h-[44px] items-center justify-center gap-1.5 rounded-xl border px-3 text-xs font-semibold transition-colors ${
                      isActive
                        ? 'border-[#191817] bg-[#191817] text-[#FAF9F6]'
                        : 'border-[#E2DFD7] bg-[#F6F4EF] text-[#191817] hover:bg-[#ECE9E1]'
                    }`}
                  >
                    <span>{tab.label}</span>
                  </button>
                );
              })}
            </div>
          )}
        </header>

        {/* Body */}
        {!shot ? (
          <div className="flex flex-1 flex-col items-center justify-center gap-3 p-8 text-center">
            <p className="font-serif text-lg text-[#191817]">
              Select a shot card to open the Keyframe Framing &amp; Blocking Canvas.
            </p>
            <button
              type="button"
              onClick={onClose}
              className="inline-flex min-h-[44px] items-center rounded-full bg-[#191817] px-5 text-xs font-semibold text-[#FAF9F6]"
            >
              Return to Finishing Room
            </button>
          </div>
        ) : (
          <div className="flex-1 min-h-0 overflow-y-auto p-3 sm:p-5 space-y-4">
            {/* Selective #161514 Cinema Dark HTML5 Canvas Stage (Immediately Below Header) */}
            <div className="rounded-2xl border border-[#DCD9D0] bg-[#ECEAE4] p-2 sm:p-3">
              <div className="flex items-center justify-center rounded-xl bg-[#161514] p-2 sm:p-4">
                <div
                  style={{
                    aspectRatio: dims.cssRatio,
                    width: `min(100%, calc(48vh * ${dims.numeric}))`,
                  }}
                  className="relative max-w-full overflow-hidden rounded-lg border border-[#FAF9F6]/15 bg-[#161514] shadow-[0_14px_40px_rgba(0,0,0,0.45)]"
                >
                  <canvas
                    ref={canvasRef}
                    width={dims.width}
                    height={dims.height}
                    onPointerDown={handlePointerDown}
                    onPointerMove={handlePointerMove}
                    onPointerUp={finalizePointerStroke}
                    onPointerCancel={finalizePointerStroke}
                    aria-label={
                      layerMode === 'motion_vectors'
                        ? 'Motion vector path drawing canvas'
                        : layerMode === 'repair_mask'
                          ? 'Inpaint repair mask brush canvas'
                          : 'Keyframe framing and vector blocking canvas'
                    }
                    className="block h-full w-full touch-none cursor-crosshair select-none"
                  />
                </div>
              </div>
            </div>

            {layerMode === 'motion_vectors' && (
              <div className="space-y-3 min-w-0">
                <div className="rounded-2xl border border-[#E2DFD7] bg-[#FFFFFF] p-3.5 space-y-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="text-[11px] font-semibold uppercase tracking-[0.06em] text-[#57534E]">
                      Draw Directional Motion Paths (Freehand / Polyline)
                    </span>
                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() => setMotionVectors((prev) => prev.slice(0, -1))}
                        disabled={motionVectors.length === 0}
                        className="inline-flex min-h-[44px] items-center gap-1.5 rounded-full border border-[#DCD9D0] bg-[#F1EFEA] px-3 text-xs font-semibold text-[#191817] hover:bg-[#ECE9E1] disabled:opacity-45"
                      >
                        <Undo2 className="h-3.5 w-3.5" aria-hidden="true" />
                        <span>Undo</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => setMotionVectors([])}
                        disabled={motionVectors.length === 0}
                        className="inline-flex min-h-[44px] items-center gap-1.5 rounded-full border border-[#DCD9D0] bg-[#F1EFEA] px-3 text-xs font-semibold text-[#191817] hover:bg-[#ECE9E1] disabled:opacity-45"
                      >
                        <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                        <span>Clear</span>
                      </button>
                    </div>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 min-w-0">
                    <button
                      type="button"
                      aria-pressed={activeVectorKind === 'camera_move'}
                      onClick={() => setActiveVectorKind('camera_move')}
                      className={`inline-flex min-h-[44px] items-center justify-center gap-2 rounded-xl border px-3 text-xs font-semibold transition-colors ${
                        activeVectorKind === 'camera_move'
                          ? 'border-[#A63A22] bg-[#A63A22] text-[#FAF9F6]'
                          : 'border-[#DCD9D0] bg-[#F6F4EF] text-[#191817] hover:bg-[#ECE9E1]'
                      }`}
                    >
                      <span
                        className="h-2.5 w-2.5 rounded-full border border-[#FAF9F6]/60 bg-[#C84B31]"
                        aria-hidden="true"
                      />
                      <span>Camera Move</span>
                    </button>

                    <button
                      type="button"
                      aria-pressed={activeVectorKind === 'character_path'}
                      onClick={() => setActiveVectorKind('character_path')}
                      className={`inline-flex min-h-[44px] items-center justify-center gap-2 rounded-xl border px-3 text-xs font-semibold transition-colors ${
                        activeVectorKind === 'character_path'
                          ? 'border-[#3B6E5C] bg-[#3B6E5C] text-[#FAF9F6]'
                          : 'border-[#DCD9D0] bg-[#F6F4EF] text-[#191817] hover:bg-[#ECE9E1]'
                      }`}
                    >
                      <span
                        className="h-2.5 w-2.5 rounded-full border border-[#FAF9F6]/60 bg-[#3B6E5C]"
                        aria-hidden="true"
                      />
                      <span>@Character Path</span>
                    </button>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 min-w-0">
                    {activeVectorKind === 'character_path' && (
                      <label className="block min-w-0 space-y-1">
                        <span className="block text-[11px] font-semibold text-[#57534E]">
                          Character Tag
                        </span>
                        <select
                          value={selectedVectorCharTag}
                          onChange={(e) => setSelectedVectorCharTag(e.target.value)}
                          aria-label="Character tag for motion path"
                          className="min-h-[44px] w-full min-w-0 rounded-xl border border-[#DCD9D0] bg-[#FAF9F6] px-3 text-base sm:text-xs font-medium text-[#191817] focus:border-[#191817] focus:bg-white focus:outline-none"
                        >
                          <option value="">General Subject (@Character)</option>
                          {characterAssets.map((char) => (
                            <option key={char.id} value={char.name}>
                              @{char.name}
                            </option>
                          ))}
                        </select>
                      </label>
                    )}

                    <label className="block min-w-0 space-y-1">
                      <span className="block text-[11px] font-semibold text-[#57534E]">
                        Path Label (Optional)
                      </span>
                      <input
                        type="text"
                        value={vectorLabelDraft}
                        maxLength={32}
                        onChange={(e) => setVectorLabelDraft(e.target.value)}
                        placeholder={
                          activeVectorKind === 'camera_move'
                            ? 'Dolly pan right'
                            : 'Crosses behind table'
                        }
                        className="min-h-[44px] w-full min-w-0 rounded-xl border border-[#DCD9D0] bg-[#FAF9F6] px-3 text-base sm:text-xs font-medium text-[#191817] placeholder:text-[#57534E] focus:border-[#191817] focus:bg-white focus:outline-none"
                      />
                    </label>
                  </div>
                </div>

                <div className="rounded-2xl border border-[#E2DFD7] bg-[#FFFFFF] p-3.5 space-y-2.5">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="text-[11px] font-semibold uppercase tracking-[0.06em] text-[#57534E]">
                      Compiled Motion Vector Trajectory
                    </span>
                    <span className="text-[11px] font-semibold text-[#3B6E5C] tabular-nums">
                      {motionVectors.length}/{MAX_MOTION_VECTORS} Paths
                    </span>
                  </div>
                  <p className="rounded-xl border border-[#E2DFD7] bg-[#F6F4EF] px-3.5 py-2.5 text-xs leading-relaxed text-[#191817]">
                    {compiledMotion.summaryText ||
                      'Drag across the canvas above to draw directional Camera Move (terracotta) or @Character Path (sage) trajectories.'}
                  </p>
                  {motionVectors.length > 0 && (
                    <div className="flex flex-wrap items-center gap-1.5">
                      {motionVectors.map((vec, idx) => (
                        <button
                          key={vec.id}
                          type="button"
                          onClick={() =>
                            setMotionVectors((prev) =>
                              prev.filter((item) => item.id !== vec.id)
                            )
                          }
                          aria-label={`Remove motion path #${idx + 1}`}
                          className="inline-flex min-h-[44px] items-center gap-1.5 rounded-full border border-[#DCD9D0] bg-[#ECE9E1] px-3 text-xs font-medium text-[#191817] hover:bg-[#E2DFD7] tabular-nums"
                        >
                          <span
                            className="h-2.5 w-2.5 rounded-full"
                            style={{
                              backgroundColor:
                                vec.kind === 'camera_move' ? '#C84B31' : '#3B6E5C',
                            }}
                            aria-hidden="true"
                          />
                          <span>
                            #{idx + 1}{' '}
                            {vec.kind === 'camera_move'
                              ? vec.label || 'Camera Move'
                              : vec.characterTag
                                ? `@${vec.characterTag.replace(/^@/, '')}`
                                : vec.label || '@Character'}
                          </span>
                          <X className="h-3.5 w-3.5 text-[#57534E]" aria-hidden="true" />
                        </button>
                      ))}
                    </div>
                  )}
                </div>
              </div>
            )}

            {layerMode === 'repair_mask' && (
              <div className="space-y-3 min-w-0">
                <div className="rounded-2xl border border-[#E2DFD7] bg-[#FFFFFF] p-3.5 space-y-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="text-[11px] font-semibold uppercase tracking-[0.06em] text-[#57534E]">
                      Translucent Terracotta Repair Mask Brush (Pure RGBA PNG)
                    </span>
                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        onClick={handleUndoMaskStroke}
                        disabled={maskUndoCount === 0}
                        className="inline-flex min-h-[44px] items-center gap-1.5 rounded-full border border-[#DCD9D0] bg-[#F1EFEA] px-3 text-xs font-semibold text-[#191817] hover:bg-[#ECE9E1] disabled:opacity-45"
                      >
                        <Undo2 className="h-3.5 w-3.5" aria-hidden="true" />
                        <span>Undo</span>
                      </button>
                      <button
                        type="button"
                        onClick={handleClearMask}
                        className="inline-flex min-h-[44px] items-center gap-1.5 rounded-full border border-[#DCD9D0] bg-[#F1EFEA] px-3 text-xs font-semibold text-[#191817] hover:bg-[#ECE9E1]"
                      >
                        <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                        <span>Clear Mask</span>
                      </button>
                    </div>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 min-w-0">
                    <div className="grid grid-cols-2 gap-2">
                      <button
                        type="button"
                        aria-pressed={maskBrushMode === 'brush'}
                        onClick={() => setMaskBrushMode('brush')}
                        className={`inline-flex min-h-[44px] items-center justify-center gap-1.5 rounded-xl border text-xs font-semibold ${
                          maskBrushMode === 'brush'
                            ? 'border-[#A63A22] bg-[#A63A22] text-[#FAF9F6]'
                            : 'border-[#DCD9D0] bg-[#F6F4EF] text-[#191817]'
                        }`}
                      >
                        <Paintbrush className="h-4 w-4 shrink-0" aria-hidden="true" />
                        <span>Brush</span>
                      </button>
                      <button
                        type="button"
                        aria-pressed={maskBrushMode === 'eraser'}
                        onClick={() => setMaskBrushMode('eraser')}
                        className={`inline-flex min-h-[44px] items-center justify-center gap-1.5 rounded-xl border text-xs font-semibold ${
                          maskBrushMode === 'eraser'
                            ? 'border-[#191817] bg-[#191817] text-[#FAF9F6]'
                            : 'border-[#DCD9D0] bg-[#F6F4EF] text-[#191817]'
                        }`}
                      >
                        <Eraser className="h-4 w-4 shrink-0" aria-hidden="true" />
                        <span>Eraser</span>
                      </button>
                    </div>

                    <label className="block min-w-0 space-y-1">
                      <span className="flex items-center justify-between text-[11px] font-semibold text-[#57534E]">
                        <span>Brush Size</span>
                        <span className="tabular-nums text-[#191817]">{maskBrushSize}px</span>
                      </span>
                      <input
                        type="range"
                        min={12}
                        max={64}
                        step={2}
                        value={maskBrushSize}
                        onChange={(e) => setMaskBrushSize(Number(e.target.value))}
                        aria-label="Repair mask brush size"
                        className="min-h-[44px] w-full accent-[#C84B31]"
                      />
                    </label>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5 min-w-0">
                    <label className="block min-w-0 sm:col-span-2 space-y-1">
                      <span className="block text-[11px] font-semibold text-[#57534E]">
                        Inpaint Repair Prompt (Optional)
                      </span>
                      <input
                        type="text"
                        value={maskPrompt}
                        maxLength={240}
                        onChange={(e) => setMaskPrompt(e.target.value)}
                        placeholder="Fix left hand fingers, preserve lighting and background"
                        className="min-h-[44px] w-full min-w-0 rounded-xl border border-[#DCD9D0] bg-[#FAF9F6] px-3 text-base sm:text-xs font-medium text-[#191817] placeholder:text-[#57534E] focus:border-[#191817] focus:bg-white focus:outline-none"
                      />
                    </label>

                    <label className="block min-w-0 space-y-1">
                      <span className="block text-[11px] font-semibold text-[#57534E]">
                        Repair Billing
                      </span>
                      <select
                        value={maskBillingMode}
                        onChange={(e) =>
                          setMaskBillingMode(e.target.value as 'spark_credits' | 'byok')
                        }
                        aria-label="Repair pass billing mode"
                        className="min-h-[44px] w-full min-w-0 rounded-xl border border-[#DCD9D0] bg-[#FAF9F6] px-3 text-base sm:text-xs font-semibold text-[#191817] focus:border-[#191817] focus:bg-white focus:outline-none"
                      >
                        <option value="spark_credits">
                          Spark Credits ({NIDAVELLIR_PASS_META_BY_TYPE.masked_inpaint.sparkCost} ⚡)
                        </option>
                        <option value="byok">Connected BYOK</option>
                      </select>
                    </label>
                  </div>

                  {maskPreviewUrl && (
                    <div className="flex flex-wrap items-center gap-3 rounded-xl border border-[#E2DFD7] bg-[#F6F4EF] p-2.5">
                      {/* eslint-disable-next-line @next/next/no-img-element */}
                      <img
                        src={maskPreviewUrl}
                        alt="Exported RGBA repair mask preview"
                        className="h-14 w-24 shrink-0 rounded-lg border border-[#DCD9D0] bg-[#161514] object-contain"
                      />
                      <div className="min-w-0 space-y-0.5 text-xs">
                        <p className="font-semibold text-[#191817]">
                          RGBA Repair Mask Preview
                        </p>
                        <p className="truncate text-[11px] text-[#57534E]">
                          {maskUploadedR2Key
                            ? `Vault key: ${maskUploadedR2Key}`
                            : 'Ready to upload to vault masks/ or download locally.'}
                        </p>
                      </div>
                    </div>
                  )}

                  {!maskTargetTake?.id && (
                    <p className="text-[11px] leading-relaxed text-[#57534E]">
                      Tip: Open Repair Mask from a specific take in the Take Bin to trigger Wan 2.2 Masked Inpaint directly. You can still upload or download the pure RGBA .png mask here.
                    </p>
                  )}
                </div>
              </div>
            )}

            {layerError && (
              <p
                role="alert"
                className="flex items-start gap-2 rounded-xl border border-[#C84B31]/30 bg-[#FBF1EE] px-3.5 py-2.5 text-xs font-medium leading-relaxed text-[#A63A22]"
              >
                <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
                <span>{layerError}</span>
              </p>
            )}

            {layerMode !== 'blocking' && exportNotice && !layerError && (
              <p className="flex items-center gap-1.5 rounded-xl border border-[#3B6E5C]/30 bg-[#E6EFEA] px-3.5 py-2.5 text-xs font-medium text-[#3B6E5C]">
                <Check className="h-4 w-4 shrink-0" aria-hidden="true" />
                <span>{exportNotice}</span>
              </p>
            )}

            {layerMode === 'blocking' && (
              <>

            {/* Compact 4-Icon Horizontal Tool Strip (Mobile / Tablet Below Canvas) */}
            <div
              role="toolbar"
              aria-label="Quick vector drawing tools"
              className="grid grid-cols-4 gap-2 lg:hidden min-w-0"
            >
              {TOOL_DEFINITIONS.map((tool) => {
                const isSelected = activeTool === tool.kind;
                return (
                  <button
                    key={tool.kind}
                    type="button"
                    onClick={() => handleSelectTool(tool)}
                    aria-label={tool.label}
                    aria-pressed={isSelected}
                    title={tool.label}
                    className={`inline-flex min-h-[44px] min-w-[44px] items-center justify-center gap-1.5 rounded-xl border transition-colors ${
                      isSelected
                        ? 'border-[#191817] bg-[#191817] text-[#FAF9F6]'
                        : 'border-[#DCD9D0] bg-[#FFFFFF] text-[#191817] hover:bg-[#ECE9E1]'
                    }`}
                  >
                    <span
                      className="h-2.5 w-2.5 shrink-0 rounded-full border border-[#DCD9D0]"
                      style={{ backgroundColor: tool.colorHex }}
                      aria-hidden="true"
                    />
                    {tool.kind === 'camera_arrow' && (
                      <MoveRight className="h-4 w-4 shrink-0" aria-hidden="true" />
                    )}
                    {tool.kind === 'subject_box' && (
                      <Square className="h-4 w-4 shrink-0" aria-hidden="true" />
                    )}
                    {tool.kind === 'inpaint_mask' && (
                      <Paintbrush className="h-4 w-4 shrink-0" aria-hidden="true" />
                    )}
                    {tool.kind === 'eyeline_axis' && (
                      <Compass className="h-4 w-4 shrink-0" aria-hidden="true" />
                    )}
                  </button>
                );
              })}
            </div>

            {/* 10 Extreme Foreshortened Blocking Vector Overlay Templates */}
            <div className="min-w-0 rounded-2xl border border-[#E2DFD7] bg-[#FFFFFF] p-3 space-y-2">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="text-[11px] font-semibold uppercase tracking-[0.06em] text-[#57534E]">
                  Extreme Foreshortened Blocking Templates (10)
                </span>
                <span className="text-[11px] font-medium text-[#57534E]">
                  1-tap stamp · Undo &amp; Clear supported
                </span>
              </div>
              <div
                role="group"
                aria-label="Extreme foreshortened blocking templates"
                className="flex flex-nowrap items-center gap-2 overflow-x-auto pb-1 min-w-0"
              >
                {EXTREME_ACTION_ANGLE_PRESETS.map((preset) => {
                  const isActive = selectedAngleSlug === preset.slug;
                  return (
                    <button
                      key={preset.slug}
                      type="button"
                      onClick={() => handleStampExtremeAngle(preset)}
                      title={`${preset.label} · ${preset.focalHint}`}
                      aria-pressed={isActive}
                      className={`inline-flex min-h-[44px] shrink-0 items-center gap-1.5 whitespace-nowrap rounded-full border px-3.5 text-xs font-semibold transition-colors ${
                        isActive
                          ? 'border-[#191817] bg-[#191817] text-[#FAF9F6]'
                          : 'border-[#DCD9D0] bg-[#ECE9E1] text-[#191817] hover:bg-[#E2DFD7]'
                      }`}
                    >
                      <Crosshair
                        className={`h-3.5 w-3.5 shrink-0 ${
                          isActive ? 'text-[#FAF9F6]' : 'text-[#C84B31]'
                        }`}
                        aria-hidden="true"
                      />
                      <span>{preset.shortLabel}</span>
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Toolbar Grid: Drawing Tools + Framing Guides */}
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-3 min-w-0">
              {/* Vector Controls (Full 4-Tool Grid on Desktop, Quick Tags & Undo/Clear Everywhere) */}
              <div className="lg:col-span-7 min-w-0 rounded-2xl border border-[#E2DFD7] bg-[#FFFFFF] p-3 space-y-2.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="text-[11px] font-semibold uppercase tracking-[0.06em] text-[#57534E]">
                    Pointer / Touch Vector Tools
                  </span>
                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => setShapes((prev) => prev.slice(0, -1))}
                      disabled={shapes.length === 0}
                      className="inline-flex min-h-[44px] items-center gap-1.5 rounded-full border border-[#DCD9D0] bg-[#F1EFEA] px-3 text-xs font-semibold text-[#191817] transition-colors hover:bg-[#ECE9E1] disabled:opacity-45"
                    >
                      <Undo2 className="h-3.5 w-3.5" aria-hidden="true" />
                      <span>Undo</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => setShapes([])}
                      disabled={shapes.length === 0}
                      className="inline-flex min-h-[44px] items-center gap-1.5 rounded-full border border-[#DCD9D0] bg-[#F1EFEA] px-3 text-xs font-semibold text-[#191817] transition-colors hover:bg-[#ECE9E1] disabled:opacity-45"
                    >
                      <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                      <span>Clear</span>
                    </button>
                  </div>
                </div>

                <div className="hidden lg:grid grid-cols-1 lg:grid-cols-2 gap-2 min-w-0">
                  {TOOL_DEFINITIONS.map((tool) => {
                    const isSelected = activeTool === tool.kind;
                    return (
                      <button
                        key={tool.kind}
                        type="button"
                        onClick={() => handleSelectTool(tool)}
                        aria-pressed={isSelected}
                        className={`inline-flex min-h-[44px] min-w-0 items-center justify-between gap-2 rounded-xl border px-3 py-2 text-left transition-colors ${
                          isSelected
                            ? 'border-[#191817] bg-[#191817] text-[#FAF9F6]'
                            : 'border-[#E2DFD7] bg-[#F6F4EF] text-[#191817] hover:bg-[#ECE9E1]'
                        }`}
                      >
                        <span className="flex min-w-0 items-center gap-2">
                          <span
                            className="h-3 w-3 shrink-0 rounded-full border border-[#DCD9D0]"
                            style={{ backgroundColor: tool.colorHex }}
                            aria-hidden="true"
                          />
                          {tool.kind === 'camera_arrow' && (
                            <MoveRight className="h-4 w-4 shrink-0" aria-hidden="true" />
                          )}
                          {tool.kind === 'subject_box' && (
                            <Square className="h-4 w-4 shrink-0" aria-hidden="true" />
                          )}
                          {tool.kind === 'inpaint_mask' && (
                            <Paintbrush className="h-4 w-4 shrink-0" aria-hidden="true" />
                          )}
                          {tool.kind === 'eyeline_axis' && (
                            <Compass className="h-4 w-4 shrink-0" aria-hidden="true" />
                          )}
                          <span className="truncate text-xs font-semibold">
                            {tool.label}
                          </span>
                        </span>
                        <span
                          className={`shrink-0 text-[10px] font-medium ${
                            isSelected ? 'text-[#FAF9F6]/75' : 'text-[#57534E]'
                          }`}
                        >
                          {tool.shortHint}
                        </span>
                      </button>
                    );
                  })}
                </div>

                {/* Quick Label Pills + Custom Tag Input */}
                <div className="flex flex-wrap items-center gap-2 pt-1">
                  <span className="text-[11px] font-semibold text-[#57534E]">
                    Vector Tag:
                  </span>
                  {QUICK_LABEL_PILLS.map((pill) => {
                    const isCurrentLabel = activeLabel === pill.label;
                    return (
                      <button
                        key={pill.label}
                        type="button"
                        onClick={() => {
                          setActiveTool(pill.suggestedTool);
                          setActiveLabel(pill.label);
                        }}
                        className={`inline-flex min-h-[44px] items-center whitespace-nowrap rounded-full border px-3 text-xs font-semibold transition-colors ${
                          isCurrentLabel
                            ? 'border-[#C84B31] bg-[#C84B31]/10 text-[#A63A22]'
                            : 'border-[#DCD9D0] bg-[#ECE9E1] text-[#191817] hover:bg-[#E2DFD7]'
                        }`}
                      >
                        {pill.label}
                      </button>
                    );
                  })}
                  <input
                    type="text"
                    value={activeLabel}
                    maxLength={32}
                    onChange={(e) => setActiveLabel(e.target.value)}
                    placeholder="Custom label..."
                    aria-label="Vector annotation label"
                    className="min-h-[44px] min-w-[140px] flex-1 rounded-full border border-[#DCD9D0] bg-[#F6F4EF] px-3.5 text-base sm:text-sm font-medium text-[#191817] placeholder:text-[#57534E] focus:border-[#191817] focus:outline-none"
                  />
                </div>
              </div>

              {/* Guide Toggles */}
              <div className="lg:col-span-5 min-w-0 rounded-2xl border border-[#E2DFD7] bg-[#FFFFFF] p-3 space-y-2.5">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[11px] font-semibold uppercase tracking-[0.06em] text-[#57534E]">
                    Optical Viewfinder Guides
                  </span>
                  <span className="text-[11px] font-medium text-[#57534E] tabular-nums">
                    {dims.width} × {dims.height}
                  </span>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 min-w-0">
                  <button
                    type="button"
                    aria-pressed={guides.thirds}
                    onClick={() =>
                      setGuides((prev) => ({ ...prev, thirds: !prev.thirds }))
                    }
                    className={`inline-flex min-h-[44px] items-center gap-2 rounded-xl border px-3 text-xs font-semibold transition-colors ${
                      guides.thirds
                        ? 'border-[#191817] bg-[#ECE9E1] text-[#191817]'
                        : 'border-[#E2DFD7] bg-[#FFFFFF] text-[#57534E] hover:bg-[#F6F4EF]'
                    }`}
                  >
                    <Grid3X3 className="h-4 w-4 shrink-0" aria-hidden="true" />
                    <span>Rule of Thirds</span>
                  </button>

                  <button
                    type="button"
                    aria-pressed={guides.anamorphicSafe}
                    onClick={() =>
                      setGuides((prev) => ({
                        ...prev,
                        anamorphicSafe: !prev.anamorphicSafe,
                      }))
                    }
                    className={`inline-flex min-h-[44px] items-center gap-2 rounded-xl border px-3 text-xs font-semibold transition-colors ${
                      guides.anamorphicSafe
                        ? 'border-[#191817] bg-[#ECE9E1] text-[#191817]'
                        : 'border-[#E2DFD7] bg-[#FFFFFF] text-[#57534E] hover:bg-[#F6F4EF]'
                    }`}
                  >
                    <Frame className="h-4 w-4 shrink-0" aria-hidden="true" />
                    <span>2.35:1 Anamorphic Safe Zone</span>
                  </button>

                  <button
                    type="button"
                    aria-pressed={guides.eyeline180}
                    onClick={() =>
                      setGuides((prev) => ({
                        ...prev,
                        eyeline180: !prev.eyeline180,
                      }))
                    }
                    className={`inline-flex min-h-[44px] items-center gap-2 rounded-xl border px-3 text-xs font-semibold transition-colors ${
                      guides.eyeline180
                        ? 'border-[#C84B31] bg-[#C84B31]/10 text-[#A63A22]'
                        : 'border-[#E2DFD7] bg-[#FFFFFF] text-[#57534E] hover:bg-[#F6F4EF]'
                    }`}
                  >
                    <Compass className="h-4 w-4 shrink-0" aria-hidden="true" />
                    <span>180° Eyeline Axis</span>
                  </button>

                  <button
                    type="button"
                    aria-pressed={guides.centerCrosshair}
                    onClick={() =>
                      setGuides((prev) => ({
                        ...prev,
                        centerCrosshair: !prev.centerCrosshair,
                      }))
                    }
                    className={`inline-flex min-h-[44px] items-center gap-2 rounded-xl border px-3 text-xs font-semibold transition-colors ${
                      guides.centerCrosshair
                        ? 'border-[#191817] bg-[#ECE9E1] text-[#191817]'
                        : 'border-[#E2DFD7] bg-[#FFFFFF] text-[#57534E] hover:bg-[#F6F4EF]'
                    }`}
                  >
                    <Crosshair className="h-4 w-4 shrink-0" aria-hidden="true" />
                    <span>Center Crosshair</span>
                  </button>
                </div>

                <p className="text-[11px] leading-relaxed text-[#57534E]">
                  {imageState.status === 'cors_clean' &&
                    'Reference keyframe loaded cleanly with CORS pixel access.'}
                  {imageState.status === 'tainted_preview' &&
                    'Reference keyframe preview active (cross-origin host restricts pixel read; PNG export uses clean matte vector slate).'}
                  {imageState.status === 'fallback' &&
                    'Reference image host unavailable; using Cinema Dark aspect slate for clean vector blocking.'}
                  {imageState.status === 'none' &&
                    'No first-frame image URL attached; blocking directly on calibrated Cinema Dark aspect slate.'}
                </p>
              </div>
            </div>

            {/* Spatial Directive Preview & Shape Chips */}
            <div className="rounded-2xl border border-[#E2DFD7] bg-[#FFFFFF] p-3.5 space-y-2.5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="text-[11px] font-semibold uppercase tracking-[0.06em] text-[#57534E]">
                  Compiled Spatial Blocking Directive
                </span>
                <label className="inline-flex min-h-[44px] cursor-pointer items-center gap-2 text-xs font-medium text-[#191817]">
                  <input
                    type="checkbox"
                    checked={appendToPrompt}
                    onChange={(e) => setAppendToPrompt(e.target.checked)}
                    className="h-4 w-4 accent-[#191817]"
                  />
                  <span>Append directive to Shot Visual Prompt</span>
                </label>
              </div>

              <p className="rounded-xl border border-[#E2DFD7] bg-[#F6F4EF] px-3.5 py-2.5 text-xs leading-relaxed text-[#191817]">
                {spatialDirective ||
                  'Click and drag on the Cinema Dark canvas above to block camera motion arrows, subject boxes, inpaint masks, or 180° eyeline axes.'}
              </p>

              {shapes.length > 0 && (
                <div className="flex flex-wrap items-center gap-1.5">
                  {shapes.map((shape, index) => (
                    <button
                      key={shape.id}
                      type="button"
                      onClick={() =>
                        setShapes((prev) => prev.filter((item) => item.id !== shape.id))
                      }
                      aria-label={`Remove vector #${index + 1} ${shape.label || shape.kind}`}
                      className="inline-flex min-h-[44px] items-center gap-1.5 rounded-full border border-[#DCD9D0] bg-[#ECE9E1] px-3 text-xs font-medium text-[#191817] transition-colors hover:bg-[#E2DFD7] tabular-nums"
                    >
                      <span
                        className="h-2.5 w-2.5 rounded-full"
                        style={{ backgroundColor: shape.colorHex }}
                        aria-hidden="true"
                      />
                      <span>
                        #{index + 1} {shape.label || shape.kind}
                      </span>
                      <Eraser className="h-3.5 w-3.5 text-[#57534E]" aria-hidden="true" />
                    </button>
                  ))}
                </div>
              )}

              {exportNotice && (
                <p className="flex items-center gap-1.5 text-xs font-medium text-[#3B6E5C]">
                  <Check className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                  <span>{exportNotice}</span>
                </p>
              )}
            </div>
              </>
            )}
          </div>
        )}

        {/* Footer Actions */}
        {shot && (
          <footer className="shrink-0 border-t border-[#E2DFD7] bg-[#FFFFFF] px-4 pt-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] sm:px-6">
            {layerMode === 'blocking' && (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 min-w-0">
                <button
                  type="button"
                  onClick={handleExportGuideSlatePng}
                  className="inline-flex min-h-[44px] w-full items-center justify-center gap-2 rounded-full border border-[#DCD9D0] bg-[#ECE9E1] px-4 text-xs font-semibold text-[#191817] transition-colors hover:bg-[#E2DFD7]"
                >
                  <Download className="h-4 w-4 shrink-0" aria-hidden="true" />
                  <span>Export Guide Slate (.png)</span>
                </button>

                <button
                  type="button"
                  onClick={handleApplyBlocking}
                  className="inline-flex min-h-[44px] w-full items-center justify-center gap-2 rounded-full bg-[#191817] px-5 text-xs font-semibold text-[#FAF9F6] transition-colors hover:bg-[#191817]/90"
                >
                  <ArrowUpRight className="h-4 w-4 shrink-0" aria-hidden="true" />
                  <span>Apply Blocking to Shot Prompt</span>
                </button>
              </div>
            )}

            {layerMode === 'motion_vectors' && (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 min-w-0">
                <button
                  type="button"
                  onClick={() => setMotionVectors([])}
                  disabled={motionVectors.length === 0}
                  className="inline-flex min-h-[44px] w-full items-center justify-center gap-2 rounded-full border border-[#DCD9D0] bg-[#ECE9E1] px-4 text-xs font-semibold text-[#191817] transition-colors hover:bg-[#E2DFD7] disabled:opacity-45"
                >
                  <Trash2 className="h-4 w-4 shrink-0" aria-hidden="true" />
                  <span>Clear Vectors</span>
                </button>

                <button
                  type="button"
                  onClick={handleSaveMotionVectors}
                  className="inline-flex min-h-[44px] w-full items-center justify-center gap-2 rounded-full bg-[#191817] px-5 text-xs font-semibold text-[#FAF9F6] transition-colors hover:bg-[#191817]/90"
                >
                  <ArrowUpRight className="h-4 w-4 shrink-0" aria-hidden="true" />
                  <span>Save Motion Vectors</span>
                </button>
              </div>
            )}

            {layerMode === 'repair_mask' && (
              <div
                className={`grid grid-cols-1 gap-2.5 min-w-0 ${
                  maskTargetTake?.id ? 'sm:grid-cols-3' : 'sm:grid-cols-2'
                }`}
              >
                <button
                  type="button"
                  onClick={() => void handleDownloadMaskPng()}
                  disabled={maskBusyAction !== null}
                  className="inline-flex min-h-[44px] w-full items-center justify-center gap-2 rounded-full border border-[#DCD9D0] bg-[#ECE9E1] px-4 text-xs font-semibold text-[#191817] transition-colors hover:bg-[#E2DFD7] disabled:opacity-50"
                >
                  <Download className="h-4 w-4 shrink-0" aria-hidden="true" />
                  <span>Download Mask (.png)</span>
                </button>

                <button
                  type="button"
                  onClick={() => void uploadMaskAndMaybeInpaint(false)}
                  disabled={maskBusyAction !== null || !maskHasStrokes}
                  className={`inline-flex min-h-[44px] w-full items-center justify-center gap-2 rounded-full px-4 text-xs font-semibold transition-colors disabled:opacity-50 ${
                    maskTargetTake?.id
                      ? 'border border-[#DCD9D0] bg-[#FFFFFF] text-[#191817] hover:bg-[#F6F4EF]'
                      : 'bg-[#191817] text-[#FAF9F6] hover:bg-[#191817]/90'
                  }`}
                >
                  {maskBusyAction === 'upload' ? (
                    <Loader2 className="h-4 w-4 shrink-0 animate-spin" aria-hidden="true" />
                  ) : (
                    <Upload className="h-4 w-4 shrink-0" aria-hidden="true" />
                  )}
                  <span>Upload Mask to Vault</span>
                </button>

                {maskTargetTake?.id && (
                  <button
                    type="button"
                    onClick={() => void uploadMaskAndMaybeInpaint(true)}
                    disabled={maskBusyAction !== null || !maskHasStrokes}
                    className="inline-flex min-h-[44px] w-full items-center justify-center gap-2 rounded-full bg-[#191817] px-4 text-xs font-semibold text-[#FAF9F6] transition-colors hover:bg-[#191817]/90 disabled:opacity-50"
                  >
                    {maskBusyAction === 'inpaint' ? (
                      <Loader2 className="h-4 w-4 shrink-0 animate-spin" aria-hidden="true" />
                    ) : (
                      <Sparkles className="h-4 w-4 shrink-0" aria-hidden="true" />
                    )}
                    <span>Upload &amp; Repair Mask</span>
                  </button>
                )}
              </div>
            )}
          </footer>
        )}
      </div>
    </div>
  );
}

export function KeyframeCanvasModal(props: KeyframeCanvasModalProps) {
  if (!props.isOpen) {
    return null;
  }

  return (
    <KeyframeCanvasDialogInner
      key={`${props.shot?.id ?? 'no-shot'}:${props.initialCanvasLayerMode ?? 'blocking'}`}
      shot={props.shot}
      initialShapes={props.initialShapes}
      seriesId={props.seriesId}
      characters={props.characters}
      initialMotionVectors={props.initialMotionVectors}
      initialCanvasLayerMode={props.initialCanvasLayerMode}
      maskTargetTake={props.maskTargetTake}
      onClose={props.onClose}
      onApplyBlockingToShot={props.onApplyBlockingToShot}
      onApplyMotionVectors={props.onApplyMotionVectors}
      onMaskInpaintCreated={props.onMaskInpaintCreated}
    />
  );
}

export default KeyframeCanvasModal;
