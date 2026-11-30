const DEFAULT_SPOTIFY_URL = "https://open.spotify.com/search/BiggieSmails";
const DB_NAME = "vortechs_graffiti_vault_db";
const DB_VERSION = 4;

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

let state = { sections: createVerseHookChorus() };
let activeSectionId = state.sections[0].id;
let draggedSectionId = null;
let historyStack = [];
let historyIndex = -1;
let snapshotDebounceTimer = null;

let uploadedQueue = [];
let currentAudioObjectUrl = null;
let savedTrackUrls = [];
let currentMicObjectUrl = null;
let lastRecordedBlob = null;
let vaultObjectUrls = [];
let lastLookupMode = "";

let mediaRecorder = null;
let micStream = null;
let recordedChunks = [];
let micTimerInterval = null;
let micSeconds = 0;

let beatAudioCtx = null;
let beatMediaSource = null;
let beatDryGain = null;
let beatNotchLow = null;
let beatNotchHigh = null;
let instrumentalEnabled = false;

let metronomeTimer = null;
let metronomeBeat = 0;
let metronomeMeasure = 1;
let visualFlashEnabled = false;
let tapTimes = [];

let profiles = [];
let currentProfileId = null;
let draftAvatarDataUrl = "";
let scratchpadEntries = [];
let selectedWeekKey = getWeekKey(new Date());
let awardedWeeks = new Set();

function escapeHtml(str) {
  return String(str)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function escapeAttr(str) {
  return escapeHtml(str).replace(/'/g, "&#39;");
}

function getWeekKey(dateObj) {
  const d = new Date(dateObj);
  const day = d.getDay();
  const diff = d.getDate() - day + (day === 0 ? -6 : 1);
  const monday = new Date(d.setDate(diff));
  return monday.toISOString().slice(0, 10);
}

function getCurrentSongTitle() {
  const raw = (document.getElementById("songTitleInput")?.value || "").trim();
  return raw || "Untitled Track";
}

function openStudioDb() {
  return new Promise((resolve, reject) => {
    if (typeof indexedDB === "undefined") return reject(new Error("IndexedDB unavailable"));
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains("takes")) db.createObjectStore("takes", { keyPath: "id", autoIncrement: true });
      if (!db.objectStoreNames.contains("songs")) db.createObjectStore("songs", { keyPath: "id", autoIncrement: true });
      if (!db.objectStoreNames.contains("uploaded_tracks")) db.createObjectStore("uploaded_tracks", { keyPath: "id", autoIncrement: true });
      if (!db.objectStoreNames.contains("profiles")) db.createObjectStore("profiles", { keyPath: "id" });
      if (!db.objectStoreNames.contains("entries")) db.createObjectStore("entries", { keyPath: "id" });
      if (!db.objectStoreNames.contains("meta")) db.createObjectStore("meta", { keyPath: "key" });
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

async function putRecord(storeName, value) {
  const db = await openStudioDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(storeName, "readwrite");
    const req = tx.objectStore(storeName).put(value);
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

async function addRecord(storeName, value) {
  const db = await openStudioDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(storeName, "readwrite");
    const req = tx.objectStore(storeName).add(value);
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

async function deleteRecord(storeName, id) {
  const db = await openStudioDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(storeName, "readwrite");
    const req = tx.objectStore(storeName).delete(id);
    req.onsuccess = () => resolve();
    req.onerror = () => reject(req.error);
  });
}

async function clearStore(storeName) {
  const db = await openStudioDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(storeName, "readwrite");
    const req = tx.objectStore(storeName).clear();
    req.onsuccess = () => resolve();
    req.onerror = () => reject(req.error);
  });
}

async function getAllRecords(storeName) {
  const db = await openStudioDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(storeName, "readonly");
    const req = tx.objectStore(storeName).getAll();
    req.onsuccess = () => resolve(req.result || []);
    req.onerror = () => reject(req.error);
  });
}

async function getSingleRecord(storeName, id) {
  const db = await openStudioDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(storeName, "readonly");
    const req = tx.objectStore(storeName).get(id);
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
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
  snapshotDebounceTimer = setTimeout(() => pushHistorySnapshot(), 250);
}

function applySnapshot(snap) {
  const parsed = JSON.parse(snap);
  const titleInput = document.getElementById("songTitleInput");
  if (titleInput && typeof parsed.title === "string") titleInput.value = parsed.title;
  state.sections = Array.isArray(parsed.sections) && parsed.sections.length
    ? parsed.sections
    : createVerseHookChorus();
  const pad = document.getElementById("trackScratchpad");
  if (pad && typeof parsed.scratchpad === "string") pad.value = parsed.scratchpad;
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
  const nextVal = ta.value.slice(0, start) + prefix + ta.value.slice(start, end) + suffix + ta.value.slice(end);
  ta.value = nextVal;
  const secId = ta.getAttribute("data-sec-id");
  const sec = state.sections.find((s) => s.id === secId);
  if (sec) sec.text = nextVal;
  ta.focus();
  ta.setSelectionRange(start + prefix.length, end + prefix.length);
  updateSectionText(secId, nextVal);
}

function countWordSyllables(word) {
  const clean = word.toLowerCase().replace(/[^a-z']/g, "");
  if (!clean) return 0;
  if (clean.length <= 3) return 1;
  let w = clean.replace(/(?:[^laeiouy]es|ed|[^laeiouy]e)$/, "");
  w = w.replace(/^y/, "");
  const matches = w.match(/[aeiouy]{1,2}/g);
  return matches ? Math.max(1, matches.length) : 1;
}

function getLastWord(line) {
  const words = line.trim().split(/\s+/).filter(Boolean);
  if (!words.length) return "";
  return words[words.length - 1].replace(/^[^a-zA-Z0-9']+|[^a-zA-Z0-9']+$/g, "");
}

function countLineSyllables(line) {
  return line.trim().split(/\s+/).filter(Boolean).reduce((sum, w) => sum + countWordSyllables(w), 0);
}

function getRhymeKey(rawWord) {
  const w = String(rawWord || "").toLowerCase().replace(/[^a-z']/g, "").replace(/'s$/, "");
  if (!w || w.length < 2) return "";
  const norm = w
    .replace(/ght$/, "ite")
    .replace(/ight$/, "ite")
    .replace(/(ould)$/, "ood")
    .replace(/([aeiouy])e$/, "$1")
    .replace(/(tion|sion)$/, "shun");
  const vowelMatch = norm.match(/[aeiouy]+[^aeiouy]*$/);
  return vowelMatch ? vowelMatch[0] : norm.slice(-2);
}

function analyzeSectionRhymes(text) {
  const targetMode = document.getElementById("rhymeTargetMode")?.value || "all";
  const lines = text.split("\n");
  const endWords = new Set(lines.map((l) => getLastWord(l).toLowerCase()).filter(Boolean));
  const tokens = (text.match(/[A-Za-z0-9']+/g) || [])
    .map((w) => ({ word: w, key: (targetMode === "all" || endWords.has(w.toLowerCase())) ? getRhymeKey(w) : "" }))
    .filter((t) => t.key);

  const keyCounts = new Map();
  tokens.forEach((t) => keyCounts.set(t.key, (keyCounts.get(t.key) || 0) + 1));

  const clusters = new Map();
  let gIdx = 0;
  tokens.forEach((t) => {
    if (keyCounts.get(t.key) >= 2) {
      if (!clusters.has(t.key)) {
        clusters.set(t.key, { letter: String.fromCharCode(65 + (gIdx++ % 26)), words: [] });
      }
      const c = clusters.get(t.key);
      if (!c.words.some((x) => x.toLowerCase() === t.word.toLowerCase())) c.words.push(t.word);
    }
  });

  const clusterList = Array.from(clusters.values());
  const schemeText = clusterList.length ? clusterList.map((c) => c.letter).join("") : "None detected yet";
  return { schemeText, clusterList };
}

function renderClustersHtml(clusterList) {
  if (!clusterList.length) {
    return `<span class="status-note" style="margin:0;">Write 2+ rhyming words to group endings.</span>`;
  }
  return clusterList
    .map((c) => `<span class="cluster-chip">Group ${escapeHtml(c.letter)}: ${c.words.map(escapeHtml).join(", ")}</span>`)
    .join("");
}

function updateTrackMeter() {
  const meter = document.getElementById("trackMeter");
  if (!meter) return;
  let bars = 0;
  let syl = 0;
  state.sections.forEach((sec) => {
    sec.text.split("\n").forEach((l) => {
      if (l.trim().length > 0) bars += 1;
      syl += countLineSyllables(l);
    });
  });
  meter.textContent = `${bars} active bars · ${syl} total syl`;
}

function clearDragIndicators() {
  document.querySelectorAll(".section-card").forEach((c) => {
    c.classList.remove("dragging", "drag-over-top", "drag-over-bottom");
  });
}

function reorderSectionToTarget(sourceId, targetId, placeAfter) {
  if (!sourceId || !targetId || sourceId === targetId) return;
  const fromIdx = state.sections.findIndex((s) => s.id === sourceId);
  const targetIdx = state.sections.findIndex((s) => s.id === targetId);
  if (fromIdx < 0 || targetIdx < 0) return;

  const [moved] = state.sections.splice(fromIdx, 1);
  let insertIdx = state.sections.findIndex((s) => s.id === targetId);
  if (insertIdx < 0) insertIdx = state.sections.length;
  if (placeAfter) insertIdx += 1;

  state.sections.splice(insertIdx, 0, moved);
  renderSections();
  pushHistorySnapshot();
}

function addSection(type) {
  const countOfType = state.sections.filter((s) => s.type === type).length + 1;
  const newId = "sec-" + Date.now() + "-" + Math.random().toString(36).slice(2, 6);
  state.sections.push({ id: newId, type, title: `${type} ${countOfType}`, text: "" });
  activeSectionId = newId;
  renderSections();
  pushHistorySnapshot();
}

function moveSection(id, delta) {
  const idx = state.sections.findIndex((s) => s.id === id);
  const target = idx + delta;
  if (idx < 0 || target < 0 || target >= state.sections.length) return;
  [state.sections[idx], state.sections[target]] = [state.sections[target], state.sections[idx]];
  renderSections();
  pushHistorySnapshot();
}

function duplicateSection(id) {
  const idx = state.sections.findIndex((s) => s.id === id);
  if (idx < 0) return;
  const src = state.sections[idx];
  const copy = {
    id: "sec-" + Date.now() + "-" + Math.random().toString(36).slice(2, 6),
    type: src.type,
    title: `${src.title} Copy`,
    text: src.text
  };
  state.sections.splice(idx + 1, 0, copy);
  activeSectionId = copy.id;
  renderSections();
  pushHistorySnapshot();
}

function deleteSection(id) {
  state.sections = state.sections.filter((s) => s.id !== id);
  if (!state.sections.length) state.sections = createVerseHookChorus();
  activeSectionId = state.sections[0].id;
  renderSections();
  pushHistorySnapshot();
}

function updateSectionStatsAndScheme(card, text) {
  const lines = text.split("\n");
  const lineCounts = lines.map((l, i) => ({
    lineNum: i + 1,
    syl: countLineSyllables(l),
    endWord: getLastWord(l)
  }));
  const totalSyllables = lineCounts.reduce((acc, item) => acc + item.syl, 0);
  const totalWords = text.trim() ? text.trim().split(/\s+/).length : 0;
  const rhymeInfo = analyzeSectionRhymes(text);

  const statsEl = card.querySelector(".section-stats");
  const schemeEl = card.querySelector(".scheme-tag");
  const clustersEl = card.querySelector(".scheme-clusters");
  const pillsEl = card.querySelector(".line-breakdown");

  if (statsEl) statsEl.textContent = `${totalSyllables} syl · ${totalWords} words`;
  if (schemeEl) schemeEl.textContent = `Rhyme Scheme: ${rhymeInfo.schemeText}`;
  if (clustersEl) clustersEl.innerHTML = renderClustersHtml(rhymeInfo.clusterList);
  if (pillsEl) {
    pillsEl.innerHTML = lineCounts
      .map((lc) => `<span class="line-pill">Bar ${lc.lineNum}: <strong>${lc.syl}</strong> syl${lc.endWord ? ` · <span class="end-w">${escapeHtml(lc.endWord)}</span>` : ""}</span>`)
      .join("");
  }
}

function updateSectionText(id, newText) {
  const sec = state.sections.find((s) => s.id === id);
  if (!sec) return;
  sec.text = newText;
  updateTrackMeter();
  scheduleHistorySnapshot();
  const card = document.querySelector(`.section-card[data-sec-id="${id}"]`);
  if (card) updateSectionStatsAndScheme(card, newText);
}

async function autofillBlock(id) {
  const sec = state.sections.find((s) => s.id === id);
  if (!sec) return;
  const seed = (getLastWord(sec.text) || document.getElementById("wordInput")?.value || "grind").toLowerCase();
  let rhymes = LOCAL_RHYME_BANK[seed] || ["find", "mind", "grind", "line"];
  try {
    const res = await fetch(`https://api.datamuse.com/words?rel_rhy=${encodeURIComponent(seed)}&max=12`);
    if (res.ok) {
      const data = await res.json();
      const apiRhymes = data.map((d) => d.word).filter((w) => w && !w.includes(" "));
      if (apiRhymes.length) rhymes = apiRhymes;
    }
  } catch (_) {}
  const lines = [
    `Lock the cadence in right on the ${rhymes[0] || "grind"}`,
    `Every syllable sharp when I ${rhymes[1] || "find"}`,
    `Steady pressure running through my ${rhymes[2] || "mind"}`
  ];
  sec.text = sec.text.trim() ? `${sec.text.replace(/\s+$/, "")}\n${lines.join("\n")}` : lines.join("\n");
  activeSectionId = id;
  renderSections();
  pushHistorySnapshot();
}

async function autofillAllBlocks() {
  for (const sec of state.sections) {
    await autofillBlock(sec.id);
  }
}

function renderSections() {
  const container = document.getElementById("sectionsList");
  if (!container) return;
  if (!Array.isArray(state.sections) || state.sections.length === 0) {
    state.sections = createVerseHookChorus();
  }
  container.innerHTML = "";

  state.sections.forEach((sec, idx) => {
    const desc = SECTION_DESCRIPTIONS[sec.type] || "";
    const card = document.createElement("div");
    card.className = "section-card";
    card.dataset.type = sec.type;
    card.dataset.secId = sec.id;
    card.draggable = true;

    card.addEventListener("dragstart", (e) => {
      if (
        (e.target.tagName === "TEXTAREA" || e.target.tagName === "INPUT" || e.target.tagName === "BUTTON") &&
        !e.target.classList.contains("drag-grip")
      ) {
        e.preventDefault();
        return;
      }
      draggedSectionId = sec.id;
      e.dataTransfer.effectAllowed = "move";
      e.dataTransfer.setData("text/plain", sec.id);
      requestAnimationFrame(() => card.classList.add("dragging"));
    });

    card.addEventListener("dragover", (e) => {
      if (!draggedSectionId || draggedSectionId === sec.id) return;
      e.preventDefault();
      e.dataTransfer.dropEffect = "move";
      const rect = card.getBoundingClientRect();
      const placeAfter = e.clientY > rect.top + rect.height / 2;
      card.classList.toggle("drag-over-top", !placeAfter);
      card.classList.toggle("drag-over-bottom", placeAfter);
    });

    card.addEventListener("dragleave", () => {
      card.classList.remove("drag-over-top", "drag-over-bottom");
    });

    card.addEventListener("drop", (e) => {
      e.preventDefault();
      const sourceId = draggedSectionId || e.dataTransfer.getData("text/plain");
      const rect = card.getBoundingClientRect();
      const placeAfter = e.clientY > rect.top + rect.height / 2;
      clearDragIndicators();
      draggedSectionId = null;
      reorderSectionToTarget(sourceId, sec.id, placeAfter);
    });

    card.addEventListener("dragend", () => {
      clearDragIndicators();
      draggedSectionId = null;
    });

    card.innerHTML = `
      <div class="section-head">
        <div class="section-title-group">
          <span class="drag-grip" title="Drag block to reorder">⋮⋮ Drag</span>
          <span class="badge">${escapeHtml(sec.type)}</span>
          <input class="section-label-input" type="text" value="${escapeAttr(sec.title)}" aria-label="Section title" />
        </div>
        <div class="section-card-controls">
          <span class="section-stats">0 syl · 0 words</span>
          ${idx > 0 ? `<button class="btn btn-ghost btn-sm move-up-btn" type="button">Up</button>` : ""}
          ${idx < state.sections.length - 1 ? `<button class="btn btn-ghost btn-sm move-down-btn" type="button">Down</button>` : ""}
          <button class="btn btn-ghost btn-sm dup-sec-btn" type="button">Dup</button>
          <button class="btn btn-danger btn-sm del-sec-btn" type="button">Delete</button>
        </div>
      </div>
      <p class="section-desc">${escapeHtml(desc)}</p>
      <textarea class="lyrics-textarea" data-sec-id="${sec.id}" placeholder="Write your ${escapeAttr(sec.type.toLowerCase())} bars here...">${escapeHtml(sec.text)}</textarea>
      <div class="rhyme-scheme-bar">
        <span class="scheme-tag">Rhyme Scheme: None detected yet</span>
        <div class="scheme-clusters"></div>
      </div>
      <div class="block-assist-bar">
        <span class="block-assist-label">Writer's Block Killer (Spit → Rhyme Bars)</span>
        <button class="btn btn-lime btn-sm autofill-sec-btn" type="button">Autofill From Last Rhyme</button>
      </div>
      <div class="line-breakdown"></div>
    `;

    card.querySelector(".section-label-input")?.addEventListener("input", (e) => {
      sec.title = e.target.value;
      scheduleHistorySnapshot();
    });
    card.querySelector(".move-up-btn")?.addEventListener("click", () => moveSection(sec.id, -1));
    card.querySelector(".move-down-btn")?.addEventListener("click", () => moveSection(sec.id, 1));
    card.querySelector(".dup-sec-btn")?.addEventListener("click", () => duplicateSection(sec.id));
    card.querySelector(".del-sec-btn")?.addEventListener("click", () => deleteSection(sec.id));
    card.querySelector(".autofill-sec-btn")?.addEventListener("click", () => autofillBlock(sec.id));

    const ta = card.querySelector(".lyrics-textarea");
    if (ta) {
      ta.addEventListener("focus", () => { activeSectionId = sec.id; });
      ta.addEventListener("input", (e) => updateSectionText(sec.id, e.target.value));
    }

    updateSectionStatsAndScheme(card, sec.text);
    container.appendChild(card);
  });

  updateTrackMeter();
}

function triggerClickPulse(beatIndex) {
  const led = document.getElementById("beatLed");
  const badge = document.getElementById("measureBadge");
  const beatInBar = (beatIndex % 4) + 1;
  const measureNum = Math.floor(beatIndex / 4) + 1;
  if (badge) badge.textContent = `Measure ${measureNum} · Beat ${beatInBar}/4`;
  if (led) {
    led.classList.add("on");
    setTimeout(() => led.classList.remove("on"), 110);
  }
  if (visualFlashEnabled) {
    document.body.classList.add("visual-flash");
    setTimeout(() => document.body.classList.remove("visual-flash"), 90);
  }
  try {
    const AudioCtx = window.AudioContext || window.webkitAudioContext;
    if (AudioCtx) {
      const ctx = beatAudioCtx || new AudioCtx();
      if (!beatAudioCtx) beatAudioCtx = ctx;
      if (ctx.state === "suspended") ctx.resume().catch(() => {});
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.frequency.value = beatInBar === 1 ? 880 : 587;
      gain.gain.value = 0.06;
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start();
      osc.stop(ctx.currentTime + 0.05);
    }
  } catch (_) {}
}

function toggleMetronome() {
  const btn = document.getElementById("metronomeBtn");
  const bpmVal = Math.min(200, Math.max(50, Number(document.getElementById("bpmInput")?.value || 92)));
  if (metronomeTimer) {
    clearInterval(metronomeTimer);
    metronomeTimer = null;
    if (btn) btn.textContent = "Play Click";
    return;
  }
  metronomeBeat = 0;
  metronomeMeasure = 1;
  if (btn) btn.textContent = "Stop Click";
  triggerClickPulse(metronomeBeat++);
  metronomeTimer = setInterval(() => {
    const activeBpm = Math.min(200, Math.max(50, Number(document.getElementById("bpmInput")?.value || bpmVal)));
    triggerClickPulse(metronomeBeat++);
    if (activeBpm !== bpmVal) {
      toggleMetronome();
      toggleMetronome();
    }
  }, (60 / bpmVal) * 1000);
}

function handleTapTempo() {
  const now = performance.now();
  tapTimes = tapTimes.filter((t) => now - t < 2500);
  tapTimes.push(now);
  if (tapTimes.length >= 2) {
    const diffs = [];
    for (let i = 1; i < tapTimes.length; i++) diffs.push(tapTimes[i] - tapTimes[i - 1]);
    const avgMs = diffs.reduce((a, b) => a + b, 0) / diffs.length;
    const bpm = Math.min(200, Math.max(50, Math.round(60000 / avgMs)));
    const input = document.getElementById("bpmInput");
    if (input) input.value = String(bpm);
  }
}

function ensureInstrumentalChain() {
  const player = document.getElementById("beatPlayer");
  if (!player || beatAudioCtx) return;
  const AudioCtx = window.AudioContext || window.webkitAudioContext;
  if (!AudioCtx) return;

  beatAudioCtx = new AudioCtx();
  beatMediaSource = beatAudioCtx.createMediaElementSource(player);
  beatDryGain = beatAudioCtx.createGain();

  beatNotchLow = beatAudioCtx.createBiquadFilter();
  beatNotchLow.type = "peaking";
  beatNotchLow.frequency.value = 340;
  beatNotchLow.Q.value = 1.1;
  beatNotchLow.gain.value = 0;

  beatNotchHigh = beatAudioCtx.createBiquadFilter();
  beatNotchHigh.type = "peaking";
  beatNotchHigh.frequency.value = 2400;
  beatNotchHigh.Q.value = 1.2;
  beatNotchHigh.gain.value = 0;

  beatMediaSource.connect(beatNotchLow);
  beatNotchLow.connect(beatNotchHigh);
  beatNotchHigh.connect(beatDryGain);
  beatDryGain.connect(beatAudioCtx.destination);
}

function applyInstrumentalFilter() {
  const btn = document.getElementById("instrumentalToggleBtn");
  const status = document.getElementById("instrumentalStatus");
  if (btn) {
    btn.textContent = instrumentalEnabled ? "Make Instrumental: On" : "Make Instrumental: Off";
    btn.classList.toggle("btn-lime", instrumentalEnabled);
    btn.classList.toggle("btn-purple", !instrumentalEnabled);
  }
  if (beatNotchLow && beatNotchHigh && beatAudioCtx) {
    const now = beatAudioCtx.currentTime;
    beatNotchLow.gain.setTargetAtTime(instrumentalEnabled ? -7 : 0, now, 0.03);
    beatNotchHigh.gain.setTargetAtTime(instrumentalEnabled ? -8 : 0, now, 0.03);
  }
  if (status) {
    status.textContent = instrumentalEnabled
      ? "Instrumental vocal-cut EQ active (browser filter; full AI stem removal requires backend)."
      : "Instrumental filter off (full stereo mix).";
  }
}

async function toggleInstrumentalMode() {
  try {
    ensureInstrumentalChain();
    if (beatAudioCtx && beatAudioCtx.state === "suspended") {
      await beatAudioCtx.resume();
    }
  } catch (_) {}
  instrumentalEnabled = !instrumentalEnabled;
  applyInstrumentalFilter();
}

function playAudioSourceUrl(url, labelText) {
  const player = document.getElementById("beatPlayer");
  const label = document.getElementById("audioFileName");
  if (!player) return;
  player.src = url;
  player.play().catch(() => {});
  if (label && labelText) label.textContent = labelText;
}

function loadAudioFiles(files) {
  if (!files || !files.length) return;
  const list = Array.from(files);
  uploadedQueue = [...uploadedQueue, ...list];
  const first = list[0];
  if (currentAudioObjectUrl) URL.revokeObjectURL(currentAudioObjectUrl);
  currentAudioObjectUrl = URL.createObjectURL(first);
  playAudioSourceUrl(
    currentAudioObjectUrl,
    list.length > 1
      ? `Beat Deck loaded: ${first.name} (+${list.length - 1} more queued)`
      : `Beat Deck loaded: ${first.name}`
  );
}

async function saveAllUploadedTracks() {
  const status = document.getElementById("instrumentalStatus");
  if (!uploadedQueue.length) {
    if (status) status.textContent = "No newly uploaded tracks in queue to save.";
    return;
  }
  try {
    let savedCount = 0;
    for (const file of uploadedQueue) {
      await addRecord("uploaded_tracks", {
        name: file.name,
        mimeType: file.type || "audio/mpeg",
        size: file.size || 0,
        blob: file,
        savedAt: new Date().toLocaleTimeString()
      });
      savedCount += 1;
    }
    uploadedQueue = [];
    await renderSavedUploadedTracks();
    if (status) status.textContent = `Saved ${savedCount} uploaded track(s) to browser storage.`;
  } catch (_) {
    if (status) status.textContent = "Could not save uploaded tracks to browser storage.";
  }
}

async function renderSavedUploadedTracks() {
  const list = document.getElementById("savedTracksList");
  if (!list) return;
  savedTrackUrls.forEach((u) => URL.revokeObjectURL(u));
  savedTrackUrls = [];
  list.innerHTML = "";
  try {
    const tracks = (await getAllRecords("uploaded_tracks")).reverse();
    if (!tracks.length) {
      list.innerHTML = `<div class="status-note">No saved uploaded tracks yet.</div>`;
      return;
    }
    tracks.forEach((tr) => {
      const url = URL.createObjectURL(tr.blob);
      savedTrackUrls.push(url);
      const row = document.createElement("div");
      row.className = "vault-take-card";
      row.innerHTML = `
        <div class="vault-take-top">
          <strong>${escapeHtml(tr.name || "Uploaded Track")}</strong>
          <span>${escapeHtml(tr.savedAt || "")}</span>
        </div>
        <div class="vault-take-actions"></div>
      `;
      const btns = row.querySelector(".vault-take-actions");

      const loadBtn = document.createElement("button");
      loadBtn.type = "button";
      loadBtn.className = "btn btn-sm";
      loadBtn.textContent = "Load to Deck";
      loadBtn.onclick = () => playAudioSourceUrl(url, `Beat Deck loaded: ${tr.name}`);

      const delBtn = document.createElement("button");
      delBtn.type = "button";
      delBtn.className = "btn btn-danger btn-sm";
      delBtn.textContent = "Delete";
      delBtn.onclick = async () => {
        await deleteRecord("uploaded_tracks", tr.id);
        await renderSavedUploadedTracks();
      };

      btns.append(loadBtn, delBtn);
      list.appendChild(row);
    });
  } catch (_) {}
}

async function clearSavedUploadedTracks() {
  await clearStore("uploaded_tracks");
  await renderSavedUploadedTracks();
}

function initAudioDropzone() {
  const zone = document.getElementById("audioDropzone");
  const fileInput = document.getElementById("audioFileInput");
  const chooseBtn = document.getElementById("chooseAudioBtn");
  if (!zone || !fileInput) return;
  const openPicker = (e) => { if (e) e.stopPropagation(); fileInput.click(); };
  zone.addEventListener("click", (e) => { if (e.target !== chooseBtn) openPicker(e); });
  chooseBtn?.addEventListener("click", openPicker);
  zone.addEventListener("dragover", (e) => { e.preventDefault(); });
  zone.addEventListener("drop", (e) => {
    e.preventDefault();
    if (e.dataTransfer?.files?.length) loadAudioFiles(e.dataTransfer.files);
  });
  fileInput.addEventListener("change", () => {
    if (fileInput.files?.length) {
      loadAudioFiles(fileInput.files);
      fileInput.value = "";
    }
  });
}

function revokeVaultUrls() {
  vaultObjectUrls.forEach((u) => URL.revokeObjectURL(u));
  vaultObjectUrls = [];
}

async function renderSavedTakesVault() {
  const list = document.getElementById("savedTakesList");
  if (!list) return;
  revokeVaultUrls();
  list.innerHTML = "";
  try {
    const takes = (await getAllRecords("takes")).reverse();
    if (!takes.length) {
      list.innerHTML = `<div class="status-note">No saved takes in vault yet.</div>`;
      return;
    }
    takes.forEach((item, idx) => {
      const url = URL.createObjectURL(item.blob);
      vaultObjectUrls.push(url);
      const ext = (item.mimeType || "").includes("mp4") ? "mp4" : "webm";
      const row = document.createElement("div");
      row.className = "vault-take-card";
      row.innerHTML = `
        <div class="vault-take-top">
          <strong>Take #${takes.length - idx}${item.songTitle ? ` · ${escapeHtml(item.songTitle)}` : ""}</strong>
          <span>${escapeHtml(item.createdAt || "")}</span>
        </div>
      `;
      const audio = document.createElement("audio");
      audio.controls = true;
      audio.src = url;
      audio.className = "deck-audio";

      const btns = document.createElement("div");
      btns.className = "vault-take-actions";

      const dl = document.createElement("a");
      dl.href = url;
      dl.download = `vortechs-take-${item.id}.${ext}`;
      dl.className = "btn btn-ghost btn-sm";
      dl.textContent = "Download";

      const del = document.createElement("button");
      del.type = "button";
      del.className = "btn btn-danger btn-sm";
      del.textContent = "Delete";
      del.onclick = async () => {
        await deleteRecord("takes", item.id);
        await renderSavedTakesVault();
      };

      btns.append(dl, del);
      row.append(audio, btns);
      list.appendChild(row);
    });
  } catch (_) {
    list.innerHTML = `<div class="status-note">Vault storage unavailable in this browser mode.</div>`;
  }
}

async function saveRecordedTakeToVault() {
  const micStatus = document.getElementById("micStatus");
  if (!lastRecordedBlob) {
    if (micStatus) micStatus.textContent = "No recorded take to save yet. Record and stop a take first.";
    return;
  }
  const songTitle = getCurrentSongTitle();
  await addRecord("takes", {
    blob: lastRecordedBlob,
    mimeType: lastRecordedBlob.type || "audio/webm",
    songTitle,
    createdAt: new Date().toLocaleTimeString()
  });
  await renderSavedTakesVault();
  if (micStatus) micStatus.textContent = `Saved take under "${songTitle}" in the vault.`;
}

async function clearSavedTakesVault() {
  const micStatus = document.getElementById("micStatus");
  await clearStore("takes");
  await renderSavedTakesVault();
  if (micStatus) micStatus.textContent = "Cleared saved takes from vault.";
}

function formatElapsed(sec) {
  return `${String(Math.floor(sec / 60)).padStart(2, "0")}:${String(sec % 60).padStart(2, "0")}`;
}

function clearRecorderAndTake() {
  if (mediaRecorder && mediaRecorder.state !== "inactive") {
    try { mediaRecorder.stop(); } catch (_) {}
  }
  if (micStream) {
    micStream.getTracks().forEach((t) => t.stop());
    micStream = null;
  }
  if (micTimerInterval) {
    clearInterval(micTimerInterval);
    micTimerInterval = null;
  }
  micSeconds = 0;
  recordedChunks = [];
  lastRecordedBlob = null;

  if (currentMicObjectUrl) {
    URL.revokeObjectURL(currentMicObjectUrl);
    currentMicObjectUrl = null;
  }
  const playback = document.getElementById("micPlayback");
  if (playback) {
    playback.pause();
    playback.removeAttribute("src");
    playback.load();
  }
  const timerEl = document.getElementById("micTimer");
  if (timerEl) timerEl.textContent = "00:00";
  const recBtn = document.getElementById("recordMicBtn");
  const stopBtn = document.getElementById("stopMicBtn");
  if (recBtn) recBtn.disabled = false;
  if (stopBtn) stopBtn.disabled = true;
  const micStatus = document.getElementById("micStatus");
  if (micStatus) micStatus.textContent = "Cleared active take and reset recorder.";
}

async function startMicRecording() {
  const micStatus = document.getElementById("micStatus");
  const recBtn = document.getElementById("recordMicBtn");
  const stopBtn = document.getElementById("stopMicBtn");
  const timerEl = document.getElementById("micTimer");

  if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia || typeof MediaRecorder === "undefined") {
    if (micStatus) micStatus.textContent = "Microphone recording requires HTTPS or localhost and a supported browser.";
    return;
  }

  try {
    micStream = await navigator.mediaDevices.getUserMedia({ audio: true });
    recordedChunks = [];
    const mimeCandidates = ["audio/webm;codecs=opus", "audio/webm", "audio/mp4"];
    const chosenMime = mimeCandidates.find(
      (m) => typeof MediaRecorder.isTypeSupported === "function" && MediaRecorder.isTypeSupported(m)
    );
    mediaRecorder = chosenMime ? new MediaRecorder(micStream, { mimeType: chosenMime }) : new MediaRecorder(micStream);

    mediaRecorder.ondataavailable = (event) => {
      if (event.data && event.data.size > 0) recordedChunks.push(event.data);
    };

    mediaRecorder.onstop = () => {
      clearInterval(micTimerInterval);
      micTimerInterval = null;

      const blob = new Blob(recordedChunks, { type: mediaRecorder.mimeType || "audio/webm" });
      lastRecordedBlob = blob;

      if (currentMicObjectUrl) URL.revokeObjectURL(currentMicObjectUrl);
      currentMicObjectUrl = URL.createObjectURL(blob);

      const playback = document.getElementById("micPlayback");
      if (playback) {
        playback.src = currentMicObjectUrl;
        playback.play().catch(() => {});
      }

      if (micStream) {
        micStream.getTracks().forEach((track) => track.stop());
        micStream = null;
      }

      if (recBtn) recBtn.disabled = false;
      if (stopBtn) stopBtn.disabled = true;
      if (micStatus) micStatus.textContent = `Take recorded (${formatElapsed(micSeconds)}). Play below or save to vault.`;
    };

    mediaRecorder.start();
    micSeconds = 0;
    if (timerEl) timerEl.textContent = "00:00";
    micTimerInterval = setInterval(() => {
      micSeconds += 1;
      if (timerEl) timerEl.textContent = formatElapsed(micSeconds);
    }, 1000);

    if (recBtn) recBtn.disabled = true;
    if (stopBtn) stopBtn.disabled = false;
    if (micStatus) micStatus.textContent = "Recording mic... spit your bars, then click Stop & Load Take.";
  } catch (err) {
    if (micStatus) {
      micStatus.textContent = `Mic error (${err.name || "error"}): ${err.message || "allow microphone permission and use HTTPS/localhost"}.`;
    }
  }
}

function stopMicRecording() {
  if (mediaRecorder && mediaRecorder.state !== "inactive") {
    mediaRecorder.stop();
  }
}

async function saveCurrentSongToShelf(overwriteId = null) {
  const statusEl = document.getElementById("saveStatus");
  const title = getCurrentSongTitle();
  const payload = {
    title,
    sections: JSON.parse(JSON.stringify(state.sections)),
    scratchpad: document.getElementById("trackScratchpad")?.value || "",
    updatedAt: new Date().toLocaleString()
  };
  if (overwriteId != null) {
    await putRecord("songs", { ...payload, id: overwriteId });
  } else {
    await addRecord("songs", payload);
  }
  await renderSavedSongsShelf();
  if (statusEl) statusEl.textContent = `Saved "${title}" to Saved Songs Shelf.`;
}

async function loadSongFromShelf(songId) {
  const song = await getSingleRecord("songs", songId);
  if (!song) return;
  const titleInput = document.getElementById("songTitleInput");
  if (titleInput) titleInput.value = song.title || "Untitled Track";
  state.sections = Array.isArray(song.sections) && song.sections.length ? song.sections : createVerseHookChorus();
  const pad = document.getElementById("trackScratchpad");
  if (pad) pad.value = song.scratchpad || "";
  renderSections();
  pushHistorySnapshot();
}

async function deleteSongFromShelf(songId) {
  await deleteRecord("songs", songId);
  await renderSavedSongsShelf();
}

async function startNewSong() {
  if (state.sections.some((s) => s.text.trim().length > 0)) await saveCurrentSongToShelf();
  const titleInput = document.getElementById("songTitleInput");
  if (titleInput) titleInput.value = "Untitled Track";
  const pad = document.getElementById("trackScratchpad");
  if (pad) pad.value = "";
  state.sections = createVerseHookChorus();
  activeSectionId = state.sections[0].id;
  renderSections();
  pushHistorySnapshot();
}

async function renderSavedSongsShelf() {
  const list = document.getElementById("savedSongsList");
  if (!list) return;
  try {
    const songs = (await getAllRecords("songs")).reverse();
    list.innerHTML = "";
    if (!songs.length) {
      list.innerHTML = `<div class="status-note">No saved songs yet.</div>`;
      return;
    }
    songs.forEach((song) => {
      const row = document.createElement("div");
      row.className = "saved-song-row";
      row.innerHTML = `
        <div class="saved-song-meta">
          <strong class="saved-song-title">${escapeHtml(song.title || "Untitled Track")}</strong>
          <span class="saved-song-sub">${escapeHtml(song.updatedAt || "")}</span>
        </div>
        <div class="saved-song-actions"></div>
      `;
      const actions = row.querySelector(".saved-song-actions");
      const loadBtn = document.createElement("button");
      loadBtn.type = "button";
      loadBtn.className = "btn btn-sm";
      loadBtn.textContent = "Load";
      loadBtn.onclick = () => loadSongFromShelf(song.id);
      const ovBtn = document.createElement("button");
      ovBtn.type = "button";
      ovBtn.className = "btn btn-lime btn-sm";
      ovBtn.textContent = "Overwrite";
      ovBtn.onclick = () => saveCurrentSongToShelf(song.id);
      const delBtn = document.createElement("button");
      delBtn.type = "button";
      delBtn.className = "btn btn-danger btn-sm";
      delBtn.textContent = "Delete";
      delBtn.onclick = () => deleteSongFromShelf(song.id);
      actions.append(loadBtn, ovBtn, delBtn);
      list.appendChild(row);
    });
  } catch (_) {}
}

async function runLookup(mode) {
  lastLookupMode = mode;
  const raw = (document.getElementById("wordInput")?.value || "").trim().toLowerCase();
  const box = document.getElementById("resultsBox");
  if (!raw || !box) return;
  box.innerHTML = `<div class="status-note">Searching "${escapeHtml(raw)}"...</div>`;
  if (mode === "def") {
    try {
      const res = await fetch(`https://api.dictionaryapi.dev/api/v2/entries/en/${encodeURIComponent(raw)}`);
      const data = await res.json();
      const defs = (data[0]?.meanings || []).flatMap((m) =>
        (m.definitions || []).slice(0, 2).map(
          (d) => `<div class="def-item"><strong>${escapeHtml(m.partOfSpeech || "")}:</strong> ${escapeHtml(d.definition || "")}</div>`
        )
      );
      box.innerHTML = defs.length ? defs.join("") : `<div class="status-note">No definition found.</div>`;
    } catch (_) {
      box.innerHTML = `<div class="status-note">Definition lookup unavailable offline.</div>`;
    }
    return;
  }
  const endpoint = mode === "syn"
    ? `https://api.datamuse.com/words?rel_syn=${encodeURIComponent(raw)}&max=30`
    : mode === "near"
    ? `https://api.datamuse.com/words?rel_nry=${encodeURIComponent(raw)}&max=30`
    : `https://api.datamuse.com/words?rel_rhy=${encodeURIComponent(raw)}&max=30`;
  let words = [];
  try {
    const res = await fetch(endpoint);
    const data = await res.json();
    words = data.map((d) => d.word).filter(Boolean);
  } catch (_) {
    words = LOCAL_RHYME_BANK[raw] || [];
  }
  if (!words.length) {
    box.innerHTML = `<div class="status-note">No matches for "${escapeHtml(raw)}".</div>`;
    return;
  }
  box.innerHTML = `<div class="chips"></div>`;
  const chips = box.querySelector(".chips");
  words.forEach((w) => {
    const chip = document.createElement("button");
    chip.type = "button";
    chip.className = "word-chip";
    chip.textContent = w;
    chip.onclick = () => {
      navigator.clipboard?.writeText(w).catch(() => {});
      const ta = document.querySelector(`.lyrics-textarea[data-sec-id="${activeSectionId}"]`) || document.querySelector(".lyrics-textarea");
      if (ta) {
        ta.value = `${ta.value}${ta.value && !/\s$/.test(ta.value) ? " " : ""}${w}`;
        updateSectionText(ta.getAttribute("data-sec-id"), ta.value);
      }
    };
    chips.appendChild(chip);
  });
}

function buildFullSongText() {
  const scratch = document.getElementById("trackScratchpad")?.value.trim();
  const body = state.sections.map((s) => `[${s.title} — ${s.type}]\n${s.text}`).join("\n\n");
  return `Title: ${getCurrentSongTitle()}\n\n${scratch ? `${body}\n\n[Scratchpad]\n${scratch}` : body}`;
}

function downloadTxt() {
  const slug = getCurrentSongTitle().toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "") || "track";
  const blob = new Blob([buildFullSongText()], { type: "text/plain;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = `${slug}.txt`;
  a.click();
  URL.revokeObjectURL(url);
}

function getActiveProfile() {
  return profiles.find((p) => p.id === currentProfileId) || profiles[0] || null;
}

function renderProfileHeader() {
  const p = getActiveProfile();
  const meter = document.getElementById("activeEmceeMeter");
  const statsLine = document.getElementById("profileStatsLine");
  const nameInput = document.getElementById("emceeNameInput");
  const avatarBox = document.getElementById("profileAvatarPreview");
  if (!p) return;

  if (meter) meter.textContent = `Emcee: ${p.name} · ${p.juice || 0} Juice`;
  if (statsLine) {
    statsLine.textContent = `Juice: ${p.juice || 0} · Following: ${(p.following || []).length} · Followers: ${(p.followers || []).length}`;
  }
  if (nameInput && document.activeElement !== nameInput) nameInput.value = p.name;
  if (avatarBox) {
    const imgSrc = draftAvatarDataUrl || p.avatarUrl || "";
    avatarBox.innerHTML = imgSrc
      ? `<img src="${imgSrc}" alt="${escapeHtml(p.name)}" />`
      : escapeHtml((p.name || "EM").slice(0, 2).toUpperCase());
  }
}

async function toggleFollow(targetId) {
  const me = getActiveProfile();
  const target = profiles.find((p) => p.id === targetId);
  if (!me || !target || me.id === target.id) return;

  me.following = me.following || [];
  target.followers = target.followers || [];
  const already = me.following.includes(target.id);

  if (already) {
    me.following = me.following.filter((id) => id !== target.id);
    target.followers = target.followers.filter((id) => id !== me.id);
  } else {
    me.following.push(target.id);
    target.followers.push(me.id);
    me.juice = (me.juice || 0) + 1;
  }

  await putRecord("profiles", me);
  await putRecord("profiles", target);
  renderProfileHeader();
  renderEmceeRoster();
}

function renderEmceeRoster() {
  const list = document.getElementById("emceeRosterList");
  const me = getActiveProfile();
  if (!list || !me) return;
  list.innerHTML = "";

  profiles.forEach((p) => {
    const row = document.createElement("div");
    row.className = "vault-take-card";
    const isMe = p.id === me.id;
    const isFollowing = (me.following || []).includes(p.id);
    row.innerHTML = `
      <div class="vault-take-top">
        <div>
          <strong>${escapeHtml(p.name)}</strong>
          <div class="status-note" style="margin:0;">${p.juice || 0} Juice · ${(p.followers || []).length} followers</div>
        </div>
        <div class="vault-take-actions" style="margin-top:0;"></div>
      </div>
    `;
    const actions = row.querySelector(".vault-take-actions");
    const switchBtn = document.createElement("button");
    switchBtn.type = "button";
    switchBtn.className = "btn btn-ghost btn-sm";
    switchBtn.textContent = isMe ? "Active" : "Switch";
    switchBtn.disabled = isMe;
    switchBtn.onclick = async () => {
      currentProfileId = p.id;
      draftAvatarDataUrl = "";
      await putRecord("meta", { key: "currentProfileId", value: currentProfileId });
      renderProfileHeader();
      renderEmceeRoster();
    };
    actions.appendChild(switchBtn);

    if (!isMe) {
      const followBtn = document.createElement("button");
      followBtn.type = "button";
      followBtn.className = isFollowing ? "btn btn-orange btn-sm" : "btn btn-lime btn-sm";
      followBtn.textContent = isFollowing ? "Unfollow" : "Follow";
      followBtn.onclick = () => toggleFollow(p.id);
      actions.appendChild(followBtn);
    }
    list.appendChild(row);
  });
}

function handleAvatarFile(file) {
  if (!file) return;
  const reader = new FileReader();
  reader.onload = () => {
    const img = new Image();
    img.onload = () => {
      const canvas = document.createElement("canvas");
      canvas.width = 96;
      canvas.height = 96;
      const ctx = canvas.getContext("2d");
      if (ctx) {
        ctx.drawImage(img, 0, 0, 96, 96);
        draftAvatarDataUrl = canvas.toDataURL("image/jpeg", 0.82);
        renderProfileHeader();
      }
    };
    img.src = String(reader.result || "");
  };
  reader.readAsDataURL(file);
}

async function saveProfile() {
  const me = getActiveProfile();
  if (!me) return;
  const typedName = (document.getElementById("emceeNameInput")?.value || "").trim();
  if (typedName) me.name = typedName;
  if (draftAvatarDataUrl) {
    me.avatarUrl = draftAvatarDataUrl;
    draftAvatarDataUrl = "";
  }
  await putRecord("profiles", me);
  renderProfileHeader();
  renderEmceeRoster();
  renderScratchpadEntries();
}

async function createNewProfile() {
  const typedName = (document.getElementById("emceeNameInput")?.value || "").trim() || `Emcee ${profiles.length + 1}`;
  const newProfile = {
    id: "emcee-" + Date.now(),
    name: typedName,
    avatarUrl: draftAvatarDataUrl || "",
    juice: 10,
    following: [],
    followers: []
  };
  draftAvatarDataUrl = "";
  profiles.push(newProfile);
  currentProfileId = newProfile.id;
  await putRecord("profiles", newProfile);
  await putRecord("meta", { key: "currentProfileId", value: currentProfileId });
  renderProfileHeader();
  renderEmceeRoster();
}

function getEntryScore(entry) {
  const vals = Object.values(entry.ratings || {});
  const total = vals.reduce((a, b) => a + Number(b || 0), 0);
  const count = vals.length;
  const avg = count ? total / count : 0;
  return { total, count, avg };
}

function refreshWeekOptions() {
  const sel = document.getElementById("weekFilterSelect");
  if (!sel) return;
  const weeks = Array.from(new Set([getWeekKey(new Date()), ...scratchpadEntries.map((e) => e.weekKey)])).sort().reverse();
  if (!weeks.includes(selectedWeekKey)) selectedWeekKey = weeks[0];
  sel.innerHTML = weeks
    .map((w) => `<option value="${escapeHtml(w)}" ${w === selectedWeekKey ? "selected" : ""}>Week of ${escapeHtml(w)}</option>`)
    .join("");
}

function computeWeeklyStandings(weekKey) {
  const weekEntries = scratchpadEntries.filter((e) => e.weekKey === weekKey);
  const rankedLyrics = [...weekEntries].sort((a, b) => {
    const sa = getEntryScore(a);
    const sb = getEntryScore(b);
    if (sb.total !== sa.total) return sb.total - sa.total;
    return sb.avg - sa.avg;
  });

  const trackMap = new Map();
  weekEntries.forEach((e) => {
    const t = (e.trackTitle || "Untitled Track").trim() || "Untitled Track";
    const s = getEntryScore(e);
    if (!trackMap.has(t)) {
      trackMap.set(t, { trackTitle: t, totalScore: 0, authorId: e.authorId, authorName: e.authorName });
    }
    trackMap.get(t).totalScore += s.total;
  });

  const rankedTracks = Array.from(trackMap.values()).sort((a, b) => b.totalScore - a.totalScore);
  return { rankedLyrics, topThree: rankedLyrics.slice(0, 3), winningTrack: rankedTracks[0] || null };
}

function renderWeeklyTally() {
  refreshWeekOptions();
  const { topThree, winningTrack } = computeWeeklyStandings(selectedWeekKey);
  const winnerBox = document.getElementById("winningTrackBox");
  const topList = document.getElementById("topThreeLyricsList");
  const statusEl = document.getElementById("weeklyTallyStatus");

  if (winnerBox) {
    if (!winningTrack) {
      winnerBox.innerHTML = `<div class="status-note">No weekly track winner yet for week ${escapeHtml(selectedWeekKey)}.</div>`;
    } else {
      winnerBox.innerHTML = `
        <strong>Winning Track: ${escapeHtml(winningTrack.trackTitle)}</strong>
        <div class="status-note" style="margin:2px 0 0;">Total Weekly Points: ${winningTrack.totalScore} · Lead Emcee: ${escapeHtml(winningTrack.authorName || "Unknown")}</div>
      `;
    }
  }

  if (topList) {
    topList.innerHTML = "";
    if (!topThree.length) {
      topList.innerHTML = `<div class="status-note">No lyrics rated this week yet.</div>`;
    } else {
      topThree.forEach((item, idx) => {
        const sc = getEntryScore(item);
        const row = document.createElement("div");
        row.className = "vault-take-card";
        row.innerHTML = `
          <strong>#${idx + 1} · ${escapeHtml(item.authorName)} (${escapeHtml(item.trackTitle)})</strong>
          <div style="margin-top:4px;font-family:monospace;font-size:0.86rem;">${escapeHtml(item.lyric)}</div>
          <div class="status-note" style="margin:4px 0 0;">Total: ${sc.total} pts · Avg: ${sc.avg.toFixed(1)}/10 (${sc.count} votes)</div>
        `;
        topList.appendChild(row);
      });
    }
  }

  if (statusEl) {
    statusEl.textContent = awardedWeeks.has(selectedWeekKey)
      ? `Weekly Juice already applied for week ${selectedWeekKey}.`
      : `Ready to tally week ${selectedWeekKey} (+25 Juice to Top 3 lyric authors & winning track emcee).`;
  }
}

async function applyWeeklyWinnerJuice() {
  if (awardedWeeks.has(selectedWeekKey)) return;
  const { topThree, winningTrack } = computeWeeklyStandings(selectedWeekKey);
  for (const item of topThree) {
    const author = profiles.find((p) => p.id === item.authorId);
    if (author) {
      author.juice = (author.juice || 0) + 25;
      await putRecord("profiles", author);
    }
  }
  if (winningTrack && winningTrack.authorId) {
    const winEmcee = profiles.find((p) => p.id === winningTrack.authorId);
    if (winEmcee) {
      winEmcee.juice = (winEmcee.juice || 0) + 25;
      await putRecord("profiles", winEmcee);
    }
  }
  awardedWeeks.add(selectedWeekKey);
  await putRecord("meta", { key: "awardedWeeks", value: Array.from(awardedWeeks) });
  renderProfileHeader();
  renderEmceeRoster();
  renderWeeklyTally();
}

async function rateEntry(entryId, ratingValue) {
  const me = getActiveProfile();
  const entry = scratchpadEntries.find((e) => e.id === entryId);
  if (!me || !entry) return;
  entry.ratings = entry.ratings || {};
  const hadVoted = Object.prototype.hasOwnProperty.call(entry.ratings, me.id);
  entry.ratings[me.id] = ratingValue;

  if (!hadVoted) {
    me.juice = (me.juice || 0) + 2;
    const author = profiles.find((p) => p.id === entry.authorId);
    if (author) author.juice = (author.juice || 0) + ratingValue;
  }

  await putRecord("entries", entry);
  await putRecord("profiles", me);
  const author = profiles.find((p) => p.id === entry.authorId);
  if (author && author.id !== me.id) await putRecord("profiles", author);

  renderProfileHeader();
  renderEmceeRoster();
  renderScratchpadEntries();
  renderWeeklyTally();
}

function renderScratchpadEntries() {
  const list = document.getElementById("scratchpadEntriesList");
  const me = getActiveProfile();
  if (!list) return;
  list.innerHTML = "";

  if (!scratchpadEntries.length) {
    list.innerHTML = `<div class="status-note">No lyrics posted to SCRIBBLES SCRATCHPAD yet.</div>`;
    return;
  }

  [...scratchpadEntries].reverse().forEach((entry) => {
    const sc = getEntryScore(entry);
    const myRating = me && entry.ratings ? entry.ratings[me.id] : null;
    const card = document.createElement("div");
    card.className = "scratch-entry-card";
    card.innerHTML = `
      <div class="vault-take-top">
        <strong>${escapeHtml(entry.authorName)} · Track: ${escapeHtml(entry.trackTitle)}</strong>
        <span class="status-note" style="margin:0;">Week ${escapeHtml(entry.weekKey)} · Total: ${sc.total} (${sc.count} ratings)</span>
      </div>
      <p style="margin:8px 0;white-space:pre-wrap;font-family:monospace;font-size:0.9rem;">${escapeHtml(entry.lyric)}</p>
      <div class="rating-icons" aria-label="Rate 1 to 10"></div>
    `;
    const pipsWrap = card.querySelector(".rating-icons");
    for (let n = 1; n <= 10; n++) {
      const pip = document.createElement("button");
      pip.type = "button";
      pip.className = `rate-pip${Number(myRating) === n ? " active" : ""}`;
      pip.textContent = String(n);
      pip.title = `Rate ${n}/10`;
      pip.onclick = () => rateEntry(entry.id, n);
      pipsWrap.appendChild(pip);
    }
    list.appendChild(card);
  });
}

async function postPadLyric() {
  const me = getActiveProfile();
  const lyric = (document.getElementById("padLyricInput")?.value || "").trim();
  const trackTitle = (document.getElementById("padTrackInput")?.value || document.getElementById("songTitleInput")?.value || "Untitled Track").trim();
  if (!me || !lyric) return;

  const now = new Date();
  const entry = {
    id: "entry-" + Date.now(),
    authorId: me.id,
    authorName: me.name,
    trackTitle,
    lyric,
    weekKey: getWeekKey(now),
    createdAt: now.toLocaleString(),
    ratings: {}
  };
  scratchpadEntries.push(entry);
  me.juice = (me.juice || 0) + 5;

  await putRecord("entries", entry);
  await putRecord("profiles", me);
  document.getElementById("padLyricInput").value = "";

  renderProfileHeader();
  renderEmceeRoster();
  renderScratchpadEntries();
  renderWeeklyTally();
}

function setActiveTab(tabName) {
  const studioView = document.getElementById("studioView");
  const padView = document.getElementById("scratchpadView");
  const tabStudioBtn = document.getElementById("tabStudioBtn");
  const tabPadBtn = document.getElementById("tabScratchpadBtn");
  const isPad = tabName === "pad";
  studioView?.classList.toggle("hidden", isPad);
  padView?.classList.toggle("hidden", !isPad);
  tabStudioBtn?.classList.toggle("active", !isPad);
  tabPadBtn?.classList.toggle("active", isPad);
  if (isPad) {
    renderProfileHeader();
    renderEmceeRoster();
    renderScratchpadEntries();
    renderWeeklyTally();
  }
}

async function initStoreData() {
  const dbProfiles = await getAllRecords("profiles");
  const dbEntries = await getAllRecords("entries");
  const metaRecords = await getAllRecords("meta");
  const savedActive = metaRecords.find((m) => m.key === "currentProfileId")?.value;
  const savedWeeks = metaRecords.find((m) => m.key === "awardedWeeks")?.value;

  if (Array.isArray(savedWeeks)) awardedWeeks = new Set(savedWeeks);
  scratchpadEntries = dbEntries;

  if (!dbProfiles.length) {
    const starter = [
      { id: "emcee-biggie-smails", name: "Biggie SMAILS", avatarUrl: "", juice: 15, following: ["emcee-guest-1"], followers: [] },
      { id: "emcee-guest-1", name: "Night Shift MC", avatarUrl: "", juice: 10, following: [], followers: ["emcee-biggie-smails"] }
    ];
    for (const p of starter) await putRecord("profiles", p);
    profiles = starter;
  } else {
    profiles = dbProfiles;
  }

  currentProfileId = profiles.some((p) => p.id === savedActive) ? savedActive : profiles[0].id;
  renderProfileHeader();
  renderEmceeRoster();
  renderScratchpadEntries();
  renderWeeklyTally();
  await renderSavedSongsShelf();
  await renderSavedUploadedTracks();
  await renderSavedTakesVault();
}

function wireControls() {
  document.getElementById("tabStudioBtn")?.addEventListener("click", () => setActiveTab("studio"));
  document.getElementById("tabScratchpadBtn")?.addEventListener("click", () => setActiveTab("pad"));

  document.getElementById("metronomeBtn")?.addEventListener("click", toggleMetronome);
  document.getElementById("visualFlashBtn")?.addEventListener("click", (e) => {
    visualFlashEnabled = !visualFlashEnabled;
    e.currentTarget.textContent = visualFlashEnabled ? "Visual Flash: On" : "Visual Flash: Off";
  });
  document.getElementById("tapBtn")?.addEventListener("click", handleTapTempo);

  document.getElementById("addVerseBtn")?.addEventListener("click", () => addSection("Verse"));
  document.getElementById("addHookBtn")?.addEventListener("click", () => addSection("Hook"));
  document.getElementById("addChorusBtn")?.addEventListener("click", () => addSection("Chorus"));
  document.getElementById("autofillAllBtn")?.addEventListener("click", autofillAllBlocks);
  document.getElementById("copyAllBtn")?.addEventListener("click", () => navigator.clipboard?.writeText(buildFullSongText()).catch(() => {}));
  document.getElementById("resetVhcBtn")?.addEventListener("click", () => {
    clearRecorderAndTake();
    state.sections = createVerseHookChorus();
    activeSectionId = state.sections[0].id;
    renderSections();
    pushHistorySnapshot();
  });

  document.getElementById("saveSongBtn")?.addEventListener("click", () => saveCurrentSongToShelf().catch(() => {}));
  document.getElementById("newSongBtn")?.addEventListener("click", () => startNewSong().catch(() => {}));
  document.getElementById("undoBtn")?.addEventListener("click", undoEdit);
  document.getElementById("redoBtn")?.addEventListener("click", redoEdit);
  document.getElementById("boldBtn")?.addEventListener("click", () => wrapSelection("**", "**"));
  document.getElementById("italicBtn")?.addEventListener("click", () => wrapSelection("*", "*"));
  document.getElementById("rhymeTargetMode")?.addEventListener("change", renderSections);

  document.getElementById("saveAllTracksBtn")?.addEventListener("click", () => saveAllUploadedTracks().catch(() => {}));
  document.getElementById("instrumentalToggleBtn")?.addEventListener("click", () => toggleInstrumentalMode().catch(() => {}));
  document.getElementById("clearSavedTracksBtn")?.addEventListener("click", () => clearSavedUploadedTracks().catch(() => {}));

  document.getElementById("recordMicBtn")?.addEventListener("click", () => startMicRecording().catch(() => {}));
  document.getElementById("stopMicBtn")?.addEventListener("click", stopMicRecording);
  document.getElementById("saveTakeVaultBtn")?.addEventListener("click", () => saveRecordedTakeToVault().catch(() => {}));
  document.getElementById("clearTakeResetBtn")?.addEventListener("click", clearRecorderAndTake);
  document.getElementById("clearVaultTakesBtn")?.addEventListener("click", () => clearSavedTakesVault().catch(() => {}));

  document.getElementById("synBtn")?.addEventListener("click", () => runLookup("syn"));
  document.getElementById("rhymeBtn")?.addEventListener("click", () => runLookup("rhyme"));
  document.getElementById("nearBtn")?.addEventListener("click", () => runLookup("near"));
  document.getElementById("defBtn")?.addEventListener("click", () => runLookup("def"));
  document.getElementById("exportTxtBtn")?.addEventListener("click", downloadTxt);

  document.getElementById("spotifyUrlInput")?.addEventListener("input", (e) => {
    const val = e.target.value.trim();
    const url = /^https?:\/\//i.test(val) ? val : (val ? `https://${val}` : DEFAULT_SPOTIFY_URL);
    const h = document.getElementById("spotifyHeaderLink");
    const c = document.getElementById("spotifyCardLink");
    if (h) h.href = url;
    if (c) c.href = url;
  });

  document.getElementById("avatarFileInput")?.addEventListener("change", (e) => {
    const f = e.target.files?.[0];
    if (f) handleAvatarFile(f);
  });
  document.getElementById("saveProfileBtn")?.addEventListener("click", () => saveProfile().catch(() => {}));
  document.getElementById("createProfileBtn")?.addEventListener("click", () => createNewProfile().catch(() => {}));
  document.getElementById("postPadLyricBtn")?.addEventListener("click", () => postPadLyric().catch(() => {}));
  document.getElementById("weekFilterSelect")?.addEventListener("change", (e) => {
    selectedWeekKey = e.target.value;
    renderWeeklyTally();
  });
  document.getElementById("awardWeeklyJuiceBtn")?.addEventListener("click", () => applyWeeklyWinnerJuice().catch(() => {}));
}

try { initAudioDropzone(); } catch (_) {}
try { wireControls(); } catch (_) {}
try { renderSections(); pushHistorySnapshot(); } catch (_) {}
initStoreData().catch(() => {});
