const statusEl = document.querySelector("#admin-status");
const loginPanel = document.querySelector("#login-panel");
const uploadPanel = document.querySelector("#upload-panel");
const managePanel = document.querySelector("#manage-panel");
const loginForm = document.querySelector("#login-form");
const uploadForm = document.querySelector("#upload-form");
const logoutButton = document.querySelector("#logout-button");
const refreshButton = document.querySelector("#refresh-button");
const subtitleList = document.querySelector("#subtitle-list");

async function readJson(response) {
  const contentType = response.headers.get("content-type") || "";
  if (!contentType.toLowerCase().includes("application/json")) {
    throw new Error("The subtitle API returned a webpage instead of data. Start the Node server with `npm start` and open http://localhost:3000; static hosting cannot run the API.");
  }
  return response.json();
}

function showStatus(message, isError) {
  statusEl.textContent = message;
  statusEl.hidden = !message;
  statusEl.classList.toggle("message-error", Boolean(isError));
  statusEl.classList.toggle("notice", !isError);
}

function setAuthenticated(authenticated) {
  loginPanel.hidden = authenticated;
  uploadPanel.hidden = !authenticated;
  managePanel.hidden = !authenticated;
  showStatus("", false);
  if (authenticated) loadSubtitles();
}

function escapeHtml(value) {
  return String(value)
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#39;");
}

function renderSubtitles(subtitles) {
  if (!subtitles.length) {
    subtitleList.innerHTML = '<p class="empty">There are no subtitle entries yet.</p>';
    return;
  }

  subtitleList.innerHTML = subtitles.map((subtitle) => `
    <article class="admin-list-item" data-subtitle="${escapeHtml(subtitle.id)}">
      <div>
        <h3>${escapeHtml(subtitle.series)} · S${String(subtitle.season).padStart(2, "0")}E${String(subtitle.episode).padStart(2, "0")}</h3>
        <p>${escapeHtml(subtitle.title || "Untitled episode")} · ${escapeHtml(subtitle.language)} · ${subtitle.available ? "File available" : "No file"}</p>
      </div>
      <div class="admin-actions">
        <button class="button button-quiet" type="button" data-edit="${escapeHtml(subtitle.id)}">Edit</button>
        <button class="button button-danger" type="button" data-delete="${escapeHtml(subtitle.id)}">Delete</button>
      </div>
    </article>
  `).join("");
}

async function loadSubtitles() {
  subtitleList.innerHTML = '<p class="loading">Loading subtitles…</p>';
  try {
    const response = await fetch("/api/admin/subtitles");
    if (response.status === 401) {
      setAuthenticated(false);
      showStatus("Your session expired. Please sign in again.", true);
      return;
    }
    const subtitles = await readJson(response);
    if (!response.ok) throw new Error(subtitles.error || "Could not load subtitles.");
    renderSubtitles(subtitles);
  } catch (error) {
    subtitleList.innerHTML = '<p class="message-error">The subtitle list could not be loaded.</p>';
    showStatus(error.message || "Could not load subtitles.", true);
  }
}

function renderEditForm(subtitle) {
  const item = subtitleList.querySelector(`[data-subtitle="${CSS.escape(subtitle.id)}"]`);
  if (!item) return;
  item.innerHTML = `
    <form class="admin-form admin-edit-form" data-update="${escapeHtml(subtitle.id)}">
      <label>TV series<input name="series" maxlength="80" required value="${escapeHtml(subtitle.series)}"></label>
      <div class="form-grid">
        <label>Season<input name="season" type="number" min="1" max="99" required value="${subtitle.season}"></label>
        <label>Episode<input name="episode" type="number" min="1" max="999" required value="${subtitle.episode}"></label>
      </div>
      <label>Episode title<input name="title" maxlength="120" value="${escapeHtml(subtitle.title || "")}"></label>
      <label>Subtitle language<input name="language" maxlength="40" required value="${escapeHtml(subtitle.language)}"></label>
      <div class="admin-actions">
        <button class="button button-primary" type="submit">Save changes</button>
        <button class="button button-quiet" type="button" data-cancel>Cancel</button>
      </div>
    </form>
  `;
}

async function checkSession() {
  try {
    const response = await fetch("/api/admin/session");
    const result = await readJson(response);
    if (!response.ok) throw new Error(result.error || "Session check failed.");
    setAuthenticated(result.authenticated === true);
  } catch (error) {
    showStatus(error.message || "The admin service could not be reached. Please try again later.", true);
  }
}

loginForm.addEventListener("submit", async (event) => {
  event.preventDefault();
  const button = loginForm.querySelector('button[type="submit"]');
  button.disabled = true;
  showStatus("Signing in…", false);

  try {
    const response = await fetch("/api/admin/login", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(Object.fromEntries(new FormData(loginForm)))
    });
    const result = await readJson(response);
    if (!response.ok) throw new Error(result.error || "Sign in failed.");
    loginForm.reset();
    setAuthenticated(true);
    showStatus("Signed in. You can now upload subtitles.", false);
  } catch (error) {
    showStatus(error.message || "Sign in failed. Please try again.", true);
  } finally {
    button.disabled = false;
  }
});

uploadForm.addEventListener("submit", async (event) => {
  event.preventDefault();
  const button = uploadForm.querySelector('button[type="submit"]');
  button.disabled = true;
  showStatus("Uploading subtitle…", false);

  try {
    const response = await fetch("/api/subtitles", {
      method: "POST",
      body: new FormData(uploadForm)
    });
    const result = await readJson(response);
    if (response.status === 401) {
      setAuthenticated(false);
      throw new Error("Your session expired. Please sign in again.");
    }
    if (!response.ok) throw new Error(result.error || "Upload failed.");
    uploadForm.reset();
    uploadForm.elements.language.value = "Sinhala";
    showStatus(`Uploaded ${result.series} · Season ${result.season}, Episode ${result.episode}.`, false);
    await loadSubtitles();
  } catch (error) {
    showStatus(error.message || "Upload failed. Please try again.", true);
  } finally {
    button.disabled = false;
  }
});

subtitleList.addEventListener("click", async (event) => {
  const editButton = event.target.closest("[data-edit]");
  const deleteButton = event.target.closest("[data-delete]");
  const cancelButton = event.target.closest("[data-cancel]");

  if (cancelButton) {
    await loadSubtitles();
    return;
  }
  if (editButton) {
    try {
      const response = await fetch("/api/admin/subtitles");
      if (!response.ok) throw new Error("Could not load subtitle details.");
      const subtitles = await readJson(response);
      const selected = subtitles.find((subtitle) => subtitle.id === editButton.dataset.edit);
      if (selected) renderEditForm(selected);
    } catch (error) {
      showStatus(error.message || "Could not load subtitle details.", true);
    }
    return;
  }
  if (!deleteButton) return;

  const item = deleteButton.closest("[data-subtitle]");
  const label = item.querySelector("h3").textContent;
  if (!window.confirm(`Delete ${label} and its subtitle file? This cannot be undone.`)) return;
  deleteButton.disabled = true;
  try {
    const response = await fetch(`/api/subtitles/${encodeURIComponent(deleteButton.dataset.delete)}`, { method: "DELETE" });
    const result = response.status === 204 ? {} : await readJson(response);
    if (response.status === 401) {
      setAuthenticated(false);
      throw new Error("Your session expired. Please sign in again.");
    }
    if (!response.ok) throw new Error(result.error || "Delete failed.");
    showStatus("Subtitle and its file deleted.", false);
    await loadSubtitles();
  } catch (error) {
    showStatus(error.message || "Delete failed.", true);
    deleteButton.disabled = false;
  }
});

subtitleList.addEventListener("submit", async (event) => {
  const form = event.target.closest("[data-update]");
  if (!form) return;
  event.preventDefault();
  const button = form.querySelector('button[type="submit"]');
  button.disabled = true;
  try {
    const response = await fetch(`/api/subtitles/${encodeURIComponent(form.dataset.update)}`, {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(Object.fromEntries(new FormData(form)))
    });
    const result = await readJson(response);
    if (response.status === 401) {
      setAuthenticated(false);
      throw new Error("Your session expired. Please sign in again.");
    }
    if (!response.ok) throw new Error(result.error || "Update failed.");
    showStatus("Subtitle details updated.", false);
    await loadSubtitles();
  } catch (error) {
    showStatus(error.message || "Update failed.", true);
    button.disabled = false;
  }
});

refreshButton.addEventListener("click", loadSubtitles);

logoutButton.addEventListener("click", async () => {
  try {
    const response = await fetch("/api/admin/logout", { method: "POST" });
    if (!response.ok) throw new Error("Sign out failed.");
    setAuthenticated(false);
    showStatus("Signed out.", false);
  } catch {
    showStatus("Could not sign out. Please try again.", true);
  }
});

checkSession();
