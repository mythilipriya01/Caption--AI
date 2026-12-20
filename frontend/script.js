(() => {
  "use strict";

  const ALLOWED_TYPES = new Set(["image/jpeg", "image/png", "image/webp"]);
  const ALLOWED_EXTENSIONS = new Set(["jpg", "jpeg", "png", "webp"]);
  const MAX_PROMPT_LENGTH = 500;
  let maxFileSizeMb = 10;
  let apiBaseUrl = window.location.protocol === "file:" ? "http://127.0.0.1:5000" : "";

  const state = {
    selectedFile: null,
    previewUrl: null,
    generatedCaption: "",
    isGenerating: false,
  };

  // DOM Elements
  const navToggle = document.getElementById("navToggle");
  const navMenu = document.getElementById("navMenu");
  const apiStatusPill = document.getElementById("apiStatusPill");
  const apiStatusText = document.getElementById("apiStatusText");

  const dropZone = document.getElementById("dropZone");
  const fileInput = document.getElementById("fileInput");
  const browseBtn = document.getElementById("browseBtn");
  const replaceBtn = document.getElementById("replaceBtn");
  const removeBtn = document.getElementById("removeBtn");
  const dropPrompt = document.getElementById("dropPrompt");
  const previewContainer = document.getElementById("previewContainer");
  const imagePreview = document.getElementById("imagePreview");
  const fileNameEl = document.getElementById("fileName");
  const fileSizeEl = document.getElementById("fileSize");

  const uploadProgressWrap = document.getElementById("uploadProgressWrap");
  const uploadProgressLabel = document.getElementById("uploadProgressLabel");
  const uploadProgressPercent = document.getElementById("uploadProgressPercent");
  const uploadProgressBar = document.getElementById("uploadProgressBar");
  const uploadError = document.getElementById("uploadError");

  const customPromptInput = document.getElementById("customPrompt");
  const promptCounter = document.getElementById("promptCounter");
  const languageSelect = document.getElementById("languageSelect");
  const generateBtn = document.getElementById("generateBtn");
  const generateBtnSpinner = document.getElementById("generateBtnSpinner");
  const generateBtnText = document.getElementById("generateBtnText");

  const outputLangBadge = document.getElementById("outputLangBadge");
  const outputEmpty = document.getElementById("outputEmpty");
  const outputLoading = document.getElementById("outputLoading");
  const loadingTitle = document.getElementById("loadingTitle");
  const loadingSubtitle = document.getElementById("loadingSubtitle");
  const outputError = document.getElementById("outputError");
  const outputErrorMessage = document.getElementById("outputErrorMessage");
  const outputResult = document.getElementById("outputResult");
  const captionTextEl = document.getElementById("captionText");
  const captionMetaEl = document.getElementById("captionMeta");

  const copyBtn = document.getElementById("copyBtn");
  const copyBtnText = document.getElementById("copyBtnText");
  const regenerateBtn = document.getElementById("regenerateBtn");
  const startOverBtn = document.getElementById("startOverBtn");

  // Format bytes to human-readable string
  function formatFileSize(bytes) {
    if (bytes < 1024) return `${bytes} B`;
    if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
    return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
  }

  function showUploadError(message) {
    uploadError.textContent = message;
    uploadError.classList.remove("hidden");
  }

  function clearUploadError() {
    uploadError.textContent = "";
    uploadError.classList.add("hidden");
  }

  function setUploadProgress(percent, label) {
    uploadProgressWrap.classList.remove("hidden");
    const clamped = Math.max(0, Math.min(100, Math.round(percent)));
    uploadProgressPercent.textContent = `${clamped}%`;
    uploadProgressBar.style.width = `${clamped}%`;
    if (label) {
      uploadProgressLabel.textContent = label;
    }
  }

  function hideUploadProgress() {
    uploadProgressWrap.classList.add("hidden");
    uploadProgressBar.style.width = "0%";
    uploadProgressPercent.textContent = "0%";
  }

  function setOutputState(mode, payload = {}) {
    outputEmpty.classList.add("hidden");
    outputLoading.classList.add("hidden");
    outputError.classList.add("hidden");
    outputResult.classList.add("hidden");

    if (mode === "empty") {
      outputEmpty.classList.remove("hidden");
      outputLangBadge.classList.add("hidden");
      copyBtn.disabled = true;
      regenerateBtn.disabled = true;
    } else if (mode === "loading") {
      outputLoading.classList.remove("hidden");
      loadingTitle.textContent = payload.title || "Analyzing your image...";
      loadingSubtitle.textContent =
        payload.subtitle || "Identifying objects, mood, and context with AI vision.";
      copyBtn.disabled = true;
      regenerateBtn.disabled = true;
    } else if (mode === "error") {
      outputError.classList.remove("hidden");
      outputErrorMessage.textContent =
        payload.message || "Unable to generate a caption. Please try again.";
      copyBtn.disabled = !state.generatedCaption;
      regenerateBtn.disabled = !state.selectedFile;
    } else if (mode === "result") {
      outputResult.classList.remove("hidden");
      captionTextEl.textContent = payload.caption;
      outputLangBadge.textContent = payload.language || languageSelect.value;
      outputLangBadge.classList.remove("hidden");
      const providerLabel = payload.provider
        ? `Generated via ${payload.provider.toUpperCase()} Vision`
        : "Generated with AI Vision";
      captionMetaEl.textContent = `${providerLabel} • ${payload.language}`;
      copyBtn.disabled = false;
      regenerateBtn.disabled = false;
    }
  }

  function setGeneratingUI(isLoading) {
    state.isGenerating = isLoading;
    generateBtn.disabled = isLoading;
    regenerateBtn.disabled = isLoading || !state.selectedFile;
    removeBtn.disabled = isLoading;
    replaceBtn.disabled = isLoading;
    startOverBtn.disabled = isLoading;

    if (isLoading) {
      generateBtnSpinner.classList.remove("hidden");
      generateBtnText.textContent = "Generating Caption...";
    } else {
      generateBtnSpinner.classList.add("hidden");
      generateBtnText.textContent = "✨ Generate Caption";
    }
  }

  function validateFile(file) {
    if (!file) {
      return "Please select an image file.";
    }
    const ext = file.name.includes(".")
      ? file.name.split(".").pop().toLowerCase()
      : "";
    if (!ALLOWED_EXTENSIONS.has(ext) && !ALLOWED_TYPES.has(file.type)) {
      return "Invalid file type. Only JPG, JPEG, PNG, and WEBP images are supported.";
    }
    if (file.type && !ALLOWED_TYPES.has(file.type)) {
      return "Invalid file format. Please upload a valid JPG, JPEG, PNG, or WEBP image.";
    }
    const maxBytes = maxFileSizeMb * 1024 * 1024;
    if (file.size === 0) {
      return "The selected file is empty. Please choose another image.";
    }
    if (file.size > maxBytes) {
      return `File size exceeds the ${maxFileSizeMb} MB limit. Please upload a smaller image.`;
    }
    return null;
  }

  function revokePreviewUrl() {
    if (state.previewUrl) {
      URL.revokeObjectURL(state.previewUrl);
      state.previewUrl = null;
    }
  }

  function handleSelectedFile(file) {
    clearUploadError();
    const error = validateFile(file);
    if (error) {
      showUploadError(error);
      fileInput.value = "";
      return;
    }

    revokePreviewUrl();
    state.selectedFile = file;
    state.previewUrl = URL.createObjectURL(file);

    imagePreview.src = state.previewUrl;
    fileNameEl.textContent = file.name;
    fileNameEl.title = file.name;
    fileSizeEl.textContent = formatFileSize(file.size);

    dropPrompt.classList.add("hidden");
    previewContainer.classList.remove("hidden");
    dropZone.classList.add("has-file");
    hideUploadProgress();

    // Clear previous caption error when a fresh image is loaded
    if (!state.generatedCaption) {
      setOutputState("empty");
    }
  }

  function clearSelectedFile() {
    revokePreviewUrl();
    state.selectedFile = null;
    fileInput.value = "";
    imagePreview.src = "";
    fileNameEl.textContent = "";
    fileSizeEl.textContent = "";
    previewContainer.classList.add("hidden");
    dropPrompt.classList.remove("hidden");
    dropZone.classList.remove("has-file");
    regenerateBtn.disabled = true;
    hideUploadProgress();
    clearUploadError();
  }

  function sendCaptionRequest({ regenerate = false } = {}) {
    if (state.isGenerating) return;
    clearUploadError();

    if (!state.selectedFile) {
      showUploadError("Please upload an image before generating a caption.");
      return;
    }

    const customPrompt = customPromptInput.value.trim();
    if (customPrompt.length > MAX_PROMPT_LENGTH) {
      showUploadError(`Custom prompt cannot exceed ${MAX_PROMPT_LENGTH} characters.`);
      return;
    }

    const language = languageSelect.value === "Tamil" ? "Tamil" : "English";

    const formData = new FormData();
    formData.append("image", state.selectedFile);
    formData.append("language", language);
    formData.append("custom_prompt", customPrompt);
    formData.append("regenerate", regenerate ? "true" : "false");
    if (regenerate && state.generatedCaption) {
      formData.append("previous_caption", state.generatedCaption);
    }

    setGeneratingUI(true);
    setUploadProgress(0, "Uploading image...");
    setOutputState("loading", {
      title: regenerate ? "Crafting a fresh caption..." : "Uploading & analyzing image...",
      subtitle: `Preparing ${language} caption with AI vision.`,
    });

    const xhr = new XMLHttpRequest();
    xhr.open("POST", `${apiBaseUrl}/api/generate-caption`, true);

    xhr.upload.onprogress = (event) => {
      if (event.lengthComputable) {
        const pct = (event.loaded / event.total) * 100;
        const label = pct >= 100 ? "Upload complete • AI analyzing image..." : "Uploading image...";
        setUploadProgress(pct, label);
      }
    };

    xhr.upload.onload = () => {
      setUploadProgress(100, "Upload complete • AI analyzing image...");
      loadingTitle.textContent = regenerate
        ? "Generating a new variation..."
        : "Analyzing image with AI...";
      loadingSubtitle.textContent = `Composing your caption in ${language}.`;
    };

    xhr.onload = () => {
      setGeneratingUI(false);
      let data = {};
      try {
        data = JSON.parse(xhr.responseText || "{}");
      } catch (_err) {
        data = {};
      }

      if (xhr.status >= 200 && xhr.status < 300 && data.caption) {
        state.generatedCaption = data.caption;
        setUploadProgress(100, "Caption generated");
        setOutputState("result", {
          caption: data.caption,
          language: data.language || language,
          provider: data.provider || "",
        });
      } else {
        hideUploadProgress();
        const message =
          data.error ||
          "Could not generate a caption right now. Please check the backend server and try again.";
        setOutputState("error", { message });
      }
    };

    xhr.onerror = () => {
      setGeneratingUI(false);
      hideUploadProgress();
      setOutputState("error", {
        message:
          "Cannot connect to the Caption AI backend server. Make sure Flask is running on http://127.0.0.1:5000.",
      });
    };

    xhr.send(formData);
  }

  async function copyCaptionToClipboard() {
    if (!state.generatedCaption) return;

    try {
      if (navigator.clipboard && window.isSecureContext) {
        await navigator.clipboard.writeText(state.generatedCaption);
      } else {
        const tempTextarea = document.createElement("textarea");
        tempTextarea.value = state.generatedCaption;
        tempTextarea.style.position = "fixed";
        tempTextarea.style.left = "-9999px";
        document.body.appendChild(tempTextarea);
        tempTextarea.select();
        document.execCommand("copy");
        document.body.removeChild(tempTextarea);
      }

      copyBtn.classList.add("btn-copied");
      copyBtnText.textContent = "✓ Copied!";
      setTimeout(() => {
        copyBtn.classList.remove("btn-copied");
        copyBtnText.textContent = "Copy Caption";
      }, 2000);
    } catch (_err) {
      showUploadError("Failed to copy automatically. Please select and copy the text manually.");
    }
  }

  function startOver() {
    if (state.isGenerating) return;
    clearSelectedFile();
    customPromptInput.value = "";
    promptCounter.textContent = `0 / ${MAX_PROMPT_LENGTH}`;
    languageSelect.value = "English";
    state.generatedCaption = "";
    copyBtn.classList.remove("btn-copied");
    copyBtnText.textContent = "Copy Caption";
    setOutputState("empty");
  }

  function updateStatusPill(statusType, text) {
    apiStatusPill.classList.remove(
      "status-checking",
      "status-ready",
      "status-warning",
      "status-offline"
    );
    apiStatusPill.classList.add(statusType);
    apiStatusText.textContent = text;
  }

  async function checkBackendHealth() {
    const candidates = apiBaseUrl ? [apiBaseUrl] : ["", "http://127.0.0.1:5000"];

    for (const base of candidates) {
      try {
        const res = await fetch(`${base}/api/health`);
        if (!res.ok) continue;
        const data = await res.json();
        if (data.status === "ok") {
          apiBaseUrl = base;
          if (typeof data.max_file_size_mb === "number") {
            maxFileSizeMb = data.max_file_size_mb;
          }
          if (data.configured) {
            const label = data.provider ? `AI Ready (${data.provider.toUpperCase()})` : "AI Ready";
            updateStatusPill("status-ready", label);
          } else {
            updateStatusPill("status-warning", "API Key Needed");
          }
          return;
        }
      } catch (_err) {
        // Try next candidate
      }
    }

    updateStatusPill("status-offline", "Backend Offline");
  }

  // Event Listeners
  navToggle.addEventListener("click", () => {
    const isOpen = navMenu.classList.toggle("open");
    navToggle.setAttribute("aria-expanded", String(isOpen));
  });

  browseBtn.addEventListener("click", (e) => {
    e.stopPropagation();
    fileInput.click();
  });

  replaceBtn.addEventListener("click", (e) => {
    e.stopPropagation();
    fileInput.click();
  });

  removeBtn.addEventListener("click", (e) => {
    e.stopPropagation();
    clearSelectedFile();
  });

  dropZone.addEventListener("click", () => {
    if (!state.selectedFile) {
      fileInput.click();
    }
  });

  dropZone.addEventListener("keydown", (e) => {
    if (!state.selectedFile && (e.key === "Enter" || e.key === " ")) {
      e.preventDefault();
      fileInput.click();
    }
  });

  fileInput.addEventListener("change", (e) => {
    const file = e.target.files && e.target.files[0];
    if (file) {
      handleSelectedFile(file);
    }
  });

  ["dragenter", "dragover"].forEach((eventName) => {
    dropZone.addEventListener(eventName, (e) => {
      e.preventDefault();
      e.stopPropagation();
      dropZone.classList.add("drag-over");
    });
  });

  ["dragleave", "drop"].forEach((eventName) => {
    dropZone.addEventListener(eventName, (e) => {
      e.preventDefault();
      e.stopPropagation();
      dropZone.classList.remove("drag-over");
    });
  });

  dropZone.addEventListener("drop", (e) => {
    const files = e.dataTransfer && e.dataTransfer.files;
    if (files && files.length > 0) {
      handleSelectedFile(files[0]);
    }
  });

  customPromptInput.addEventListener("input", () => {
    promptCounter.textContent = `${customPromptInput.value.length} / ${MAX_PROMPT_LENGTH}`;
  });

  generateBtn.addEventListener("click", () => sendCaptionRequest({ regenerate: false }));
  regenerateBtn.addEventListener("click", () => sendCaptionRequest({ regenerate: true }));
  copyBtn.addEventListener("click", copyCaptionToClipboard);
  startOverBtn.addEventListener("click", startOver);

  // Initialize
  setOutputState("empty");
  checkBackendHealth();
})();
