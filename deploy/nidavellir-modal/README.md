# FableForge Nidavellir Modal Worker (Phase 26)

Right-sized serverless GPU worker for FableForge's **Nidavellir Studio Passes**, keeping Vercel completely non-blocking and scaling GPU containers to zero (`scaledown_window=60`, `enable_memory_snapshot=True`).

## GPU Classes & Model Licenses (Commercial-Safe)

| GPU Class | GPU | Studio Pass (`pass_type`) | Model & License | Notes |
| :--- | :--- | :--- | :--- | :--- |
| `NidavellirFastUtility` | `T4` | `lipsync_dub` | **MuseTalk 1.5** (MIT) | Lip-syncs faces to Room 4 locked A1 WAV stems |
| `NidavellirFastUtility` | `T4` | `upscale_4k` (`2d_anime` / `2_5d_illustrated`) | **Real-CUGAN** (MIT) | Preserves sharp cel lines |
| `NidavellirFastUtility` | `T4` | `parallax_2_5d` | **Depth-Anything-V2-Base-hf** (Apache-2.0) | Strictly **Base** (NOT `Large` NC!) |
| `NidavellirHeavyDiT` | `L40S` | `motion_transfer` | **Wan 2.2 Animate-2 14B FP8** (Apache-2.0) | Webcam/stunt/rig acting transfer |
| `NidavellirHeavyDiT` | `L40S` | `masked_inpaint` | **Wan 2.2 Video Inpaint** (Apache-2.0) | Feathered `(1 - α) * orig + α * gen` pixel freeze outside painted RGBA mask |
| `NidavellirHeavyDiT` | `L40S` | `upscale_4k` (`live_action_cinema` / `3d_cgi`) | **SeedVR2** (Apache-2.0) | Cinema texture & temporal stability |

All outputs are conformed to **24fps H.264 (`yuv420p`, `+faststart`)**, streamed via presigned `PUT` directly into Cloudflare R2, hashed with `SHA-256`, and reported via raw-byte `HMAC-SHA256` callback to `/api/webhooks/nidavellir` on both `completed` and `failed` states so Spark Credit holds settle or refund atomically.

## 3-Command Quickstart (`novoryzen` profile)

```bash
# 1. Activate the Modal profile
modal profile activate novoryzen

# 2. Create the worker secret (use strong random values >= 32 chars)
modal secret create fableforge-nidavellir-secrets \
  NIDAVELLIR_WORKER_API_KEY=<YOUR_BEARER_TOKEN> \
  NIDAVELLIR_WEBHOOK_SECRET=<YOUR_WEBHOOK_HMAC_SECRET> \
  HF_TOKEN=<YOUR_OPTIONAL_HF_TOKEN>

# 3. Deploy the app & copy the printed `dispatch` HTTPS endpoint URL
modal deploy deploy/nidavellir-modal/modal_worker.py
```

## Vercel Environment Setup

Add the following server-side variables in your Vercel project settings (and redeploy):

1. `NIDAVELLIR_WORKER_URL` = the HTTPS `dispatch` endpoint printed by `modal deploy`
2. `NIDAVELLIR_WORKER_API_KEY` = `<YOUR_BEARER_TOKEN>` (must match the Modal secret)
3. `NIDAVELLIR_WEBHOOK_SECRET` = `<YOUR_WEBHOOK_HMAC_SECRET>` (must match the Modal secret)

Verify readiness in **`/curator/system`** under **Compute Rail Readiness** — the **Modal GPU Pod** pill flips from `Standby` to `Ready` once both URL and bearer token are configured.

## Staging Model Weights

The persistent volume `fableforge-nidavellir-weights` mounts at `/weights`:

- `parallax_2_5d` automatically downloads and caches `depth-anything/Depth-Anything-V2-Base-hf` into `/weights/depth-anything-v2-base-hf` on first run.
- Stage the remaining model directories when enabling each pass:
  - `/weights/musetalk-1.5` (`scripts/inference.py`)
  - `/weights/real-cugan` (`upscale_video.py`)
  - `/weights/seedvr2` (`inference_cli.py`)
  - `/weights/wan2.2-animate-2-14b-fp8` (`generate_animate.py`)
  - `/weights/wan2.2-inpaint` (`generate_inpaint.py`)

If a pass is triggered before its weights are staged, the worker fails cleanly and emits a signed `status: "failed"` webhook so the caller's Spark Credit hold refunds automatically.

## Webhook Signing Contract

Callbacks are sent with `Content-Type: application/json` and:

- `x-nidavellir-timestamp`: Unix epoch seconds
- `x-nidavellir-signature`: `sha256=<hex>` computed as `HMAC-SHA256(NIDAVELLIR_WEBHOOK_SECRET, f"{timestamp}.{raw_body_utf8}")`

Verify signatures using constant-time byte comparison on the **raw** request body before parsing JSON.
