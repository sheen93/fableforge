'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { validateComfyEndpointUrl } from '@/lib/forge/comfy-bridge-protocol';
import { dispatchComfyStatusEvent } from '@/lib/storage/byok-vault';
import {
  DEFAULT_COMFY_ENDPOINT,
  readComfyEndpointUrl,
  writeComfyEndpointUrl,
} from '@/lib/storage/comfy-bridge-storage';
import type {
  ComfyEndpointValidationResult,
  ComfyGpuDeviceStat,
  ComfyLiveProgressState,
  ComfyOutputArtifact,
  ComfySystemStats,
} from '@/lib/types/phase7-comfy-xray.types';

export type ComfyConnectionStatus = 'idle' | 'connecting' | 'connected' | 'error';

export interface ComfyBridgeTestResult {
  ok: boolean;
  stats?: ComfySystemStats;
  checkpoints?: string[];
  error?: string;
}

export interface ComfyDispatchParams {
  endpointUrl?: string;
  patchedGraph: Record<string, unknown>;
  onArtifactReady?: (artifacts: ComfyOutputArtifact[]) => void;
}

export interface ComfyDispatchResult {
  ok: boolean;
  promptId?: string;
  error?: string;
}

export interface UseComfyLocalBridgeReturn {
  endpointUrl: string;
  setEndpointUrl: (nextUrl: string) => void;
  endpointValidation: ComfyEndpointValidationResult;
  connectionStatus: ComfyConnectionStatus;
  connectionError: string | null;
  systemStats: ComfySystemStats | null;
  availableCheckpoints: string[];
  progress: ComfyLiveProgressState;
  isBusy: boolean;
  testConnection: (overrideUrl?: string) => Promise<ComfyBridgeTestResult>;
  dispatchWorkflow: (params: ComfyDispatchParams) => Promise<ComfyDispatchResult>;
  interruptExecution: (overrideUrl?: string) => Promise<{ ok: boolean; error?: string }>;
  resetProgress: () => void;
}

const INITIAL_PROGRESS_STATE: ComfyLiveProgressState = {
  phase: 'idle',
  promptId: null,
  currentNodeId: null,
  currentNodeLabel: null,
  stepValue: 0,
  stepMax: 0,
  progressPct: 0,
  message: 'Ready to dispatch patched API workflow to local ComfyUI.',
  outputs: [],
  error: null,
};

const COMFY_CORS_LAUNCH_HINT =
  'python main.py --listen 127.0.0.1 --port 8188 --enable-cors-header https://fableforge-gamma.vercel.app';

interface ComfyWsEnvelope {
  type?: unknown;
  data?: unknown;
}

interface ComfyNodeDescriptor {
  class_type?: unknown;
  _meta?: { title?: unknown };
}

interface ComfyRawOutputItem {
  filename?: unknown;
  subfolder?: unknown;
  type?: unknown;
}

function isPlainRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function createClientUuid(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  return `ff-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
}

function createTimeoutSignal(ms: number): {
  signal: AbortSignal;
  cleanup: () => void;
} {
  if (typeof AbortSignal !== 'undefined' && typeof AbortSignal.timeout === 'function') {
    return {
      signal: AbortSignal.timeout(ms),
      cleanup: () => undefined,
    };
  }
  const controller = new AbortController();
  const timerId = setTimeout(() => {
    controller.abort();
  }, ms);
  return {
    signal: controller.signal,
    cleanup: () => clearTimeout(timerId),
  };
}

function formatGpuDeviceName(rawName: string): string {
  const trimmed = rawName.trim();
  if (!trimmed) return 'Local GPU';
  const strippedPrefix = trimmed.replace(/^cuda:\d+\s+/i, '');
  const strippedAllocator = strippedPrefix.replace(/\s*:\s*cudaMallocAsync$/i, '');
  return strippedAllocator.trim() || trimmed;
}

function parseComfySystemStats(payload: unknown): ComfySystemStats {
  const root = isPlainRecord(payload) ? payload : {};
  const systemObj = isPlainRecord(root.system) ? root.system : {};
  const rawVersion = systemObj.comfyui_version ?? systemObj.comfy_version;
  const comfyVersion =
    typeof rawVersion === 'string' && rawVersion.trim() ? rawVersion.trim() : null;

  const rawDevices = Array.isArray(root.devices) ? root.devices : [];
  const devices: ComfyGpuDeviceStat[] = [];

  for (let i = 0; i < rawDevices.length; i += 1) {
    const dev = rawDevices[i];
    if (!isPlainRecord(dev)) continue;
    const vramTotalBytes =
      typeof dev.vram_total === 'number' && Number.isFinite(dev.vram_total)
        ? Math.max(0, dev.vram_total)
        : 0;
    const vramFreeBytes =
      typeof dev.vram_free === 'number' && Number.isFinite(dev.vram_free)
        ? Math.max(0, dev.vram_free)
        : 0;
    devices.push({
      name:
        typeof dev.name === 'string' && dev.name.trim()
          ? formatGpuDeviceName(dev.name)
          : `GPU ${i}`,
      type: typeof dev.type === 'string' && dev.type.trim() ? dev.type.trim() : 'gpu',
      index:
        typeof dev.index === 'number' && Number.isFinite(dev.index) ? dev.index : i,
      vramTotalBytes,
      vramFreeBytes,
    });
  }

  const primary = devices[0] ?? null;
  const bytesPerGb = 1024 ** 3;
  return {
    comfyVersion,
    devices,
    primaryGpuName: primary ? primary.name : 'Local ComfyUI GPU',
    vramFreeGb: primary ? Number((primary.vramFreeBytes / bytesPerGb).toFixed(1)) : 0,
    vramTotalGb: primary ? Number((primary.vramTotalBytes / bytesPerGb).toFixed(1)) : 0,
  };
}

function parseCheckpointsFromObjectInfo(payload: unknown): string[] {
  if (!isPlainRecord(payload)) return [];
  const loaderObj = isPlainRecord(payload.CheckpointLoaderSimple)
    ? payload.CheckpointLoaderSimple
    : null;
  if (!loaderObj || !isPlainRecord(loaderObj.input)) return [];
  const required = isPlainRecord(loaderObj.input.required)
    ? loaderObj.input.required
    : null;
  if (!required) return [];

  const ckptField = required.ckpt_name;
  if (!Array.isArray(ckptField) || ckptField.length === 0) return [];

  const rawList = Array.isArray(ckptField[0]) ? ckptField[0] : ckptField;
  const seen = new Set<string>();
  const names: string[] = [];

  for (const item of rawList) {
    if (typeof item === 'string' && item.trim()) {
      const clean = item.trim();
      if (!seen.has(clean)) {
        seen.add(clean);
        names.push(clean);
      }
    }
  }

  return names.sort((a, b) => a.localeCompare(b));
}

function formatComfyFetchError(
  err: unknown,
  validation: ComfyEndpointValidationResult,
  actionLabel: string
): string {
  if (err instanceof DOMException && (err.name === 'TimeoutError' || err.name === 'AbortError')) {
    return `Timed out waiting for ComfyUI at ${validation.httpBaseUrl}. Ensure ComfyUI is running and listening on that port.`;
  }

  if (err instanceof TypeError) {
    const msg = err.message.toLowerCase();
    const looksLikeNetworkOrCors =
      msg.includes('failed to fetch') ||
      msg.includes('networkerror') ||
      msg.includes('load failed') ||
      msg.includes('fetch');

    if (looksLikeNetworkOrCors) {
      if (validation.isLoopback) {
        return `Browser blocked ${actionLabel} at ${validation.httpBaseUrl} (CORS policy or ComfyUI offline). Start ComfyUI with --enable-cors-header https://fableforge-gamma.vercel.app (${COMFY_CORS_LAUNCH_HINT}).`;
      }
      return `Unable to reach ComfyUI tunnel at ${validation.httpBaseUrl}. Verify the tunnel is live and allows CORS from https://fableforge-gamma.vercel.app.`;
    }
  }

  if (err instanceof Error && err.message.trim()) {
    return err.message.trim();
  }
  return `Unable to complete ${actionLabel} on ${validation.httpBaseUrl}.`;
}

function resolveGraphNodeLabel(
  graph: Record<string, unknown>,
  nodeId: string | null
): string | null {
  if (!nodeId) return null;
  const rawNode = graph[nodeId];
  if (!isPlainRecord(rawNode)) return `Node #${nodeId}`;
  const node = rawNode as ComfyNodeDescriptor;
  const metaTitle =
    isPlainRecord(node._meta) && typeof node._meta.title === 'string'
      ? node._meta.title.trim()
      : '';
  if (metaTitle) return metaTitle;
  const classType = typeof node.class_type === 'string' ? node.class_type.trim() : '';
  return classType || `Node #${nodeId}`;
}

function detectArtifactMediaKind(
  filename: string,
  bucket: 'images' | 'gifs' | 'videos'
): 'image' | 'video' {
  const lower = filename.toLowerCase();
  if (
    lower.endsWith('.mp4') ||
    lower.endsWith('.webm') ||
    lower.endsWith('.mov') ||
    lower.endsWith('.mkv') ||
    bucket === 'videos'
  ) {
    return 'video';
  }
  return 'image';
}

function extractArtifactsFromExecutedData(
  httpBaseUrl: string,
  data: Record<string, unknown>
): ComfyOutputArtifact[] {
  const output = isPlainRecord(data.output) ? data.output : null;
  if (!output) return [];

  const buckets: Array<{ key: 'images' | 'gifs' | 'videos'; items: unknown[] }> = [
    { key: 'images', items: Array.isArray(output.images) ? output.images : [] },
    { key: 'gifs', items: Array.isArray(output.gifs) ? output.gifs : [] },
    { key: 'videos', items: Array.isArray(output.videos) ? output.videos : [] },
  ];

  const artifacts: ComfyOutputArtifact[] = [];
  const seenUrls = new Set<string>();

  for (const bucket of buckets) {
    for (const rawItem of bucket.items) {
      if (!isPlainRecord(rawItem)) continue;
      const item = rawItem as ComfyRawOutputItem;
      const filename = typeof item.filename === 'string' ? item.filename.trim() : '';
      if (!filename) continue;
      const subfolder = typeof item.subfolder === 'string' ? item.subfolder.trim() : '';
      const type =
        typeof item.type === 'string' && item.type.trim() ? item.type.trim() : 'output';

      const params = new URLSearchParams({
        filename,
        subfolder,
        type,
      });
      const viewUrl = `${httpBaseUrl}/view?${params.toString()}`;
      if (seenUrls.has(viewUrl)) continue;
      seenUrls.add(viewUrl);

      artifacts.push({
        filename,
        subfolder,
        type,
        viewUrl,
        mediaKind: detectArtifactMediaKind(filename, bucket.key),
      });
    }
  }

  return artifacts;
}

async function parseComfyPromptError(response: Response): Promise<string> {
  try {
    const payload = (await response.json()) as unknown;
    if (!isPlainRecord(payload)) {
      return `ComfyUI rejected /prompt with HTTP ${response.status}.`;
    }
    const errObj = isPlainRecord(payload.error) ? payload.error : null;
    const baseMessage =
      errObj && typeof errObj.message === 'string' && errObj.message.trim()
        ? errObj.message.trim()
        : typeof payload.error === 'string' && payload.error.trim()
          ? payload.error.trim()
          : `ComfyUI rejected workflow with HTTP ${response.status}.`;

    const nodeErrors = isPlainRecord(payload.node_errors) ? payload.node_errors : null;
    if (nodeErrors) {
      const nodeEntries = Object.entries(nodeErrors);
      if (nodeEntries.length > 0) {
        const [firstNodeId, firstDetail] = nodeEntries[0];
        if (isPlainRecord(firstDetail) && Array.isArray(firstDetail.errors)) {
          const firstErr = firstDetail.errors[0];
          if (isPlainRecord(firstErr) && typeof firstErr.message === 'string') {
            return `${baseMessage} (Node #${firstNodeId}: ${firstErr.message})`;
          }
        }
        return `${baseMessage} (Node #${firstNodeId} validation error)`;
      }
    }
    return baseMessage;
  } catch (err) {
    console.warn('[useComfyLocalBridge] Failed parsing /prompt error response:', err);
    return `ComfyUI rejected workflow with HTTP ${response.status}.`;
  }
}

export function useComfyLocalBridge(): UseComfyLocalBridgeReturn {
  const [endpointUrl, setEndpointUrlState] = useState<string>(DEFAULT_COMFY_ENDPOINT);
  const [connectionStatus, setConnectionStatus] =
    useState<ComfyConnectionStatus>('idle');
  const [connectionError, setConnectionError] = useState<string | null>(null);
  const [systemStats, setSystemStats] = useState<ComfySystemStats | null>(null);
  const [availableCheckpoints, setAvailableCheckpoints] = useState<string[]>([]);
  const [progress, setProgress] = useState<ComfyLiveProgressState>(
    INITIAL_PROGRESS_STATE
  );

  const mountedRef = useRef(true);
  const wsRef = useRef<WebSocket | null>(null);
  const openTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const activePromptIdRef = useRef<string | null>(null);
  const activeGraphRef = useRef<Record<string, unknown>>({});
  const outputsCountRef = useRef(0);
  const phaseRef = useRef(progress.phase);
  phaseRef.current = progress.phase;

  const closeActiveSocket = useCallback(() => {
    if (openTimerRef.current !== null) {
      clearTimeout(openTimerRef.current);
      openTimerRef.current = null;
    }
    const socket = wsRef.current;
    if (!socket) return;
    wsRef.current = null;
    socket.onopen = null;
    socket.onmessage = null;
    socket.onerror = null;
    socket.onclose = null;
    try {
      if (
        socket.readyState === WebSocket.OPEN ||
        socket.readyState === WebSocket.CONNECTING
      ) {
        socket.close(1000, 'Bridge closed');
      }
    } catch (err) {
      console.warn('[useComfyLocalBridge] Error closing WebSocket:', err);
    }
  }, []);

  useEffect(() => {
    mountedRef.current = true;
    const saved = readComfyEndpointUrl();
    setEndpointUrlState(saved);
    return () => {
      mountedRef.current = false;
      closeActiveSocket();
    };
  }, [closeActiveSocket]);

  const setEndpointUrl = useCallback((nextUrl: string) => {
    setEndpointUrlState(nextUrl);
    writeComfyEndpointUrl(nextUrl);
  }, []);

  const endpointValidation = useMemo(
    () => validateComfyEndpointUrl(endpointUrl),
    [endpointUrl]
  );

  const testConnection = useCallback(
    async (overrideUrl?: string): Promise<ComfyBridgeTestResult> => {
      const targetRaw = overrideUrl ?? endpointUrl;
      const validation = validateComfyEndpointUrl(targetRaw);

      if (!validation.valid) {
        const message = validation.error ?? 'Invalid ComfyUI endpoint URL.';
        if (mountedRef.current) {
          setConnectionStatus('error');
          setConnectionError(message);
        }
        return { ok: false, error: message };
      }

      writeComfyEndpointUrl(validation.httpBaseUrl);
      if (mountedRef.current) {
        setEndpointUrlState(validation.httpBaseUrl);
        setConnectionStatus('connecting');
        setConnectionError(null);
      }

      const timeoutHandle = createTimeoutSignal(4500);
      try {
        const statsResponse = await fetch(`${validation.httpBaseUrl}/system_stats`, {
          method: 'GET',
          signal: timeoutHandle.signal,
        });

        if (!statsResponse.ok) {
          const httpError = `ComfyUI returned HTTP ${statsResponse.status} on /system_stats.`;
          dispatchComfyStatusEvent({
            connected: false,
            endpointUrl: validation.httpBaseUrl,
          });
          if (mountedRef.current) {
            setConnectionStatus('error');
            setConnectionError(httpError);
          }
          return { ok: false, error: httpError };
        }

        const statsJson = (await statsResponse.json()) as unknown;
        const parsedStats = parseComfySystemStats(statsJson);

        let checkpoints: string[] = [];
        const ckptTimeout = createTimeoutSignal(4500);
        try {
          const ckptResponse = await fetch(
            `${validation.httpBaseUrl}/object_info/CheckpointLoaderSimple`,
            {
              method: 'GET',
              signal: ckptTimeout.signal,
            }
          );
          if (ckptResponse.ok) {
            const ckptJson = (await ckptResponse.json()) as unknown;
            checkpoints = parseCheckpointsFromObjectInfo(ckptJson);
          }
        } catch (ckptErr) {
          console.warn(
            '[useComfyLocalBridge] Optional CheckpointLoaderSimple query skipped:',
            ckptErr
          );
        } finally {
          ckptTimeout.cleanup();
        }

        dispatchComfyStatusEvent({
          connected: true,
          endpointUrl: validation.httpBaseUrl,
          primaryGpuName: parsedStats.primaryGpuName,
          vramFreeGb: parsedStats.vramFreeGb,
          vramTotalGb: parsedStats.vramTotalGb,
        });

        if (mountedRef.current) {
          setSystemStats(parsedStats);
          setAvailableCheckpoints(checkpoints);
          setConnectionStatus('connected');
          setConnectionError(null);
        }

        return { ok: true, stats: parsedStats, checkpoints };
      } catch (err) {
        const formatted = formatComfyFetchError(
          err,
          validation,
          'GET /system_stats'
        );
        dispatchComfyStatusEvent({
          connected: false,
          endpointUrl: validation.httpBaseUrl,
        });
        if (mountedRef.current) {
          setConnectionStatus('error');
          setConnectionError(formatted);
        }
        return { ok: false, error: formatted };
      } finally {
        timeoutHandle.cleanup();
      }
    },
    [endpointUrl]
  );

  const dispatchWorkflow = useCallback(
    async ({
      endpointUrl: overrideUrl,
      patchedGraph,
      onArtifactReady,
    }: ComfyDispatchParams): Promise<ComfyDispatchResult> => {
      const targetRaw = overrideUrl ?? endpointUrl;
      const validation = validateComfyEndpointUrl(targetRaw);

      if (!validation.valid) {
        const message = validation.error ?? 'Invalid ComfyUI endpoint URL.';
        if (mountedRef.current) {
          setProgress({
            ...INITIAL_PROGRESS_STATE,
            phase: 'error',
            message,
            error: message,
          });
        }
        return { ok: false, error: message };
      }

      writeComfyEndpointUrl(validation.httpBaseUrl);
      closeActiveSocket();
      activePromptIdRef.current = null;
      activeGraphRef.current = patchedGraph;
      outputsCountRef.current = 0;

      if (mountedRef.current) {
        setEndpointUrlState(validation.httpBaseUrl);
        setProgress({
          ...INITIAL_PROGRESS_STATE,
          phase: 'connecting',
          message: `Connecting WebSocket to ${validation.wsBaseUrl}...`,
        });
      }

      const clientId = createClientUuid();
      const wsEndpoint = `${validation.wsBaseUrl}/ws?clientId=${encodeURIComponent(clientId)}`;
      let socket: WebSocket;
      try {
        socket = new WebSocket(wsEndpoint);
      } catch (err) {
        const message = formatComfyFetchError(err, validation, 'WebSocket connection');
        if (mountedRef.current) {
          setProgress({
            ...INITIAL_PROGRESS_STATE,
            phase: 'error',
            message,
            error: message,
          });
        }
        return { ok: false, error: message };
      }

      wsRef.current = socket;

      const bufferedMessages: ComfyWsEnvelope[] = [];
      let promptIdResolved = false;

      const processWsEnvelope = (envelope: ComfyWsEnvelope) => {
        if (!mountedRef.current) return;
        const type = typeof envelope.type === 'string' ? envelope.type : '';
        const data = isPlainRecord(envelope.data) ? envelope.data : {};
        const msgPromptId =
          typeof data.prompt_id === 'string' ? data.prompt_id : null;

        if (
          msgPromptId &&
          activePromptIdRef.current &&
          msgPromptId !== activePromptIdRef.current
        ) {
          return;
        }

        if (type === 'status') {
          const statusObj = isPlainRecord(data.status) ? data.status : null;
          const execInfo =
            statusObj && isPlainRecord(statusObj.exec_info)
              ? statusObj.exec_info
              : null;
          const remaining =
            execInfo && typeof execInfo.queue_remaining === 'number'
              ? execInfo.queue_remaining
              : null;

          if (remaining !== null) {
            setProgress((prev) =>
              prev.phase === 'queued'
                ? {
                    ...prev,
                    message:
                      remaining > 0
                        ? `Queued on local GPU (${remaining} job${remaining === 1 ? '' : 's'} ahead)...`
                        : 'Preparing local GPU execution...',
                  }
                : prev
            );
          }
          return;
        }

        if (type === 'execution_start') {
          setProgress((prev) => ({
            ...prev,
            phase: 'executing',
            message: 'Execution started on local ComfyUI GPU...',
          }));
          return;
        }

        if (type === 'executing') {
          const rawNode = data.node;
          if (rawNode === null || rawNode === undefined) {
            const count = outputsCountRef.current;
            setProgress((prev) => ({
              ...prev,
              phase: 'completed',
              currentNodeId: null,
              currentNodeLabel: null,
              progressPct: 100,
              message:
                count > 0
                  ? `Completed (${count} local output${count === 1 ? '' : 's'} ready).`
                  : 'Workflow execution finished on local GPU.',
            }));
            closeActiveSocket();
            return;
          }

          const nodeId = String(rawNode);
          const label = resolveGraphNodeLabel(activeGraphRef.current, nodeId);
          setProgress((prev) => ({
            ...prev,
            phase: 'executing',
            currentNodeId: nodeId,
            currentNodeLabel: label,
            message: label ? `Running ${label} (Node #${nodeId})...` : `Running Node #${nodeId}...`,
          }));
          return;
        }

        if (type === 'progress') {
          const value =
            typeof data.value === 'number' && Number.isFinite(data.value)
              ? data.value
              : 0;
          const max =
            typeof data.max === 'number' && Number.isFinite(data.max)
              ? data.max
              : 0;
          const nodeId =
            typeof data.node === 'string' || typeof data.node === 'number'
              ? String(data.node)
              : null;
          const pct = max > 0 ? Math.min(100, Math.round((value / max) * 100)) : 0;

          setProgress((prev) => {
            const activeNodeId = nodeId ?? prev.currentNodeId;
            const activeLabel =
              resolveGraphNodeLabel(activeGraphRef.current, activeNodeId) ??
              prev.currentNodeLabel;
            return {
              ...prev,
              phase: 'executing',
              currentNodeId: activeNodeId,
              currentNodeLabel: activeLabel,
              stepValue: value,
              stepMax: max,
              progressPct: pct,
              message: `Step ${value} / ${max}${activeLabel ? ` · ${activeLabel}` : ''}`,
            };
          });
          return;
        }

        if (type === 'executed') {
          const newArtifacts = extractArtifactsFromExecutedData(
            validation.httpBaseUrl,
            data
          );
          if (newArtifacts.length === 0) return;

          setProgress((prev) => {
            const existingUrls = new Set(prev.outputs.map((a) => a.viewUrl));
            const merged = [...prev.outputs];
            for (const artifact of newArtifacts) {
              if (!existingUrls.has(artifact.viewUrl)) {
                existingUrls.add(artifact.viewUrl);
                merged.push(artifact);
              }
            }
            outputsCountRef.current = merged.length;
            return {
              ...prev,
              outputs: merged,
            };
          });

          if (onArtifactReady) {
            try {
              onArtifactReady(newArtifacts);
            } catch (cbErr) {
              console.warn('[useComfyLocalBridge] onArtifactReady callback error:', cbErr);
            }
          }
          return;
        }

        if (type === 'execution_error') {
          const exceptionMsg =
            typeof data.exception_message === 'string' && data.exception_message.trim()
              ? data.exception_message.trim()
              : typeof data.exception_type === 'string' && data.exception_type.trim()
                ? data.exception_type.trim()
                : 'ComfyUI execution error.';
          const nodeType =
            typeof data.node_type === 'string' && data.node_type.trim()
              ? data.node_type.trim()
              : null;
          const nodeId =
            typeof data.node_id === 'string' || typeof data.node_id === 'number'
              ? String(data.node_id)
              : null;
          const fullError = nodeType
            ? `${nodeType}${nodeId ? ` (#${nodeId})` : ''}: ${exceptionMsg}`
            : exceptionMsg;

          setProgress((prev) => ({
            ...prev,
            phase: 'error',
            message: fullError,
            error: fullError,
          }));
          closeActiveSocket();
          return;
        }

        if (type === 'execution_interrupted') {
          setProgress((prev) => ({
            ...prev,
            phase: 'interrupted',
            message: 'Execution interrupted on local ComfyUI.',
          }));
          closeActiveSocket();
        }
      };

      socket.onmessage = (event: MessageEvent) => {
        if (typeof event.data !== 'string') {
          // Binary latent preview frames are non-JSON; ignore cleanly.
          return;
        }
        let parsed: ComfyWsEnvelope;
        try {
          parsed = JSON.parse(event.data) as ComfyWsEnvelope;
        } catch (parseErr) {
          console.warn('[useComfyLocalBridge] Non-JSON WebSocket frame ignored:', parseErr);
          return;
        }
        if (!promptIdResolved) {
          bufferedMessages.push(parsed);
          return;
        }
        processWsEnvelope(parsed);
      };

      socket.onclose = () => {
        if (!mountedRef.current) return;
        const currentPhase = phaseRef.current;
        if (
          currentPhase === 'queued' ||
          currentPhase === 'executing' ||
          currentPhase === 'connecting'
        ) {
          setProgress((prev) => ({
            ...prev,
            phase: prev.outputs.length > 0 ? 'completed' : 'interrupted',
            message:
              prev.outputs.length > 0
                ? 'Render finished and WebSocket closed.'
                : 'ComfyUI WebSocket connection closed before completion.',
          }));
        }
        if (wsRef.current === socket) {
          wsRef.current = null;
        }
      };

      // Wait cleanly for WS open (6000ms guard) before POST /prompt
      const wsOpenPromise = new Promise<{ ok: true } | { ok: false; error: string }>(
        (resolve) => {
          let settled = false;
          const openTimer = setTimeout(() => {
            openTimerRef.current = null;
            if (settled) return;
            settled = true;
            resolve({
              ok: false,
              error: validation.isLoopback
                ? `Timed out opening WebSocket to ${validation.wsBaseUrl}. Launch ComfyUI with --enable-cors-header https://fableforge-gamma.vercel.app (${COMFY_CORS_LAUNCH_HINT}).`
                : `Timed out opening WebSocket to ${validation.wsBaseUrl}.`,
            });
          }, 6000);
          openTimerRef.current = openTimer;

          socket.onopen = () => {
            if (settled) return;
            settled = true;
            clearTimeout(openTimer);
            if (openTimerRef.current === openTimer) openTimerRef.current = null;
            resolve({ ok: true });
          };

          socket.onerror = () => {
            if (settled) return;
            settled = true;
            clearTimeout(openTimer);
            if (openTimerRef.current === openTimer) openTimerRef.current = null;
            resolve({
              ok: false,
              error: validation.isLoopback
                ? `WebSocket handshake refused at ${validation.wsBaseUrl}. Ensure ComfyUI is running with --enable-cors-header https://fableforge-gamma.vercel.app.`
                : `WebSocket handshake failed at ${validation.wsBaseUrl}.`,
            });
          };
        }
      );

      const openOutcome = await wsOpenPromise;
      if (!openOutcome.ok) {
        closeActiveSocket();
        if (mountedRef.current) {
          setProgress({
            ...INITIAL_PROGRESS_STATE,
            phase: 'error',
            message: openOutcome.error,
            error: openOutcome.error,
          });
        }
        return { ok: false, error: openOutcome.error };
      }

      if (wsRef.current !== socket) {
        return { ok: false, error: 'Dispatch cancelled before prompt submission.' };
      }

      socket.onerror = () => {
        if (!mountedRef.current) return;
        setProgress((prev) => ({
          ...prev,
          phase: 'error',
          message: 'ComfyUI WebSocket stream encountered a network error.',
          error: 'ComfyUI WebSocket stream encountered a network error.',
        }));
        closeActiveSocket();
      };

      const postTimeout = createTimeoutSignal(10000);
      try {
        const promptResponse = await fetch(`${validation.httpBaseUrl}/prompt`, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
          },
          body: JSON.stringify({
            prompt: patchedGraph,
            client_id: clientId,
          }),
          signal: postTimeout.signal,
        });

        if (!promptResponse.ok) {
          const errMessage = await parseComfyPromptError(promptResponse);
          closeActiveSocket();
          if (mountedRef.current) {
            setProgress({
              ...INITIAL_PROGRESS_STATE,
              phase: 'error',
              message: errMessage,
              error: errMessage,
            });
          }
          return { ok: false, error: errMessage };
        }

        const promptJson = (await promptResponse.json()) as unknown;
        const promptId =
          isPlainRecord(promptJson) && typeof promptJson.prompt_id === 'string'
            ? promptJson.prompt_id
            : createClientUuid();

        activePromptIdRef.current = promptId;
        promptIdResolved = true;

        if (mountedRef.current) {
          setProgress((prev) => ({
            ...prev,
            phase: 'queued',
            promptId,
            message: `Queued on local ComfyUI (${promptId.slice(0, 8)})...`,
            error: null,
          }));
        }

        for (const buffered of bufferedMessages) {
          processWsEnvelope(buffered);
        }

        return { ok: true, promptId };
      } catch (err) {
        closeActiveSocket();
        const message = formatComfyFetchError(err, validation, 'POST /prompt');
        if (mountedRef.current) {
          setProgress({
            ...INITIAL_PROGRESS_STATE,
            phase: 'error',
            message,
            error: message,
          });
        }
        return { ok: false, error: message };
      } finally {
        postTimeout.cleanup();
      }
    },
    [closeActiveSocket, endpointUrl]
  );

  const interruptExecution = useCallback(
    async (overrideUrl?: string): Promise<{ ok: boolean; error?: string }> => {
      const targetRaw = overrideUrl ?? endpointUrl;
      const validation = validateComfyEndpointUrl(targetRaw);
      if (!validation.valid) {
        return { ok: false, error: validation.error ?? 'Invalid ComfyUI URL.' };
      }

      const timeoutHandle = createTimeoutSignal(4000);
      try {
        const response = await fetch(`${validation.httpBaseUrl}/interrupt`, {
          method: 'POST',
          signal: timeoutHandle.signal,
        });
        closeActiveSocket();

        if (!response.ok) {
          const message = `ComfyUI /interrupt returned HTTP ${response.status}.`;
          return { ok: false, error: message };
        }

        if (mountedRef.current) {
          setProgress((prev) => ({
            ...prev,
            phase: 'interrupted',
            message: 'Interrupted local ComfyUI execution.',
          }));
        }
        return { ok: true };
      } catch (err) {
        closeActiveSocket();
        const message = formatComfyFetchError(err, validation, 'POST /interrupt');
        if (mountedRef.current) {
          setProgress((prev) => ({
            ...prev,
            phase: 'interrupted',
            message,
          }));
        }
        return { ok: false, error: message };
      } finally {
        timeoutHandle.cleanup();
      }
    },
    [closeActiveSocket, endpointUrl]
  );

  const resetProgress = useCallback(() => {
    closeActiveSocket();
    activePromptIdRef.current = null;
    outputsCountRef.current = 0;
    if (mountedRef.current) {
      setProgress(INITIAL_PROGRESS_STATE);
    }
  }, [closeActiveSocket]);

  const isBusy =
    progress.phase === 'connecting' ||
    progress.phase === 'queued' ||
    progress.phase === 'executing';

  return {
    endpointUrl,
    setEndpointUrl,
    endpointValidation,
    connectionStatus,
    connectionError,
    systemStats,
    availableCheckpoints,
    progress,
    isBusy,
    testConnection,
    dispatchWorkflow,
    interruptExecution,
    resetProgress,
  };
}
