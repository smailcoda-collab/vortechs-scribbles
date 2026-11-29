const LEGACY_KEYS = ["vortechs_scribble_v1", "vortechs_scribble_v2"];
const DEFAULT_SPOTIFY_URL = "https://open.spotify.com/search/BiggieSmails";
const VAULT_DB_NAME = "vortechs_graffiti_vault_db";
const VAULT_DB_VERSION = 2;
const VAULT_STORE_NAME = "takes";
const SONGS_STORE_NAME = "songs";

const SECTION_DESCRIPTIONS = {
  Verse: "Storytelling or bar-heavy section where you build ideas, rhymes, and flow.",
  Hook: "Short, catchy line or phrase meant to grab attention and anchor a section.",
  Chorus: "Main repeating section carrying the core theme, melody, or central message."
};

const LOCAL_RHYME_BANK = {
  cold: ["hold", "gold", "told", "bold", "fold", "sold", "cold", "unfold"],
  hold: ["cold", "gold", "told", "bold", "fold", "sold", "withhold", "uphold"],
  gold: ["cold", "hold", "told", "bold", "fold", "sold", "unfold", "enfold"],
  grind: ["find", "mind", "blind", "wind", "kind", "behind", "remind", "grind"],
  mind: ["find", "grind", "blind", "wind", "kind", "behind", "remind", "rewind"],
  find: ["grind", "mind", "blind", "wind", "kind", "behind", "remind", "defined"],
  night: ["light", "sight", "fight", "tight", "flight", "write", "tonight", "insight"],
  light: ["night", "sight", "fight", "tight", "flight", "write", "tonight", "spotlight"],
  fight: ["night", "light", "sight", "tight", "flight", "write", "tonight", "ignite"],
  tight: ["night", "light", "sight", "fight", "flight", "write", "tonight", "outright"],
  spit: ["hit", "bit", "fit", "quit", "split", "wit", "sit", "lit"],
  bar: ["far", "car", "star", "scar", "jar", "spar", "guitar", "bizarre"],
  flow: ["go", "show", "know", "slow", "grow", "glow", "below", "throw"],
  track: ["back", "black", "stack", "rack", "pack", "attack", "track", "slack"]
};

function createVerseHookChorus() {
  return [
    { id: "sec-v1", type: "Verse", title: "Verse 1", text: "" },
    { id: "sec-h1", type: "Hook", title: "Hook 1", text: "" },
    { id: "sec-c1", type: "Chorus", title: "Chorus 1", text: "" }
  ];
}

function purgeLegacySessionKeys() {
  try {
    LEGACY_KEYS.forEach((k) => localStorage.removeItem(k));
    sessionStorage.clear();
  } catch (_) {}
}

let state = {
  sections: createVerseHookChorus()
};

let activeSectionId = state.sections[0].id;
let draggedSectionId = null;
let currentAudioObjectUrl = null;
let currentMicObjectUrl = null;
let lastRecordedBlob = null;
let lastLookupMode = "";
let vaultObjectUrls = [];

let historyStack = [];
let historyIndex = -1;
let snapshotDebounceTimer = null;

function getCurrentSongTitle() {
  const raw = (document.getElementById("songTitleInput")?.value || "").trim();
  return raw || "Untitled Track";
}

function captureSnapshot() {
  return JSON.stringify({
    title: getCurrentSongTitle(),
    sections: state.sections,
    scratchpad: document.getElementById("trackScratchpad")?.value || ""
  });
}

function pushHistorySnapshot() {
  const snap = captureSnapshot();
  if (historyIndex >= 0 && historyStack[historyIndex] === snap) return;
  historyStack = historyStack.slice(0, historyIndex + 1);
  historyStack.push(snap);
  if (historyStack.length > 50) historyStack.shift();
  historyIndex = historyStack.length - 1;
}

function scheduleHistorySnapshot() {
  clearTimeout(snapshotDebounceTimer);
  snapshotDebounceTimer = setTimeout(() => {
    pushHistorySnapshot();
  }, 250);
}

function applySnapshot(snap) {
  const parsed = JSON.parse(snap);
  const titleInput = document.getElementById("songTitleInput");
  if (titleInput && typeof parsed.title === "string") {
    titleInput.value = parsed.title;
  }
  state.sections = Array.isArray(parsed.sections) ? parsed.sections : createVerseHookChorus();
  const pad = document.getElementById("trackScratchpad");
  if (pad && typeof parsed.scratchpad === "string") {
    pad.value = parsed.scratchpad;
  }
  renderSections();
}

function undoEdit() {
  if (historyIndex > 0) {
    historyIndex -= 1;
    applySnapshot(historyStack[historyIndex]);
  }
}

function redoEdit() {
  if (historyIndex < historyStack.length - 1) {
    historyIndex += 1;
    applySnapshot(historyStack[historyIndex]);
  }
}

function wrapSelection(prefix, suffix) {
  const ta =
    document.querySelector(`.lyrics-textarea[data-sec-id="${activeSectionId}"]`) ||
    document.querySelector(".lyrics-textarea");
  if (!ta) return;
  const start = ta.selectionStart ?? ta.value.length;
  const end = ta.selectionEnd ?? ta.value.length;
  const selected = ta.value.slice(start, end);
  const nextVal = ta.value.slice(0, start) + prefix + selected + suffix + ta.value.slice(end);
  ta.value = nextVal;
  const secId = ta.getAttribute("data-sec-id");
  if (secId) {
    const sec = state.sections.find((s) => s.id === secId);
    if (sec) sec.text = nextVal;
  }
  ta.focus();
  ta.setSelectionRange(start + prefix.length, end + prefix.length);
  renderSections();
  scheduleHistorySnapshot();
}

function updateSpotifyLink(rawVal) {
  const trimmed = String(rawVal || "").trim();
  const headerA = document.getElementById("spotifyHeaderLink");
  const cardA = document.getElementById("spotifyCardLink");
  const statusEl = document.getElementById("spotifyLinkStatus");

  let finalUrl = DEFAULT_SPOTIFY_URL;
  let labelText = "Spotify: Biggie SMAILS";
  let statusText =
    "Defaulting to Spotify search for Biggie SMAILS; paste a direct Spotify URL above to lock it in for this session.";

  if (trimmed) {
    const normalized = /^https?:\/\//i.test(trimmed) ? trimmed : `https://${trimmed}`;
    if (/^https?:\/\/(open\.spotify\.com|spotify\.link)\//i.test(normalized)) {
      finalUrl = normalized;
      labelText = "Spotify: Biggie SMAILS ★";
      statusText = `Using custom Spotify link: ${finalUrl}`;
    } else {
      statusText = "Enter a valid open.spotify.com or spotify.link URL to override the search link.";
    }
  }

  if (headerA) {
    headerA.href = finalUrl;
    headerA.textContent = labelText;
  }
  if (cardA) {
    cardA.href = finalUrl;
  }
  if (statusEl) {
    statusEl.textContent = statusText;
  }
}

// Uploaded beats/tracks stay in Beat Deck playback rather than being duplicated into saved song snapshots
function loadAudioFile(file) {
  if (!file) return;
  const isAudio =
    file.type.startsWith("audio/") || /\.(mp3|wav|ogg|m4a|aac|flac|webm)$/i.test(file.name);
  const statusName = document.getElementById("audioFileName");
  const player = document.getElementById("beatPlayer");

  if (!isAudio) {
    if (statusName) statusName.textContent = `Unsupported file type: ${file.name}`;
    return;
  }

  if (currentAudioObjectUrl) {
    URL.revokeObjectURL(currentAudioObjectUrl);
    currentAudioObjectUrl = null;
  }

  currentAudioObjectUrl = URL.createObjectURL(file);
  if (player) {
    player.src = currentAudioObjectUrl;
    player.play().catch(() => {});
  }
  if (statusName) {
    statusName.textContent = `Beat Deck loaded: ${file.name}`;
  }
}

function initAudioDropzone() {
  const zone = document.getElementById("audioDropzone");
  const fileInput = document.getElementById("audioFileInput");
  const chooseBtn = document.getElementById("chooseAudioBtn");
  if (!zone || !fileInput) return;

  window.addEventListener("dragover", (e) => {
    if (e.dataTransfer && Array.from(e.dataTransfer.types).includes("Files")) {
      e.preventDefault();
    }
  });
  window.addEventListener("drop", (e) => {
    if (e.dataTransfer && Array.from(e.dataTransfer.types).includes("Files")) {
      e.preventDefault();
    }
  });

  const openPicker = (e) => {
    if (e) e.stopPropagation();
    fileInput.click();
  };

  zone.addEventListener("click", (e) => {
    if (e.target !== chooseBtn) openPicker(e);
  });
  zone.addEventListener("keydown", (e) => {
    if (e.key === "Enter" || e.key === " ") {
      e.preventDefault();
      openPicker(e);
    }
  });
  if (chooseBtn) {
    chooseBtn.addEventListener("click", openPicker);
  }

  zone.addEventListener("dragenter", (e) => {
    e.preventDefault();
    e.stopPropagation();
    zone.classList.add("drag-active");
  });

  zone.addEventListener("dragover", (e) => {
    e.preventDefault();
    e.stopPropagation();
    if (e.dataTransfer) e.dataTransfer.dropEffect = "copy";
    zone.classList.add("drag-active");
  });

  zone.addEventListener("dragleave", (e) => {
    if (!zone.contains(e.relatedTarget)) {
      zone.classList.remove("drag-active");
    }
  });

  zone.addEventListener("drop", (e) => {
    e.preventDefault();
    e.stopPropagation();
    zone.classList.remove("drag-active");
    const files = e.dataTransfer?.files;
    if (files && files.length > 0) {
      loadAudioFile(files[0]);
    }
  });

  fileInput.addEventListener("change", () => {
    if (fileInput.files && fileInput.files.length > 0) {
      loadAudioFile(fileInput.files[0]);
      fileInput.value = "";
    }
  });
}

function openStudioDb() {
  return new Promise((resolve, reject) => {
    if (typeof indexedDB === "undefined") {
      reject(new Error("IndexedDB unavailable"));
      return;
    }
    const req = indexedDB.open(VAULT_DB_NAME, VAULT_DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(VAULT_STORE_NAME)) {
        db.createObjectStore(VAULT_STORE_NAME, { keyPath: "id", autoIncrement: true });
      }
      if (!db.objectStoreNames.contains(SONGS_STORE_NAME)) {
        db.createObjectStore(SONGS_STORE_NAME, { keyPath: "id", autoIncrement: true });
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

async function saveCurrentSongToShelf(overwriteId = null) {
  const statusEl = document.getElementById("saveStatus");
  const title = getCurrentSongTitle();
  const scratchpad = document.getElementById("trackScratchpad")?.value || "";
  const payload = {
    title,
    sections: JSON.parse(JSON.stringify(state.sections)),
    scratchpad,
    updatedAt: new Date().toLocaleString()
  };

  try {
    const db = await openStudioDb();
    await new Promise((resolve, reject) => {
      const tx = db.transaction(SONGS_STORE_NAME, "readwrite");
      const store = tx.objectStore(SONGS_STORE_NAME);
      const req =
        overwriteId != null ? store.put({ ...payload, id: overwriteId }) : store.add(payload);
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
    });
    await renderSavedSongsShelf();
    if (statusEl) {
      statusEl.textContent = `${
        overwriteId != null ? "Updated" : "Saved"
      } song "${title}" to Saved Songs Shelf.`;
    }
  } catch (_) {
    if (statusEl) statusEl.textContent = "Could not save song to IndexedDB shelf.";
  }
}

async function loadSongFromShelf(songId) {
  const statusEl = document.getElementById("saveStatus");
  try {
    const db = await openStudioDb();
    const song = await new Promise((resolve, reject) => {
      const tx = db.transaction(SONGS_STORE_NAME, "readonly");
      const store = tx.objectStore(SONGS_STORE_NAME);
      const req = store.get(songId);
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
    });
    if (!song) return;

    const titleInput = document.getElementById("songTitleInput");
    if (titleInput) titleInput.value = song.title || "Untitled Track";

    state.sections =
      Array.isArray(song.sections) && song.sections.length
        ? JSON.parse(JSON.stringify(song.sections))
        : createVerseHookChorus();
    activeSectionId = state.sections[0]?.id || "";

    const pad = document.getElementById("trackScratchpad");
    if (pad) pad.value = song.scratchpad || "";

    renderSections();
    pushHistorySnapshot();
    if (statusEl) {
      statusEl.textContent = `Loaded "${song.title || "Untitled Track"}" from Saved Songs Shelf.`;
    }
  } catch (_) {
    if (statusEl) statusEl.textContent = "Could not load song from shelf.";
  }
}

async function deleteSongFromShelf(songId) {
  const db = await openStudioDb();
  await new Promise((resolve, reject) => {
    const tx = db.transaction(SONGS_STORE_NAME, "readwrite");
    const store = tx.objectStore(SONGS_STORE_NAME);
    const req = store.delete(songId);
    req.onsuccess = () => resolve();
    req.onerror = () => reject(req.error);
  });
  await renderSavedSongsShelf();
}

async function startNewSong() {
  const hasBars =
    state.sections.some((s) => (s.text || "").trim().length > 0) ||
    Boolean((document.getElementById("trackScratchpad")?.value || "").trim());
  if (hasBars) {
    await saveCurrentSongToShelf();
  }

  const titleInput = document.getElementById("songTitleInput");
  if (titleInput) titleInput.value = "Untitled Track";

  const pad = document.getElementById("trackScratchpad");
  if (pad) pad.value = "";

  state.sections = createVerseHookChorus();
  activeSectionId = state.sections[0].id;
  renderSections();
  pushHistorySnapshot();

  const statusEl = document.getElementById("saveStatus");
  if (statusEl) {
    statusEl.textContent = hasBars
      ? "Auto-saved previous track to Saved Songs Shelf and started a fresh Untitled Track."
      : "Started a fresh Untitled Track.";
  }
}

async function renderSavedSongsShelf() {
  const list = document.getElementById("savedSongsList");
  if (!list) return;
  list.innerHTML = "";

  try {
    const db = await openStudioDb();
    const songs = await new Promise((resolve, reject) => {
      const tx = db.transaction(SONGS_STORE_NAME, "readonly");
      const store = tx.objectStore(SONGS_STORE_NAME);
      const req = store.getAll();
      req.onsuccess = () => resolve((req.result || []).reverse());
      req.onerror = () => reject(req.error);
    });

    if (!songs.length) {
      list.innerHTML = `<div class="status-note">No saved songs yet. Click Save Song before starting a new track so you don't lose your current bars.</div>`;
      return;
    }

    songs.forEach((song) => {
      const row = document.createElement("div");
      row.className = "saved-song-row";

      const info = document.createElement("div");
      info.className = "saved-song-meta";
      info.innerHTML = `
        <strong class="saved-song-title">${escapeHtml(song.title || "Untitled Track")}</strong>
        <span class="saved-song-sub">${escapeHtml(song.updatedAt || "")} · ${
        (song.sections || []).length
      } blocks</span>
      `;

      const actions = document.createElement("div");
      actions.className = "saved-song-actions";

      const loadBtn = document.createElement("button");
      loadBtn.type = "button";
      loadBtn.className = "btn btn-sm";
      loadBtn.textContent = "Load";
      loadBtn.addEventListener("click", () => loadSongFromShelf(song.id));

      const overwriteBtn = document.createElement("button");
      overwriteBtn.type = "button";
      overwriteBtn.className = "btn btn-lime btn-sm";
      overwriteBtn.textContent = "Overwrite";
      overwriteBtn.addEventListener("click", () => saveCurrentSongToShelf(song.id));

      const delBtn = document.createElement("button");
      delBtn.type = "button";
      delBtn.className = "btn btn-danger btn-sm";
      delBtn.textContent = "Delete";
      delBtn.addEventListener("click", () => deleteSongFromShelf(song.id));

      actions.append(loadBtn, overwriteBtn, delBtn);
      row.append(info, actions);
      list.appendChild(row);
    });
  } catch (_) {
    list.innerHTML = `<div class="status-note">Saved Songs Shelf unavailable in this browser mode.</div>`;
  }
}

function ensureVaultContainer() {
  let list = document.getElementById("savedTakesList");
  if (list) return list;

  const micBox = document.querySelector(".mic-box");
  const host = micBox || document.querySelector(".side-stack .panel") || document.body;
  const wrap = document.createElement("div");
  wrap.id = "vaultContainer";
  wrap.className = "vault-container";
  wrap.innerHTML = `
    <div class="vault-header">
      <strong>Saved Recorded Takes (Vault)</strong>
      <button class="btn btn-danger btn-sm" id="clearVaultTakesBtn" type="button">Clear Vault</button>
    </div>
    <div id="savedTakesList" class="saved-takes-list"></div>
  `;
  host.appendChild(wrap);
  document
    .getElementById("clearVaultTakesBtn")
    ?.addEventListener("click", clearSavedTakesVault);
  return document.getElementById("savedTakesList");
}

function revokeVaultUrls() {
  vaultObjectUrls.forEach((u) => URL.revokeObjectURL(u));
  vaultObjectUrls = [];
}

function renderSavedTakesVault() {
  const list = ensureVaultContainer();
  revokeVaultUrls();
  list.innerHTML = "";

  return openStudioDb()
    .then(
      (db) =>
        new Promise((resolve, reject) => {
          const tx = db.transaction(VAULT_STORE_NAME, "readonly");
          const store = tx.objectStore(VAULT_STORE_NAME);
          const req = store.getAll();
          req.onsuccess = () => resolve((req.result || []).reverse());
          req.onerror = () => reject(req.error);
        })
    )
    .then((takes) => {
      if (!takes.length) {
        list.innerHTML = `<div class="status-note">No saved takes in vault yet. Record a take and click Save Take to Vault.</div>`;
        return;
      }

      takes.forEach((item, idx) => {
        const url = URL.createObjectURL(item.blob);
        vaultObjectUrls.push(url);
        const ext = (item.mimeType || "").includes("mp4") ? "mp4" : "webm";
        const songTag = item.songTitle ? ` · ${escapeHtml(item.songTitle)}` : "";

        const row = document.createElement("div");
        row.className = "vault-take-card";

        const top = document.createElement("div");
        top.className = "vault-take-top";
        top.innerHTML = `<strong>Take #${takes.length - idx}${songTag}</strong><span>${escapeHtml(
          item.createdAt || ""
        )}</span>`;

        const audio = document.createElement("audio");
        audio.controls = true;
        audio.src = url;
        audio.style.width = "100%";

        const btns = document.createElement("div");
        btns.className = "vault-take-actions";

        const dl = document.createElement("a");
        dl.href = url;
        dl.download = `vortechs-take-${item.id}.${ext}`;
        dl.className = "btn btn-ghost btn-sm";
        dl.textContent = "Download";
        dl.style.textDecoration = "none";

        const del = document.createElement("button");
        del.type = "button";
        del.className = "btn btn-danger btn-sm";
        del.textContent = "Delete";
        del.addEventListener("click", () => deleteSavedTake(item.id));

        btns.append(dl, del);
        row.append(top, audio, btns);
        list.appendChild(row);
      });
    })
    .catch(() => {
      list.innerHTML = `<div class="status-note">Vault storage unavailable in this browser mode.</div>`;
    });
}

function saveRecordedTakeToVault() {
  const micStatus = document.getElementById("micStatus");
  if (!lastRecordedBlob) {
    if (micStatus) micStatus.textContent = "No recorded take to save yet. Record and stop a take first.";
    return Promise.resolve();
  }
  const songTitle = getCurrentSongTitle();
  return openStudioDb()
    .then(
      (db) =>
        new Promise((resolve, reject) => {
          const tx = db.transaction(VAULT_STORE_NAME, "readwrite");
          const store = tx.objectStore(VAULT_STORE_NAME);
          const req = store.add({
            blob: lastRecordedBlob,
            mimeType: lastRecordedBlob.type || "audio/webm",
            songTitle,
            createdAt: new Date().toLocaleTimeString()
          });
          req.onsuccess = () => resolve(req.result);
          req.onerror = () => reject(req.error);
        })
    )
    .then(() => renderSavedTakesVault())
    .then(() => {
      if (micStatus) micStatus.textContent = `Saved take under "${songTitle}" in the vault.`;
    })
    .catch(() => {
      if (micStatus) micStatus.textContent = "Could not save take to vault.";
    });
}

async function deleteSavedTake(id) {
  const db = await openStudioDb();
  await new Promise((resolve, reject) => {
    const tx = db.tr
