import { rhymeSheet } from "./r2-sheet.js";

const requested = new URLSearchParams(location.search).get("v");
const variant = ["d", "e", "f"].includes(requested) ? requested : "d";
document.body.dataset.v = variant;
const notes = {
  d: "Apple Music’s bright lyric follows playback through the verse.",
  e: "Apple Music’s focused lyric stays in place as rhymes rise in a sheet.",
  f: "Apple Music’s lyric stack, tightened so every line stays bright.",
};
const lines = [
  "The city lights are calling me",
  "I don't sleep until the morning",
  "Mi corazón is on the radio",
  "And every song is free",
].map((text, n) => ({ words: text.split(" "), locked: n === 1 }));
const paths = {
  undo: '<path d="m9 5-6 5 6 5M4 10h10a6 6 0 1 1 0 12" transform="translate(0 -2)"/>',
  lock: '<rect x="5.5" y="10" width="13" height="11" rx="3" fill="currentColor" stroke="none"/><path d="M8.5 10V7a3.5 3.5 0 1 1 7 0v3"/>',
  unlock:
    '<rect x="5.5" y="10" width="13" height="11" rx="3"/><path d="M8.5 10V7a3.5 3.5 0 0 1 6.5-1.8"/>',
  play: '<path fill="currentColor" stroke="none" d="M6 4c0-1 1.1-1.5 2-.95l13 8c.7.46.7 1.44 0 1.9l-13 8c-.9.55-2 .05-2-.95z"/>',
  pause:
    '<g fill="currentColor" stroke="none"><rect x="5" y="3" width="5" height="18" rx="1.3"/><rect x="14" y="3" width="5" height="18" rx="1.3"/></g>',
  record: '<circle cx="12" cy="12" r="7.5" fill="currentColor" stroke="none"/>',
  stop: '<rect x="5" y="5" width="14" height="14" rx="2.5" fill="currentColor" stroke="none"/>',
  close: '<path d="m6 6 12 12M18 6 6 18"/>',
  generate:
    '<path d="m12 2 2.2 7.8L22 12l-7.8 2.2L12 22l-2.2-7.8L2 12l7.8-2.2z" fill="currentColor" stroke="none"/>',
};
const icon = (name) =>
  `<svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round">${paths[name]}</svg>`;
const $ = (selector) => document.querySelector(selector);
const safe = (value) =>
  String(value)
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;");
function log(event, detail = {}) {
  if (parent !== window)
    parent.postMessage(
      { taste: { at: new Date().toISOString(), round: 2, direction: variant, event, ...detail } },
      location.origin,
    );
}
const app = $("#workspace");
app.innerHTML = `
  <header class="headrow"><div class="identity"><div class="art" aria-hidden="true"></div><div><h1>Night drive</h1><p class="sub">Skyline Drop · 140 BPM</p></div></div>
    <button type="button" class="icon glass" id="undo" aria-label="Undo last lyric change" disabled>${icon("undo")}</button></header>
  <div id="editor">
    <section class="verse" aria-label="Verse lyrics">
      <div class="section-heading"><span class="kicker">Verse 1</span><span class="sub" id="line-count"></span></div>
      <ol class="lyrics"></ol>
    </section>
    <section id="take" class="take-card" hidden aria-label="Generated take"></section>
  </div>
  <footer class="transport">
    <section id="rail" class="rhyme-rail" aria-label="Rhyme suggestions" hidden></section>
    <div class="timeline"><input id="seek" type="range" aria-label="Playback position" min="0" max="100" value="0" step=".1">
      <div class="between times"><span id="time">0:00</span><span id="activity">Skyline Drop</span><span id="duration"></span></div></div>
    <div class="controls"><nav class="segment" aria-label="Workspace view">
      <button type="button" data-tab="lyrics" aria-pressed="true">Lyrics</button><button type="button" data-tab="takes" aria-pressed="false">Takes</button></nav>
      <div class="transport-btns"><button type="button" class="icon record" id="record" aria-label="Record preview" aria-pressed="false">${icon("record")}</button>
      <button type="button" class="icon play" id="play" aria-label="Play" aria-pressed="false">${icon("play")}</button></div></div>
    <p class="reference">${notes[variant]}</p>
  </footer>`;
let focusLine = 0;
let selected = null;
let tab = "lyrics";
const history = [];
const audio = new Audio("r2-skyline.m4a");
audio.preload = "metadata";
let recStarted = null;
let recTick = 0;
let noticeTimer = 0;
let take = { phase: "empty", num: 0 };
const sheet = rhymeSheet($("#detail"), clearAssist);
const clock = (sec) => `${Math.floor(sec / 60)}:${String(Math.floor(sec % 60)).padStart(2, "0")}`;
function flash(message) {
  $("#notice").textContent = message;
  clearTimeout(noticeTimer);
  noticeTimer = setTimeout(() => {
    $("#notice").textContent = "";
  }, 2400);
}
function drawLines() {
  $(".lyrics").innerHTML = lines
    .map((line, row) => {
      const words = line.words
        .map(
          (word, col) =>
            `<button type="button" class="word" data-row="${row}" data-col="${col}" aria-expanded="${selected?.row === row && selected?.col === col}">${safe(word)}</button>`,
        )
        .join(" ");
      return `<li class="line" data-line="${row}"><span class="line-text">${words}</span><button type="button" class="lock" data-lock="${row}" aria-pressed="${line.locked}" aria-label="${line.locked ? "Unlock" : "Lock"} line ${row + 1}">${icon(line.locked ? "lock" : "unlock")}</button></li>`;
    })
    .join("");
  markFocus(focusLine);
  const last = history.at(-1);
  $("#undo").disabled = !last || lines[last.row].locked;
}
function markFocus(row) {
  focusLine = row;
  for (const item of $(".lyrics").children)
    item.classList.toggle("current", Number(item.dataset.line) === row);
  $("#line-count").textContent = `Line ${row + 1} of 4`;
}
function clearAssist() {
  selected = null;
  $("#rail").hidden = true;
  $(".word[aria-expanded=true]")?.setAttribute("aria-expanded", "false");
}
function dismiss() {
  if ($("#detail").open) sheet.close();
  else clearAssist();
}
function showTab(next) {
  dismiss();
  tab = next;
  $(".verse").hidden = tab !== "lyrics";
  $("#take").hidden = tab !== "takes";
  for (const button of document.querySelectorAll("[data-tab]"))
    button.setAttribute("aria-pressed", String(button.dataset.tab === next));
  drawTake();
}
const closeButton = `<button type="button" class="icon" data-dismiss aria-label="Close rhymes">${icon("close")}</button>`;
function assistContent(word, groups, message) {
  const inSheet = variant === "e";
  const host = inSheet ? $("#detail-body") : $("#rail");
  const chips = (list) =>
    list
      .map((item) => `<button type="button" data-rhyme="${safe(item)}">${safe(item)}</button>`)
      .join("");
  let results = "";
  if (message) results = `<p role="status" class="sub">${message}</p>`;
  else if (inSheet)
    results = groups
      .map(
        ([name, list]) =>
          `<p class="kicker group">${name}</p><div class="rhymes">${chips(list)}</div>`,
      )
      .join("");
  else
    results = `<div class="rail">${chips([...new Set(groups.flatMap(([, list]) => list))])}</div>`;
  const heading = `Rhymes for “${safe(word)}”`;
  host.innerHTML = `<div class="${inSheet ? "panel-head" : "between"}"><h2 id="${inSheet ? "detail-title" : "rail-title"}">${heading}</h2>${closeButton}</div>${results}`;
  if (inSheet && !$("#detail").open) sheet.open();
  else if (!inSheet) host.hidden = false;
}
async function openAssist(row, col, button) {
  if (lines[row].locked) {
    flash("Unlock this line to edit it.");
    return;
  }
  if (variant === "d") audio.pause();
  clearAssist();
  const selection = { row, col };
  selected = selection;
  button.setAttribute("aria-expanded", "true");
  markFocus(row);
  const word = lines[row].words[col];
  log("open-rhymes", { row, word });
  assistContent(word, [], "Finding rhymes…");
  try {
    // The existing worker imports /src/prosody/load.ts and keeps the dictionary off the UI thread.
    const { assist } = await import("/src/ui/prosody/prosodyClient.ts");
    const { rhymes } = await assist(lines[row].words.join(" "), word, { bpm: 140, beatsPerBar: 4 });
    if (selected !== selection) return;
    const groups =
      rhymes.kind === "known"
        ? [
            ["Perfect", rhymes.groups.perfect],
            ["Slant", rhymes.groups.slant],
            ["Multisyllabic", rhymes.groups.multisyllabic],
          ]
            .map(([name, list]) => [name, list.slice(0, 6).map((item) => item.word)])
            .filter(([, list]) => list.length)
        : [];
    assistContent(word, groups, groups.length ? "" : "No rhymes found for this word.");
  } catch {
    if (selected === selection)
      assistContent(word, [], "Rhymes could not load. Close and tap the word to retry.");
  }
}
function changeWord(row, col, word) {
  history.push({ row, col, before: lines[row].words[col] });
  lines[row].words[col] = word;
  drawLines();
}
function transportTime() {
  const duration = Number.isFinite(audio.duration) ? audio.duration : (8 * 4 * 60) / 140;
  const percent = (100 * audio.currentTime) / duration;
  $("#seek").value = String(percent);
  $("#seek").style.setProperty("--progress", `${percent}%`);
  $("#time").textContent = clock(audio.currentTime);
  $("#duration").textContent = clock(duration);
  if (variant === "d" && !selected && (!audio.paused || audio.seeking))
    markFocus(Math.min(3, Math.floor(percent / 25)));
}
function transportState() {
  const playing = !audio.paused;
  $("#play").innerHTML = icon(playing ? "pause" : "play");
  $("#play").setAttribute("aria-pressed", String(playing));
  $("#play").setAttribute("aria-label", playing ? "Pause" : "Play");
  $("#record").innerHTML = icon(recStarted === null ? "record" : "stop");
  $("#record").setAttribute("aria-pressed", String(recStarted !== null));
  $("#record").setAttribute(
    "aria-label",
    recStarted === null ? "Record preview" : "Stop recording preview",
  );
  $("#activity").textContent =
    recStarted !== null
      ? `Record preview · ${clock((performance.now() - recStarted) / 1000)}`
      : playing
        ? "Playing · Skyline Drop"
        : "Skyline Drop";
}
for (const event of ["play", "pause", "ended"]) audio.addEventListener(event, transportState);
for (const event of ["timeupdate", "loadedmetadata", "seeking"])
  audio.addEventListener(event, transportTime);
$("#seek").addEventListener("input", (event) => {
  if (!Number.isFinite(audio.duration)) return;
  const percent = Number(event.target.value);
  audio.currentTime = (percent / 100) * audio.duration;
  if (variant === "d" && !selected) markFocus(Math.min(3, Math.floor(percent / 25)));
  transportTime();
});
function propose(number) {
  // The taste prototype exercises review locally. Only unprotected lines are eligible.
  const choices = [
    [0, 1, "street", "city"],
    [0, 2, "signs", "lights"],
    [2, 5, "stereo", "radio"],
    [3, 4, "wild", "free"],
    [1, 5, "daylight", "morning"],
  ];
  for (let i = 0; i < choices.length; i++) {
    const [row, col, a, b] = choices[(number - 1 + i) % choices.length];
    if (lines[row].locked) continue;
    const before = lines[row].words[col];
    return { row, col, before, after: before === a ? b : a };
  }
  return null;
}
function generate() {
  const run = {
    phase: "rendering",
    num: take.num + 1,
    change: propose(take.num + 1),
    snapshot: lines.map((line) => line.words.join(" ")),
  };
  take = run;
  drawTake();
  log("generate", { take: run.num });
  setTimeout(() => {
    if (take !== run) return;
    run.phase = "ready";
    drawTake();
    if (run.change)
      setTimeout(() => {
        if (take === run && run.phase === "ready") {
          run.phase = "review";
          drawTake();
          log("needs-review", { take: run.num });
        }
      }, 900);
  }, 1000);
}
function drawTake() {
  const { phase, num, change } = take;
  const title = phase === "empty" ? "Generated take" : `Take ${String(num).padStart(2, "0")}`;
  const states = {
    empty: "Preview a take with these lyrics.",
    rendering: "Rendering…",
    ready: "Ready",
    review: "Needs review: 1 word changed",
    accepted: "Accepted",
    rejected: "Rejected",
    stale: "Draft changed. Regenerate to review.",
  };
  const buttons = [];
  const action = (id, label, primary = false) =>
    buttons.push(
      `<button type="button" class="action ${primary ? "primary" : "secondary"}" data-action="${id}">${id === "generate" ? icon("generate") : ""}${label}</button>`,
    );
  if (phase === "review" || (phase === "ready" && !change)) {
    action("accept", "Accept", true);
    action("reject", "Reject");
  }
  if (!["rendering", "ready"].includes(phase) || (!change && phase === "ready"))
    action("generate", phase === "empty" ? "Generate take" : "Regenerate", phase !== "review");
  const diff =
    phase === "review" && change
      ? `<div class="diff"><p class="kicker">Line ${change.row + 1}</p><strong><del>${safe(change.before)}</del> → ${safe(change.after)}</strong><p class="sub context">${safe(
          take.snapshot[change.row]
            .split(" ")
            .map((w, i) => (i === change.col ? change.after : w))
            .join(" "),
        )}</p></div>`
      : "";
  $("#take").innerHTML =
    `<div class="take-head"><span class="art"></span><div><p class="kicker">Night drive</p><h2>${title}</h2></div></div><p class="status" role="status">${states[phase]}</p>${diff}<div class="review-actions">${buttons.join("")}</div>`;
}
function accept() {
  const change = take.change;
  if (
    lines.some((line, index) => line.words.join(" ") !== take.snapshot[index]) ||
    (change && lines[change.row].locked)
  ) {
    take.phase = "stale";
  } else {
    if (change) changeWord(change.row, change.col, change.after);
    take.phase = "accepted";
  }
  drawTake();
  log(take.phase, { take: take.num });
}
document.addEventListener("click", async (event) => {
  const button = event.target.closest("button");
  if (!button) return;
  const { row, col, lock, rhyme, tab: next, action } = button.dataset;
  if (row !== undefined) return openAssist(Number(row), Number(col), button);
  if (button.hasAttribute("data-dismiss")) {
    dismiss();
    return;
  }
  if (rhyme && selected) {
    const { row, col } = selected;
    if (lines[row].locked) return;
    const before = lines[row].words[col];
    dismiss();
    clearAssist();
    changeWord(row, col, rhyme);
    flash(`Swapped “${before}” for “${rhyme}”.`);
    log("replace", { row, before, after: rhyme });
  } else if (lock !== undefined) {
    dismiss();
    const line = lines[Number(lock)];
    line.locked = !line.locked;
    drawLines();
    log("lock", { row: Number(lock), locked: line.locked });
  } else if (button.id === "undo") {
    const edit = history.at(-1);
    if (!edit || lines[edit.row].locked) return;
    dismiss();
    history.pop();
    lines[edit.row].words[edit.col] = edit.before;
    drawLines();
    flash("Lyric change undone.");
    log("undo");
  } else if (next) {
    showTab(next);
    log("tab", { tab: next });
  } else if (action === "generate") generate();
  else if (action === "accept") accept();
  else if (action === "reject") {
    take.phase = "rejected";
    drawTake();
    log("rejected", { take: take.num });
  } else if (button.id === "play") {
    dismiss();
    try {
      if (audio.paused) await audio.play();
      else audio.pause();
      log("play", { on: !audio.paused });
    } catch {
      flash("The backing couldn’t play. Tap Play to retry.");
    }
  } else if (button.id === "record") {
    recStarted = recStarted === null ? performance.now() : null;
    clearInterval(recTick);
    if (recStarted !== null) recTick = setInterval(transportState, 500);
    transportState();
    log("record", { on: recStarted !== null });
  }
});
document.addEventListener("keydown", (event) => {
  if (event.key === "Escape" && !$("#detail").open) clearAssist();
});
drawLines();
transportTime();
log("open");
