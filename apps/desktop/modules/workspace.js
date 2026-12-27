function activateWithKeyboard(event) {
  if (event.key === "Enter" || event.key === " ") {
    event.preventDefault();
    event.currentTarget.click();
  }
}

function initWorkspace() {
  const byId = id => document.getElementById(id);
  const app = byId("app-container");
  const shade = byId("drawer-shade");
  const panels = {left: byId("left-sidebar"), right: byId("chat-inspector")};
  const toggles = {
    left: [byId("btn-toggle-left-sidebar"), byId("btn-toggle-console-sidebar")],
    right: [byId("btn-toggle-chat-inspector")]
  };
  const compact = {left: matchMedia("(max-width: 760px)"), right: matchMedia("(max-width: 1110px)")};
  let drawer = null;
  let trigger = null;

  function sync() {
    for (const side of Object.keys(panels)) {
      const saved = localStorage.getItem(side + "_sidebar_collapsed");
      const collapsed = compact[side].matches ? drawer !== side : saved === "true" || (saved === null && side === "right");
      app.classList.toggle("collapsed-" + side, collapsed);
      panels[side].inert = collapsed || Boolean(drawer && drawer !== side);
      toggles[side].forEach(button => {
        button.setAttribute("aria-expanded", String(!collapsed));
        button.setAttribute("aria-controls", panels[side].id);
      });
    }
    shade.hidden = !drawer;
    byId("main-application-area").inert = drawer === "left";
    document.querySelector(".chat-main-wrapper").inert = drawer === "right";
  }

  function dismiss() {
    if (!drawer) return;
    drawer = null;
    sync();
    trigger?.focus();
  }

  for (const side of Object.keys(panels)) {
    compact[side].addEventListener("change", () => { drawer = null; sync(); });
    panels[side].querySelector(".drawer-close").onclick = dismiss;
    toggles[side].forEach(button => button.addEventListener("click", () => {
      if (compact[side].matches) {
        drawer = side;
        trigger = button;
      } else {
        localStorage.setItem(side + "_sidebar_collapsed", String(!app.classList.contains("collapsed-" + side)));
      }
      sync();
      if (drawer) panels[side].querySelector(".drawer-close").focus();
    }));
  }
  shade.onclick = dismiss;
  panels.left.addEventListener("click", event => {
    if (event.target.closest(".nav-btn, .session-info, #btn-new-session, #btn-quick-settings")) dismiss();
  });
  window.addEventListener("hashchange", dismiss);
  document.addEventListener("keydown", e => {
    if (e.key === "Escape" && !document.querySelector(".aegis-modal-overlay.active, dialog[open]")) dismiss();
  });
  sync();
  applyReadingPreferences();
  initConsoleDivider();
  initCommands(dismiss);
  const viewport = byId("chat-messages");
  const jump = byId("jump-latest");
  viewport.addEventListener("scroll", () => {
    followChat = viewport.scrollHeight - viewport.scrollTop - viewport.clientHeight < 48;
    jump.hidden = followChat;
  });
  jump.onclick = () => scrollChatToBottom(true);
  const waves = byId("welcome").content.querySelector(".waves");
  for (let n = 0; n < 21; n++) {
    const path = document.createElementNS("http://www.w3.org/2000/svg", "path");
    const y = 43 + n * 3;
    path.setAttribute("d", "M0 75 C100 " + (125 - n * 5) + " 130 " + (n * 7 - 14) + " 222 " + y +
      " S350 " + (155 - n * 7) + " 435 " + (145 - y) + " S540 " + (n * 8 - 18) + " 640 71");
    waves.appendChild(path);
  }
  byId("chat-messages").addEventListener("click", event => {
    const action = event.target.closest(".suggestion-chip");
    if (!action) return;
    if (action.dataset.page) window.location.hash = "#/" + action.dataset.page;
    else {
      insertPrompt(action.dataset.prompt);
    }
  });
}

// Draft text never leaves the tab. Pin preferences contain only session IDs.
const drafts = new Map();
function selectDraft(id) {
  if (id === activeSessionId) return;
  const input = document.getElementById("chat-input");
  if (activeSessionId && input.value) drafts.set(activeSessionId, input.value);
  else drafts.delete(activeSessionId);
  if (activeSessionId) input.value = drafts.get(id) || "";
  activeSessionId = id;
  document.dispatchEvent(new Event('aegis-session-selected'));
  input.dispatchEvent(new Event("input"));
}

function forgetSessionUI(id) {
  drafts.delete(id);
  localStorage.removeItem("aegis.pin." + id);
  if (id === activeSessionId) document.getElementById("chat-input").value = "";
}

function applyReadingPreferences() {
  const size = localStorage.getItem("setting_font_size");
  const root = document.documentElement;
  root.style.setProperty("--reading-size", ["13px", "14px", "15px"].includes(size) ? size : "14px");
  root.classList.toggle("compact", localStorage.getItem("setting_density") === "compact");
}

function filterSessions() {
  const query = document.getElementById("session-search").value.trim().toLowerCase();
  const items = document.querySelectorAll("#session-list .session-item");
  let shown = 0;
  for (const item of items) {
    const haystack = item.querySelector(".session-name").textContent + " " + item.dataset.id;
    item.hidden = !haystack.toLowerCase().includes(query);
    if (!item.hidden) shown++;
  }
  document.getElementById("session-no-match")?.remove();
  if (!shown && items.length) {
    const hint = document.createElement("li");
    hint.id = "session-no-match";
    hint.className = "dropdown-empty";
    hint.textContent = "No matching sessions";
    document.getElementById("session-list").appendChild(hint);
  }
}

function insertPrompt(value) {
  const input = document.getElementById("chat-input");
  input.value += (input.value ? "\n" : "") + value;
  input.dispatchEvent(new Event("input"));
  input.focus();
}

function attachMessageActions(row, body, role, content) {
  row.rawMessage = content;
  const actions = document.createElement("div");
  actions.className = "message-actions";
  const copy = document.createElement("button");
  copy.textContent = "Copy";
  copy.setAttribute("aria-label", "Copy message");
  copy.onclick = async () => {
    try {
      await navigator.clipboard.writeText(row.rawMessage);
      showToast("Message copied", "success");
    } catch {
      showToast("Clipboard unavailable. Select the text to copy it.", "warning");
    }
  };
  actions.appendChild(copy);
  if (role === "user") {
    const reuse = document.createElement("button");
    reuse.textContent = "Use again";
    reuse.onclick = () => insertPrompt(row.rawMessage);
    actions.appendChild(reuse);
  }
  body.appendChild(actions);
}

function initCommands(dismiss) {
  const dialog = document.getElementById("commands");
  const input = document.getElementById("command-query");
  const results = document.getElementById("command-results");
  let selected = 0;
  function highlight(index) {
    const rows = results.querySelectorAll("button");
    if (!rows.length) return;
    selected = (index + rows.length) % rows.length;
    for (const row of rows) row.classList.remove("selected");
    rows[selected].classList.add("selected");
    rows[selected].scrollIntoView({ block: "nearest" });
  }
  function search() {
    results.replaceChildren();
    const query = input.value.toLowerCase().trim();
    function add(label, category, action) {
      if (!label.toLowerCase().includes(query)) return;
      const button = document.createElement("button");
      const name = document.createElement("span");
      name.textContent = label;
      const kind = document.createElement("small");
      kind.textContent = category;
      button.append(name, kind);
      button.onclick = () => { dialog.close(); action(); };
      results.appendChild(button);
    }
    add("New session", "Action", () => document.getElementById("btn-new-session").click());
    for (const nav of document.querySelectorAll(".sidebar-nav .nav-btn")) {
      add(nav.textContent.trim(), "Page", () => nav.click());
    }
    for (const session of cachedSessions) {
      add(getStoredSessionName(session), "Session", () => {
        checkoutSession(session.sessionId);
        window.location.hash = "#/home";
      });
    }
    if (query && currentRoute === "#/home") {
      for (const row of document.querySelectorAll(".message-row")) {
        const text = row.rawMessage || "";
        const i = text.toLowerCase().indexOf(query);
        if (i < 0) continue;
        add(text.slice(Math.max(0, i - 18), i + query.length + 70), "Message", () => {
          row.scrollIntoView({block:"center"});
          row.tabIndex = -1;
          row.focus({preventScroll:true});
        });
      }
    }
    if (!results.childElementCount) results.textContent = "No matches";
    highlight(0);
  }
  function open() {
    if (dialog.open || document.querySelector(".aegis-modal-overlay.active")) return;
    dismiss();
    input.value = "";
    dialog.showModal();
    search();
    input.focus();
  }
  document.querySelectorAll(".open-commands").forEach(button => button.onclick = open);
  document.getElementById("command-close").onclick = () => dialog.close();
  document.addEventListener("keydown", e => {
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "k") {
      e.preventDefault();
      open();
    }
  });
  input.addEventListener("input", search);
  input.addEventListener("keydown", e => {
    if (e.isComposing) return;
    if (e.key === "Enter") {
      e.preventDefault();
      results.querySelector(".selected")?.click();
    }
    if (e.key === "ArrowUp" || e.key === "ArrowDown") {
      e.preventDefault();
      highlight(selected + (e.key === "ArrowDown" ? 1 : -1));
    }
  });
}

function initConsoleDivider() {
  const split = document.querySelector(".sidebar-split");
  const divider = document.getElementById("console-divider");
  const toggle = document.getElementById("console-toggle");
  const links = document.getElementById("console-links");
  const key = "aegis.sessions.percent";
  let percent = Number(localStorage.getItem(key)) || 48;
  let drag = null;

  function layout() {
    const available = split.clientHeight - divider.offsetHeight - toggle.offsetHeight;
    if (available <= 0) return;
    const min = Math.ceil(100 * 100 / available);
    const max = 100 - Math.ceil(72 * 100 / available);
    const value = Math.max(min, Math.min(max, percent));
    links.style.height = Math.round(available * (100 - value) / 100) + "px";
    divider.setAttribute("aria-valuemin", min);
    divider.setAttribute("aria-valuemax", max);
    divider.setAttribute("aria-valuenow", value);
    divider.setAttribute("aria-valuetext", value + "% for sessions");
  }

  function collapse(hidden) {
    links.hidden = hidden;
    divider.hidden = hidden;
    toggle.setAttribute("aria-expanded", String(!hidden));
    layout();
    if (!hidden) links.querySelector(".active")?.scrollIntoView({block: "nearest"});
  }

  function resize(value) {
    percent = Math.max(Number(divider.getAttribute("aria-valuemin")), Math.min(Number(divider.getAttribute("aria-valuemax")), value));
    layout();
  }

  new ResizeObserver(layout).observe(split);
  collapse(localStorage.getItem("aegis.console.hidden") === "true");
  toggle.onclick = () => {
    collapse(!links.hidden);
    localStorage.setItem("aegis.console.hidden", String(links.hidden));
  };
  divider.onpointerdown = event => {
    if (!event.isPrimary || event.button !== 0) return;
    divider.setPointerCapture(event.pointerId);
    drag = { id: event.pointerId, y: event.clientY, start: Number(divider.getAttribute("aria-valuenow")) };
  };
  divider.onpointermove = event => {
    if (event.pointerId !== drag?.id) return;
    const height = split.clientHeight - divider.offsetHeight - toggle.offsetHeight;
    resize(Math.round(drag.start + (event.clientY - drag.y) * 100 / height));
  };
  divider.onlostpointercapture = () => {
    drag = null;
    localStorage.setItem(key, String(percent));
  };
  divider.ondblclick = () => {
    localStorage.removeItem(key);
    percent = 48;
    layout();
  };
  divider.onkeydown = event => {
    const value = Number(divider.getAttribute("aria-valuenow"));
    const targets = { ArrowUp: value - 5, ArrowDown: value + 5, Home: 0, End: 100 };
    if (!Object.hasOwn(targets, event.key)) return;
    event.preventDefault();
    resize(targets[event.key]);
    localStorage.setItem(key, String(percent));
  };
}
