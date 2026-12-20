# ✨ Caption AI — AI-Powered Caption Generator

Caption AI is a responsive full-stack web application that analyzes uploaded images using an AI Vision model and generates meaningful, engaging captions in **English** or **Tamil**.

---

## Key Features

- **Modern Responsive UI**: Light lavender and soft blue gradient design with a two-card side-by-side layout that adapts cleanly across desktop, tablet, and mobile screens.
- **Drag & Drop + Browse Upload**: Supports `JPG`, `JPEG`, `PNG`, and `WEBP` images with live image preview, file name/size display, validation, upload progress indicator, and **Replace** / **Remove** controls.
- **Custom Prompt Support**: Optional prompt field to specify tone, platform style (e.g., Instagram, LinkedIn), hashtags, or length.
- **Bilingual Output (English & Tamil)**: Language selector supporting **English** (default) and **Tamil** (`தமிழ்`).
- **AI Vision Integration**: Backend powered by Flask and AI Vision APIs (**Google Gemini Vision** or **OpenAI Vision**) with secure environment variable management.
- **Interactive Output Actions**:
  - **Copy Caption**: Copies the generated caption directly to the clipboard.
  - **Regenerate Caption**: Produces a fresh caption variation for the same uploaded image.
  - **Start Over**: Resets the uploaded image, custom prompt, language selection, and generated output.

---

## Project Structure

```text
caption-AI/
├── frontend/
│   ├── index.html       # Responsive UI layout & two-card structure
│   ├── style.css        # Lavender/soft-blue theme, animations & responsive rules
│   └── script.js        # Upload validation, XHR progress, API calls & UI state
├── backend/
│   ├── app.py           # Flask server, image validation & AI Vision API integration
│   └── requirements.txt # Python dependencies
├── .env.example         # Template for required environment variables
├── .gitignore
└── README.md
```

---

## Prerequisites

- **Python 3.10+**
- An API key for either:
  - **Google Gemini API** (Recommended — free tier available at [Google AI Studio](https://aistudio.google.com/apikey))
  - **OpenAI API** ([OpenAI Platform](https://platform.openai.com/api-keys))

---

## Setup & Installation

### 1. Create and Activate a Python Virtual Environment

**Windows (PowerShell):**
```powershell
python -m venv .venv
.\.venv\Scripts\Activate.ps1
```

**macOS / Linux:**
```bash
python3 -m venv .venv
source .venv/bin/activate
```

### 2. Install Backend Dependencies

```bash
pip install -r backend/requirements.txt
```

### 3. Configure Environment Variables

Copy `.env.example` to `.env` in the project root:

**Windows (PowerShell):**
```powershell
Copy-Item .env.example .env
```

**macOS / Linux:**
```bash
cp .env.example .env
```

Open `.env` and add your API key (for example, using Google Gemini):

```env
AI_PROVIDER=gemini
GEMINI_API_KEY=your_actual_gemini_api_key
GEMINI_MODEL=gemini-2.5-flash
```

> **Security Note:** Never put your API key in `frontend/` files or commit `.env` to Git. All AI API requests are executed securely on the Flask backend.

---

## Running the Application

Start the Flask server from the project root:

```bash
python backend/app.py
```

Then open your browser and visit:

```text
http://127.0.0.1:5000
```

Flask serves both the frontend interface (`/`) and the backend API endpoints (`/api/health` and `/api/generate-caption`).

---

## API Endpoints

### `GET /api/health`
Returns server health, whether an AI key is configured, active provider name, supported languages (`["English", "Tamil"]`), and max upload size.

### `POST /api/generate-caption`
Accepts `multipart/form-data`:
- `image`: Image file (`JPG`, `JPEG`, `PNG`, `WEBP`, up to `MAX_FILE_SIZE_MB`, default `10` MB)
- `language`: `"English"` (default) or `"Tamil"`
- `custom_prompt`: Optional user instruction string (max 500 chars)
- `regenerate`: `"true"` or `"false"`
- `previous_caption`: Optional previous caption text used when regenerating

**Success Response (`200 OK`):**
```json
{
  "caption": "Golden hour reflections dancing across calm evening waters.",
  "language": "English",
  "provider": "gemini"
}
```

---

## Troubleshooting

- **"AI API key is not configured on the server"**: Ensure `.env` exists in the project root and contains a valid `GEMINI_API_KEY` or `OPENAI_API_KEY`, then restart `python backend/app.py`.
- **"Backend Offline" status pill**: Make sure `python backend/app.py` is running and accessible on port `5000`.
- **Upload rejected**: Verify the image is a valid `JPG`, `JPEG`, `PNG`, or `WEBP` file under 10 MB.
