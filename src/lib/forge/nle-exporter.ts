import {
  computeEffectiveShotDuration,
  LOOK_PRESET_MAP,
  ROOM_TONE_PRESETS,
} from '@/lib/forge/finishing-look-engine';
import type { AspectRatio } from '@/lib/types/database.types';
import type {
  ForgeEpisodePlan,
  ForgeShotCard,
} from '@/lib/types/phase5-episodic-forge.types';
import type {
  ForgeShotTake,
  SequenceBeatTimecode,
} from '@/lib/types/phase6-odin-bridge.types';
import type {
  FinishingFps,
  ForgeFinishingProfile,
  NleExportArtifact,
  ShotEditDecision,
} from '@/lib/types/phase8-finishing-nle.types';
import { isSafeExternalHttpUrl } from '@/lib/video/providers';

export interface NleExportInput {
  seriesTitle: string;
  seriesSlug: string;
  episodePlan: ForgeEpisodePlan;
  shots: ForgeShotCard[];
  takes: ForgeShotTake[];
  finishing: ForgeFinishingProfile;
}

export function escapeXml(raw: string): string {
  return raw
    .replace(/[\x00-\x08\x0B\x0C\x0E-\x1F]/g, '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

function sanitizeEdlLine(raw: string): string {
  return raw.replace(/[\r\n\x00-\x1F]+/g, ' ').replace(/\s+/g, ' ').trim();
}

export function formatSmpteTimecode(
  totalFramesInput: number,
  fps: FinishingFps
): string {
  const finiteFrames = Number.isFinite(totalFramesInput) ? totalFramesInput : 0;
  const safeFrames = Math.max(0, Math.round(finiteFrames));
  const rate = fps;
  const frames = safeFrames % rate;
  const totalSeconds = Math.floor(safeFrames / rate);
  const seconds = totalSeconds % 60;
  const totalMinutes = Math.floor(totalSeconds / 60);
  const minutes = totalMinutes % 60;
  const hours = Math.floor(totalMinutes / 60);
  const pad = (val: number) => String(val).padStart(2, '0');
  return `${pad(hours)}:${pad(minutes)}:${pad(seconds)}:${pad(frames)}`;
}

function resolveSequenceDimensions(ratio: AspectRatio): {
  width: number;
  height: number;
} {
  switch (ratio) {
    case '2.35:1':
      return { width: 1920, height: 816 };
    case '4:3':
      return { width: 1440, height: 1080 };
    case '9:16':
      return { width: 1080, height: 1920 };
    case '1:1':
      return { width: 1080, height: 1080 };
    case '16:9':
    default:
      return { width: 1920, height: 1080 };
  }
}

function resolveShotMediaReference(
  shot: ForgeShotCard,
  takesForShot: ForgeShotTake[]
): { targetUrl: string; clipName: string; winningTakeId: string | null } {
  const winningTake =
    takesForShot.find((t) => t.is_winning_take) ?? takesForShot[0] ?? null;

  let targetUrl = '';
  if (winningTake) {
    if (isSafeExternalHttpUrl(winningTake.preview_video_url)) {
      targetUrl = winningTake.preview_video_url!;
    } else if (winningTake.embed_provider && winningTake.embed_external_id) {
      if (winningTake.embed_provider === 'youtube') {
        targetUrl = `https://www.youtube.com/watch?v=${encodeURIComponent(
          winningTake.embed_external_id
        )}`;
      } else if (winningTake.embed_provider === 'vimeo') {
        targetUrl = `https://vimeo.com/${encodeURIComponent(
          winningTake.embed_external_id
        )}`;
      } else {
        targetUrl = `fableforge://bunny/${encodeURIComponent(
          winningTake.embed_external_id
        )}`;
      }
    }
  }

  if (!targetUrl && isSafeExternalHttpUrl(shot.first_frame_url)) {
    targetUrl = shot.first_frame_url!;
  }

  if (!targetUrl) {
    targetUrl = `file:///FableForge_Media/Shot_${String(shot.shot_number).padStart(2, '0')}.mov`;
  }

  const cleanSlug = (shot.scene_slugline || `Shot_${shot.shot_number}`)
    .replace(/[^a-zA-Z0-9_-]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, 28);

  return {
    targetUrl,
    clipName: `S${shot.shot_number.toString().padStart(2, '0')}_${cleanSlug || 'Clip'}`,
    winningTakeId: winningTake?.id ?? null,
  };
}

interface ResolvedTimelineItem {
  shot: ForgeShotCard;
  decision: ShotEditDecision | null;
  effectiveSeconds: number;
  trimInSeconds: number;
  jlOffsetSeconds: number;
  mediaUrl: string;
  clipName: string;
  winningTakeId: string | null;
  vStartFrames: number;
  vEndFrames: number;
  durationFrames: number;
  sourceFrames: number;
  trimInFrames: number;
  isSequenceMasterSpine?: boolean;
  beatTimecodes?: SequenceBeatTimecode[];
}

function sanitizeBeatTimecodes(raw: unknown): SequenceBeatTimecode[] {
  if (!Array.isArray(raw)) return [];
  const valid: SequenceBeatTimecode[] = [];
  for (const entry of raw) {
    if (!entry || typeof entry !== 'object' || Array.isArray(entry)) continue;
    const rec = entry as Partial<SequenceBeatTimecode>;
    const startSec = Number(rec.startSec);
    const endSec = Number(rec.endSec);
    const shotNumber = Number(rec.shotNumber);
    if (
      !Number.isFinite(startSec) ||
      !Number.isFinite(endSec) ||
      startSec < 0 ||
      endSec <= startSec ||
      !Number.isFinite(shotNumber)
    ) {
      continue;
    }
    valid.push({
      shotId: typeof rec.shotId === 'string' ? rec.shotId : '',
      shotNumber: Math.max(1, Math.round(shotNumber)),
      startSec: Number(startSec.toFixed(2)),
      endSec: Number(endSec.toFixed(2)),
      durationSec: Number(
        (
          Number.isFinite(Number(rec.durationSec)) && Number(rec.durationSec) > 0
            ? Number(rec.durationSec)
            : endSec - startSec
        ).toFixed(2)
      ),
      beatRole: rec.beatRole ?? 'standard',
      ...(typeof rec.characterCode === 'string' && rec.characterCode.trim()
        ? { characterCode: rec.characterCode.trim() }
        : {}),
    });
  }
  return valid.sort((a, b) => a.startSec - b.startSec || a.shotNumber - b.shotNumber);
}

function resolveMasterSpineTimelineItem(
  input: NleExportInput
): ResolvedTimelineItem | null {
  const ordered = [...input.shots].sort((a, b) => a.shot_number - b.shot_number);
  const shot01 = ordered.find((s) => s.shot_number === 1) ?? ordered[0] ?? null;
  if (!shot01) return null;

  const shot01Takes = input.takes.filter((t) => t.shot_card_id === shot01.id);
  const masterTake = shot01Takes.find(
    (t) => t.is_winning_take && t.is_sequence_master_take === true
  );
  if (!masterTake) return null;

  const fps = input.finishing.fps;
  const beatTimecodes = sanitizeBeatTimecodes(masterTake.beat_timecodes_json);
  const lastBeatEnd =
    beatTimecodes.length > 0
      ? Math.max(...beatTimecodes.map((b) => b.endSec))
      : 0;
  const fallbackShotsSum = ordered.reduce((sum, s) => {
    const dur =
      typeof s.duration_seconds === 'number' &&
      Number.isFinite(s.duration_seconds) &&
      s.duration_seconds > 0
        ? s.duration_seconds
        : 4;
    return sum + dur;
  }, 0);
  const rawSourceSeconds =
    typeof masterTake.duration_seconds === 'number' &&
    Number.isFinite(masterTake.duration_seconds) &&
    masterTake.duration_seconds > 0
      ? masterTake.duration_seconds
      : lastBeatEnd > 0
        ? lastBeatEnd
        : Math.max(0.5, fallbackShotsSum);

  const sourceFrames = Math.max(1, Math.round(rawSourceSeconds * fps));
  const decision = input.finishing.shot_edit_decisions[shot01.id] ?? null;
  const rawTrimIn =
    typeof decision?.trimInSeconds === 'number' && Number.isFinite(decision.trimInSeconds)
      ? Math.max(0, decision.trimInSeconds)
      : 0;
  const rawTrimOut =
    typeof decision?.trimOutSeconds === 'number' && Number.isFinite(decision.trimOutSeconds)
      ? Math.max(0, decision.trimOutSeconds)
      : 0;

  const trimInFrames = Math.max(
    0,
    Math.min(sourceFrames - 1, Math.round(rawTrimIn * fps))
  );
  const trimOutFrames = Math.max(
    0,
    Math.min(sourceFrames - trimInFrames - 1, Math.round(rawTrimOut * fps))
  );
  const durationFrames = Math.max(1, sourceFrames - trimInFrames - trimOutFrames);
  const effectiveSeconds = Number((durationFrames / fps).toFixed(2));
  const trimInSeconds = Number((trimInFrames / fps).toFixed(2));
  const media = resolveShotMediaReference(shot01, [masterTake]);

  return {
    shot: shot01,
    decision,
    effectiveSeconds,
    trimInSeconds,
    jlOffsetSeconds: 0,
    mediaUrl: media.targetUrl,
    clipName: `${media.clipName}_MasterSpine`,
    winningTakeId: masterTake.id,
    vStartFrames: 0,
    vEndFrames: durationFrames,
    durationFrames,
    sourceFrames,
    trimInFrames,
    isSequenceMasterSpine: true,
    beatTimecodes,
  };
}

function buildResolvedTimelineShots(input: NleExportInput): ResolvedTimelineItem[] {
  const masterSpine = resolveMasterSpineTimelineItem(input);
  if (masterSpine) {
    return [masterSpine];
  }

  const fps = input.finishing.fps;
  const ordered = [...input.shots].sort((a, b) => a.shot_number - b.shot_number);
  const takesByShotId = new Map<string, ForgeShotTake[]>();
  for (const take of input.takes) {
    if (!take.shot_card_id) continue;
    const list = takesByShotId.get(take.shot_card_id) ?? [];
    list.push(take);
    takesByShotId.set(take.shot_card_id, list);
  }

  let cursorFrames = 0;
  return ordered.map((shot) => {
    const decision = input.finishing.shot_edit_decisions[shot.id] ?? null;
    const rawSourceSeconds =
      typeof shot.duration_seconds === 'number' &&
      Number.isFinite(shot.duration_seconds) &&
      shot.duration_seconds > 0
        ? shot.duration_seconds
        : 4;
    const sourceFrames = Math.max(1, Math.round(rawSourceSeconds * fps));
    const effectiveSeconds = computeEffectiveShotDuration(
      { duration_seconds: rawSourceSeconds },
      decision
    );
    const rawTrimIn =
      typeof decision?.trimInSeconds === 'number' &&
      Number.isFinite(decision.trimInSeconds)
        ? Math.max(0, decision.trimInSeconds)
        : 0;
    const rawJlOffset =
      typeof decision?.jlAudioOffsetSeconds === 'number' &&
      Number.isFinite(decision.jlAudioOffsetSeconds)
        ? decision.jlAudioOffsetSeconds
        : 0;
    const jlOffsetSeconds = Math.min(3, Math.max(-3, rawJlOffset));
    const durationFrames = Math.max(
      1,
      Math.min(sourceFrames, Math.round(effectiveSeconds * fps))
    );
    const trimInFrames = Math.max(
      0,
      Math.min(sourceFrames - durationFrames, Math.round(rawTrimIn * fps))
    );
    const trimInSeconds = Number((trimInFrames / fps).toFixed(2));
    const media = resolveShotMediaReference(shot, takesByShotId.get(shot.id) ?? []);

    const vStartFrames = cursorFrames;
    const vEndFrames = cursorFrames + durationFrames;
    cursorFrames = vEndFrames;

    return {
      shot,
      decision,
      effectiveSeconds,
      trimInSeconds,
      jlOffsetSeconds,
      mediaUrl: media.targetUrl,
      clipName: media.clipName,
      winningTakeId: media.winningTakeId,
      vStartFrames,
      vEndFrames,
      durationFrames,
      sourceFrames,
      trimInFrames,
    };
  });
}

function buildSafeBaseFilename(seriesSlug: string, episodePlan: ForgeEpisodePlan): string {
  const safeSlug = (seriesSlug || 'fableforge-series')
    .toLowerCase()
    .replace(/[^a-z0-9-]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 40);
  return `${safeSlug || 'fableforge'}-S${episodePlan.season_number}E${episodePlan.episode_number}`;
}

export function exportEpisodeToOpenTimelineIO(
  input: NleExportInput
): NleExportArtifact {
  const fps = input.finishing.fps;
  const resolved = buildResolvedTimelineShots(input);
  const totalFrames = resolved.reduce((sum, item) => sum + item.durationFrames, 0);
  const totalSeconds = Number((totalFrames / fps).toFixed(2));
  const lookMeta =
    LOOK_PRESET_MAP[input.finishing.look_preset_slug] ?? LOOK_PRESET_MAP.kodak_2383_print;
  const toneMeta =
    ROOM_TONE_PRESETS.find((r) => r.slug === input.finishing.room_tone_preset) ??
    ROOM_TONE_PRESETS[0];

  const v1Children = resolved.map((item) => ({
    OTIO_SCHEMA: 'Clip.2',
    name: `${item.clipName} (${item.shot.target_model})`,
    source_range: {
      OTIO_SCHEMA: 'TimeRange.1',
      start_time: {
        OTIO_SCHEMA: 'RationalTime.1',
        value: item.trimInFrames,
        rate: fps,
      },
      duration: {
        OTIO_SCHEMA: 'RationalTime.1',
        value: item.durationFrames,
        rate: fps,
      },
    },
    media_reference: {
      OTIO_SCHEMA: 'ExternalReference.1',
      target_url: item.mediaUrl,
      available_range: {
        OTIO_SCHEMA: 'TimeRange.1',
        start_time: { OTIO_SCHEMA: 'RationalTime.1', value: 0, rate: fps },
        duration: {
          OTIO_SCHEMA: 'RationalTime.1',
          value: Math.max(item.trimInFrames + item.durationFrames, item.sourceFrames),
          rate: fps,
        },
      },
    },
    markers: item.isSequenceMasterSpine && (item.beatTimecodes?.length ?? 0) > 0
      ? (item.beatTimecodes ?? []).map((beat) => {
          const rawStartFrame = Math.round(beat.startSec * fps) - item.trimInFrames;
          const clampedStartFrame = Math.max(
            0,
            Math.min(item.durationFrames, rawStartFrame)
          );
          const beatEndFrame = Math.max(
            clampedStartFrame,
            Math.min(item.durationFrames, Math.round(beat.endSec * fps) - item.trimInFrames)
          );
          const charTag = beat.characterCode ? ` · ${beat.characterCode}` : '';
          return {
            OTIO_SCHEMA: 'Marker.2',
            name: `Sh.${String(beat.shotNumber).padStart(2, '0')} · ${beat.beatRole}${charTag}`,
            color: beat.beatRole === 'impact_apex' ? 'RED' : 'ORANGE',
            marked_range: {
              OTIO_SCHEMA: 'TimeRange.1',
              start_time: {
                OTIO_SCHEMA: 'RationalTime.1',
                value: clampedStartFrame,
                rate: fps,
              },
              duration: { OTIO_SCHEMA: 'RationalTime.1', value: 1, rate: fps },
            },
            metadata: {
              fableforge: {
                shot_id: beat.shotId,
                shot_number: beat.shotNumber,
                beat_role: beat.beatRole,
                start_sec: beat.startSec,
                end_sec: beat.endSec,
                duration_sec: beat.durationSec,
                beat_end_frame: beatEndFrame,
                ...(beat.characterCode ? { character_code: beat.characterCode } : {}),
              },
            },
          };
        })
      : item.decision?.transition
        ? [
            {
              OTIO_SCHEMA: 'Marker.2',
              name: `${item.decision.transition.toUpperCase()} · ${item.shot.shot_type}`,
              color: 'RED',
              marked_range: {
                OTIO_SCHEMA: 'TimeRange.1',
                start_time: { OTIO_SCHEMA: 'RationalTime.1', value: 0, rate: fps },
                duration: { OTIO_SCHEMA: 'RationalTime.1', value: 1, rate: fps },
              },
            },
          ]
        : [],
    metadata: {
      fableforge: {
        shot_number: item.shot.shot_number,
        target_model: item.shot.target_model,
        seed_used: item.shot.seed_used,
        winning_take_id: item.winningTakeId,
        look_preset_slug: input.finishing.look_preset_slug,
        lut_parameters: input.finishing.lut_parameters,
        human_craft_note: item.shot.human_craft_note,
        ...(item.isSequenceMasterSpine
          ? {
              is_sequence_master_spine: true,
              beat_timecodes: item.beatTimecodes ?? [],
            }
          : {}),
      },
    },
  }));

  // Build A1 dialogue lane honoring J/L-cut offsets without cumulative drift.
  // Any clip that overlaps the previous clip on A1 routes to A1_Dialogue_Overlap at its exact desiredStart frame.
  const a1Children: Array<Record<string, unknown>> = [];
  const a1OverlapChildren: Array<Record<string, unknown>> = [];
  let a1Cursor = 0;
  let a1OverlapCursor = 0;

  for (let idx = 0; idx < resolved.length; idx += 1) {
    const item = resolved[idx];
    const offsetFrames = Math.round(item.jlOffsetSeconds * fps);
    const desiredStart = Math.max(0, item.vStartFrames + offsetFrames);
    const hasLockedTts =
      item.shot.dialogue_audio_mode !== 'native_video' &&
      isSafeExternalHttpUrl(item.shot.override_dialogue_audio_url);
    const a1MediaUrl = hasLockedTts
      ? item.shot.override_dialogue_audio_url!.trim()
      : item.mediaUrl;
    const clipNode = {
      OTIO_SCHEMA: 'Clip.2',
      name: `${item.clipName}_A1_Dialogue`,
      source_range: {
        OTIO_SCHEMA: 'TimeRange.1',
        start_time: {
          OTIO_SCHEMA: 'RationalTime.1',
          value: item.trimInFrames,
          rate: fps,
        },
        duration: {
          OTIO_SCHEMA: 'RationalTime.1',
          value: item.durationFrames,
          rate: fps,
        },
      },
      media_reference: {
        OTIO_SCHEMA: 'ExternalReference.1',
        target_url: a1MediaUrl,
      },
      metadata: {
        fableforge: {
          shot_number: item.shot.shot_number,
          jlAudioOffsetSeconds: item.jlOffsetSeconds,
          desiredStartFrame: desiredStart,
          speaker: item.shot.speaker_name,
          dialogue: item.shot.dialogue_line,
          dialogueAudioMode: item.shot.dialogue_audio_mode ?? 'native_video',
          sfxNote: item.shot.sfx_ambient_note,
        },
      },
    };

    const makeGap = (frames: number) => ({
      OTIO_SCHEMA: 'Gap.1',
      source_range: {
        OTIO_SCHEMA: 'TimeRange.1',
        start_time: { OTIO_SCHEMA: 'RationalTime.1', value: 0, rate: fps },
        duration: {
          OTIO_SCHEMA: 'RationalTime.1',
          value: frames,
          rate: fps,
        },
      },
    });

    if (desiredStart >= a1Cursor) {
      if (desiredStart > a1Cursor) {
        a1Children.push(makeGap(desiredStart - a1Cursor));
        a1Cursor = desiredStart;
      }
      a1Children.push(clipNode);
      a1Cursor += item.durationFrames;
    } else {
      if (desiredStart > a1OverlapCursor) {
        a1OverlapChildren.push(makeGap(desiredStart - a1OverlapCursor));
        a1OverlapCursor = desiredStart;
      }
      a1OverlapChildren.push(clipNode);
      a1OverlapCursor = Math.max(a1OverlapCursor, desiredStart) + item.durationFrames;
    }
  }

  const a2Children =
    totalFrames > 0
      ? [
          {
            OTIO_SCHEMA: 'Clip.2',
            name: `A2_${toneMeta.label}`,
            source_range: {
              OTIO_SCHEMA: 'TimeRange.1',
              start_time: { OTIO_SCHEMA: 'RationalTime.1', value: 0, rate: fps },
              duration: {
                OTIO_SCHEMA: 'RationalTime.1',
                value: totalFrames,
                rate: fps,
              },
            },
            media_reference: isSafeExternalHttpUrl(input.finishing.room_tone_url)
              ? {
                  OTIO_SCHEMA: 'ExternalReference.1',
                  target_url: input.finishing.room_tone_url,
                }
              : {
                  OTIO_SCHEMA: 'MissingReference.1',
                  name: toneMeta.label,
                },
            metadata: {
              fableforge: {
                room_tone_preset: input.finishing.room_tone_preset,
                leitmotif_notes: input.finishing.leitmotif_notes,
              },
            },
          },
        ]
      : [];

  const timeline = {
    OTIO_SCHEMA: 'Timeline.1',
    name: `${input.seriesTitle} — S${input.episodePlan.season_number}E${input.episodePlan.episode_number}: ${input.episodePlan.title}`,
    global_start_time: {
      OTIO_SCHEMA: 'RationalTime.1',
      value: 0,
      rate: fps,
    },
    metadata: {
      fableforge: {
        seriesSlug: input.seriesSlug,
        lookPreset: lookMeta.label,
        resolveNodeRecipe: lookMeta.resolveNodeRecipe,
        lutParameters: input.finishing.lut_parameters,
      },
    },
    tracks: {
      OTIO_SCHEMA: 'Stack.1',
      name: 'tracks',
      children: [
        {
          OTIO_SCHEMA: 'Track.1',
          name: 'V1_Picture',
          kind: 'Video',
          children: v1Children,
        },
        {
          OTIO_SCHEMA: 'Track.1',
          name: 'A1_Dialogue_JL',
          kind: 'Audio',
          children: a1Children,
        },
        ...(a1OverlapChildren.length > 0
          ? [
              {
                OTIO_SCHEMA: 'Track.1',
                name: 'A1_Dialogue_Overlap',
                kind: 'Audio',
                children: a1OverlapChildren,
              },
            ]
          : []),
        {
          OTIO_SCHEMA: 'Track.1',
          name: 'A2_RoomTone_Score',
          kind: 'Audio',
          children: a2Children,
        },
        {
          OTIO_SCHEMA: 'Track.1',
          name: 'A3_Music_OST',
          kind: 'Audio',
          children:
            totalFrames > 0 && isSafeExternalHttpUrl(input.finishing.music_track_url)
              ? [
                  {
                    OTIO_SCHEMA: 'Clip.2',
                    name: `A3_${input.finishing.music_title?.trim() || 'Music_OST'}`,
                    source_range: {
                      OTIO_SCHEMA: 'TimeRange.1',
                      start_time: { OTIO_SCHEMA: 'RationalTime.1', value: 0, rate: fps },
                      duration: {
                        OTIO_SCHEMA: 'RationalTime.1',
                        value: totalFrames,
                        rate: fps,
                      },
                    },
                    media_reference: {
                      OTIO_SCHEMA: 'ExternalReference.1',
                      target_url: input.finishing.music_track_url!.trim(),
                    },
                    metadata: {
                      fableforge: {
                        music_title: input.finishing.music_title?.trim() || 'OST Score',
                        music_volume_db:
                          typeof input.finishing.music_volume_db === 'number'
                            ? input.finishing.music_volume_db
                            : -14,
                        music_auto_duck: input.finishing.music_auto_duck !== false,
                        music_interaction_id:
                          input.finishing.music_interaction_id ?? null,
                      },
                    },
                  },
                ]
              : [],
        },
      ],
    },
  };

  return {
    filename: `${buildSafeBaseFilename(input.seriesSlug, input.episodePlan)}.otio`,
    mimeType: 'application/json',
    content: JSON.stringify(timeline, null, 2),
    clipCount: resolved.length,
    totalDurationSeconds: totalSeconds,
    totalFrames,
  };
}

export function exportEpisodeToPremiereResolveXml(
  input: NleExportInput
): NleExportArtifact {
  const fps = input.finishing.fps;
  const resolved = buildResolvedTimelineShots(input);
  const totalFrames = resolved.reduce((sum, item) => sum + item.durationFrames, 0);
  const totalSeconds = Number((totalFrames / fps).toFixed(2));
  const dims = resolveSequenceDimensions(input.episodePlan.target_aspect_ratio);
  const lookMeta =
    LOOK_PRESET_MAP[input.finishing.look_preset_slug] ?? LOOK_PRESET_MAP.kodak_2383_print;
  const toneMeta =
    ROOM_TONE_PRESETS.find((r) => r.slug === input.finishing.room_tone_preset) ??
    ROOM_TONE_PRESETS[0];

  const seqTitle = escapeXml(
    `${input.seriesTitle} S${input.episodePlan.season_number}E${input.episodePlan.episode_number} - ${input.episodePlan.title}`
  );

  const videoClipXml = resolved
    .map((item, idx) => {
      const clipTitle = escapeXml(
        item.shot.scene_slugline || item.clipName || `Shot ${item.shot.shot_number}`
      );
      const urlEsc = escapeXml(item.mediaUrl);
      const commentEsc = escapeXml(
        `Model: ${item.shot.target_model} | Look: ${lookMeta.label} | ${item.shot.human_craft_note || 'FableForge Shot'}`
      );
      const fullSourceFrames = Math.max(
        item.trimInFrames + item.durationFrames,
        item.sourceFrames
      );
      const markersXml =
        item.isSequenceMasterSpine && (item.beatTimecodes?.length ?? 0) > 0
          ? (item.beatTimecodes ?? [])
              .map((beat) => {
                const beatIn = Math.max(
                  0,
                  Math.min(item.durationFrames, Math.round(beat.startSec * fps) - item.trimInFrames)
                );
                const charTag = beat.characterCode ? ` | ${beat.characterCode}` : '';
                return `          <marker>
            <name>${escapeXml(`Beat Sh.${String(beat.shotNumber).padStart(2, '0')} (${beat.beatRole})`)}</name>
            <comment>${escapeXml(`${beat.startSec.toFixed(2)}s-${beat.endSec.toFixed(2)}s${charTag}`)}</comment>
            <in>${beatIn}</in>
            <out>-1</out>
          </marker>`;
              })
              .join('\n')
          : `          <marker>
            <name>${escapeXml(`Shot ${item.shot.shot_number} (${item.shot.shot_type})`)}</name>
            <comment>${escapeXml(item.decision?.transition ?? 'hard_cut')}</comment>
            <in>0</in>
            <out>-1</out>
          </marker>`;
      return `        <clipitem id="clipitem-v-${idx + 1}">
          <name>${clipTitle}</name>
          <duration>${fullSourceFrames}</duration>
          <rate><timebase>${fps}</timebase><ntsc>FALSE</ntsc></rate>
          <start>${item.vStartFrames}</start>
          <end>${item.vEndFrames}</end>
          <in>${item.trimInFrames}</in>
          <out>${item.trimInFrames + item.durationFrames}</out>
          <file id="file-v-${idx + 1}">
            <name>${escapeXml(item.clipName)}</name>
            <pathurl>${urlEsc}</pathurl>
            <rate><timebase>${fps}</timebase><ntsc>FALSE</ntsc></rate>
            <duration>${fullSourceFrames}</duration>
          </file>
          <comments>${commentEsc}</comments>
${markersXml}
        </clipitem>`;
    })
    .join('\n');

  const a1LaneClips: string[] = [];
  const a1OverlapLaneClips: string[] = [];
  let a1End = 0;
  let a1OverlapEnd = 0;

  resolved.forEach((item, idx) => {
    const offsetFrames = Math.round(item.jlOffsetSeconds * fps);
    const aStart = Math.max(0, item.vStartFrames + offsetFrames);
    const aEnd = aStart + item.durationFrames;
    const label = escapeXml(
      `${item.shot.speaker_name ? `${item.shot.speaker_name}: ` : ''}${item.shot.dialogue_line || item.clipName}`
    );
    const hasLockedTts =
      item.shot.dialogue_audio_mode !== 'native_video' &&
      isSafeExternalHttpUrl(item.shot.override_dialogue_audio_url);
    const a1FileRefXml = hasLockedTts
      ? `<file id="file-a1-tts-${idx + 1}">
            <name>${escapeXml(`${item.clipName}_TTS.wav`)}</name>
            <pathurl>${escapeXml(item.shot.override_dialogue_audio_url!.trim())}</pathurl>
            <rate><timebase>${fps}</timebase><ntsc>FALSE</ntsc></rate>
            <duration>${item.trimInFrames + item.durationFrames}</duration>
          </file>`
      : `<file id="file-v-${idx + 1}" />`;
    const clipXml = `        <clipitem id="clipitem-a1-${idx + 1}">
          <name>${label}</name>
          <duration>${item.trimInFrames + item.durationFrames}</duration>
          <rate><timebase>${fps}</timebase><ntsc>FALSE</ntsc></rate>
          <start>${aStart}</start>
          <end>${aEnd}</end>
          <in>${item.trimInFrames}</in>
          <out>${item.trimInFrames + item.durationFrames}</out>
          ${a1FileRefXml}
        </clipitem>`;

    if (aStart >= a1End) {
      a1LaneClips.push(clipXml);
      a1End = aEnd;
    } else if (aStart >= a1OverlapEnd) {
      a1OverlapLaneClips.push(clipXml);
      a1OverlapEnd = aEnd;
    } else {
      a1OverlapLaneClips.push(clipXml);
      a1OverlapEnd = Math.max(a1OverlapEnd, aEnd);
    }
  });

  const audioClipXml = a1LaneClips.join('\n');
  const overlapTrackXml =
    a1OverlapLaneClips.length > 0
      ? `\n        <track>\n${a1OverlapLaneClips.join('\n')}\n        </track>`
      : '';

  const a2ToneClipXml =
    totalFrames > 0
      ? `        <clipitem id="clipitem-a2-roomtone">
          <name>${escapeXml(toneMeta.label)}</name>
          <duration>${totalFrames}</duration>
          <rate><timebase>${fps}</timebase><ntsc>FALSE</ntsc></rate>
          <start>0</start>
          <end>${totalFrames}</end>
          <in>0</in>
          <out>${totalFrames}</out>
          <comments>${escapeXml(input.finishing.leitmotif_notes || lookMeta.resolveNodeRecipe)}</comments>
        </clipitem>`
      : '';

  const a3MusicClipXml =
    totalFrames > 0 && isSafeExternalHttpUrl(input.finishing.music_track_url)
      ? `        <clipitem id="clipitem-a3-music-ost">
          <name>${escapeXml(`A3_Music_OST - ${input.finishing.music_title?.trim() || 'Score'}`)}</name>
          <duration>${totalFrames}</duration>
          <rate><timebase>${fps}</timebase><ntsc>FALSE</ntsc></rate>
          <start>0</start>
          <end>${totalFrames}</end>
          <in>0</in>
          <out>${totalFrames}</out>
          <file id="file-a3-music-ost">
            <name>${escapeXml(input.finishing.music_title?.trim() || 'A3_Music_OST')}</name>
            <pathurl>${escapeXml(input.finishing.music_track_url!.trim())}</pathurl>
            <rate><timebase>${fps}</timebase><ntsc>FALSE</ntsc></rate>
            <duration>${totalFrames}</duration>
          </file>
          <comments>${escapeXml(`Level: ${input.finishing.music_volume_db ?? -14} dB | Auto-Duck: ${input.finishing.music_auto_duck !== false ? 'ON' : 'OFF'}`)}</comments>
        </clipitem>`
      : '';

  const xml = `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE xmeml>
<xmeml version="4">
  <sequence id="seq-${escapeXml(input.episodePlan.id)}">
    <name>${seqTitle}</name>
    <duration>${totalFrames}</duration>
    <rate>
      <timebase>${fps}</timebase>
      <ntsc>FALSE</ntsc>
    </rate>
    <media>
      <video>
        <format>
          <samplecharacteristics>
            <width>${dims.width}</width>
            <height>${dims.height}</height>
          </samplecharacteristics>
        </format>
        <track>
${videoClipXml}
        </track>
      </video>
      <audio>
        <track>
${audioClipXml}
        </track>${overlapTrackXml}
        <track>
${a2ToneClipXml}
        </track>
        <track>
${a3MusicClipXml}
        </track>
      </audio>
    </media>
  </sequence>
</xmeml>`;

  return {
    filename: `${buildSafeBaseFilename(input.seriesSlug, input.episodePlan)}.xml`,
    mimeType: 'application/xml',
    content: xml,
    clipCount: resolved.length,
    totalDurationSeconds: totalSeconds,
    totalFrames,
  };
}

export function exportEpisodeToCmx3600Edl(
  input: NleExportInput
): NleExportArtifact {
  const fps = input.finishing.fps;
  const resolved = buildResolvedTimelineShots(input);
  const totalFrames = resolved.reduce((sum, item) => sum + item.durationFrames, 0);
  const totalSeconds = Number((totalFrames / fps).toFixed(2));
  const lookMeta =
    LOOK_PRESET_MAP[input.finishing.look_preset_slug] ?? LOOK_PRESET_MAP.kodak_2383_print;

  const masterRecordOffsetFrames = 3600 * fps; // 01:00:00:00 broadcast standard start

  const lines: string[] = [
    `TITLE: ${sanitizeEdlLine(input.seriesTitle).toUpperCase()} S${input.episodePlan.season_number}E${input.episodePlan.episode_number}`,
    'FCM: NON-DROP FRAME',
    '',
  ];

  resolved.forEach((item, index) => {
    const eventNum = String(index + 1).padStart(3, '0');
    const srcIn = formatSmpteTimecode(item.trimInFrames, fps);
    const srcOut = formatSmpteTimecode(item.trimInFrames + item.durationFrames, fps);
    const recIn = formatSmpteTimecode(masterRecordOffsetFrames + item.vStartFrames, fps);
    const recOut = formatSmpteTimecode(masterRecordOffsetFrames + item.vEndFrames, fps);
    const transitionCode = item.decision?.transition === 'cross_dissolve' ? 'D    024' : 'C       ';

    lines.push(
      `${eventNum}  AX       V     ${transitionCode} ${srcIn} ${srcOut} ${recIn} ${recOut}`
    );
    lines.push(`* FROM CLIP NAME: ${sanitizeEdlLine(item.clipName)}`);
    if (item.isSequenceMasterSpine) {
      lines.push('* SEQUENCE MASTER SPINE: TRUE');
    }
    lines.push(
      `* FABLEFORGE MODEL & LUT: ${sanitizeEdlLine(item.shot.target_model)} | ${sanitizeEdlLine(lookMeta.label)} | J/L OFFSET: ${item.jlOffsetSeconds >= 0 ? '+' : ''}${item.jlOffsetSeconds.toFixed(1)}S`
    );
    if (item.isSequenceMasterSpine && (item.beatTimecodes?.length ?? 0) > 0) {
      for (const beat of item.beatTimecodes ?? []) {
        const beatInFrames = Math.max(
          0,
          Math.min(item.durationFrames, Math.round(beat.startSec * fps) - item.trimInFrames)
        );
        const beatOutFrames = Math.max(
          beatInFrames,
          Math.min(item.durationFrames, Math.round(beat.endSec * fps) - item.trimInFrames)
        );
        const beatTcIn = formatSmpteTimecode(masterRecordOffsetFrames + beatInFrames, fps);
        const beatTcOut = formatSmpteTimecode(masterRecordOffsetFrames + beatOutFrames, fps);
        const charTag = beat.characterCode ? ` ${sanitizeEdlLine(beat.characterCode)}` : '';
        lines.push(
          `* BEAT MARKER Sh.${String(beat.shotNumber).padStart(2, '0')}: ${beatTcIn} -> ${beatTcOut} [${sanitizeEdlLine(beat.beatRole)}]${charTag}`
        );
      }
    }
    const safeCraftNote = sanitizeEdlLine(item.shot.human_craft_note);
    if (safeCraftNote) {
      lines.push(`* HUMAN CRAFT NOTE: ${safeCraftNote}`);
    }
    lines.push('');
  });

  return {
    filename: `${buildSafeBaseFilename(input.seriesSlug, input.episodePlan)}.edl`,
    mimeType: 'text/plain',
    content: lines.join('\n'),
    clipCount: resolved.length,
    totalDurationSeconds: totalSeconds,
    totalFrames,
  };
}
