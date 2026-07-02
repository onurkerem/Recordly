#!/usr/bin/env python3
"""CLI wrapper around faster-whisper for the Recordly auto-captions pipeline."""

import argparse
import json
import sys
import os
from dataclasses import asdict


def check_install(model_name: str) -> None:
    """Verify faster-whisper is importable and report model cache path."""
    try:
        from faster_whisper import WhisperModel
        from huggingface_hub import scan_cache_dir
    except ImportError as exc:
        print(json.dumps({"error": f"Import failed: {exc}"}))
        sys.exit(1)

    cache_dir = os.environ.get(
        "HF_HOME", os.path.join(os.path.expanduser("~"), ".cache", "huggingface")
    )

    model_cached = False
    model_path = None
    try:
        cache_info = scan_cache_dir()
        for repo in cache_info.repos:
            if model_name in repo.repo_id.lower() or "large-v3" in repo.repo_id.lower():
                model_cached = True
                for revision in repo.revisions:
                    model_path = str(revision.snapshot_path)
                    break
                break
    except Exception:
        pass

    print(json.dumps({
        "importable": True,
        "model_name": model_name,
        "model_cached": model_cached,
        "model_path": model_path,
        "cache_dir": cache_dir,
    }))


def download_model(model_name: str, device: str, compute_type: str) -> None:
    """Download the model without transcribing, reporting progress to stderr."""
    from faster_whisper import WhisperModel

    os.environ["HF_HUB_DISABLE_TELEMETRY"] = "1"

    print(f"[transcribe] Downloading model {model_name}...", file=sys.stderr)

    try:
        model = WhisperModel(model_name, device=device, compute_type=compute_type)
        print("DOWNLOAD_COMPLETE", file=sys.stderr, flush=True)
    except Exception as exc:
        print(f"DOWNLOAD_ERROR:{exc}", file=sys.stderr, flush=True)
        sys.exit(1)


def transcribe(
    audio_path: str,
    language: str,
    output_path: str,
    model_name: str,
    device: str,
    compute_type: str,
) -> None:
    """Transcribe audio and write JSON output."""
    from faster_whisper import WhisperModel

    print(f"[transcribe] Loading model {model_name}...", file=sys.stderr, flush=True)
    model = WhisperModel(model_name, device=device, compute_type=compute_type)

    effective_language = language if language and language != "auto" else None
    print(
        f"[transcribe] Transcribing {audio_path} (language={effective_language or 'auto'})...",
        file=sys.stderr,
        flush=True,
    )

    segments_generator, info = model.transcribe(
        audio_path,
        language=effective_language,
        word_timestamps=True,
        beam_size=5,
    )

    segments = list(segments_generator)

    print(
        f"[transcribe] Detected language '{info.language}' "
        f"(probability {info.language_probability:.2f}), "
        f"duration {info.duration:.1f}s, {len(segments)} segments",
        file=sys.stderr,
        flush=True,
    )

    result = {
        "segments": [
            {
                "id": seg.id,
                "start": seg.start,
                "end": seg.end,
                "text": seg.text.strip(),
                "words": [
                    {
                        "start": w.start,
                        "end": w.end,
                        "word": w.word,
                        "probability": w.probability,
                    }
                    for w in (seg.words or [])
                ],
            }
            for seg in segments
        ],
        "info": {
            "language": info.language,
            "language_probability": info.language_probability,
            "duration": info.duration,
        },
    }

    with open(output_path, "w", encoding="utf-8") as f:
        json.dump(result, f, ensure_ascii=False, indent=2)

    print(f"[transcribe] Output written to {output_path}", file=sys.stderr, flush=True)


def main() -> None:
    parser = argparse.ArgumentParser(description="Recordly transcription sidecar")
    parser.add_argument("--audio", help="Path to audio file to transcribe")
    parser.add_argument("--language", default="auto", help="Language code (e.g. 'tr', 'en', 'auto')")
    parser.add_argument("--output", help="Path to write JSON output")
    parser.add_argument(
        "--model", default="large-v3", help="faster-whisper model name (default: large-v3)"
    )
    parser.add_argument("--device", default="cpu", help="Device: cpu or cuda (default: cpu)")
    parser.add_argument(
        "--compute-type", default="int8", help="Compute type (default: int8)"
    )
    parser.add_argument(
        "--download-model",
        action="store_true",
        help="Download model without transcribing",
    )
    parser.add_argument(
        "--check-install",
        action="store_true",
        help="Verify faster-whisper is importable",
    )

    args = parser.parse_args()

    if args.check_install:
        check_install(args.model)
        return

    if args.download_model:
        download_model(args.model, args.device, args.compute_type)
        return

    if not args.audio or not args.output:
        parser.error("--audio and --output are required for transcription")

    if not os.path.isfile(args.audio):
        print(f"Error: Audio file not found: {args.audio}", file=sys.stderr)
        sys.exit(1)

    transcribe(args.audio, args.language, args.output, args.model, args.device, args.compute_type)


if __name__ == "__main__":
    main()
