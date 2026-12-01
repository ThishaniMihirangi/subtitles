const state = {
  episodes: [],
  query: "",
  filter: "all",
  loadError: ""
};

const groupsEl = document.querySelector("#episode-groups");
const noticeEl = document.querySelector("#notice");
const countEl = document.querySelector("#result-count");
const availableEl = document.querySelector("#stat-available");
const totalEl = document.querySelector("#stat-total");
const latestEl = document.querySelector("#stat-latest");
const searchEl = document.querySelector("#search");
const dialog = document.querySelector("#episode-dialog");
const header = document.querySelector(".site-header");

let downloading = false;

function escapeHtml(value) {
  return String(value)
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#39;");
}

function pad(value) {
  return String(value).padStart(2, "0");
}

function episodeKey(episode) {
  return episode.id;
}

function markedAvailable(episode) {
  return episode.available === true;
}

function findEpisode(key) {
  return state.episodes.find((episode) => episodeKey(episode) === key) || null;
}

function formatDate(iso) {
  const value = Date.parse(iso);
  if (Number.isNaN(value)) return "";
  return new Intl.DateTimeFormat("en-GB", {
    day: "numeric",
    month: "short",
    year: "numeric",
    timeZone: "UTC"
  }).format(value);
}

function latestEpisode(episodes) {
  return episodes
    .map((episode) => ({ episode, time: Date.parse(episode.updated) }))
    .filter((item) => markedAvailable(item.episode) && !Number.isNaN(item.time))
    .sort((a, b) => b.time - a.time)[0]?.episode || null;
}

function matchesQuery(episode, query) {
  const normalized = query.trim().toLowerCase();
  if (!normalized) return true;
  if (/^\d+$/.test(normalized)) {
    return episode.episode === Number(normalized);
  }
  const haystack = [
    episode.series || "",
    `episode ${episode.episode}`,
    `e${pad(episode.episode)}`,
    `s${pad(episode.season)}e${pad(episode.episode)}`,
    episode.title || ""
  ].join(" ").toLowerCase();
  return haystack.includes(normalized);
}

function matchesFilter(episode, filter) {
  if (filter === "available") return markedAvailable(episode);
  if (filter === "soon") return !markedAvailable(episode);
  return true;
}

function visibleEpisodes() {
  return state.episodes
    .filter((episode) => matchesQuery(episode, state.query) && matchesFilter(episode, state.filter))
    .sort((a, b) => a.season - b.season || a.episode - b.episode);
}

function showMessage(text) {
  noticeEl.hidden = false;
  noticeEl.textContent = text;
  const dialogNotice = dialog.querySelector(".dialog-notice");
  if (dialogNotice) {
    dialogNotice.hidden = false;
    dialogNotice.textContent = text;
  }
}

function clearMessage() {
  noticeEl.hidden = true;
  noticeEl.textContent = "";
  const dialogNotice = dialog.querySelector(".dialog-notice");
  if (dialogNotice) {
    dialogNotice.hidden = true;
    dialogNotice.textContent = "";
  }
}

function renderStats() {
  const ready = state.episodes.filter(markedAvailable);
  availableEl.textContent = state.loadError ? "–" : String(ready.length);
  totalEl.textContent = state.loadError ? "" : `of ${state.episodes.length} episodes`;

  const latest = latestEpisode(state.episodes);
  if (!latest) {
    latestEl.textContent = state.loadError ? "–" : "None yet";
    return;
  }
  const date = formatDate(latest.updated);
  const title = latest.title ? ` · ${latest.title}` : "";
  latestEl.textContent = `S${latest.season} E${pad(latest.episode)}${title}${date ? ` · ${date}` : ""}`;
}

function renderCard(episode) {
  const ready = markedAvailable(episode);
  const key = episodeKey(episode);
  const title = episode.title ? escapeHtml(episode.title) : `Episode ${pad(episode.episode)}`;
  const format = escapeHtml(episode.format || "SRT");
  const language = escapeHtml(episode.language || "Sinhala");
  const statusClass = ready ? "status-ready" : "status-soon";
  const statusText = ready ? "Available" : "Coming Soon";

  return `
    <article class="episode-card">
      <button type="button" class="card-main" data-open="${key}">
        <p class="card-kicker">${escapeHtml(episode.series)} · Season ${episode.season} · Episode ${pad(episode.episode)}</p>
        <h3>${title}</h3>
        <p class="status ${statusClass}">${statusText}</p>
        <p class="card-meta">${format} · ${language}</p>
      </button>
      <button type="button" class="button button-download" data-download="${key}">
        Download Sinhala Subtitle
      </button>
    </article>
  `;
}

function renderEpisodes() {
  if (state.loadError) {
    groupsEl.innerHTML = `<p class="message-error">${escapeHtml(state.loadError)}</p>`;
    countEl.textContent = "";
    return;
  }

  const episodes = visibleEpisodes();
  const noun = episodes.length === 1 ? "episode" : "episodes";
  countEl.textContent = `Showing ${episodes.length} ${noun}`;

  if (!episodes.length) {
    const message = state.query
      ? "No episodes match that number."
      : state.filter === "available"
        ? "No Sinhala subtitles are available yet."
        : "No episodes to show.";
    groupsEl.innerHTML = `<p class="empty">${message}</p>`;
    return;
  }

  const series = new Map();
  for (const episode of episodes) {
    if (!series.has(episode.series)) series.set(episode.series, new Map());
    const seasons = series.get(episode.series);
    if (!seasons.has(episode.season)) seasons.set(episode.season, []);
    seasons.get(episode.season).push(episode);
  }

  groupsEl.innerHTML = [...series.entries()].map(([name, seasons]) => `
    <section class="series-group" aria-label="${escapeHtml(name)}">
      <h3 class="series-title">${escapeHtml(name)}</h3>
      ${[...seasons.entries()].map(([season, items]) => `
        <section class="season" aria-label="Season ${season}">
          <h4>Season ${season}</h4>
          <div class="episode-grid">
            ${items.map(renderCard).join("")}
          </div>
        </section>
      `).join("")}
    </section>
  `).join("");
}

function render() {
  renderStats();
  renderEpisodes();
}

function openDetails(episode) {
  const ready = markedAvailable(episode);
  const title = episode.title
    ? `<h3 class="dialog-title">${escapeHtml(episode.title)}</h3>`
    : "";
  const format = escapeHtml(episode.format || "SRT");
  const language = escapeHtml(episode.language || "Sinhala");

  dialog.innerHTML = `
    <div class="dialog-panel">
      <p class="eyebrow">Episode details</p>
      <h2 id="dialog-title">${escapeHtml(episode.series)}</h2>
      <p class="dialog-episode">Season ${episode.season} · Episode ${pad(episode.episode)}</p>
      ${title}
      <dl class="detail-list">
        <div>
          <dt>Subtitle language</dt>
          <dd lang="si">${language} · සිංහල</dd>
        </div>
        <div>
          <dt>Subtitle format</dt>
          <dd>${format}</dd>
        </div>
        <div>
          <dt>Status</dt>
          <dd>${ready ? "Available" : "Coming Soon"}</dd>
        </div>
      </dl>
      <p class="notice dialog-notice" role="status" hidden></p>
      <div class="dialog-actions">
        <button type="button" class="button button-primary" data-download="${episodeKey(episode)}">Download Sinhala Subtitle</button>
        <button type="button" class="button button-quiet" data-close>Close</button>
      </div>
    </div>
  `;

  if (!dialog.open) dialog.showModal();
}

function downloadName(episode) {
  const series = episode.series.replace(/[^\p{L}\p{M}\p{N}-]+/gu, "-").replace(/^-|-$/g, "");
  const language = (episode.language || "Sinhala").replace(/[^\p{L}\p{M}\p{N}-]+/gu, "-").replace(/^-|-$/g, "");
  return `${series}-S${pad(episode.season)}E${pad(episode.episode)}-${language}.srt`;
}

async function downloadSubtitle(episode) {
  if (!episode.available) {
    showMessage("This Sinhala subtitle is not available yet. Please check back soon.");
    return;
  }

  if (downloading) return;
  downloading = true;

  try {
    const response = await fetch(`/api/subtitles/${encodeURIComponent(episode.id)}/download`);
    if (!response.ok) {
      showMessage("The subtitle file could not be found. Please try again later.");
      return;
    }
    const contentType = response.headers.get("content-type") || "";
    if (!contentType.toLowerCase().includes("application/x-subrip")) {
      showMessage("The subtitle API returned a webpage instead of a subtitle file. Start the Node server with npm start.");
      return;
    }

    const blob = await response.blob();
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = downloadName(episode);
    document.body.appendChild(link);
    link.click();
    link.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1500);
    clearMessage();
  } catch {
    showMessage("The subtitle could not be downloaded. Please try again.");
  } finally {
    downloading = false;
  }
}

function handleEpisodeClick(event) {
  const opener = event.target.closest("[data-open]");
  const download = event.target.closest("[data-download]");
  if (!opener && !download) return;

  const key = (opener || download).dataset.open || (opener || download).dataset.download;
  const episode = findEpisode(key);
  if (!episode) return;

  if (download) downloadSubtitle(episode);
  else openDetails(episode);
}

function syncHeader() {
  header.classList.toggle("is-scrolled", window.scrollY > 12);
  const position = window.scrollY + 120;
  let current = "top";
  for (const id of ["episodes", "about"]) {
    const section = document.getElementById(id);
    if (section && section.offsetTop <= position) current = id;
  }
  for (const link of document.querySelectorAll("[data-nav]")) {
    link.classList.toggle("is-active", link.dataset.nav === current);
  }
}

async function loadEpisodes() {
  try {
    const response = await fetch("/api/subtitles");
    if (!response.ok) throw new Error("request failed");
    const data = await response.json();
    if (!Array.isArray(data)) throw new Error("invalid");
    state.episodes = data.filter((episode) => episode
      && typeof episode.id === "string"
      && typeof episode.series === "string"
      && Number.isInteger(episode.season)
      && Number.isInteger(episode.episode)
      && episode.season > 0
      && episode.episode > 0);
    state.loadError = "";
  } catch {
    state.episodes = [];
    state.loadError = "The subtitle list could not be loaded. Please try again later.";
  }
  render();
}

searchEl.addEventListener("input", () => {
  state.query = searchEl.value;
  render();
});

document.querySelector(".filters").addEventListener("click", (event) => {
  const button = event.target.closest("[data-filter]");
  if (!button) return;
  state.filter = button.dataset.filter;
  for (const item of document.querySelectorAll("[data-filter]")) {
    item.setAttribute("aria-pressed", String(item === button));
  }
  render();
});

groupsEl.addEventListener("click", handleEpisodeClick);

dialog.addEventListener("click", (event) => {
  if (event.target === dialog || event.target.closest("[data-close]")) {
    dialog.close();
    return;
  }
  const download = event.target.closest("[data-download]");
  if (!download) return;
  const episode = findEpisode(download.dataset.download);
  if (episode) downloadSubtitle(episode);
});

window.addEventListener("scroll", syncHeader, { passive: true });
syncHeader();
loadEpisodes();
