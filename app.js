const LEGACY_KEYS = ["vortechs_scribble_v1", "vortechs_scribble_v2"];
const DEFAULT_SPOTIFY_URL = "https://open.spotify.com/search/BiggieSmails";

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

function purgePersistedData() {
  try {
    LEGACY_KEYS.forEach(k => localStorage.removeItem(k));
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
let lastLookupMode = "";

let historyStack = [];
let historyIndex = -1;

function captureSnapshot() {
  return JSON.stringify({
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

function applySnapshot(snap) {
  const parsed = JSON.parse(snap);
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
  const ta = document.querySelector(`.lyrics-textarea[data-sec-id="${activeSectionId}"]`)
    || document.querySelector(".lyrics-textarea");
  if (!ta) return;
  const start = ta.selectionStart ?? ta.value.length;
  const end = ta.selectionEnd ?? ta.value.length;
  const selected = ta.value.slice(start, end);
  const nextVal = ta.value.slice(0, start) + prefix + selected + suffix + ta.value.slice(end);
  ta.value = nextVal;
  const secId = ta.getAttribute("data-sec-id");
  if (secId) {
    const sec = state.sections.find(s => s.id === secId);
    if (sec) sec.text = nextVal;
  }
  ta.focus();
  ta.setSelectionRange(start + prefix.length, end + prefix.length);
  renderSections();
  pushHistorySnapshot();
}

function updateSpotifyLink(rawVal) {
  const trimmed = String(rawVal || "").trim();
  const headerA = document.getElementById("spotifyHeaderLink");
  const cardA = document.getElementById("spotifyCardLink");
  const statusEl = document.getElementById("spotifyLinkStatus");

  let finalUrl = DEFAULT_SPOTIFY_URL;
  let labelText = "Spotify: Biggie SMAILS";
  let statusText = "Defaulting to Spotify search for Biggie SMAILS; paste a direct Spotify URL above to lock it in for this session.";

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

function loadAudioFile(file) {
  if (!file) return;
  const isAudio = file.type.startsWith("audio/") || /\.(mp3|wav|ogg|m4a|aac|flac|webm)$/i.test(file.name);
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
    statusName.textContent = `Loaded song: ${file.name}`;
  }
}

(function initAudioDropzone() {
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
})();

let mediaRecorder = null;
let micStream = null;
let recordedChunks = [];
let micTimerInterval = null;
let micSeconds = 0;

function formatElapsed(sec) {
  const m = String(Math.floor(sec / 60)).padStart(2, "0");
  const s = String(sec % 60).padStart(2, "0");
  return `${m}:${s}`;
}

async function startMicRecording() {
  const micStatus = document.getElementById("micStatus");
  const recBtn = document.getElementById("recordMicBtn");
  const stopBtn = document.getElementById("stopMicBtn");
  const timerEl = document.getElementById("micTimer");

  if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia || typeof MediaRecorder === "undefined") {
    if (micStatus) micStatus.textContent = "Microphone recording is not supported in this browser/context.";
    return;
  }

  try {
    micStream = await navigator.mediaDevices.getUserMedia({ audio: true });
    recordedChunks = [];
    const mimeCandidates = ["audio/webm;codecs=opus", "audio/webm", "audio/mp4"];
    const chosenMime = mimeCandidates.find(m => typeof MediaRecorder.isTypeSupported === "function" && MediaRecorder.isTypeSupported(m));
    mediaRecorder = chosenMime ? new MediaRecorder(micStream, { mimeType: chosenMime }) : new MediaRecorder(micStream);

    mediaRecorder.ondataavailable = (event) => {
      if (event.data && event.data.size > 0) {
        recordedChunks.push(event.data);
      }
    };

    mediaRecorder.onstop = () => {
      clearInterval(micTimerInterval);
      micTimerInterval = null;

      const mimeType = mediaRecorder.mimeType || "audio/webm";
      const blob = new Blob(recordedChunks, { type: mimeType });

      if (currentMicObjectUrl) {
        URL.revokeObjectURL(currentMicObjectUrl);
        currentMicObjectUrl = null;
      }
      currentMicObjectUrl = URL.createObjectURL(blob);

      const playback = document.getElementById("micPlayback");
      if (playback) {
        playback.src = currentMicObjectUrl;
        playback.play().catch(() => {});
      }

      if (micStream) {
        micStream.getTracks().forEach(track => track.stop());
        micStream = null;
      }

      if (recBtn) recBtn.disabled = false;
      if (stopBtn) stopBtn.disabled = true;
      if (micStatus) {
        micStatus.textContent = `Take recorded (${formatElapsed(micSeconds)}). Use the player below to hear yourself rap.`;
      }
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
      micStatus.textContent = `Mic access blocked or unavailable (${err.name || "error"}: ${err.message || "check permissions & HTTPS"}).`;
    }
  }
}

function stopMicRecording() {
  if (mediaRecorder && mediaRecorder.state !== "inactive") {
    mediaRecorder.stop();
  }
}

document.getElementById("recordMicBtn")?.addEventListener("click", startMicRecording);
document.getElementById("stopMicBtn")?.addEventListener("click", stopMicRecording);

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
  const words = line.trim().split(/\s+/).filter(Boolean);
  return words.reduce((sum, w) => sum + countWordSyllables(w), 0);
}

function getRhymeKey(rawWord) {
  const w = String(rawWord || "")
    .toLowerCase()
    .replace(/[^a-z']/g, "")
    .replace(/'s$/, "");
  if (!w || w.length < 2) return "";

  let norm = w
    .replace(/ght$/, "ite")
    .replace(/ight$/, "ite")
    .replace(/(ould)$/, "ood")
    .replace(/([aeiouy])e$/, "$1")
    .replace(/(tion|sion)$/, "shun");

  const vowelMatch = norm.match(/[aeiouy]+[^aeiouy]*$/);
  if (vowelMatch) {
    return vowelMatch[0];
  }
  return norm.slice(-2);
}

function findLastSpitWord(text) {
  const lines = text.split("\n");
  for (let i = lines.length - 1; i >= 0; i--) {
    const last = getLastWord(lines[i]);
    if (last) return last;
  }
  const labWord = (document.getElementById("wordInput")?.value || "").trim();
  if (labWord) return labWord;
  return "grind";
}

function getTargetBarSyllables(secType, lines) {
  const counts = lines
    .map(l => countLineSyllables(l))
    .filter(n => n > 0);
  if (counts.length > 0) {
    const sum = counts.reduce((a, b) => a + b, 0);
    return Math.max(5, Math.min(16, Math.round(sum / counts.length)));
  }
  return secType === "Verse" ? 9 : 8;
}

async function getRhymesForSeed(seedWord) {
  const cleanSeed = seedWord.toLowerCase().replace(/[^a-z']/g, "");
  if (!cleanSeed) return ["grind", "find", "mind", "line"];

  const candidates = [];
  const addWord = (w) => {
    const clean = String(w || "").trim();
    if (!clean || clean.includes(" ")) return;
    if (clean.toLowerCase() === cleanSeed) return;
    if (!candidates.some(x => x.toLowerCase() === clean.toLowerCase())) {
      candidates.push(clean);
    }
  };

  try {
    const [rhyRes, nearRes] = await Promise.all([
      fetch(`https://api.datamuse.com/words?rel_rhy=${encodeURIComponent(cleanSeed)}&max=20`),
      fetch(`https://api.datamuse.com/words?rel_nry=${encodeURIComponent(cleanSeed)}&max=12`)
    ]);
    if (rhyRes.ok) {
      const rhyData = await rhyRes.json();
      rhyData.forEach(item => addWord(item.word));
    }
    if (nearRes.ok) {
      const nearData = await nearRes.json();
      nearData.forEach(item => addWord(item.word));
    }
  } catch (_) {}

  const seedKey = getRhymeKey(cleanSeed);
  Object.entries(LOCAL_RHYME_BANK).forEach(([bankKey, list]) => {
    if (bankKey === cleanSeed || (seedKey && getRhymeKey(bankKey) === seedKey)) {
      list.forEach(addWord);
    }
  });

  if (!candidates.length) {
    const fallbackSuffix = cleanSeed.length >= 3 ? cleanSeed.slice(-2) : "ind";
    ["find", "mind", "grind", "line", "time", "spit", "hit", "flow", "go"].forEach(w => {
      if (w.endsWith(fallbackSuffix) || getRhymeKey(w) === seedKey) addWord(w);
    });
  }

  if (!candidates.length) {
    return ["find", "mind", "grind", "line"];
  }

  return candidates;
}

function composeRhymeBar(rhymeWord, targetSyl, barIndex, secType) {
  const starters = secType === "Hook"
    ? [
        ["Lock", "it", "in", "right", "now"],
        ["Hear", "the", "echo", "hit", "the", "crowd"],
        ["Every", "step", "is", "dialed", "in"],
        ["Keep", "the", "pressure", "coming", "clean"]
      ]
    : secType === "Chorus"
      ? [
          ["We", "keep", "it", "moving", "through", "the", "noise"],
          ["Built", "from", "scratch", "with", "one", "clear", "voice"],
          ["No", "shortcut", "taken", "on", "this", "run"],
          ["Heavy", "cadence", "till", "the", "set", "is", "done"]
        ]
      : [
          ["I", "read", "the", "room", "and", "set", "the", "pace"],
          ["No", "hesitation", "in", "this", "space"],
          ["Count", "the", "breath", "before", "I", "drop"],
          ["Steady", "hands", "until", "we", "stop"]
        ];

  const baseWords = starters[barIndex % starters.length].slice();
  let currentSyl = countWordSyllables(rhymeWord) + baseWords.reduce((s, w) => s + countWordSyllables(w), 0);

  const fillers = ["real", "raw", "sharp", "true", "hard", "fast", "clean", "cold"];
  let fIdx = 0;
  while (currentSyl > targetSyl && baseWords.length > 2) {
    const removed = baseWords.pop();
    currentSyl -= countWordSyllables(removed);
  }
  while (currentSyl < targetSyl && fIdx < 6) {
    const filler = fillers[(barIndex + fIdx) % fillers.length];
    const fillerSyl = countWordSyllables(filler);
    if (currentSyl + fillerSyl <= targetSyl) {
      baseWords.splice(Math.max(1, baseWords.length - 1), 0, filler);
      currentSyl += fillerSyl;
    } else {
      break;
    }
    fIdx++;
  }

  return `${baseWords.join(" ")} ${rhymeWord}`.trim();
}

function getEndWordRangesInText(text) {
  const ranges = new Set();
  let lineStart = 0;
  const lines = text.split("\n");
  lines.forEach(line => {
    const trimmedEnd = line.replace(/\s+$/, "");
    const match = trimmedEnd.match(/([A-Za-z0-9']+)$/);
    if (match) {
      const start = lineStart + match.index;
      const end = start + match[1].length;
      ranges.add(`${start}:${end}`);
    }
    lineStart += line.length + 1;
  });
  return ranges;
}

function analyzeSectionRhymes(text, externalSeedTokens) {
  const targetMode = document.getElementById("rhymeTargetMode")?.value || "all";
  const scopeMode = document.getElementById("rhymeScopeMode")?.value || "section";
  const flagRepeats = Boolean(document.getElementById("flagRepeatsToggle")?.checked);
  const endRanges = getEndWordRangesInText(text);

  const tokenRegex = /[A-Za-z0-9']+/g;
  const tokens = [];
  let m;
  while ((m = tokenRegex.exec(text)) !== null) {
    const start = m.index;
    const end = start + m[0].length;
    const isEndWord = endRanges.has(`${start}:${end}`);
    const eligible = targetMode === "all" || isEndWord;
    tokens.push({
      word: m[0],
      start,
      end,
      key: eligible ? getRhymeKey(m[0]) : ""
    });
  }

  const wordFreq = new Map();
  tokens.forEach(t => {
    const lw = t.word.toLowerCase();
    wordFreq.set(lw, (wordFreq.get(lw) || 0) + 1);
  });

  const keyCounts = new Map();
  tokens.forEach(t => {
    if (!t.key) return;
    keyCounts.set(t.key, (keyCounts.get(t.key) || 0) + 1);
  });

  if (scopeMode === "track" && Array.isArray(externalSeedTokens)) {
    externalSeedTokens.forEach(ext => {
      if (ext.key && !keyCounts.has(ext.key)) {
        keyCounts.set(ext.key, 2);
      }
    });
  }

  const keyToGroup = new Map();
  let groupCounter = 0;
  const clusters = new Map();

  tokens.forEach(t => {
    if (t.key && keyCounts.get(t.key) >= 2) {
      if (!keyToGroup.has(t.key)) {
        keyToGroup.set(t.key, groupCounter++);
      }
      const gIdx = keyToGroup.get(t.key);
      const letter = String.fromCharCode(65 + (gIdx % 26));
      t.groupIndex = gIdx;
      t.letter = letter;

      if (!clusters.has(gIdx)) {
        clusters.set(gIdx, { letter, groupIndex: gIdx, words: [] });
      }
      const c = clusters.get(gIdx);
      if (!c.words.some(x => x.toLowerCase() === t.word.toLowerCase())) {
        c.words.push(t.word);
      }
    }
  });

  let html = "";
  let cursor = 0;
  tokens.forEach(t => {
    const isRepeat = flagRepeats && t.word.length >= 3 && (wordFreq.get(t.word.toLowerCase()) || 0) >= 2;
    if (t.groupIndex !== undefined || isRepeat) {
      html += escapeHtml(text.slice(cursor, t.start));
      const classes = [];
      if (t.groupIndex !== undefined) classes.push("rhyme-hit", `rhyme-g${t.groupIndex % 6}`);
      if (isRepeat) classes.push("repeat-hit");
      const titleAttr = t.groupIndex !== undefined ? `Rhyme group ${t.letter}` : "Repeated word";
      html += `<span class="${classes.join(" ")}" title="${titleAttr}">${escapeHtml(t.word)}</span>`;
      cursor = t.end;
    }
  });
  html += escapeHtml(text.slice(cursor));
  if (text.endsWith("\n")) {
    html += "\n";
  }

  const lines = text.split("\n");
  const lineSchemeLetters = lines.map(line => {
    const last = getLastWord(line);
    const k = getRhymeKey(last);
    if (!k || !keyToGroup.has(k)) return "-";
    const gIdx = keyToGroup.get(k);
    return String.fromCharCode(65 + (gIdx % 26));
  });

  const activeScheme = lineSchemeLetters.filter(ch => ch !== "-");
  const schemeText = activeScheme.length >= 2 ? activeScheme.join("") : "None detected yet";

  return {
    highlightedHtml: html,
    schemeText,
    clusterList: Array.from(clusters.values())
  };
}

function updateTrackMeter() {
  const meter = document.getElementById("trackMeter");
  if (!meter) return;
  let bars = 0;
  let syl = 0;
  state.sections.forEach(sec => {
    const lines = sec.text.split("\n");
    lines.forEach(l => {
      if (l.trim().length > 0) bars += 1;
      syl += countLineSyllables(l);
    });
  });
  meter.textContent = `${bars} active bars · ${syl} total syl`;
}

async function buildAutofillLines(secType, existingText) {
  const seedWord = findLastSpitWord(existingText);
  const rhymes = await getRhymesForSeed(seedWord);
  const existingLines = existingText.split("\n");
  const nonEmptyCount = existingLines.filter(l => l.trim().length > 0).length;
  const targetBars = secType === "Verse" ? 4 : 2;
  const needed = Math.max(2, targetBars - nonEmptyCount);
  const targetSyl = getTargetBarSyllables(secType, existingLines);

  const generated = [];
  for (let i = 0; i < needed; i++) {
    const rhymeWord = rhymes[i % rhymes.length];
    generated.push(composeRhymeBar(rhymeWord, targetSyl, nonEmptyCount + i, secType));
  }

  const nextText = !existingText.trim()
    ? generated.join("\n")
    : existingText.replace(/\s+$/, "") + "\n" + generated.join("\n");

  return { nextText, seedWord, rhymeCount: generated.length };
}

async function autofillBlock(id) {
  const sec = state.sections.find(s => s.id === id);
  if (!sec) return;
  const { nextText, seedWord, rhymeCount } = await buildAutofillLines(sec.type, sec.text);
  sec.text = nextText;
  activeSectionId = id;
  renderSections();
  pushHistorySnapshot();
  const status = document.getElementById("saveStatus");
  if (status) {
    status.textContent = `Added ${rhymeCount} bars in ${sec.title} rhyming off "${seedWord}".`;
  }
}

async function autofillAllBlocks() {
  if (!state.sections.length) return;
  let lastSeed = "grind";
  for (const sec of state.sections) {
    const { nextText, seedWord } = await buildAutofillLines(sec.type, sec.text);
    sec.text = nextText;
    lastSeed = seedWord;
  }
  renderSections();
  pushHistorySnapshot();
  const status = document.getElementById("saveStatus");
  if (status) {
    status.textContent = `Autofilled blocks anchored to recent rhyme/seed "${lastSeed}".`;
  }
}

function clearDragIndicators() {
  document.querySelectorAll(".section-card").forEach(c => {
    c.classList.remove("dragging", "drag-over-top", "drag-over-bottom");
  });
}

function reorderSectionToTarget(sourceId, targetId, placeAfter) {
  if (!sourceId || !targetId || sourceId === targetId) return;
  const fromIdx = state.sections.findIndex(s => s.id === sourceId);
  const targetIdx = state.sections.findIndex(s => s.id === targetId);
  if (fromIdx < 0 || targetIdx < 0) return;

  const [moved] = state.sections.splice(fromIdx, 1);
  let insertIdx = state.sections.findIndex(s => s.id === targetId);
  if (insertIdx < 0) insertIdx = state.sections.length;
  if (placeAfter) insertIdx += 1;

  state.sections.splice(insertIdx, 0, moved);
  renderSections();
  pushHistorySnapshot();
}

function renderClustersHtml(clusterList) {
  if (!clusterList.length) {
    return `<span class="status-note" style="margin:0;">Write 2+ words with matching endings to highlight rhyme groups.</span>`;
  }
  return clusterList.map(c =>
    `<span class="cluster-chip rhyme-g${c.groupIndex % 6}">Group ${escapeHtml(c.letter)}: ${c.words.map(escapeHtml).join(", ")}</span>`
  ).join("");
}

function renderSections() {
  const container = document.getElementById("sectionsList");
  container.innerHTML = "";

  if (state.sections.length === 0) {
    container.innerHTML = `<div class="empty-state">All blocks deleted. Click <strong>+ Add Verse</strong>, <strong>+ Add Hook</strong>, <strong>+ Add Chorus</strong>, or <strong>Reset VHC</strong>.</div>`;
    updateTrackMeter();
    return;
  }

  const trackKeys = [];
  state.sections.forEach(s => {
    const matches = s.text.match(/[A-Za-z0-9']+/g) || [];
    matches.forEach(w => {
      const k = getRhymeKey(w);
      if (k) trackKeys.push({ key: k });
    });
  });

  state.sections.forEach((sec, idx) => {
    const lines = sec.text.split("\n");
    const lineCounts = lines.map((l, i) => ({
      lineNum: i + 1,
      syl: countLineSyllables(l),
      endWord: getLastWord(l)
    }));
    const totalSyllables = lineCounts.reduce((acc, item) => acc + item.syl, 0);
    const totalWords = sec.text.trim() ? sec.text.trim().split(/\s+/).length : 0;
    const desc = SECTION_DESCRIPTIONS[sec.type] || "";
    const rhymeInfo = analyzeSectionRhymes(sec.text, trackKeys);

    const card = document.createElement("div");
    card.className = "section-card";
    card.dataset.type = sec.type;
    card.dataset.secId = sec.id;
    card.draggable = true;

    card.addEventListener("dragstart", (e) => {
      if (e.target.tagName === "TEXTAREA" || e.target.tagName === "INPUT" || e.target.tagName === "BUTTON") {
        if (!e.target.classList.contains("drag-grip")) {
          e.preventDefault();
          return;
        }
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
          <input
            class="section-label-input"
            type="text"
            value="${escapeAttr(sec.title)}"
            aria-label="Section title"
            oninput="updateSectionTitle('${sec.id}', this.value)"
          />
        </div>
        <div style="display:flex;align-items:center;gap:6px;flex-wrap:wrap;">
          <span class="section-stats">${totalSyllables} syl · ${totalWords} words</span>
          ${idx > 0 ? `<button class="btn btn-ghost btn-sm" type="button" onclick="moveSection('${sec.id}', -1)">Up</button>` : ""}
          ${idx < state.sections.length - 1 ? `<button class="btn btn-ghost btn-sm" type="button" onclick="moveSection('${sec.id}', 1)">Down</button>` : ""}
          <button class="btn btn-ghost btn-sm" type="button" onclick="duplicateSection('${sec.id}')">Dup</button>
          <button class="btn btn-danger btn-sm" type="button" onclick="deleteSection('${sec.id}')">Delete</button>
        </div>
      </div>
      <p class="section-desc">${escapeHtml(desc)}</p>
      <div class="editor-stack">
        <div class="highlight-backdrop">${rhymeInfo.highlightedHtml}</div>
        <textarea
          class="lyrics-textarea"
          data-sec-id="${sec.id}"
          placeholder="Write your ${escapeAttr(sec.type.toLowerCase())} bars here..."
          onfocus="activeSectionId='${sec.id}'"
          oninput="updateSectionText('${sec.id}', this.value)"
          onscroll="syncScroll(this)"
        >${escapeHtml(sec.text)}</textarea>
      </div>
      <div class="rhyme-scheme-bar">
        <span class="scheme-tag">Rhyme Scheme: ${escapeHtml(rhymeInfo.schemeText)}</span>
        <div class="scheme-clusters">${renderClustersHtml(rhymeInfo.clusterList)}</div>
      </div>
      <div class="block-assist-bar">
        <span class="block-assist-label">Writer's Block Killer (Spit → Rhyme Bars)</span>
        <button class="btn btn-lime btn-sm" type="button" onclick="autofillBlock('${sec.id}')">Autofill From Last Rhyme</button>
      </div>
      <div class="line-breakdown">
        ${lineCounts.map(lc =>
          `<span class="line-pill">Bar ${lc.lineNum}: <strong>${lc.syl}</strong> syl${lc.endWord ? ` · <span class="end-w">${escapeHtml(lc.endWord)}</span>` : ""}</span>`
        ).join("")}
      </div>
    `;
    container.appendChild(card);
  });

  updateTrackMeter();
}

function syncScroll(textarea) {
  const stack = textarea.closest(".editor-stack");
  const backdrop = stack?.querySelector(".highlight-backdrop");
  if (backdrop) {
    backdrop.scrollTop = textarea.scrollTop;
    backdrop.scrollLeft = textarea.scrollLeft;
  }
}

function addSection(type) {
  const countOfType = state.sections.filter(s => s.type === type).length + 1;
  const newId = "sec-" + Date.now() + "-" + Math.random().toString(36).slice(2, 6);
  state.sections.push({
    id: newId,
    type,
    title: `${type} ${countOfType}`,
    text: ""
  });
  activeSectionId = newId;
  renderSections();
  pushHistorySnapshot();
}

function moveSection(id, delta) {
  const idx = state.sections.findIndex(s => s.id === id);
  if (idx < 0) return;
  const target = idx + delta;
  if (target < 0 || target >= state.sections.length) return;
  const temp = state.sections[idx];
  state.sections[idx] = state.sections[target];
  state.sections[target] = temp;
  renderSections();
  pushHistorySnapshot();
}

function duplicateSection(id) {
  const idx = state.sections.findIndex(s => s.id === id);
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
  state.sections = state.sections.filter(s => s.id !== id);
  if (activeSectionId === id) {
    activeSectionId = state.sections[0]?.id || "";
  }
  renderSections();
  pushHistorySnapshot();
}

function updateSectionTitle(id, newTitle) {
  const sec = state.sections.find(s => s.id === id);
  if (!sec) return;
  sec.title = newTitle;
  pushHistorySnapshot();
}

function updateSectionText(id, newText) {
  const sec = state.sections.find(s => s.id === id);
  if (!sec) return;
  sec.text = newText;
  updateTrackMeter();
  pushHistorySnapshot();

  const cards = document.querySelectorAll(".section-card");
  const index = state.sections.findIndex(s => s.id === id);
  const card = cards[index];
  if (card) {
    const lines = newText.split("\n");
    const lineCounts = lines.map((l, i) => ({
      lineNum: i + 1,
      syl: countLineSyllables(l),
      endWord: getLastWord(l)
    }));
    const totalSyllables = lineCounts.reduce((acc, item) => acc + item.syl, 0);
    const totalWords = newText.trim() ? newText.trim().split(/\s+/).length : 0;
    const rhymeInfo = analyzeSectionRhymes(newText);

    const backdrop = card.querySelector(".highlight-backdrop");
    const ta = card.querySelector(".lyrics-textarea");
    const schemeEl = card.querySelector(".scheme-tag");
    const clustersEl = card.querySelector(".scheme-clusters");
    const statsEl = card.querySelector(".section-stats");
    const pillsEl = card.querySelector(".line-breakdown");

    if (backdrop) {
      backdrop.innerHTML = rhymeInfo.highlightedHtml;
      if (ta) {
        backdrop.scrollTop = ta.scrollTop;
        backdrop.scrollLeft = ta.scrollLeft;
      }
    }
    if (schemeEl) schemeEl.textContent = `Rhyme Scheme: ${rhymeInfo.schemeText}`;
    if (clustersEl) clustersEl.innerHTML = renderClustersHtml(rhymeInfo.clusterList);
    if (statsEl) statsEl.textContent = `${totalSyllables} syl · ${totalWords} words`;
    if (pillsEl) {
      pillsEl.innerHTML = lineCounts.map(lc =>
        `<span class="line-pill">Bar ${lc.lineNum}: <strong>${lc.syl}</strong> syl${lc.endWord ? ` · <span class="end-w">${escapeHtml(lc.endWord)}</span>` : ""}</span>`
      ).join("");
    }
  }
}

function isCommonWord(word) {
  const clean = String(word || "").toLowerCase();
  if (!clean || clean.includes("-") || clean.includes(" ") || clean.length > 12) return false;
  return true;
}

async function runLookup(mode) {
  lastLookupMode = mode;
  const input = document.getElementById("wordInput");
  const box = document.getElementById("resultsBox");
  const commonOnly = Boolean(document.getElementById("commonWordsFilter")?.checked);
  const raw = (input.value || "").trim().toLowerCase();
  if (!raw) {
    box.innerHTML = `<div class="status-note">Type a word first.</div>`;
    return;
  }

  box.innerHTML = `<div class="status-note">Searching "${escapeHtml(raw)}"...</div>`;

  if (mode === "def") {
    try {
      const res = await fetch(`https://api.dictionaryapi.dev/api/v2/entries/en/${encodeURIComponent(raw)}`);
      if (!res.ok) throw new Error("Dictionary lookup failed");
      const data = await res.json();
      const defs = [];
      (data[0]?.meanings || []).slice(0, 3).forEach(m => {
        (m.definitions || []).slice(0, 2).forEach(d => {
          if (d.definition) defs.push({ pos: m.partOfSpeech || "", def: d.definition });
        });
      });
      if (!defs.length) throw new Error("No definitions");
      box.innerHTML = `
        <div class="status-note" style="margin-bottom:8px;">Definitions for <strong>${escapeHtml(raw)}</strong>:</div>
        ${defs.map(item => `<div class="def-item"><strong>${escapeHtml(item.pos)}:</strong> ${escapeHtml(item.def)}</div>`).join("")}
      `;
      return;
    } catch (_) {
      box.innerHTML = `<div class="status-note">No definition found offline/online for "${escapeHtml(raw)}".</div>`;
      return;
    }
  }

  let words = [];
  let sourceLabel = "Datamuse API";

  const endpointMap = {
    syn: `https://api.datamuse.com/words?rel_syn=${encodeURIComponent(raw)}&md=f&max=45`,
    rhyme: `https://api.datamuse.com/words?rel_rhy=${encodeURIComponent(raw)}&md=f&max=50`,
    near: `https://api.datamuse.com/words?rel_nry=${encodeURIComponent(raw)}&md=f&max=50`
  };

  try {
    const res = await fetch(endpointMap[mode]);
    if (!res.ok) throw new Error("Network response not ok");
    const data = await res.json();
    words = data
      .filter(item => {
        if (!item.word) return false;
        if (!commonOnly) return true;
        const freqTag = (item.tags || []).find(t => t.startsWith("f:"));
        const freq = freqTag ? parseFloat(freqTag.slice(2)) : 1;
        return isCommonWord(item.word) && freq >= 0.5;
      })
      .map(item => item.word);
  } catch (_) {
    sourceLabel = "Offline Fallback";
    const fb = LOCAL_RHYME_BANK[raw];
    if (fb) words = fb;
  }

  if (!words.length) {
    box.innerHTML = `<div class="status-note">No ${mode} results found for "${escapeHtml(raw)}" (${sourceLabel}).</div>`;
    return;
  }

  const modeName = mode === "syn" ? "Synonyms" : mode === "rhyme" ? "Rhymes" : "Sound Alikes";
  box.innerHTML = `
    <div class="status-note" style="margin-bottom:8px;">${modeName} for <strong>${escapeHtml(raw)}</strong> (${sourceLabel}):</div>
    <div class="chips">
      ${words.map(w => `<button class="word-chip" type="button" onclick="useWord('${escapeAttr(w)}')">${escapeHtml(w)}</button>`).join("")}
    </div>
  `;
}

function useWord(word) {
  navigator.clipboard?.writeText(word).catch(() => {});
  const ta = document.querySelector(`.lyrics-textarea[data-sec-id="${activeSectionId}"]`)
    || document.querySelector(".lyrics-textarea");
  if (ta) {
    const start = ta.selectionStart ?? ta.value.length;
    const end = ta.selectionEnd ?? ta.value.length;
    const needsSpaceBefore = start > 0 && !/\s/.test(ta.value[start - 1]);
    const insertText = (needsSpaceBefore ? " " : "") + word;
    ta.value = ta.value.slice(0, start) + insertText + ta.value.slice(end);
    const pos = start + insertText.length;
    ta.focus();
    ta.setSelectionRange(pos, pos);
    const secId = ta.getAttribute("data-sec-id");
    if (secId) updateSectionText(secId, ta.value);
  }
  const box = document.getElementById("resultsBox");
  const note = document.createElement("div");
  note.className = "status-note";
  note.textContent = `Copied & inserted "${word}".`;
  box.prepend(note);
}

function copyAllLyrics() {
  const scratch = document.getElementById("trackScratchpad")?.value.trim();
  const sectionsPart = state.sections
    .map(s => `[${s.title} — ${s.type}]\n${s.text}`)
    .join("\n\n");
  const formatted = scratch ? `${sectionsPart}\n\n[Scratchpad]\n${scratch}` : sectionsPart;
  navigator.clipboard?.writeText(formatted).catch(() => {});
  const status = document.getElementById("saveStatus");
  if (status) status.textContent = "Copied full track lyrics to clipboard.";
}

function downloadTxt() {
  const scratch = document.getElementById("trackScratchpad")?.value.trim();
  const sectionsPart = state.sections
    .map(s => `[${s.title} — ${s.type}]\n${s.text}`)
    .join("\n\n");
  const formatted = scratch ? `${sectionsPart}\n\n[Scratchpad]\n${scratch}` : sectionsPart;
  const blob = new Blob([formatted], { type: "text/plain;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = "vorTechS-ScribbleS.txt";
  a.click();
  URL.revokeObjectURL(url);
}

function resetVHC() {
  purgePersistedData();
  state.sections = createVerseHookChorus();
  activeSectionId = state.sections[0].id;
  renderSections();
  pushHistorySnapshot();
  const status = document.getElementById("saveStatus");
  if (status) status.textContent = "Reset VHC to Verse 1 → Hook 1 → Chorus 1.";
}

let audioCtx = null;
let clickTimer = null;
let isPlaying = false;
let visualFlashEnabled = false;
let beatTickCount = 0;
let tapTimes = [];

function updateMeasureReadout() {
  const badge = document.getElementById("measureBadge");
  if (!badge) return;
  const beatInMeasure = (beatTickCount % 4) + 1;
  const measureNum = Math.floor(beatTickCount / 4) + 1;
  badge.textContent = `Measure ${measureNum} · Beat ${beatInMeasure}/4`;
}

function playClickSound() {
  const isDownbeat = (beatTickCount % 4) === 0;
  if (!audioCtx) {
    const AudioContextClass = window.AudioContext || window.webkitAudioContext;
    if (AudioContextClass) audioCtx = new AudioContextClass();
  }
  if (audioCtx) {
    const osc = audioCtx.createOscillator();
    const gain = audioCtx.createGain();
    osc.type = "triangle";
    osc.frequency.value = isDownbeat ? 1120 : 880;
    gain.gain.setValueAtTime(isDownbeat ? 0.16 : 0.11, audioCtx.currentTime);
    gain.gain.exponentialRampToValueAtTime(0.001, audioCtx.currentTime + 0.05);
    osc.connect(gain);
    gain.connect(audioCtx.destination);
    osc.start();
    osc.stop(audioCtx.currentTime + 0.05);
  }

  updateMeasureReadout();
  beatTickCount += 1;

  const led = document.getElementById("beatLed");
  if (led) {
    led.classList.add("on");
    setTimeout(() => led.classList.remove("on"), 90);
  }

  if (visualFlashEnabled) {
    document.body.classList.add("visual-flash");
    setTimeout(() => document.body.classList.remove("visual-flash"), 95);
  }
}

function startMetronome() {
  stopMetronome();
  beatTickCount = 0;
  const bpmInput = document.getElementById("bpmInput");
  const bpm = Math.min(200, Math.max(50, parseInt(bpmInput.value, 10) || 92));
  bpmInput.value = bpm;
  const intervalMs = (60 / bpm) * 1000;
  isPlaying = true;
  document.getElementById("metronomeBtn").textContent = "Stop Click";
  playClickSound();
  clickTimer = setInterval(playClickSound, intervalMs);
}

function stopMetronome() {
  isPlaying = false;
  if (clickTimer) {
    clearInterval(clickTimer);
    clickTimer = null;
  }
  const btn = document.getElementById("metronomeBtn");
  if (btn) btn.textContent = "Play Click";
}

document.getElementById("visualFlashBtn")?.addEventListener("click", (e) => {
  visualFlashEnabled = !visualFlashEnabled;
  e.target.textContent = `Visual Flash: ${visualFlashEnabled ? "On" : "Off"}`;
});

document.getElementById("metronomeBtn").addEventListener("click", () => {
  if (isPlaying) stopMetronome();
  else startMetronome();
});

document.getElementById("bpmInput").addEventListener("change", () => {
  if (isPlaying) startMetronome();
});

document.getElementById("tapBtn").addEventListener("click", () => {
  const now = performance.now();
  tapTimes = tapTimes.filter(t => now - t < 2500);
  tapTimes.push(now);
  if (tapTimes.length >= 2) {
    const intervals = [];
    for (let i = 1; i < tapTimes.length; i++) {
      intervals.push(tapTimes[i] - tapTimes[i - 1]);
    }
    const avgMs = intervals.reduce((a, b) => a + b, 0) / intervals.length;
    const bpm = Math.min(200, Math.max(50, Math.round(60000 / avgMs)));
    document.getElementById("bpmInput").value = bpm;
    if (isPlaying) startMetronome();
  }
});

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

purgePersistedData();
renderSections();
pushHistorySnapshot();
