#!/usr/bin/env python3
# -*- coding: utf-8 -*-
r"""
Batch-generate Japanese pronunciation audio for data/all_words.json via local VOICEVOX API.

Default speaker: 雨晴はう (ノーマル)
Default endpoint: http://127.0.0.1:50021

Audio output layout & frontend path mapping rule:
  - Word audio:    audio/word/{level}/{order:04d}_{safe_head}.mp3
  - Example audio: audio/ex/{level}/{order:04d}_{safe_head}.mp3

  (When ffmpeg is not installed, .wav files are saved at the same paths with .wav extension.)

  Frontend JavaScript equivalent:
    function getAudioPath(item, kind = 'word', ext = 'mp3') {
      const safeHead = String(item.head || '')
        .replace(/[\\/:*?"<>|]/g, '_')
        .replace(/[\x00-\x1f]/g, '_')
        .replace(/[\s.]+$/, '') || String(item.id || 'word');
      const orderStr = String(item.order).padStart(4, '0');
      return `audio/${kind}/${item.level}/${orderStr}_${safeHead}.${ext}`;
    }

Zero third-party Python dependencies required (uses Python 3 standard library only).
Optional: install ffmpeg so WAV files are automatically converted to mono 48kbps MP3.
"""

from __future__ import annotations

import argparse
import json
import re
import shutil
import subprocess
import sys
import time
import urllib.error
import urllib.parse
import urllib.request
from pathlib import Path
from typing import Any

# Ensure Japanese characters print cleanly on Windows consoles (GBK/CP936, etc.)
if hasattr(sys.stdout, "reconfigure"):
    sys.stdout.reconfigure(encoding="utf-8", errors="replace")
if hasattr(sys.stderr, "reconfigure"):
    sys.stderr.reconfigure(encoding="utf-8", errors="replace")

DEFAULT_BASE_URL = "http://127.0.0.1:50021"
DEFAULT_SPEAKER = "雨晴はう"
DEFAULT_STYLE = "ノーマル"
DEFAULT_SPEED = 0.75
DEFAULT_INPUT = "data/all_words.json"
DEFAULT_OUTPUT_DIR = "audio"

VALID_LEVELS = ("N5", "N4", "N3", "N2", "N1")
LEVEL_ORDER = {"N5": 1, "N4": 2, "N3": 3, "N2": 4, "N1": 5}

# Windows illegal filename characters \ / : * ? " < > | and ASCII control chars
ILLEGAL_FILENAME_RE = re.compile(r'[\\/:*?"<>|\x00-\x1f]')


def sanitize_filename(name: str, fallback: str = "word") -> str:
    """Replace Windows-illegal filename characters with '_' and strip trailing dots/spaces."""
    cleaned = ILLEGAL_FILENAME_RE.sub("_", str(name or ""))
    cleaned = cleaned.rstrip(" .")
    return cleaned or fallback


def build_audio_path(
    output_dir: Path,
    kind: str,
    level: str,
    order: int,
    head: str,
    ext: str,
    fallback_id: str = "word",
) -> Path:
    """Build output audio path: {output_dir}/{kind}/{level}/{order:04d}_{safe_head}.{ext}."""
    safe_head = sanitize_filename(head, fallback=sanitize_filename(fallback_id))
    filename = f"{int(order):04d}_{safe_head}.{ext}"
    return output_dir / kind / level / filename


def http_request(
    url: str,
    method: str = "GET",
    body: bytes | None = None,
    headers: dict[str, str] | None = None,
    timeout: float = 60.0,
) -> bytes:
    """Perform an HTTP request using urllib and return raw response bytes."""
    req = urllib.request.Request(url, data=body, method=method, headers=headers or {})
    try:
        with urllib.request.urlopen(req, timeout=timeout) as resp:
            return resp.read()
    except urllib.error.HTTPError as exc:
        detail = ""
        try:
            detail = exc.read().decode("utf-8", errors="replace").strip()
        except Exception:
            pass
        msg = f"HTTP {exc.code} {exc.reason}"
        if detail:
            msg += f" - {detail[:200]}"
        raise RuntimeError(msg) from exc
    except urllib.error.URLError as exc:
        raise RuntimeError(f"Connection error: {exc.reason}") from exc


def fetch_speakers(base_url: str, timeout: float) -> list[dict[str, Any]]:
    """Query GET /speakers once and return the parsed speaker list."""
    url = f"{base_url.rstrip('/')}/speakers"
    raw = http_request(url, method="GET", timeout=timeout)
    return json.loads(raw.decode("utf-8"))


def find_speaker_id_in_list(
    speakers: list[dict[str, Any]],
    speaker_name: str,
    style_name: str,
) -> int:
    """Resolve the numeric speaker ID for name + style from a fetched /speakers list."""
    for speaker in speakers:
        if speaker.get("name") == speaker_name:
            for style in speaker.get("styles", []):
                if style.get("name") == style_name:
                    return int(style["id"])
            available_styles = [s.get("name", "") for s in speaker.get("styles", [])]
            raise ValueError(
                f"已找到角色「{speaker_name}」，但未找到风格「{style_name}」。"
                f"可用风格：{', '.join(available_styles)}"
            )

    available_names = [s.get("name", "") for s in speakers]
    sample = ", ".join(available_names[:20])
    more = f" ...（共 {len(available_names)} 个角色）" if len(available_names) > 20 else ""
    raise ValueError(
        f"在 VOICEVOX 中未找到角色「{speaker_name}」。"
        f"可用角色：{sample}{more}"
    )


def resolve_speakers(
    base_url: str,
    speaker_names: list[str],
    style_name: str,
    timeout: float,
) -> list[tuple[str, int]]:
    """Resolve one or more speaker names to (name, style_id) pairs via a single /speakers call."""
    speakers_data = fetch_speakers(base_url, timeout=timeout)
    resolved: list[tuple[str, int]] = []
    for name in speaker_names:
        sid = find_speaker_id_in_list(speakers_data, name, style_name)
        resolved.append((name, sid))
    return resolved


def parse_speakers_arg(raw_speakers: str) -> list[str]:
    """Split a comma-separated --speakers string (supports ASCII ',' and full-width '，')."""
    names = [s.strip() for s in re.split(r"[,，]", raw_speakers) if s.strip()]
    return names


def synthesize_wav(
    base_url: str,
    text: str,
    speaker_id: int,
    timeout: float,
    speed: float = DEFAULT_SPEED,
) -> bytes:
    """Call POST /audio_query, apply speedScale, then call POST /synthesis and return WAV bytes."""
    base = base_url.rstrip("/")
    query_params = urllib.parse.urlencode({"text": text, "speaker": speaker_id})
    query_url = f"{base}/audio_query?{query_params}"
    audio_query_bytes = http_request(query_url, method="POST", body=b"", timeout=timeout)

    audio_query = json.loads(audio_query_bytes.decode("utf-8"))
    audio_query["speedScale"] = speed
    synth_body = json.dumps(audio_query, ensure_ascii=False).encode("utf-8")

    synth_params = urllib.parse.urlencode({"speaker": speaker_id})
    synth_url = f"{base}/synthesis?{synth_params}"
    wav_bytes = http_request(
        synth_url,
        method="POST",
        body=synth_body,
        headers={"Content-Type": "application/json"},
        timeout=timeout,
    )
    if not wav_bytes:
        raise RuntimeError("VOICEVOX returned empty audio payload")
    return wav_bytes


def convert_wav_to_mp3(ffmpeg_path: str, wav_path: Path, mp3_path: Path) -> None:
    """Convert WAV to mono 48kbps MP3 atomically via a temporary output file."""
    tmp_mp3 = mp3_path.with_name(f".{mp3_path.name}.tmp.mp3")
    cmd = [
        ffmpeg_path,
        "-y",
        "-hide_banner",
        "-loglevel", "error",
        "-i", str(wav_path),
        "-ac", "1",
        "-b:a", "48k",
        "-codec:a", "libmp3lame",
        str(tmp_mp3),
    ]
    try:
        result = subprocess.run(cmd, capture_output=True, text=True, encoding="utf-8", errors="replace")
        if result.returncode != 0:
            err = (result.stderr or result.stdout or "").strip()
            raise RuntimeError(f"ffmpeg 转换失败 (code {result.returncode}): {err[:240]}")
        if not tmp_mp3.exists() or tmp_mp3.stat().st_size == 0:
            raise RuntimeError("ffmpeg 生成了空文件")
        tmp_mp3.replace(mp3_path)
    finally:
        if tmp_mp3.exists():
            try:
                tmp_mp3.unlink()
            except OSError:
                pass


def format_size(size_bytes: int) -> str:
    if size_bytes >= 1024:
        return f"{size_bytes / 1024:.1f}KB"
    return f"{size_bytes}B"


def generate_audio_file(
    *,
    base_url: str,
    speaker_id: int,
    text: str,
    target_path: Path,
    wav_fallback_path: Path,
    ffmpeg_path: str | None,
    retries: int,
    timeout: float,
    overwrite: bool,
    speed: float = DEFAULT_SPEED,
) -> tuple[str, str]:
    """
    Generate a single word or example audio file with resume and retry support.

    Returns:
      (status_code, detail)
      status_code in {'OK', 'CONVERTED', 'SKIP', 'EMPTY', 'FAIL'}
    """
    clean_text = str(text or "").strip()
    if not clean_text:
        return "EMPTY", "文本为空"

    # Resume: skip if final target already exists and is non-empty
    if not overwrite and target_path.exists() and target_path.stat().st_size > 0:
        return "SKIP", format_size(target_path.stat().st_size)

    target_path.parent.mkdir(parents=True, exist_ok=True)

    # If ffmpeg is now available and an earlier run left a .wav, convert it without re-synthesizing
    if (
        ffmpeg_path
        and not overwrite
        and wav_fallback_path.exists()
        and wav_fallback_path.stat().st_size > 0
    ):
        try:
            convert_wav_to_mp3(ffmpeg_path, wav_fallback_path, target_path)
            try:
                wav_fallback_path.unlink()
            except OSError:
                pass
            return "CONVERTED", format_size(target_path.stat().st_size)
        except Exception:
            # Fall back to normal synthesis + retry if the old wav was corrupted
            pass

    last_err = ""
    for attempt in range(1, max(1, retries) + 1):
        tmp_wav = target_path.with_name(f".{target_path.stem}.tmp.wav")
        try:
            wav_bytes = synthesize_wav(
                base_url,
                clean_text,
                speaker_id,
                timeout=timeout,
                speed=speed,
            )
            tmp_wav.write_bytes(wav_bytes)

            if ffmpeg_path:
                convert_wav_to_mp3(ffmpeg_path, tmp_wav, target_path)
            else:
                tmp_wav.replace(target_path)

            size_str = format_size(target_path.stat().st_size)
            return "OK", size_str
        except Exception as exc:
            last_err = str(exc)
            if attempt < retries:
                wait_sec = min(10.0, 1.0 * attempt)
                time.sleep(wait_sec)
        finally:
            if tmp_wav.exists():
                try:
                    tmp_wav.unlink()
                except OSError:
                    pass

    return "FAIL", f"重试 {retries} 次后失败: {last_err}"


def load_and_filter_words(
    input_path: Path,
    level: str | None,
    limit: int | None,
) -> list[dict[str, Any]]:
    """Load vocabulary JSON, optionally filter by JLPT level, sort, and slice."""
    with input_path.open("r", encoding="utf-8") as fh:
        words = json.load(fh)

    if not isinstance(words, list):
        raise ValueError(f"{input_path} 不是有效的词条数组 JSON")

    if level:
        target_level = level.upper()
        words = [w for w in words if str(w.get("level", "")).upper() == target_level]

    words.sort(
        key=lambda w: (
            LEVEL_ORDER.get(str(w.get("level", "")).upper(), 99),
            int(w.get("order", 0)),
        )
    )

    if limit is not None:
        if limit <= 0:
            return []
        words = words[:limit]

    return words


def parse_args() -> argparse.Namespace:
    parser = argparse.ArgumentParser(
        description="通过本地 VOICEVOX API 批量生成 JLPT 日语词汇与例句音频",
        formatter_class=argparse.ArgumentDefaultsHelpFormatter,
    )
    parser.add_argument(
        "--url",
        default=DEFAULT_BASE_URL,
        help="VOICEVOX Engine API 地址",
    )
    parser.add_argument(
        "--speaker",
        default=DEFAULT_SPEAKER,
        help="单角色模式：VOICEVOX 角色名称（未传入 --speakers 时生效）",
    )
    parser.add_argument(
        "--speakers",
        default=None,
        help="多角色轮流配音：逗号分隔的角色名列表，如 \"四国めたん,九州そら,玄野武宏,剣崎雌雄\"",
    )
    parser.add_argument(
        "--style",
        default=DEFAULT_STYLE,
        help="VOICEVOX 角色风格名称（单角色与多角色默认均为「ノーマル」）",
    )
    parser.add_argument(
        "--speed",
        type=float,
        default=DEFAULT_SPEED,
        help="语速倍率（写入 /audio_query 返回 JSON 的 speedScale，如 0.75 / 0.85 / 1.0）",
    )
    parser.add_argument(
        "--input",
        default=DEFAULT_INPUT,
        help="词库 JSON 文件路径",
    )
    parser.add_argument(
        "--output-dir",
        default=DEFAULT_OUTPUT_DIR,
        help="音频输出根目录（其下会创建 word/ 和 ex/ 子目录）",
    )
    parser.add_argument(
        "--level",
        choices=VALID_LEVELS,
        type=str.upper,
        default=None,
        help="仅生成指定 JLPT 级别（不填则处理全部级别）",
    )
    parser.add_argument(
        "--limit",
        type=int,
        default=None,
        help="最多处理前 N 个词条（方便先试跑听效果）",
    )
    parser.add_argument(
        "--type",
        dest="audio_type",
        choices=("word", "ex", "both"),
        default="both",
        help="生成内容类型：word（单词）、ex（例句）、both（两者）",
    )
    parser.add_argument(
        "--retries",
        type=int,
        default=3,
        help="单条音频失败时自动重试次数",
    )
    parser.add_argument(
        "--timeout",
        type=float,
        default=60.0,
        help="单次 API 请求超时时间（秒）",
    )
    parser.add_argument(
        "--overwrite",
        action="store_true",
        help="强制覆盖已存在的音频文件（默认开启断点续传跳过）",
    )
    return parser.parse_args()


def main() -> int:
    args = parse_args()

    if args.speed <= 0:
        print("[错误] --speed 必须大于 0。", file=sys.stderr)
        return 1

    script_dir = Path(__file__).resolve().parent
    project_root = script_dir.parent

    input_path = Path(args.input)
    if not input_path.is_absolute() and not input_path.exists():
        candidate = project_root / input_path
        if candidate.exists():
            input_path = candidate

    if not input_path.exists():
        print(f"[错误] 找不到词库文件：{input_path}", file=sys.stderr)
        return 1

    output_dir = Path(args.output_dir)
    if not output_dir.is_absolute() and not (Path.cwd() / "data").exists():
        output_dir = project_root / output_dir

    # Detect ffmpeg once
    ffmpeg_path = shutil.which("ffmpeg")
    ext = "mp3" if ffmpeg_path else "wav"

    # Determine single-speaker vs multi-speaker list
    if args.speakers is not None:
        speaker_names = parse_speakers_arg(args.speakers)
        if not speaker_names:
            print("[错误] --speakers 参数不能为空。", file=sys.stderr)
            return 1
        multi_mode = True
    else:
        speaker_names = [args.speaker]
        multi_mode = False

    print(f"VOICEVOX API: {args.url}", flush=True)
    if multi_mode:
        print(
            f"多角色轮流模式（风格: {args.style}）: {', '.join(speaker_names)} | 语速(speedScale): {args.speed}",
            flush=True,
        )
    else:
        print(
            f"目标角色/风格: {args.speaker}（{args.style}） | 语速(speedScale): {args.speed}",
            flush=True,
        )

    if ffmpeg_path:
        print(f"ffmpeg: 已检测到 ({ffmpeg_path}) -> 输出单声道 48kbps MP3", flush=True)
    else:
        print(
            "[提示] 未检测到 ffmpeg，将先保留生成的 .wav 文件。"
            "如需自动转为 48kbps 单声道 MP3，请先安装 ffmpeg（例如：winget install Gyan.FFmpeg）。",
            flush=True,
        )

    # Resolve speaker ID(s) from /speakers (single HTTP call)
    try:
        resolved_speakers = resolve_speakers(
            args.url,
            speaker_names,
            args.style,
            timeout=args.timeout,
        )
    except Exception as exc:
        print(f"[错误] 无法获取 speaker ID：{exc}", file=sys.stderr)
        print(
            f"请确认本机 VOICEVOX 或 VOICEVOX Engine 已启动并监听 {args.url}。",
            file=sys.stderr,
        )
        return 1

    resolved_summary = ", ".join(f"{name}={sid}" for name, sid in resolved_speakers)
    print(f"已解析 Speaker ID: {resolved_summary}", flush=True)

    # Load and filter vocabulary list
    try:
        words = load_and_filter_words(input_path, args.level, args.limit)
    except Exception as exc:
        print(f"[错误] 读取词库失败：{exc}", file=sys.stderr)
        return 1

    total = len(words)
    if total == 0:
        print("没有需要处理的词条。", flush=True)
        return 0

    kinds = ("word", "ex") if args.audio_type == "both" else (args.audio_type,)
    print(
        f"开始处理：共 {total} 个词条 | 级别={args.level or '全部'} | 类型={args.audio_type} | "
        f"断点续传={'关闭(--overwrite)' if args.overwrite else '开启'}",
        flush=True,
    )
    print("-" * 64, flush=True)

    stats = {"OK": 0, "CONVERTED": 0, "SKIP": 0, "EMPTY": 0, "FAIL": 0}
    start_time = time.monotonic()

    try:
        for idx, item in enumerate(words, start=1):
            level = str(item.get("level", "")).upper()
            order = int(item.get("order", 0))
            head = str(item.get("head", ""))
            item_id = str(item.get("id", f"{level}-{order}"))
            code_label = f"{level}-{order:04d}"

            # Deterministic rotation by entry order (same speaker for both word & example)
            speaker_name, speaker_id = resolved_speakers[max(0, order - 1) % len(resolved_speakers)]

            statuses: list[str] = []
            for kind in kinds:
                if kind == "word":
                    text = str(item.get("kana") or head)
                else:
                    example = item.get("example") or {}
                    text = str(example.get("jp") or "") if isinstance(example, dict) else ""

                target_path = build_audio_path(
                    output_dir=output_dir,
                    kind=kind,
                    level=level,
                    order=order,
                    head=head,
                    ext=ext,
                    fallback_id=item_id,
                )
                wav_fallback_path = build_audio_path(
                    output_dir=output_dir,
                    kind=kind,
                    level=level,
                    order=order,
                    head=head,
                    ext="wav",
                    fallback_id=item_id,
                )

                status, detail = generate_audio_file(
                    base_url=args.url,
                    speaker_id=speaker_id,
                    text=text,
                    target_path=target_path,
                    wav_fallback_path=wav_fallback_path,
                    ffmpeg_path=ffmpeg_path,
                    retries=args.retries,
                    timeout=args.timeout,
                    overwrite=args.overwrite,
                    speed=args.speed,
                )
                stats[status] += 1
                statuses.append(f"{kind}: {status} ({detail})" if detail else f"{kind}: {status}")

            print(
                f"[{idx}/{total}] {code_label} {head} [{speaker_name}] | {' | '.join(statuses)}",
                flush=True,
            )
    except KeyboardInterrupt:
        print("\n[中断] 已收到 Ctrl+C，已完成的音频会保留；下次运行将自动断点续传。", flush=True)
        return 130

    elapsed = time.monotonic() - start_time
    print("-" * 64, flush=True)
    print(
        f"完成！耗时 {elapsed:.1f}s | "
        f"新生成: {stats['OK']} | 补转MP3: {stats['CONVERTED']} | "
        f"跳过: {stats['SKIP']} | 空文本: {stats['EMPTY']} | 失败: {stats['FAIL']}",
        flush=True,
    )
    if not ffmpeg_path and stats["OK"] > 0:
        print(
            "[提醒] 当前输出为 .wav 文件。安装 ffmpeg（winget install Gyan.FFmpeg）后重新运行，"
            "脚本会自动把已有 .wav 转为单声道 48kbps MP3 并删除原 .wav。",
            flush=True,
        )

    return 1 if stats["FAIL"] > 0 else 0


if __name__ == "__main__":
    raise SystemExit(main())
