"""FableForge Phase 26 — Nidavellir Serverless GPU Worker (Modal).

Two right-sized GPU classes backed by a single persistent model-weights volume:
  - NidavellirFastUtility (T4):
      * lipsync_dub   -> MuseTalk 1.5 (MIT)
      * upscale_4k    -> Real-CUGAN for 2d_anime / 2_5d_illustrated
      * parallax_2_5d -> Depth-Anything-V2-Base-hf (Apache-2.0; strictly Base, NOT Large NC)
  - NidavellirHeavyDiT (L40S):
      * motion_transfer -> Wan 2.2 Animate-2 14B FP8 (Apache-2.0)
      * masked_inpaint  -> Wan 2.2 Video Inpaint + feathered RGBA pixel-freeze compositing
      * upscale_4k      -> SeedVR2 for live_action_cinema / 3d_cgi

The authenticated FastAPI dispatcher verifies `Authorization: Bearer <token>` with
constant-time `hmac.compare_digest` and dispatches `.spawn(...)` asynchronously in <200ms
so Vercel never blocks on GPU inference. Every job (both `completed` and `failed`)
conforms outputs to 24fps H.264 (+faststart), streams PUT to the presigned R2 URL,
computes SHA-256, and emits an HMAC-SHA256 signed webhook callback to
`/api/webhooks/nidavellir` so Spark Credit holds settle or refund atomically.
"""

from __future__ import annotations

import hashlib
import hmac
import ipaddress
import json
import logging
import os
import re
import shutil
import subprocess
import tempfile
import time
from pathlib import Path
from typing import Any, Literal
from urllib.parse import urlparse

import modal

logger = logging.getLogger("fableforge.nidavellir")

APP_NAME = "fableforge-nidavellir"
WEIGHTS_VOLUME_NAME = "fableforge-nidavellir-weights"
SECRET_NAME = "fableforge-nidavellir-secrets"
WEIGHTS_MOUNT_PATH = "/weights"

FAST_UTILITY_USD_PER_SEC = 0.000164  # Modal T4 baseline rate
HEAVY_DIT_USD_PER_SEC = 0.000542  # Modal L40S baseline rate

MAX_VIDEO_DOWNLOAD_BYTES = 120 * 1024 * 1024  # 120 MB
MAX_IMAGE_DOWNLOAD_BYTES = 20 * 1024 * 1024  # 20 MB
MAX_MASK_DOWNLOAD_BYTES = 10 * 1024 * 1024  # 10 MB
MAX_AUDIO_DOWNLOAD_BYTES = 30 * 1024 * 1024  # 30 MB
DOWNLOAD_TIMEOUT_SECONDS = 90.0
UPLOAD_TIMEOUT_SECONDS = 180.0
WEBHOOK_TIMEOUT_SECONDS = 20.0
WEBHOOK_MAX_ATTEMPTS = 3

VALID_PASS_TYPES: frozenset[str] = frozenset(
    {
        "lipsync_dub",
        "upscale_4k",
        "masked_inpaint",
        "motion_transfer",
        "parallax_2_5d",
    }
)
STYLIZED_MEDIUMS: frozenset[str] = frozenset({"2d_anime", "2_5d_illustrated"})
DEPTH_ANYTHING_BASE_REPO = "depth-anything/Depth-Anything-V2-Base-hf"
DEPTH_ANYTHING_BASE_REV = "main"
JOB_ID_RE = re.compile(r"^[A-Za-z0-9_-]{8,96}$")

# Pinned Python 3.11 + CUDA 12.4 runtime image
base_image = (
    modal.Image.from_registry(
        "nvidia/cuda:12.4.1-runtime-ubuntu22.04",
        add_python="3.11",
    )
    .apt_install("ffmpeg", "libgl1", "libglib2.0-0", "git")
    .pip_install(
        "fastapi[standard]==0.115.6",
        "httpx==0.28.1",
        "numpy==1.26.4",
        "opencv-python-headless==4.10.0.84",
        "Pillow==11.0.0",
        "pydantic==2.10.4",
        "torch==2.5.1",
        "torchvision==0.20.1",
        "transformers==4.47.1",
        "huggingface-hub==0.27.0",
        "safetensors==0.4.5",
        "accelerate==1.2.1",
        "diffusers==0.32.1",
    )
    .env(
        {
            "HF_HOME": f"{WEIGHTS_MOUNT_PATH}/hf_cache",
            "TORCH_HOME": f"{WEIGHTS_MOUNT_PATH}/torch_cache",
            "TOKENIZERS_PARALLELISM": "false",
        }
    )
)

app = modal.App(APP_NAME)
weights_volume = modal.Volume.from_name(WEIGHTS_VOLUME_NAME, create_if_missing=True)
nidavellir_secret = modal.Secret.from_name(SECRET_NAME)

with base_image.imports():
    import fastapi


def _is_blocked_host(hostname: str) -> bool:
    host = hostname.strip().lower().rstrip(".")
    if not host:
        return True
    if host in {"localhost", "localhost.localdomain", "metadata.google.internal"}:
        return True
    if host.endswith(".local") or host.endswith(".internal"):
        return True
    try:
        ip = ipaddress.ip_address(host)
        return (
            ip.is_private
            or ip.is_loopback
            or ip.is_link_local
            or ip.is_reserved
            or ip.is_multicast
            or ip.is_unspecified
        )
    except ValueError:
        return False


def validate_https_url(raw_url: str | None, field_name: str) -> str:
    if not isinstance(raw_url, str):
        raise ValueError(f"{field_name} must be an HTTPS URL string.")
    url = raw_url.strip()
    if not url or len(url) > 4096:
        raise ValueError(f"{field_name} is missing or exceeds max length.")
    parsed = urlparse(url)
    if parsed.scheme != "https":
        raise ValueError(f"{field_name} must use https://.")
    if parsed.username or parsed.password:
        raise ValueError(f"{field_name} must not embed credentials.")
    if not parsed.hostname or _is_blocked_host(parsed.hostname):
        raise ValueError(f"{field_name} targets a blocked or invalid host.")
    return url


def _sanitize_error_message(raw_message: str) -> str:
    cleaned = re.sub(r"https?://\S+", "[url]", raw_message)
    cleaned = re.sub(
        r"(?i)(bearer\s+)[A-Za-z0-9._~+/=-]+",
        r"\1[redacted]",
        cleaned,
    )
    cleaned = re.sub(r"\s+", " ", cleaned).strip()
    return cleaned[:400] if cleaned else "Worker execution failed."


def resolve_gpu_route(
    pass_type: str,
    medium_tag: str | None,
) -> tuple[Literal["fast_utility", "heavy_dit"], str]:
    normalized_medium = (medium_tag or "").strip().lower()
    if pass_type == "lipsync_dub":
        return ("fast_utility", "MuseTalk 1.5 (MIT)")
    if pass_type == "parallax_2_5d":
        return ("fast_utility", "Depth-Anything-V2-Base-hf (Apache-2.0)")
    if pass_type == "upscale_4k":
        if normalized_medium in STYLIZED_MEDIUMS:
            return ("fast_utility", "Real-CUGAN (MIT)")
        return ("heavy_dit", "SeedVR2 (Apache-2.0)")
    if pass_type == "masked_inpaint":
        return ("heavy_dit", "Wan 2.2 Video Inpaint (Apache-2.0)")
    if pass_type == "motion_transfer":
        return ("heavy_dit", "Wan 2.2 Animate-2 14B FP8 (Apache-2.0)")
    raise ValueError(f"Unsupported pass_type: {pass_type}")


def compute_sha256_and_size(file_path: Path) -> tuple[str, int]:
    digest = hashlib.sha256()
    total_bytes = 0
    with file_path.open("rb") as handle:
        while True:
            chunk = handle.read(1024 * 1024)
            if not chunk:
                break
            digest.update(chunk)
            total_bytes += len(chunk)
    return digest.hexdigest(), total_bytes


def download_https_file(
    url: str,
    dest_path: Path,
    max_bytes: int,
    field_name: str,
) -> Path:
    import httpx

    safe_url = validate_https_url(url, field_name)
    downloaded = 0
    with httpx.Client(timeout=DOWNLOAD_TIMEOUT_SECONDS, follow_redirects=False) as client:
        with client.stream("GET", safe_url) as response:
            if response.status_code >= 400 or response.status_code in {301, 302, 303, 307, 308}:
                raise RuntimeError(
                    f"Download failed for {field_name} with HTTP {response.status_code}."
                )
            with dest_path.open("wb") as out_file:
                for chunk in response.iter_bytes(chunk_size=262_144):
                    if not chunk:
                        continue
                    downloaded += len(chunk)
                    if downloaded > max_bytes:
                        raise RuntimeError(
                            f"Download for {field_name} exceeded {max_bytes} byte limit."
                        )
                    out_file.write(chunk)
    if downloaded == 0:
        raise RuntimeError(f"Downloaded empty payload for {field_name}.")
    return dest_path


def upload_video_to_r2(presigned_put_url: str, video_path: Path, size_bytes: int) -> None:
    import httpx

    safe_put_url = validate_https_url(presigned_put_url, "output_put_url")

    def _stream_file():
        with video_path.open("rb") as handle:
            while True:
                chunk = handle.read(512 * 1024)
                if not chunk:
                    break
                yield chunk

    headers = {
        "Content-Type": "video/mp4",
        "Content-Length": str(size_bytes),
    }
    with httpx.Client(timeout=UPLOAD_TIMEOUT_SECONDS, follow_redirects=False) as client:
        response = client.put(safe_put_url, headers=headers, content=_stream_file())
        if response.status_code not in {200, 201, 204}:
            raise RuntimeError(
                f"Presigned R2 PUT upload failed with HTTP {response.status_code}."
            )


def sign_webhook_payload(raw_body: bytes, secret: str, timestamp: str) -> str:
    signed_bytes = f"{timestamp}.".encode("utf-8") + raw_body
    digest = hmac.new(
        secret.encode("utf-8"),
        signed_bytes,
        hashlib.sha256,
    ).hexdigest()
    return f"sha256={digest}"


def send_signed_callback(callback_url: str, payload: dict[str, Any]) -> None:
    import httpx

    safe_callback_url = validate_https_url(callback_url, "callback_url")
    webhook_secret = (os.environ.get("NIDAVELLIR_WEBHOOK_SECRET") or "").strip()
    if len(webhook_secret) < 16:
        raise RuntimeError("Webhook signing secret is missing or too short.")

    raw_body = json.dumps(payload, separators=(",", ":"), ensure_ascii=False).encode("utf-8")
    last_error: Exception | None = None

    for attempt in range(1, WEBHOOK_MAX_ATTEMPTS + 1):
        ts = str(int(time.time()))
        signature = sign_webhook_payload(raw_body, webhook_secret, ts)
        headers = {
            "Content-Type": "application/json",
            "x-nidavellir-timestamp": ts,
            "x-nidavellir-signature": signature,
        }
        try:
            with httpx.Client(timeout=WEBHOOK_TIMEOUT_SECONDS, follow_redirects=False) as client:
                resp = client.post(safe_callback_url, headers=headers, content=raw_body)
            if 200 <= resp.status_code < 300:
                return
            last_error = RuntimeError(
                f"Webhook returned HTTP {resp.status_code} on attempt {attempt}."
            )
        except Exception as exc:
            last_error = exc
        if attempt < WEBHOOK_MAX_ATTEMPTS:
            time.sleep(1.5 * attempt)

    raise RuntimeError(
        f"Failed to deliver signed callback after {WEBHOOK_MAX_ATTEMPTS} attempts: {last_error}"
    )


def conform_mp4_24fps(
    raw_video_path: Path,
    conformed_path: Path,
    audio_path: Path | None = None,
) -> float:
    """Conform output video to 24fps H.264 yuv420p with +faststart for web playback."""
    cmd: list[str] = ["ffmpeg", "-y", "-i", str(raw_video_path)]
    if audio_path is not None and audio_path.exists():
        cmd.extend(["-i", str(audio_path)])
        cmd.extend(["-map", "0:v:0", "-map", "1:a:0"])
        cmd.extend(["-c:a", "aac", "-b:a", "192k", "-shortest"])
    else:
        cmd.extend(["-map", "0:v:0", "-an"])
    cmd.extend(
        [
            "-r",
            "24",
            "-c:v",
            "libx264",
            "-preset",
            "medium",
            "-crf",
            "18",
            "-pix_fmt",
            "yuv420p",
            "-movflags",
            "+faststart",
            str(conformed_path),
        ]
    )
    proc = subprocess.run(cmd, capture_output=True, text=True, check=False)
    if proc.returncode != 0:
        raise RuntimeError(f"ffmpeg conform failed: {proc.stderr[-300:]}")

    probe_cmd = [
        "ffprobe",
        "-v",
        "error",
        "-show_entries",
        "format=duration",
        "-of",
        "default=noprint_wrappers=1:nokey=1",
        str(conformed_path),
    ]
    probe = subprocess.run(probe_cmd, capture_output=True, text=True, check=False)
    if probe.returncode == 0 and probe.stdout.strip():
        try:
            return round(max(0.0, float(probe.stdout.strip())), 2)
        except ValueError:
            return 0.0
    return 0.0


def composite_feathered_mask(
    orig_bgr: Any,
    gen_bgr: Any,
    mask_alpha: Any,
    feather_px: int = 9,
) -> Any:
    """Pixel-freeze composite: strictly preserves original pixels where alpha == 0."""
    import cv2
    import numpy as np

    height, width = orig_bgr.shape[:2]
    if gen_bgr.shape[:2] != (height, width):
        gen_bgr = cv2.resize(gen_bgr, (width, height), interpolation=cv2.INTER_CUBIC)
    if mask_alpha.shape[:2] != (height, width):
        mask_alpha = cv2.resize(mask_alpha, (width, height), interpolation=cv2.INTER_LINEAR)

    alpha_f = np.clip(mask_alpha.astype(np.float32), 0.0, 1.0)
    kernel = feather_px if feather_px % 2 == 1 else feather_px + 1
    if kernel >= 3:
        alpha_f = cv2.GaussianBlur(alpha_f, (kernel, kernel), 0)
    alpha_3 = np.clip(alpha_f, 0.0, 1.0)[..., None]

    blended = (1.0 - alpha_3) * orig_bgr.astype(np.float32) + alpha_3 * gen_bgr.astype(
        np.float32
    )
    return np.clip(blended, 0, 255).astype(np.uint8)


def _execute_parallax_2_5d(
    source_image_path: Path,
    raw_video_path: Path,
    duration_seconds: float,
    camera_motion: str,
) -> None:
    """Depth-Anything-V2-Base-hf (Apache-2.0) 2.5D depth-plane camera drift renderer."""
    import cv2
    import numpy as np
    import torch
    from PIL import Image
    from transformers import AutoImageProcessor, AutoModelForDepthEstimation

    device = "cuda" if torch.cuda.is_available() else "cpu"
    local_dir = Path(WEIGHTS_MOUNT_PATH) / "depth-anything-v2-base-hf"
    model_source = str(local_dir) if (local_dir / "config.json").exists() else DEPTH_ANYTHING_BASE_REPO
    revision = None if model_source == str(local_dir) else DEPTH_ANYTHING_BASE_REV

    processor = AutoImageProcessor.from_pretrained(model_source, revision=revision)
    model = AutoModelForDepthEstimation.from_pretrained(model_source, revision=revision)
    model.to(device)
    model.eval()

    if model_source != str(local_dir):
        local_dir.mkdir(parents=True, exist_ok=True)
        processor.save_pretrained(str(local_dir))
        model.save_pretrained(str(local_dir))
        weights_volume.commit()

    pil_img = Image.open(source_image_path).convert("RGB")
    bgr = cv2.cvtColor(np.array(pil_img), cv2.COLOR_RGB2BGR)
    height, width = bgr.shape[:2]
    # Keep even H.264 dimensions capped at 1920px wide
    scale = min(1.0, 1920.0 / max(1, width))
    out_w = max(2, int(width * scale) // 2 * 2)
    out_h = max(2, int(height * scale) // 2 * 2)
    if (out_w, out_h) != (width, height):
        bgr = cv2.resize(bgr, (out_w, out_h), interpolation=cv2.INTER_AREA)

    inputs = processor(images=pil_img, return_tensors="pt").to(device)
    with torch.no_grad():
        outputs = model(**inputs)
        predicted = torch.nn.functional.interpolate(
            outputs.predicted_depth.unsqueeze(1),
            size=(out_h, out_w),
            mode="bicubic",
            align_corners=False,
        ).squeeze()

    depth = predicted.float().cpu().numpy()
    depth_min = float(depth.min())
    depth_span = max(1e-5, float(depth.max()) - depth_min)
    norm_depth = (depth - depth_min) / depth_span  # [0..1] near=1

    fps = 24
    total_frames = max(24, min(240, int(round(max(1.0, min(10.0, duration_seconds)) * fps))))
    fourcc = cv2.VideoWriter_fourcc(*"mp4v")
    writer = cv2.VideoWriter(str(raw_video_path), fourcc, fps, (out_w, out_h))
    if not writer.isOpened():
        raise RuntimeError("Failed to initialize VideoWriter for 2.5D parallax output.")

    grid_x, grid_y = np.meshgrid(
        np.arange(out_w, dtype=np.float32),
        np.arange(out_h, dtype=np.float32),
    )
    center_x = out_w * 0.5
    center_y = out_h * 0.5
    max_shift_x = out_w * 0.022
    max_shift_y = out_h * 0.012
    motion_slug = (camera_motion or "slow_push_in").strip().lower()

    try:
        for frame_idx in range(total_frames):
            t = frame_idx / max(1, total_frames - 1)
            # Smooth cosine ease-in-out
            eased = 0.5 - 0.5 * float(np.cos(np.pi * t))
            if motion_slug == "pan_left":
                dx = (0.5 - eased) * 2.0 * max_shift_x
                dy = 0.0
                zoom = 1.03
            elif motion_slug == "pan_right":
                dx = (eased - 0.5) * 2.0 * max_shift_x
                dy = 0.0
                zoom = 1.03
            elif motion_slug == "pull_back":
                dx = 0.0
                dy = (eased - 0.5) * 0.5 * max_shift_y
                zoom = 1.06 - 0.05 * eased
            else:
                dx = (eased - 0.5) * 0.45 * max_shift_x
                dy = -0.35 * eased * max_shift_y
                zoom = 1.01 + 0.055 * eased

            depth_factor = norm_depth - 0.5
            map_x = ((grid_x - center_x) / zoom) + center_x - dx * depth_factor
            map_y = ((grid_y - center_y) / zoom) + center_y - dy * depth_factor
            warped = cv2.remap(
                bgr,
                map_x.astype(np.float32),
                map_y.astype(np.float32),
                interpolation=cv2.INTER_LINEAR,
                borderMode=cv2.BORDER_REFLECT_101,
            )
            writer.write(warped)
    finally:
        writer.release()


def _execute_musetalk_lipsync(
    source_video_path: Path,
    audio_stem_path: Path,
    raw_video_path: Path,
) -> None:
    """MuseTalk 1.5 (MIT) locked-voice lip-sync runner backed by /weights/musetalk-1.5."""
    weights_dir = Path(WEIGHTS_MOUNT_PATH) / "musetalk-1.5"
    cli_entry = weights_dir / "scripts" / "inference.py"
    if not cli_entry.exists():
        raise RuntimeError(
            "MuseTalk 1.5 weights are not staged at /weights/musetalk-1.5 yet. "
            "Run the one-time weight staging command documented in deploy/nidavellir-modal/README.md."
        )
    cmd = [
        "python3",
        str(cli_entry),
        "--video_path",
        str(source_video_path),
        "--audio_path",
        str(audio_stem_path),
        "--result_path",
        str(raw_video_path),
        "--version",
        "v15",
    ]
    proc = subprocess.run(cmd, cwd=str(weights_dir), capture_output=True, text=True, check=False)
    if proc.returncode != 0 or not raw_video_path.exists():
        raise RuntimeError(f"MuseTalk 1.5 inference failed: {proc.stderr[-300:]}")


def _execute_real_cugan_upscale(
    source_video_path: Path,
    raw_video_path: Path,
) -> None:
    """Real-CUGAN (MIT) anime/2.5D crisp cel-line 4K upscaler backed by /weights/real-cugan."""
    weights_dir = Path(WEIGHTS_MOUNT_PATH) / "real-cugan"
    binary_or_script = weights_dir / "upscale_video.py"
    if not binary_or_script.exists():
        raise RuntimeError(
            "Real-CUGAN weights are not staged at /weights/real-cugan yet. "
            "Stage weights into the fableforge-nidavellir-weights Modal volume before running upscale_4k for 2D/2.5D."
        )
    cmd = [
        "python3",
        str(binary_or_script),
        "--input",
        str(source_video_path),
        "--output",
        str(raw_video_path),
        "--scale",
        "2",
    ]
    proc = subprocess.run(cmd, cwd=str(weights_dir), capture_output=True, text=True, check=False)
    if proc.returncode != 0 or not raw_video_path.exists():
        raise RuntimeError(f"Real-CUGAN upscale failed: {proc.stderr[-300:]}")


def _execute_seedvr2_upscale(
    source_video_path: Path,
    raw_video_path: Path,
) -> None:
    """SeedVR2 (Apache-2.0) cinema/3D 4K upscaler backed by /weights/seedvr2."""
    weights_dir = Path(WEIGHTS_MOUNT_PATH) / "seedvr2"
    cli_entry = weights_dir / "inference_cli.py"
    if not cli_entry.exists():
        raise RuntimeError(
            "SeedVR2 weights are not staged at /weights/seedvr2 yet. "
            "Stage weights into the fableforge-nidavellir-weights Modal volume before running live-action/3D upscale_4k."
        )
    cmd = [
        "python3",
        str(cli_entry),
        "--video_path",
        str(source_video_path),
        "--output_path",
        str(raw_video_path),
        "--target_resolution",
        "2160p",
    ]
    proc = subprocess.run(cmd, cwd=str(weights_dir), capture_output=True, text=True, check=False)
    if proc.returncode != 0 or not raw_video_path.exists():
        raise RuntimeError(f"SeedVR2 upscale failed: {proc.stderr[-300:]}")


def _execute_wan22_motion_transfer(
    source_media_path: Path,
    driving_video_path: Path,
    prompt: str,
    raw_video_path: Path,
) -> None:
    """Wan 2.2 Animate-2 14B FP8 (Apache-2.0) acting/motion transfer runner."""
    weights_dir = Path(WEIGHTS_MOUNT_PATH) / "wan2.2-animate-2-14b-fp8"
    cli_entry = weights_dir / "generate_animate.py"
    if not cli_entry.exists():
        raise RuntimeError(
            "Wan 2.2 Animate-2 14B FP8 weights are not staged at /weights/wan2.2-animate-2-14b-fp8 yet."
        )
    cmd = [
        "python3",
        str(cli_entry),
        "--reference",
        str(source_media_path),
        "--driving_video",
        str(driving_video_path),
        "--prompt",
        prompt[:1200],
        "--output",
        str(raw_video_path),
    ]
    proc = subprocess.run(cmd, cwd=str(weights_dir), capture_output=True, text=True, check=False)
    if proc.returncode != 0 or not raw_video_path.exists():
        raise RuntimeError(f"Wan 2.2 Animate-2 motion transfer failed: {proc.stderr[-300:]}")


def _execute_wan22_masked_inpaint(
    source_video_path: Path,
    mask_png_path: Path,
    prompt: str,
    raw_video_path: Path,
    workdir: Path,
) -> None:
    """Wan 2.2 Video Inpaint with strict feathered (1 - alpha) * orig + alpha * gen pixel freeze."""
    import cv2
    import numpy as np

    weights_dir = Path(WEIGHTS_MOUNT_PATH) / "wan2.2-inpaint"
    cli_entry = weights_dir / "generate_inpaint.py"
    if not cli_entry.exists():
        raise RuntimeError(
            "Wan 2.2 Video Inpaint weights are not staged at /weights/wan2.2-inpaint yet."
        )

    gen_candidate_path = workdir / "inpaint_generated_raw.mp4"
    cmd = [
        "python3",
        str(cli_entry),
        "--video",
        str(source_video_path),
        "--mask",
        str(mask_png_path),
        "--prompt",
        prompt[:1200],
        "--output",
        str(gen_candidate_path),
    ]
    proc = subprocess.run(cmd, cwd=str(weights_dir), capture_output=True, text=True, check=False)
    if proc.returncode != 0 or not gen_candidate_path.exists():
        raise RuntimeError(f"Wan 2.2 Video Inpaint failed: {proc.stderr[-300:]}")

    mask_rgba = cv2.imread(str(mask_png_path), cv2.IMREAD_UNCHANGED)
    if mask_rgba is None:
        raise RuntimeError("Unable to decode RGBA repair mask PNG.")
    if mask_rgba.ndim == 3 and mask_rgba.shape[2] == 4:
        alpha_channel = mask_rgba[:, :, 3].astype(np.float32) / 255.0
    elif mask_rgba.ndim == 3:
        alpha_channel = cv2.cvtColor(mask_rgba, cv2.COLOR_BGR2GRAY).astype(np.float32) / 255.0
    else:
        alpha_channel = mask_rgba.astype(np.float32) / 255.0

    cap_orig = cv2.VideoCapture(str(source_video_path))
    cap_gen = cv2.VideoCapture(str(gen_candidate_path))
    fps = cap_orig.get(cv2.CAP_PROP_FPS) or 24.0
    orig_w = int(cap_orig.get(cv2.CAP_PROP_FRAME_WIDTH))
    orig_h = int(cap_orig.get(cv2.CAP_PROP_FRAME_HEIGHT))
    if orig_w <= 0 or orig_h <= 0:
        cap_orig.release()
        cap_gen.release()
        raise RuntimeError("Unable to inspect source video frame dimensions.")

    fourcc = cv2.VideoWriter_fourcc(*"mp4v")
    writer = cv2.VideoWriter(str(raw_video_path), fourcc, fps, (orig_w, orig_h))
    try:
        while True:
            ok_orig, frame_orig = cap_orig.read()
            if not ok_orig:
                break
            ok_gen, frame_gen = cap_gen.read()
            if not ok_gen:
                writer.write(frame_orig)
                continue
            frozen = composite_feathered_mask(
                orig_bgr=frame_orig,
                gen_bgr=frame_gen,
                mask_alpha=alpha_channel,
                feather_px=9,
            )
            writer.write(frozen)
    finally:
        cap_orig.release()
        cap_gen.release()
        writer.release()


def _finalize_and_callback(
    *,
    job_payload: dict[str, Any],
    gpu_tier: Literal["fast_utility", "heavy_dit"],
    model_name: str,
    started_at: float,
    worker_job_id: str,
    raw_video_path: Path,
    conformed_path: Path,
    audio_stem_path: Path | None,
) -> dict[str, Any]:
    pass_type = str(job_payload["pass_type"])
    job_id = str(job_payload["job_id"])
    output_r2_key = str(job_payload["output_r2_key"])
    output_put_url = str(job_payload["output_put_url"])
    callback_url = str(job_payload["callback_url"])

    duration_seconds = conform_mp4_24fps(
        raw_video_path=raw_video_path,
        conformed_path=conformed_path,
        audio_path=audio_stem_path if pass_type == "lipsync_dub" else None,
    )
    sha256_hex, size_bytes = compute_sha256_and_size(conformed_path)
    upload_video_to_r2(output_put_url, conformed_path, size_bytes)

    elapsed = max(0.0, time.monotonic() - started_at)
    rate = FAST_UTILITY_USD_PER_SEC if gpu_tier == "fast_utility" else HEAVY_DIT_USD_PER_SEC
    actual_cost_usd = round(elapsed * rate, 5)

    result_payload: dict[str, Any] = {
        "job_id": job_id,
        "worker_job_id": worker_job_id,
        "pass_type": pass_type,
        "gpu_tier": gpu_tier,
        "model_name": model_name,
        "status": "completed",
        "output_r2_key": output_r2_key,
        "output_sha256": sha256_hex,
        "output_size_bytes": size_bytes,
        "duration_seconds": duration_seconds,
        "actual_cost_usd": actual_cost_usd,
    }
    send_signed_callback(callback_url, result_payload)
    return result_payload


def _emit_failure_callback(
    *,
    job_payload: dict[str, Any],
    gpu_tier: Literal["fast_utility", "heavy_dit"],
    model_name: str,
    started_at: float,
    worker_job_id: str,
    error: Exception,
) -> dict[str, Any]:
    elapsed = max(0.0, time.monotonic() - started_at)
    rate = FAST_UTILITY_USD_PER_SEC if gpu_tier == "fast_utility" else HEAVY_DIT_USD_PER_SEC
    safe_error = _sanitize_error_message(str(error))
    logger.error("Nidavellir job %s failed (%s): %s", job_payload.get("job_id"), model_name, safe_error)

    failure_payload: dict[str, Any] = {
        "job_id": str(job_payload.get("job_id", "")),
        "worker_job_id": worker_job_id,
        "pass_type": str(job_payload.get("pass_type", "")),
        "gpu_tier": gpu_tier,
        "model_name": model_name,
        "status": "failed",
        "error_message": safe_error,
        "actual_cost_usd": round(elapsed * rate, 5),
    }
    callback_url = job_payload.get("callback_url")
    if isinstance(callback_url, str) and callback_url.strip():
        try:
            send_signed_callback(callback_url, failure_payload)
        except Exception as cb_exc:
            logger.error("Failure webhook delivery failed: %s", _sanitize_error_message(str(cb_exc)))
    return failure_payload


@app.cls(
    image=base_image,
    gpu="T4",
    volumes={WEIGHTS_MOUNT_PATH: weights_volume},
    secrets=[nidavellir_secret],
    enable_memory_snapshot=True,
    scaledown_window=60,
    timeout=600,
)
class NidavellirFastUtility:
    """Right-sized T4 pod for MuseTalk 1.5, Real-CUGAN (2D/2.5D), and Depth-Anything-V2-Base."""

    @modal.enter(snap=True)
    def warmup_snapshot(self) -> None:
        # CPU-safe warmup for fast cold-start snapshots
        Path(WEIGHTS_MOUNT_PATH).mkdir(parents=True, exist_ok=True)
        self.ffmpeg_available = shutil.which("ffmpeg") is not None

    @modal.method()
    def run_job(self, job_payload: dict[str, Any]) -> dict[str, Any]:
        started_at = time.monotonic()
        pass_type = str(job_payload.get("pass_type", ""))
        medium_tag = str(job_payload.get("medium_tag") or "")
        worker_job_id = str(
            job_payload.get("worker_job_id") or modal.current_function_call_id() or ""
        )
        gpu_tier, model_name = resolve_gpu_route(pass_type, medium_tag)

        try:
            if not self.ffmpeg_available:
                raise RuntimeError("ffmpeg binary is unavailable inside container.")
            with tempfile.TemporaryDirectory(prefix="nidavellir_t4_") as tmp_dir:
                workdir = Path(tmp_dir)
                raw_video_path = workdir / "raw_output.mp4"
                conformed_path = workdir / "conformed_24fps.mp4"
                audio_stem_path: Path | None = None

                if pass_type == "parallax_2_5d":
                    source_img = download_https_file(
                        str(job_payload.get("source_image_url") or job_payload.get("source_video_url") or ""),
                        workdir / "source_plate.png",
                        MAX_IMAGE_DOWNLOAD_BYTES,
                        "source_image_url",
                    )
                    _execute_parallax_2_5d(
                        source_image_path=source_img,
                        raw_video_path=raw_video_path,
                        duration_seconds=float(job_payload.get("duration_seconds") or 4.0),
                        camera_motion=str(job_payload.get("camera_motion") or "slow_push_in"),
                    )
                elif pass_type == "lipsync_dub":
                    source_vid = download_https_file(
                        str(job_payload.get("source_video_url") or ""),
                        workdir / "source.mp4",
                        MAX_VIDEO_DOWNLOAD_BYTES,
                        "source_video_url",
                    )
                    audio_stem_path = download_https_file(
                        str(job_payload.get("audio_stem_url") or ""),
                        workdir / "locked_a1.wav",
                        MAX_AUDIO_DOWNLOAD_BYTES,
                        "audio_stem_url",
                    )
                    _execute_musetalk_lipsync(
                        source_video_path=source_vid,
                        audio_stem_path=audio_stem_path,
                        raw_video_path=raw_video_path,
                    )
                elif pass_type == "upscale_4k":
                    source_vid = download_https_file(
                        str(job_payload.get("source_video_url") or ""),
                        workdir / "source.mp4",
                        MAX_VIDEO_DOWNLOAD_BYTES,
                        "source_video_url",
                    )
                    _execute_real_cugan_upscale(
                        source_video_path=source_vid,
                        raw_video_path=raw_video_path,
                    )
                else:
                    raise ValueError(f"Pass type {pass_type} is not assigned to T4 fast_utility.")

                return _finalize_and_callback(
                    job_payload=job_payload,
                    gpu_tier=gpu_tier,
                    model_name=model_name,
                    started_at=started_at,
                    worker_job_id=worker_job_id,
                    raw_video_path=raw_video_path,
                    conformed_path=conformed_path,
                    audio_stem_path=audio_stem_path,
                )
        except Exception as exc:
            return _emit_failure_callback(
                job_payload=job_payload,
                gpu_tier=gpu_tier,
                model_name=model_name,
                started_at=started_at,
                worker_job_id=worker_job_id,
                error=exc,
            )


@app.cls(
    image=base_image,
    gpu="L40S",
    volumes={WEIGHTS_MOUNT_PATH: weights_volume},
    secrets=[nidavellir_secret],
    enable_memory_snapshot=True,
    scaledown_window=60,
    timeout=900,
)
class NidavellirHeavyDiT:
    """Right-sized L40S pod for Wan 2.2 Animate-2, Wan 2.2 Masked Inpaint, and SeedVR2."""

    @modal.enter(snap=True)
    def warmup_snapshot(self) -> None:
        # CPU-safe warmup for fast cold-start snapshots
        Path(WEIGHTS_MOUNT_PATH).mkdir(parents=True, exist_ok=True)
        self.ffmpeg_available = shutil.which("ffmpeg") is not None

    @modal.method()
    def run_job(self, job_payload: dict[str, Any]) -> dict[str, Any]:
        started_at = time.monotonic()
        pass_type = str(job_payload.get("pass_type", ""))
        medium_tag = str(job_payload.get("medium_tag") or "")
        worker_job_id = str(
            job_payload.get("worker_job_id") or modal.current_function_call_id() or ""
        )
        gpu_tier, model_name = resolve_gpu_route(pass_type, medium_tag)

        try:
            if not self.ffmpeg_available:
                raise RuntimeError("ffmpeg binary is unavailable inside container.")
            with tempfile.TemporaryDirectory(prefix="nidavellir_l40s_") as tmp_dir:
                workdir = Path(tmp_dir)
                raw_video_path = workdir / "raw_output.mp4"
                conformed_path = workdir / "conformed_24fps.mp4"

                if pass_type == "motion_transfer":
                    source_url = str(
                        job_payload.get("source_video_url")
                        or job_payload.get("source_image_url")
                        or ""
                    )
                    source_media = download_https_file(
                        source_url,
                        workdir / "reference_media",
                        MAX_VIDEO_DOWNLOAD_BYTES,
                        "source_video_url",
                    )
                    driving_vid = download_https_file(
                        str(job_payload.get("driving_video_url") or ""),
                        workdir / "driving_clip.mp4",
                        MAX_VIDEO_DOWNLOAD_BYTES,
                        "driving_video_url",
                    )
                    _execute_wan22_motion_transfer(
                        source_media_path=source_media,
                        driving_video_path=driving_vid,
                        prompt=str(job_payload.get("prompt") or ""),
                        raw_video_path=raw_video_path,
                    )
                elif pass_type == "masked_inpaint":
                    source_vid = download_https_file(
                        str(job_payload.get("source_video_url") or ""),
                        workdir / "source.mp4",
                        MAX_VIDEO_DOWNLOAD_BYTES,
                        "source_video_url",
                    )
                    mask_png = download_https_file(
                        str(job_payload.get("mask_png_url") or ""),
                        workdir / "repair_mask.png",
                        MAX_MASK_DOWNLOAD_BYTES,
                        "mask_png_url",
                    )
                    _execute_wan22_masked_inpaint(
                        source_video_path=source_vid,
                        mask_png_path=mask_png,
                        prompt=str(job_payload.get("prompt") or ""),
                        raw_video_path=raw_video_path,
                        workdir=workdir,
                    )
                elif pass_type == "upscale_4k":
                    source_vid = download_https_file(
                        str(job_payload.get("source_video_url") or ""),
                        workdir / "source.mp4",
                        MAX_VIDEO_DOWNLOAD_BYTES,
                        "source_video_url",
                    )
                    _execute_seedvr2_upscale(
                        source_video_path=source_vid,
                        raw_video_path=raw_video_path,
                    )
                else:
                    raise ValueError(f"Pass type {pass_type} is not assigned to L40S heavy_dit.")

                return _finalize_and_callback(
                    job_payload=job_payload,
                    gpu_tier=gpu_tier,
                    model_name=model_name,
                    started_at=started_at,
                    worker_job_id=worker_job_id,
                    raw_video_path=raw_video_path,
                    conformed_path=conformed_path,
                    audio_stem_path=None,
                )
        except Exception as exc:
            return _emit_failure_callback(
                job_payload=job_payload,
                gpu_tier=gpu_tier,
                model_name=model_name,
                started_at=started_at,
                worker_job_id=worker_job_id,
                error=exc,
            )


@app.function(
    image=base_image,
    secrets=[nidavellir_secret],
    scaledown_window=60,
    timeout=30,
)
@modal.fastapi_endpoint(method="POST")
async def dispatch(request: fastapi.Request) -> Any:
    """Fast async dispatcher (<200ms). Validates Bearer token & spawns right-sized GPU worker."""
    from fastapi.responses import JSONResponse

    expected_token = (os.environ.get("NIDAVELLIR_WORKER_API_KEY") or "").strip()
    if len(expected_token) < 16:
        return JSONResponse(
            status_code=503,
            content={"ok": False, "error": "Worker authentication is not configured."},
        )

    auth_header = (request.headers.get("authorization") or "").strip()
    if not auth_header.lower().startswith("bearer "):
        return JSONResponse(
            status_code=401,
            content={"ok": False, "error": "Missing bearer authorization header."},
        )
    candidate_token = auth_header[7:].strip()
    if not hmac.compare_digest(candidate_token.encode("utf-8"), expected_token.encode("utf-8")):
        return JSONResponse(
            status_code=401,
            content={"ok": False, "error": "Invalid authorization token."},
        )

    try:
        request_body = await request.json()
    except Exception as parse_exc:
        logger.warning("Invalid dispatcher JSON body: %s", _sanitize_error_message(str(parse_exc)))
        return JSONResponse(
            status_code=400,
            content={"ok": False, "error": "Invalid JSON request body."},
        )

    return _handle_dispatch_payload(request_body)


def _handle_dispatch_payload(request_body: dict[str, Any]) -> Any:
    from fastapi.responses import JSONResponse

    if not isinstance(request_body, dict):
        return JSONResponse(
            status_code=400,
            content={"ok": False, "error": "Payload must be a JSON object."},
        )

    job_id = str(request_body.get("job_id") or "").strip()
    if not JOB_ID_RE.match(job_id):
        return JSONResponse(
            status_code=400,
            content={"ok": False, "error": "Invalid job_id format."},
        )

    pass_type = str(request_body.get("pass_type") or "").strip()
    if pass_type not in VALID_PASS_TYPES:
        return JSONResponse(
            status_code=400,
            content={"ok": False, "error": "Unsupported studio pass_type."},
        )

    output_r2_key = str(request_body.get("output_r2_key") or "").strip()
    if not output_r2_key or ".." in output_r2_key:
        return JSONResponse(
            status_code=400,
            content={"ok": False, "error": "Invalid output_r2_key."},
        )

    try:
        output_put_url = validate_https_url(
            request_body.get("output_put_url"),
            "output_put_url",
        )
        callback_url = validate_https_url(
            request_body.get("callback_url"),
            "callback_url",
        )
        for optional_field in (
            "source_video_url",
            "source_image_url",
            "driving_video_url",
            "mask_png_url",
            "audio_stem_url",
        ):
            raw_val = request_body.get(optional_field)
            if raw_val is not None and str(raw_val).strip():
                validate_https_url(str(raw_val), optional_field)
    except ValueError as val_exc:
        return JSONResponse(
            status_code=400,
            content={"ok": False, "error": str(val_exc)},
        )

    medium_tag = str(request_body.get("medium_tag") or "").strip().lower()
    gpu_tier, model_name = resolve_gpu_route(pass_type, medium_tag)

    sanitized_payload: dict[str, Any] = {
        "job_id": job_id,
        "pass_type": pass_type,
        "medium_tag": medium_tag,
        "output_r2_key": output_r2_key,
        "output_put_url": output_put_url,
        "callback_url": callback_url,
        "source_video_url": request_body.get("source_video_url"),
        "source_image_url": request_body.get("source_image_url"),
        "driving_video_url": request_body.get("driving_video_url"),
        "mask_png_url": request_body.get("mask_png_url"),
        "audio_stem_url": request_body.get("audio_stem_url"),
        "duration_seconds": request_body.get("duration_seconds", 4.0),
        "camera_motion": request_body.get("camera_motion", "slow_push_in"),
        "prompt": str(request_body.get("prompt") or "")[:1500],
    }

    if gpu_tier == "fast_utility":
        call = NidavellirFastUtility().run_job.spawn(sanitized_payload)
    else:
        call = NidavellirHeavyDiT().run_job.spawn(sanitized_payload)

    worker_job_id = str(call.object_id)
    return JSONResponse(
        status_code=202,
        content={
            "ok": True,
            "job_id": job_id,
            "worker_job_id": worker_job_id,
            "gpu_tier": gpu_tier,
            "model_name": model_name,
            "status": "dispatched",
        },
    )
