"""Caption AI - Flask backend for AI-powered image caption generation."""

from __future__ import annotations

import base64
import logging
import os
from io import BytesIO
from pathlib import Path
from typing import Any

import requests
from dotenv import load_dotenv
from flask import Flask, jsonify, request, send_from_directory
from flask_cors import CORS
from PIL import Image, UnidentifiedImageError
from werkzeug.exceptions import RequestEntityTooLarge

BASE_DIR = Path(__file__).resolve().parent.parent
FRONTEND_DIR = BASE_DIR / "frontend"

# Load environment variables from project root .env file
load_dotenv(BASE_DIR / ".env")

logging.basicConfig(
    level=logging.INFO,
    format="%(asctime)s [%(levelname)s] %(message)s",
)
logger = logging.getLogger("caption_ai")

ALLOWED_EXTENSIONS = {"jpg", "jpeg", "png", "webp"}
ALLOWED_PIL_FORMATS = {
    "JPEG": "image/jpeg",
    "PNG": "image/png",
    "WEBP": "image/webp",
}
ALLOWED_LANGUAGES = {"English", "Tamil"}
DEFAULT_LANGUAGE = "English"
MAX_PROMPT_LENGTH = 500
MAX_FILE_SIZE_MB = max(1, int(os.getenv("MAX_FILE_SIZE_MB", "10")))

app = Flask(__name__, static_folder=str(FRONTEND_DIR), static_url_path="")
app.config["MAX_CONTENT_LENGTH"] = MAX_FILE_SIZE_MB * 1024 * 1024
CORS(app, resources={r"/api/*": {"origins": "*"}})


class VisionAPIError(Exception):
    """Raised when the upstream AI vision API fails or is misconfigured."""

    def __init__(self, message: str, status_code: int = 502) -> None:
        super().__init__(message)
        self.message = message
        self.status_code = status_code


def _resolve_provider() -> tuple[str | None, str | None]:
    """Determine which AI provider and API key to use from environment variables."""
    explicit = os.getenv("AI_PROVIDER", "").strip().lower()
    gemini_key = os.getenv("GEMINI_API_KEY", "").strip()
    openai_key = os.getenv("OPENAI_API_KEY", "").strip()

    # Ignore placeholder values left over from .env.example
    if gemini_key == "your_gemini_api_key_here":
        gemini_key = ""
    if openai_key == "your_openai_api_key_here":
        openai_key = ""

    if explicit == "gemini":
        return ("gemini", gemini_key or None)
    if explicit == "openai":
        return ("openai", openai_key or None)

    if gemini_key:
        return ("gemini", gemini_key)
    if openai_key:
        return ("openai", openai_key)
    return (None, None)


def _validate_image_file(file_storage: Any) -> tuple[bytes, str]:
    """Validate uploaded file extension, size, and binary image integrity."""
    filename = (file_storage.filename or "").strip()
    if not filename:
        raise ValueError("Please select an image file to upload.")

    ext = filename.rsplit(".", 1)[-1].lower() if "." in filename else ""
    if ext not in ALLOWED_EXTENSIONS:
        raise ValueError(
            "Unsupported file type. Please upload a JPG, JPEG, PNG, or WEBP image."
        )

    raw_bytes = file_storage.read()
    if not raw_bytes:
        raise ValueError("The uploaded file appears to be empty.")

    max_bytes = MAX_FILE_SIZE_MB * 1024 * 1024
    if len(raw_bytes) > max_bytes:
        raise ValueError(
            f"File is too large. Maximum allowed size is {MAX_FILE_SIZE_MB} MB."
        )

    try:
        with Image.open(BytesIO(raw_bytes)) as img:
            img.verify()
        with Image.open(BytesIO(raw_bytes)) as img:
            img_format = (img.format or "").upper()
    except (UnidentifiedImageError, OSError) as exc:
        raise ValueError(
            "The selected file is not a valid or readable image."
        ) from exc

    mime_type = ALLOWED_PIL_FORMATS.get(img_format)
    if not mime_type:
        raise ValueError(
            "Unsupported image format. Please upload a valid JPG, JPEG, PNG, or WEBP image."
        )

    return raw_bytes, mime_type


def _build_vision_prompt(
    language: str,
    custom_prompt: str,
    regenerate: bool,
    previous_caption: str,
) -> str:
    """Construct clear instructions for the vision model."""
    language_instruction = (
        "Write the entire caption strictly in natural, fluent English."
        if language == "English"
        else (
            "Write the entire caption strictly in natural, fluent Tamil script (தமிழ்). "
            "Use authentic, engaging Tamil phrasing suitable for the context."
        )
    )

    parts = [
        "You are Caption AI, an expert visual storyteller and social media copywriter.",
        "Carefully analyze the uploaded image: identify objects, people, expressions, "
        "actions, setting, lighting, colors, mood, and overall context.",
        "Generate one cohesive, engaging, and relevant caption tailored to what is actually visible in the image.",
        language_instruction,
        "Output ONLY the final caption text itself—do not add introductory labels, quotes around the whole response, or explanations.",
    ]

    if custom_prompt:
        parts.append(
            f"Follow these user instructions closely while staying faithful to the image:\n"
            f"\"{custom_prompt}\""
        )

    if regenerate:
        regen_note = (
            "Generate a fresh, noticeably different caption with a new perspective, "
            "wording, and opening hook."
        )
        if previous_caption:
            regen_note += f' Avoid repeating or closely paraphrasing this previous caption: "{previous_caption}"'
        parts.append(regen_note)

    return "\n\n".join(parts)


def _handle_upstream_http_error(provider: str, response: requests.Response) -> None:
    """Map upstream AI API HTTP errors to safe, user-friendly error messages."""
    status = response.status_code
    detail = ""
    try:
        payload = response.json()
        err = payload.get("error", {})
        if isinstance(err, dict):
            detail = err.get("message", "")
        elif isinstance(err, str):
            detail = err
    except ValueError:
        detail = response.text[:200]

    logger.error("%s API error (%s): %s", provider, status, detail)

    if status in (401, 403):
        raise VisionAPIError(
            f"Authentication failed with the {provider.title()} API. Please verify your API key in .env.",
            status_code=502,
        )
    if status == 429:
        raise VisionAPIError(
            "AI service rate limit reached. Please wait a moment and try again.",
            status_code=429,
        )
    if status == 400:
        raise VisionAPIError(
            "The AI service could not process this image request. Please try another image or prompt.",
            status_code=400,
        )
    raise VisionAPIError(
        "The AI service is temporarily unavailable. Please try again shortly.",
        status_code=502,
    )


def _generate_with_gemini(
    api_key: str,
    image_bytes: bytes,
    mime_type: str,
    prompt: str,
    regenerate: bool,
) -> str:
    """Call Google Gemini Vision API via REST."""
    model = os.getenv("GEMINI_MODEL", "gemini-2.5-flash").strip() or "gemini-2.5-flash"
    url = f"https://generativelanguage.googleapis.com/v1beta/models/{model}:generateContent"

    encoded_image = base64.b64encode(image_bytes).decode("utf-8")
    payload = {
        "contents": [
            {
                "parts": [
                    {"text": prompt},
                    {
                        "inline_data": {
                            "mime_type": mime_type,
                            "data": encoded_image,
                        }
                    },
                ]
            }
        ],
        "generationConfig": {
            "temperature": 0.95 if regenerate else 0.7,
            "maxOutputTokens": 400,
        },
    }

    try:
        response = requests.post(
            url,
            headers={
                "Content-Type": "application/json",
                "x-goog-api-key": api_key,
            },
            json=payload,
            timeout=45,
        )
    except requests.Timeout as exc:
        raise VisionAPIError(
            "The AI request timed out. Please try again.", status_code=504
        ) from exc
    except requests.RequestException as exc:
        logger.error("Gemini connection error: %s", exc)
        raise VisionAPIError(
            "Could not reach the Gemini AI service. Please check your internet connection.",
            status_code=502,
        ) from exc

    if not response.ok:
        _handle_upstream_http_error("Gemini", response)

    data = response.json()
    candidates = data.get("candidates") or []
    if not candidates:
        block_reason = (data.get("promptFeedback") or {}).get("blockReason")
        if block_reason:
            raise VisionAPIError(
                "The AI safety filter declined to caption this image.",
                status_code=422,
            )
        raise VisionAPIError(
            "The AI model returned an empty response. Please try again.",
            status_code=502,
        )

    parts = ((candidates[0].get("content") or {}).get("parts")) or []
    caption = "".join(part.get("text", "") for part in parts).strip()
    if not caption:
        raise VisionAPIError(
            "The AI model did not generate any caption text. Please try again.",
            status_code=502,
        )
    return caption


def _generate_with_openai(
    api_key: str,
    image_bytes: bytes,
    mime_type: str,
    prompt: str,
    regenerate: bool,
) -> str:
    """Call OpenAI Vision API via Chat Completions REST."""
    model = os.getenv("OPENAI_MODEL", "gpt-4o-mini").strip() or "gpt-4o-mini"
    url = "https://api.openai.com/v1/chat/completions"

    encoded_image = base64.b64encode(image_bytes).decode("utf-8")
    data_url = f"data:{mime_type};base64,{encoded_image}"

    payload = {
        "model": model,
        "messages": [
            {
                "role": "user",
                "content": [
                    {"type": "text", "text": prompt},
                    {
                        "type": "image_url",
                        "image_url": {"url": data_url},
                    },
                ],
            }
        ],
        "temperature": 0.95 if regenerate else 0.7,
        "max_tokens": 400,
    }

    try:
        response = requests.post(
            url,
            headers={
                "Content-Type": "application/json",
                "Authorization": f"Bearer {api_key}",
            },
            json=payload,
            timeout=45,
        )
    except requests.Timeout as exc:
        raise VisionAPIError(
            "The AI request timed out. Please try again.", status_code=504
        ) from exc
    except requests.RequestException as exc:
        logger.error("OpenAI connection error: %s", exc)
        raise VisionAPIError(
            "Could not reach the OpenAI service. Please check your internet connection.",
            status_code=502,
        ) from exc

    if not response.ok:
        _handle_upstream_http_error("OpenAI", response)

    data = response.json()
    choices = data.get("choices") or []
    if not choices:
        raise VisionAPIError(
            "The AI model returned an empty response. Please try again.",
            status_code=502,
        )

    caption = ((choices[0].get("message") or {}).get("content") or "").strip()
    if not caption:
        raise VisionAPIError(
            "The AI model did not generate any caption text. Please try again.",
            status_code=502,
        )
    return caption


@app.errorhandler(RequestEntityTooLarge)
def handle_file_too_large(_err: RequestEntityTooLarge):
    """Return a clean JSON error when an upload exceeds MAX_CONTENT_LENGTH."""
    return (
        jsonify(
            {
                "error": f"File is too large. Maximum allowed size is {MAX_FILE_SIZE_MB} MB."
            }
        ),
        413,
    )


@app.route("/")
def serve_index():
    """Serve the main frontend page."""
    return send_from_directory(FRONTEND_DIR, "index.html")


@app.route("/api/health", methods=["GET"])
def health_check():
    """Return backend health and configuration status without exposing secrets."""
    provider, api_key = _resolve_provider()
    return jsonify(
        {
            "status": "ok",
            "configured": bool(provider and api_key),
            "provider": provider,
            "languages": sorted(ALLOWED_LANGUAGES),
            "default_language": DEFAULT_LANGUAGE,
            "max_file_size_mb": MAX_FILE_SIZE_MB,
        }
    )


@app.route("/api/generate-caption", methods=["POST"])
def generate_caption():
    """Analyze an uploaded image and generate an AI caption in English or Tamil."""
    provider, api_key = _resolve_provider()
    if not provider or not api_key:
        return (
            jsonify(
                {
                    "error": (
                        "AI API key is not configured on the server. "
                        "Please add GEMINI_API_KEY or OPENAI_API_KEY to your .env file and restart the backend."
                    )
                }
            ),
            503,
        )

    if "image" not in request.files:
        return jsonify({"error": "Please upload an image file first."}), 400

    language = (request.form.get("language") or DEFAULT_LANGUAGE).strip()
    if language not in ALLOWED_LANGUAGES:
        return (
            jsonify(
                {
                    "error": "Unsupported language selected. Only English and Tamil are supported."
                }
            ),
            400,
        )

    custom_prompt = (request.form.get("custom_prompt") or "").strip()
    if len(custom_prompt) > MAX_PROMPT_LENGTH:
        return (
            jsonify(
                {
                    "error": f"Custom prompt is too long (maximum {MAX_PROMPT_LENGTH} characters)."
                }
            ),
            400,
        )

    regenerate = (request.form.get("regenerate") or "").strip().lower() == "true"
    previous_caption = (request.form.get("previous_caption") or "").strip()[:1000]

    try:
        image_bytes, mime_type = _validate_image_file(request.files["image"])
    except ValueError as exc:
        return jsonify({"error": str(exc)}), 400

    prompt = _build_vision_prompt(
        language=language,
        custom_prompt=custom_prompt,
        regenerate=regenerate,
        previous_caption=previous_caption,
    )

    try:
        if provider == "gemini":
            caption = _generate_with_gemini(
                api_key=api_key,
                image_bytes=image_bytes,
                mime_type=mime_type,
                prompt=prompt,
                regenerate=regenerate,
            )
        else:
            caption = _generate_with_openai(
                api_key=api_key,
                image_bytes=image_bytes,
                mime_type=mime_type,
                prompt=prompt,
                regenerate=regenerate,
            )
    except VisionAPIError as exc:
        return jsonify({"error": exc.message}), exc.status_code
    except Exception:
        logger.exception("Unexpected error during caption generation")
        return (
            jsonify(
                {
                    "error": "An unexpected error occurred while generating the caption. Please try again."
                }
            ),
            500,
        )

    return jsonify(
        {
            "caption": caption,
            "language": language,
            "provider": provider,
        }
    )


if __name__ == "__main__":
    port = int(os.getenv("PORT", "5000"))
    debug = os.getenv("FLASK_DEBUG", "false").strip().lower() == "true"
    app.run(host="127.0.0.1", port=port, debug=debug)
