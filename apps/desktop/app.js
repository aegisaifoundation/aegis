/* ==========================================================================
   AEGIS ENTERPRISE OS — COGNITIVE AI CONVERSATIONAL WORKSPACE CONTROLLER
   Version: 3.0.0 (High-Assurance Dark Mode Enterprise Theme)
   ========================================================================== */

const API_BASE = "http://127.0.0.1:3005/api";
const GGUF_API_BASE = "http://127.0.0.1:5001/api/gguf";

// Global Workspace State
let activeSessionId = null;
let currentBotBubble = null;
let currentBotRawText = "";
let streamFilter = null;
let abortController = null;
let activeToolCard = null;
let lastUserMessage = "";

function getStoredSessionName(session) {
  return session.displayName || localStorage.getItem(`display_name_${session.sessionId}`) || `Session ${session.sessionId.split('_').pop()}`;
}

function escapeHtml(value) {
  return AegisMarkdown ? AegisMarkdown.escapeHtml(value) : String(value ?? "");
}

async function refreshSessionViews() {
  await loadSessions();
  await loadSessionsIndex();
  await loadTrash();
}

// Initialize on DOM Ready
document.addEventListener("DOMContentLoaded", () => {
  initNavigation();
  initDropdowns();
  initSessions();
  initChatInput();
  initLiveActivityTracker();
  initProviderSelector();
  initUnifiedActions();
  initSidebarToggles();
  initLocalTraining();

  // Initial data load
  loadSessions();
  loadCapabilities();
});

/* ==========================================================================
   1. NAVIGATION MANAGEMENT
   ========================================================================== */
function initNavigation() {
  const navBtns = document.querySelectorAll(".nav-btn");
  const sections = document.querySelectorAll(".page-section");
  const appContainer = document.getElementById("app-container");

  navBtns.forEach(btn => {
    btn.addEventListener("click", () => {
      navBtns.forEach(b => b.classList.remove("active"));
      btn.classList.add("active");

      const targetId = btn.getAttribute("data-target");
      sections.forEach(sec => {
        if (sec.id === targetId) {
          sec.classList.add("active");
        } else {
          sec.classList.remove("active");
        }
      });

      if (targetId === "page-home") {
        appContainer.classList.remove("hide-sessions");
        loadActiveSession();
      } else {
        appContainer.classList.add("hide-sessions");
      }

      if (targetId === "page-sessions-stub") {
        loadSessionsIndex();
      } else if (targetId === "page-trash-stub") {
        loadTrash();
      } else if (targetId === "page-models-stub") {
        loadTrainModels();
      } else if (targetId !== "page-home") {
        loadCapabilities();
      }
    });
  });
}

/* ==========================================================================
   2. DROPDOWN TOGGLES
   ========================================================================== */
function initDropdowns() {
  const triggers = document.querySelectorAll(".dropdown-trigger");

  triggers.forEach(trigger => {
    trigger.addEventListener("click", (e) => {
      e.stopPropagation();
      const parent = trigger.parentElement;
      const content = parent.querySelector(".dropdown-content");

      document.querySelectorAll(".dropdown-content").forEach(c => {
        if (c !== content) c.classList.remove("show");
      });

      if (content) content.classList.toggle("show");
    });
  });

  document.addEventListener("click", () => {
    document.querySelectorAll(".dropdown-content").forEach(c => {
      c.classList.remove("show");
    });
  });
}

/* ==========================================================================
   3. SESSION CRUD OPERATIONS
   ========================================================================== */
function initSessions() {
  const btnNewSession = document.getElementById("btn-new-session");

  btnNewSession.addEventListener("click", async () => {
    try {
      btnNewSession.disabled = true;
      const response = await fetch(`${API_BASE}/sessions`, { method: 'POST' });
      if (!response.ok) throw new Error("Failed to create session");
      const session = await response.json();

      await loadSessions();
      await checkoutSession(session.sessionId);
    } catch (err) {
      console.error(err);
      alert("Error creating new session: " + err.message);
    } finally {
      btnNewSession.disabled = false;
    }
  });
}

async function loadSessions() {
  try {
    const response = await fetch(`${API_BASE}/sessions`);
    if (!response.ok) throw new Error("Failed to fetch sessions");
    const { sessions, activeSessionId: currentActive } = await response.json();

    activeSessionId = currentActive;
    renderSessionsList(sessions);

    if (activeSessionId) {
      loadActiveSession();
    }
  } catch (err) {
    console.error("Could not load sessions:", err);
  }
}

function renderSessionsList(sessions) {
  const list = document.getElementById("session-list");
  if (!list) return;
  list.innerHTML = "";

  if (sessions.length === 0) {
    list.innerHTML = `<li class="dropdown-empty">No sessions. Create one!</li>`;
    return;
  }

  sessions.forEach(session => {
    const formattedDate = new Date(session.updatedAt || session.createdAt).toLocaleDateString(undefined, {
      month: 'short',
      day: 'numeric',
      hour: '2-digit',
      minute: '2-digit'
    });

    const isCurrent = session.sessionId === activeSessionId;
    const name = getStoredSessionName(session);

    const li = document.createElement("li");
    li.className = `session-item ${isCurrent ? 'active' : ''}`;
    li.setAttribute("data-id", session.sessionId);

    li.innerHTML = `
      <div class="session-info">
        <span class="session-name">${escapeHtml(name)}</span>
        <span class="session-meta">${escapeHtml(formattedDate)}</span>
      </div>
    `;

    li.addEventListener("click", () => {
      checkoutSession(session.sessionId);
    });

    list.appendChild(li);
  });
}

async function renameSession(sessionId, currentName) {
  if (!sessionId) return;

  const newName = prompt("Enter new name for the session:", currentName);
  if (newName === null) return;

  const trimmed = newName.trim();
  if (!trimmed) {
    alert("Session name cannot be empty.");
    return;
  }

  try {
    const response = await fetch(`${API_BASE}/sessions/rename`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ sessionId, displayName: trimmed })
    });
    if (!response.ok) throw new Error("Rename failed");

    localStorage.setItem(`display_name_${sessionId}`, trimmed);
    await refreshSessionViews();
    if (activeSessionId === sessionId) {
      await loadActiveSession();
    }
  } catch (err) {
    alert("Error renaming session: " + err.message);
  }
}

async function deleteSession(sessionId, name = "this session") {
  if (!sessionId) return;

  if (confirm(`Are you sure you want to delete "${name}"? It will move to Trash.`)) {
    try {
      const response = await fetch(`${API_BASE}/sessions/delete`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ sessionId })
      });
      if (!response.ok) throw new Error("Delete failed");

      localStorage.removeItem(`display_name_${sessionId}`);
      await refreshSessionViews();
      await loadActiveSession();
    } catch (err) {
      alert("Error deleting session: " + err.message);
    }
  }
}

async function checkoutSession(sessionId) {
  try {
    const response = await fetch(`${API_BASE}/sessions/checkout`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ sessionId })
    });
    if (!response.ok) throw new Error("Checkout failed");

    activeSessionId = sessionId;

    document.querySelectorAll(".session-item").forEach(item => {
      if (item.getAttribute("data-id") === sessionId) {
        item.classList.add("active");
      } else {
        item.classList.remove("active");
      }
    });

    loadActiveSession();
  } catch (err) {
    alert("Error selecting session: " + err.message);
  }
}

async function loadActiveSession() {
  if (!activeSessionId) {
    document.getElementById("active-session-title").innerText = "No Active Session";
    document.getElementById("chat-messages").innerHTML = "";
    clearInspectorFields();
    return;
  }

  try {
    const response = await fetch(`${API_BASE}/sessions/active`);
    if (!response.ok) throw new Error("Failed to load active session");
    const sessionDetails = await response.json();

    const { activeSessionId: id, metadata, state, history } = sessionDetails;

    // Update Header
    const name = getStoredSessionName({ sessionId: id, displayName: metadata?.displayName });
    document.getElementById("active-session-title").innerText = name;

    // Update Inspector Sidebar
    updateInspectorFields(id, metadata, state);

    // Render Conversation History
    renderChatHistory(history);
  } catch (err) {
    console.error("Could not load session details:", err);
  }
}

function updateInspectorFields(id, metadata, state) {
  const detailId = document.getElementById("session-details-id");
  const detailCreated = document.getElementById("session-details-created");
  const detailStatus = document.getElementById("session-details-status");
  const detailProvider = document.getElementById("session-details-provider");
  const detailNode = document.getElementById("session-details-node");
  const detailModel = document.getElementById("session-details-model");

  if (detailId) detailId.textContent = id;
  if (detailCreated) {
    const createdDate = new Date(metadata?.createdAt || Date.now());
    detailCreated.textContent = createdDate.toLocaleString(undefined, {
      month: 'short', day: 'numeric', year: 'numeric', hour: '2-digit', minute: '2-digit'
    });
  }
  if (detailStatus) detailStatus.textContent = metadata?.lifecycleState || "Active";
  if (detailProvider) detailProvider.textContent = state?.provider || "local/ollama";
  if (detailNode) detailNode.textContent = document.getElementById("agent-status-text")?.textContent || "Idle";
  if (detailModel) detailModel.textContent = state?.model || "Not Selected";
}

function clearInspectorFields() {
  ['session-details-id', 'session-details-created', 'session-details-status', 'session-details-provider', 'session-details-node', 'session-details-model'].forEach(id => {
    const el = document.getElementById(id);
    if (el) el.textContent = "—";
  });
}

async function refreshSessionDetails() {
  if (!activeSessionId) return;
  try {
    const response = await fetch(`${API_BASE}/sessions/active`);
    if (!response.ok) return;
    const sessionDetails = await response.json();
    const { activeSessionId: id, metadata, state } = sessionDetails;
    const name = getStoredSessionName({ sessionId: id, displayName: metadata?.displayName });
    document.getElementById("active-session-title").innerText = name;
    updateInspectorFields(id, metadata, state);
  } catch (err) {
    console.error("Could not refresh session details:", err);
  }
}

/* ==========================================================================
   4. CONVERSATION MESSAGE RENDERING & SSE STREAM HANDLER
   ========================================================================== */
function initChatInput() {
  const chatInput = document.getElementById("chat-input");
  const btnSend = document.getElementById("btn-send");
  const btnStop = document.getElementById("btn-stop-generation");
  const btnAttach = document.getElementById("btn-attach-file");
  const fileInput = document.getElementById("composer-file-input");

  // Multiline Auto-Resize
  chatInput.addEventListener("input", () => {
    chatInput.style.height = "auto";
    chatInput.style.height = Math.min(chatInput.scrollHeight, 180) + "px";
  });

  // Enter to send, Shift+Enter for new line
  chatInput.addEventListener("keydown", (e) => {
    if (e.key === "Enter" && !e.shiftKey) {
      e.preventDefault();
      sendMessage();
    }
  });

  btnSend.addEventListener("click", sendMessage);

  if (btnStop) {
    btnStop.addEventListener("click", stopGeneration);
  }

  // File attachment simulation
  if (btnAttach && fileInput) {
    btnAttach.addEventListener("click", () => fileInput.click());
    fileInput.addEventListener("change", (e) => {
      const files = Array.from(e.target.files);
      if (files.length > 0) {
        const fileNames = files.map(f => f.name).join(', ');
        chatInput.value += (chatInput.value ? ' ' : '') + `[Referenced file: ${fileNames}]`;
        chatInput.focus();
      }
    });
  }
}

function stopGeneration() {
  if (abortController) {
    abortController.abort();
    abortController = null;
  }
  const btnStop = document.getElementById("btn-stop-generation");
  if (btnStop) btnStop.classList.remove("visible");

  showThinkingIndicator(false);
  setAgentStatus("online", "Core Node Idle");
  if (window.AegisActivity) {
    window.AegisActivity.completeExecution();
  }
}

function getOrCreateThread() {
  const container = document.getElementById("chat-messages");
  const emptyState = document.getElementById("chat-empty-state");
  if (emptyState) emptyState.remove();

  let thread = container.querySelector(".chat-thread");
  if (!thread) {
    thread = document.createElement("div");
    thread.className = "chat-thread";
    container.appendChild(thread);
  }
  return thread;
}

function renderChatHistory(messages) {
  const container = document.getElementById("chat-messages");
  container.innerHTML = "";

  if (!messages || messages.length === 0) {
    container.innerHTML = `
      <div class="chat-empty-state" id="chat-empty-state">
        <div class="empty-state-icon">
          <svg width="26" height="26" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8">
            <path d="M12 2L2 7l10 5 10-5-10-5z"/>
            <path d="M2 17l10 5 10-5"/>
            <path d="M2 12l10 5 10-5"/>
          </svg>
        </div>
        <h2 class="empty-state-title">Ready when you are.</h2>
        <p class="empty-state-sub">Ask AEGIS anything — system tasks, code execution, data synthesis, or local training.</p>
        <div class="empty-state-suggestions">
          <button class="suggestion-chip" onclick="AegisChat.quickPrompt('What capabilities and tools are loaded?')">
            What capabilities are loaded?
          </button>
          <button class="suggestion-chip" onclick="AegisChat.quickPrompt('Create a test python script in workspace named analysis.py')">
            Create analysis.py
          </button>
          <button class="suggestion-chip" onclick="AegisChat.quickPrompt('Show system telemetry and memory health report')">
            System status
          </button>
          <button class="suggestion-chip" onclick="AegisChat.quickPrompt('Generate a summary chart of model training progress')">
            Show training chart
          </button>
        </div>
      </div>
    `;
    return;
  }

  const thread = getOrCreateThread();

  messages.forEach(msg => {
    if (msg.role === 'tool') return;
    appendMessageBubble(msg.role, msg.content, msg.metadata, thread);
  });

  scrollChatToBottom();
}

function appendMessageBubble(role, content, metadata = null, threadEl = null) {
  const thread = threadEl || getOrCreateThread();

  if (role === 'user') {
    const row = document.createElement("div");
    row.className = "message-row user-row";
    row.innerHTML = `
      <div class="msg-body">
        <div class="user-bubble">${escapeHtml(content)}</div>
      </div>
      <div class="msg-avatar user-avatar">OP</div>
    `;
    thread.appendChild(row);
    scrollChatToBottom();
    return row;
  } else {
    // Assistant message
    const row = document.createElement("div");
    row.className = "message-row bot-row";
    row.innerHTML = `
      <div class="msg-avatar bot-avatar">
        <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
          <path d="M12 2L2 7l10 5 10-5-10-5z"/>
          <path d="M2 17l10 5 10-5"/>
          <path d="M2 12l10 5 10-5"/>
        </svg>
      </div>
      <div class="msg-body">
        <div class="bot-tool-cards-container"></div>
        <div class="bot-text-markdown"></div>
        <div class="bot-interactive-container"></div>
        <div class="bot-followup-container"></div>
        <div class="msg-actions">
          <button class="msg-action-btn btn-copy-msg" title="Copy Message">
            <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
              <rect x="9" y="9" width="13" height="13" rx="2" ry="2"></rect>
              <path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1"></path>
            </svg>
          </button>
          <button class="msg-action-btn btn-regenerate-msg" title="Regenerate">
            <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
              <polyline points="23 4 23 10 17 10"></polyline>
              <path d="M20.49 15a9 9 0 1 1-2.12-9.36L23 10"></path>
            </svg>
          </button>
        </div>
      </div>
    `;

    // Hook Copy
    row.querySelector(".btn-copy-msg").addEventListener("click", () => {
      const text = row.querySelector(".bot-text-markdown").innerText;
      navigator.clipboard.writeText(text);
    });

    // Hook Regenerate
    row.querySelector(".btn-regenerate-msg").addEventListener("click", () => {
      if (lastUserMessage) {
        const input = document.getElementById("chat-input");
        if (input) {
          input.value = lastUserMessage;
          sendMessage();
        }
      }
    });

    if (content) {
      renderAssistantContent(row, content);
    }

    thread.appendChild(row);
    scrollChatToBottom();
    return row;
  }
}

/**
 * Renders assistant content: extracts tools, converts to structured Tool Cards,
 * renders rich Markdown, and mounts Generative UI (Charts, Interactive Components).
 */
function renderAssistantContent(row, content) {
  const toolCardsContainer = row.querySelector(".bot-tool-cards-container");
  const textMarkdownContainer = row.querySelector(".bot-text-markdown");
  const followupContainer = row.querySelector(".bot-followup-container");

  // 1. Extract any <tool>...</tool> tags so raw JSON is NEVER exposed
  const { cleanText, tools } = AegisMarkdown.extractToolPayloads(content);

  // 2. Render tool activity cards
  if (tools.length > 0 && toolCardsContainer) {
    tools.forEach(t => {
      const card = AegisTools.createToolActivityCard(t.name, t.input, 'completed');
      toolCardsContainer.appendChild(card);
      AegisTools.updateToolActivityCard(card, 'Executed successfully');
    });
  }

  // 3. Render rich Markdown
  textMarkdownContainer.innerHTML = AegisMarkdown.renderMarkdown(cleanText);

  // 4. Mount any Generative UI blocks (Charts, Forms, Interactive Components)
  mountGenerativeUI(textMarkdownContainer);

  // 5. Generate contextual follow-up suggestions if appropriate
  if (followupContainer && cleanText.length > 30) {
    generateContextualFollowUps(followupContainer, cleanText);
  }
}

function mountGenerativeUI(container) {
  if (!container) return;

  // Mount Charts
  container.querySelectorAll('.aegis-interactive-block[data-component="chart"]').forEach(block => {
    const rawData = block.querySelector('.chart-raw-data')?.textContent;
    const target = block.querySelector('.chart-render-target');
    if (rawData && target && window.AegisCharts) {
      window.AegisCharts.renderChart(target, rawData);
    }
  });

  // Mount Interactive Components / Forms
  container.querySelectorAll('.aegis-interactive-block:not([data-component="chart"])').forEach(block => {
    const compType = block.getAttribute('data-component');
    const rawData = block.querySelector('.comp-raw-data')?.textContent;
    const target = block.querySelector('.comp-render-target');
    if (rawData && target && window.AegisComponents) {
      window.AegisComponents.renderInteractiveComponent(target, compType, rawData);
    }
  });
}

function generateContextualFollowUps(container, text) {
  const lower = text.toLowerCase();
  const suggestions = [];

  if (lower.includes("file") || lower.includes("created")) {
    suggestions.push("View file contents", "Create another file");
  }
  if (lower.includes("code") || lower.includes("python") || lower.includes("script")) {
    suggestions.push("Run this code", "Add unit tests");
  }
  if (lower.includes("dataset") || lower.includes("train") || lower.includes("lora")) {
    suggestions.push("Check training metrics", "Attach LoRA adapter");
  }
  if (lower.includes("error") || lower.includes("failed")) {
    suggestions.push("Explain error details", "Attempt automated fix");
  }

  if (suggestions.length === 0) {
    suggestions.push("Explain this further", "What are the next steps?");
  }

  AegisComponents.renderFollowUpSuggestions(container, suggestions.slice(0, 3));
}

function scrollChatToBottom() {
  const container = document.getElementById("chat-messages");
  if (!container) return;
  // If user scrolled up significantly, preserve position; otherwise auto-scroll
  const threshold = 120;
  const isNearBottom = container.scrollHeight - container.scrollTop - container.clientHeight < threshold;
  if (isNearBottom || !container.classList.contains("user-scrolling")) {
    container.scrollTop = container.scrollHeight;
  }
}

/* ==========================================================================
   5. SEND MESSAGE & REAL-TIME STREAMING
   ========================================================================== */
async function sendMessage() {
  const input = document.getElementById("chat-input");
  const message = input.value.trim();
  if (!message || !activeSessionId) return;

  lastUserMessage = message;
  input.value = "";
  input.style.height = "auto";

  // Append User message bubble
  appendMessageBubble("user", message);

  // Set Core States
  setAgentStatus("busy", "Executing ReAct loop...");
  showThinkingIndicator(true);

  // Start Agent Live Activity Timeline
  if (window.AegisActivity) {
    window.AegisActivity.startExecution(message);
  }

  // Show Stop Generation Button
  const btnStop = document.getElementById("btn-stop-generation");
  if (btnStop) btnStop.classList.add("visible");

  // Create Bot Message row that we will progressively render into
  currentBotBubble = appendMessageBubble("bot", "");
  currentBotRawText = "";
  streamFilter = AegisMarkdown.createStreamFilter();
  activeToolCard = null;

  const toolCardsContainer = currentBotBubble.querySelector(".bot-tool-cards-container");
  const textMarkdownContainer = currentBotBubble.querySelector(".bot-text-markdown");

  abortController = new AbortController();

  try {
    const response = await fetch(`${API_BASE}/chat`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ message }),
      signal: abortController.signal
    });

    if (response.status === 409) {
      if (textMarkdownContainer) textMarkdownContainer.textContent = "Error: Agent is busy processing another query.";
      return;
    }

    if (!response.ok) throw new Error(`API error (${response.status})`);

    const reader = response.body.getReader();
    const decoder = new TextDecoder();
    let buffer = "";

    while (true) {
      const { value, done } = await reader.read();
      if (done) break;

      buffer += decoder.decode(value, { stream: true });
      const lines = buffer.split("\n");
      buffer = lines.pop(); // keep last incomplete line

      for (const line of lines) {
        const trimmed = line.trim();
        if (trimmed.startsWith("data: ")) {
          const dataStr = trimmed.slice(5).trim();
          if (!dataStr) continue;

          try {
            const parsed = JSON.parse(dataStr);
            handleSSEEvent(parsed, toolCardsContainer, textMarkdownContainer);
          } catch (e) {
            // ignore partial JSON chunks
          }
        }
      }
    }

  } catch (err) {
    if (err.name === 'AbortError') {
      console.log("Generation stopped by user.");
    } else {
      console.error("Stream error:", err);
      if (textMarkdownContainer) {
        textMarkdownContainer.innerHTML += `<div class="aegis-callout callout-error"><div class="callout-header">Connection Error</div><div class="callout-body">${escapeHtml(err.message)}</div></div>`;
      }
      if (window.AegisActivity) {
        window.AegisActivity.onRuntimeError(err.message);
      }
    }
  } finally {
    // Flush remaining buffered stream text
    if (streamFilter) {
      const remaining = streamFilter.flush();
      if (remaining) {
        currentBotRawText += remaining;
        if (textMarkdownContainer) {
          textMarkdownContainer.innerHTML = AegisMarkdown.renderMarkdown(currentBotRawText);
          mountGenerativeUI(textMarkdownContainer);
        }
      }
    }

    // Mount charts / follow-up chips
    mountGenerativeUI(textMarkdownContainer);
    const followupContainer = currentBotBubble.querySelector(".bot-followup-container");
    if (followupContainer && currentBotRawText.length > 20) {
      generateContextualFollowUps(followupContainer, currentBotRawText);
    }

    if (btnStop) btnStop.classList.remove("visible");
    showThinkingIndicator(false);
    setAgentStatus("online", "Core Node Idle");
    abortController = null;

    if (window.AegisActivity) {
      window.AegisActivity.completeExecution();
    }

    refreshSessionDetails();
    scrollChatToBottom();
  }
}

/**
 * Handles individual parsed SSE events emitted by AEGIS kernel
 */
function handleSSEEvent(eventData, toolCardsContainer, textContainer) {
  // 1. Streaming tokens from the model
  if (eventData.chunk !== undefined) {
    const chunk = eventData.chunk;
    // Pass chunk through stream filter to strip <tool>...</tool> and <thought>
    const visibleChunk = streamFilter.feed(chunk);

    // Check if a tool was extracted by the filter
    if (streamFilter.extractedTools.length > 0) {
      while (streamFilter.extractedTools.length > 0) {
        const tool = streamFilter.extractedTools.shift();
        handleToolStarted(tool.name, tool.input, toolCardsContainer);
      }
    }

    if (visibleChunk) {
      currentBotRawText += visibleChunk;
      if (textContainer) {
        textContainer.innerHTML = AegisMarkdown.renderMarkdown(currentBotRawText);
      }
      scrollChatToBottom();
    }
  }
  // 2. Real kernel tool_started event
  else if (eventData.name && eventData.input !== undefined) {
    handleToolStarted(eventData.name, eventData.input, toolCardsContainer);
  }
  // 3. Real kernel tool_finished event
  else if (eventData.name && eventData.output !== undefined) {
    handleToolFinished(eventData.name, eventData.output);
  }
  // 4. Thinking phase
  else if (eventData.thinking_started !== undefined) {
    if (window.AegisActivity) window.AegisActivity.onThinkingStarted();
  }
  else if (eventData.thinking_finished !== undefined) {
    if (window.AegisActivity) window.AegisActivity.onThinkingFinished();
  }
  // 5. Error
  else if (eventData.error) {
    if (window.AegisActivity) window.AegisActivity.onRuntimeError(eventData.error);
    if (textContainer) {
      textContainer.innerHTML += `<div class="aegis-callout callout-error"><div class="callout-header">Runtime Error</div><div class="callout-body">${escapeHtml(eventData.error)}</div></div>`;
    }
  }
}

function handleToolStarted(name, input, container) {
  if (window.AegisActivity) {
    window.AegisActivity.onToolStarted(name, input);
  }

  if (container) {
    const card = AegisTools.createToolActivityCard(name, input, 'running');
    container.appendChild(card);
    activeToolCard = card;
    scrollChatToBottom();
  }
}

function handleToolFinished(name, output) {
  if (window.AegisActivity) {
    window.AegisActivity.onToolFinished(name, output);
  }

  if (activeToolCard) {
    AegisTools.updateToolActivityCard(activeToolCard, output, false);
    activeToolCard = null;
    scrollChatToBottom();
  }
}

function setAgentStatus(status, text) {
  const dot = document.querySelector(".status-indicator-dot");
  const statusText = document.getElementById("agent-status-text");

  if (dot) {
    dot.className = `status-indicator-dot ${status === 'busy' ? 'busy' : ''}`;
  }
  if (statusText) {
    statusText.textContent = text;
  }
}

function showThinkingIndicator(show) {
  const ind = document.getElementById("thinking-indicator");
  if (!ind) return;
  if (show) ind.classList.remove("hidden");
  else ind.classList.add("hidden");
}

/* ==========================================================================
   6. LIVE ACTIVITY TRACKER LOGS
   ========================================================================== */
function initLiveActivityTracker() {
  const tracker = document.getElementById("agent-activity-tracker");
  const header = document.getElementById("activity-header");

  if (header && tracker) {
    header.addEventListener("click", () => {
      tracker.classList.toggle("collapsed");
    });
  }
}

/* ==========================================================================
   7. CAPABILITIES MANAGEMENT (SKILLS, TOOLS, PLUGINS)
   ========================================================================== */
async function loadCapabilities() {
  try {
    const response = await fetch(`${API_BASE}/capabilities`);
    if (!response.ok) throw new Error("Failed to load capabilities");
    const data = await response.json();

    renderCapabilitiesGrid(data);
    renderDropdownOptions(data);
  } catch (err) {
    console.error("Could not fetch capabilities:", err);
  }
}

function renderCapabilitiesGrid(data) {
  // 1. Skills Grid
  const skillsGrid = document.getElementById("skills-grid");
  if (skillsGrid) {
    skillsGrid.innerHTML = "";
    const activeSkills = data.skills.filter(s => s.isActive);
    if (activeSkills.length === 0) {
      skillsGrid.innerHTML = `<p class="text-secondary" style="grid-column: 1/-1; text-align: center; color:#94a3b8; padding:20px;">No active skills. Load one using the dropdown above!</p>`;
    } else {
      activeSkills.forEach(skill => {
        skillsGrid.appendChild(createCapabilityCard("skill", skill.name, "Active Skill", "Modular reasoning & execution flow.", skill.path));
      });
    }
  }

  // 2. Tools Grid
  const toolsGrid = document.getElementById("tools-grid");
  if (toolsGrid) {
    toolsGrid.innerHTML = "";
    const activeTools = data.tools.filter(t => t.isActive);
    if (activeTools.length === 0) {
      toolsGrid.innerHTML = `<p class="text-secondary" style="grid-column: 1/-1; text-align: center; color:#94a3b8; padding:20px;">No active tools. Load one using the dropdown above!</p>`;
    } else {
      activeTools.forEach(tool => {
        toolsGrid.appendChild(createCapabilityCard("tool", tool.name, "Active Tool", "Functional system & memory interaction API.", tool.path));
      });
    }
  }

  // 3. Plugins Grid
  const pluginsGrid = document.getElementById("plugins-grid");
  if (pluginsGrid) {
    pluginsGrid.innerHTML = "";
    const activePlugins = data.plugins.filter(p => p.isActive);
    if (activePlugins.length === 0) {
      pluginsGrid.innerHTML = `<p class="text-secondary" style="grid-column: 1/-1; text-align: center; color:#94a3b8; padding:20px;">No active plugins. Load one using the dropdown above!</p>`;
    } else {
      activePlugins.forEach(plugin => {
        pluginsGrid.appendChild(createCapabilityCard("plugin", plugin.name, "Active Plugin", "Core infrastructure middleware layer.", plugin.path));
      });
    }
  }
}

function createCapabilityCard(type, name, subtitle, defaultDesc, path) {
  const card = document.createElement("div");
  card.className = "card";

  card.innerHTML = `
    <div>
      <div class="card-header">
        <h3 class="card-title">${name}</h3>
        <span class="card-badge">${subtitle}</span>
      </div>
      <p class="card-desc">${defaultDesc}</p>
      <div class="card-meta">Path: <code>${path}</code></div>
    </div>
    <div class="card-actions" style="margin-top:12px;">
      <button class="btn btn-danger btn-unload-capability">Disable</button>
    </div>
  `;

  const btnDisable = card.querySelector(".btn-unload-capability");
  btnDisable.addEventListener("click", async () => {
    if (confirm(`Disable this ${type}: "${name}"?`)) {
      try {
        btnDisable.disabled = true;
        const response = await fetch(`${API_BASE}/capabilities/remove`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ type, name })
        });
        if (!response.ok) throw new Error("Disable failed");
        loadCapabilities();
      } catch (err) {
        alert(`Error disabling capability: ${err.message}`);
      } finally {
        btnDisable.disabled = false;
      }
    }
  });

  return card;
}

function renderDropdownOptions(data) {
  renderDropdownCategory("dropdown-skills-list", data.skills, "skill");
  renderDropdownCategory("dropdown-tools-list", data.tools, "tool");
  renderDropdownCategory("dropdown-plugins-list", data.plugins, "plugin");
}

function renderDropdownCategory(elementId, items, type) {
  const list = document.getElementById(elementId);
  if (!list) return;
  list.innerHTML = "";
  const inactive = items.filter(it => !it.isActive);

  if (inactive.length === 0) {
    list.innerHTML = `<div class="dropdown-empty">All ${type}s active</div>`;
  } else {
    inactive.forEach(item => {
      const btn = document.createElement("button");
      btn.className = "dropdown-item";
      btn.textContent = item.name;
      btn.addEventListener("click", () => addCapability(type, item.name));
      list.appendChild(btn);
    });
  }
}

async function addCapability(type, name) {
  try {
    const response = await fetch(`${API_BASE}/capabilities/add`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ type, name })
    });
    if (!response.ok) throw new Error("Load failed");
    loadCapabilities();
  } catch (err) {
    alert(`Error loading ${type} "${name}": ${err.message}`);
  }
}

/* ==========================================================================
   8. MODEL PROVIDER & GGUF LORA MANAGEMENT
   ========================================================================== */
function initProviderSelector() {
  const providerSelect = document.getElementById("provider-select");
  if (!providerSelect) return;

  providerSelect.addEventListener("change", async () => {
    const selectedProvider = providerSelect.value;
    try {
      const response = await fetch(`${API_BASE}/providers/switch`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ provider: selectedProvider })
      });
      if (!response.ok) throw new Error("Failed to switch provider");
      const data = await response.json();
      updateProviderView(data.active);
    } catch (err) {
      alert("Error switching provider: " + err.message);
      loadProviders();
    }
  });

  // Attach LoRA buttons
  const btnAttach = document.getElementById("btn-lora-attach");
  const btnDetach = document.getElementById("btn-lora-detach");

  if (btnAttach) {
    btnAttach.addEventListener("click", async () => {
      const loraSelect = document.getElementById("lora-select");
      const selectedLora = loraSelect.value;
      if (!selectedLora) {
        alert("Please select a LoRA adapter first.");
        return;
      }
      try {
        btnAttach.disabled = true;
        const response = await fetch(`${GGUF_API_BASE}/lora/config`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ action: "attach", path: selectedLora })
        });
        if (!response.ok) {
          const errData = await response.json();
          throw new Error(errData.error || "Failed to attach LoRA");
        }
        await loadGGUFStatus();
      } catch (err) {
        alert("Error attaching LoRA: " + err.message);
      } finally {
        btnAttach.disabled = false;
      }
    });
  }

  if (btnDetach) {
    btnDetach.addEventListener("click", async () => {
      try {
        btnDetach.disabled = true;
        const response = await fetch(`${GGUF_API_BASE}/lora/config`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ action: "detach" })
        });
        if (!response.ok) {
          const errData = await response.json();
          throw new Error(errData.error || "Failed to detach LoRA");
        }
        await loadGGUFStatus();
      } catch (err) {
        alert("Error detaching LoRA: " + err.message);
      } finally {
        btnDetach.disabled = false;
      }
    });
  }

  loadProviders();
}

async function loadProviders() {
  try {
    const response = await fetch(`${API_BASE}/providers`);
    if (!response.ok) throw new Error("Failed to fetch providers");
    const data = await response.json();

    const providerSelect = document.getElementById("provider-select");
    if (!providerSelect) return;

    providerSelect.innerHTML = "";
    data.list.forEach(p => {
      const opt = document.createElement("option");
      opt.value = p;
      opt.textContent = p;
      if (p === data.active) opt.selected = true;
      providerSelect.appendChild(opt);
    });

    updateProviderView(data.active);
  } catch (err) {
    console.error("Error loading providers:", err);
  }
}

function updateProviderView(activeProvider) {
  const ggufControls = document.getElementById("gguf-controls");
  if (ggufControls) {
    if (activeProvider === "local/gguf") {
      ggufControls.classList.remove("hidden");
      loadGGUFStatus();
    } else {
      ggufControls.classList.add("hidden");
    }
  }
}

async function loadGGUFStatus() {
  try {
    const response = await fetch(`${GGUF_API_BASE}/lora/status`);
    if (!response.ok) throw new Error("Failed to fetch GGUF status");
    const status = await response.json();

    const statusDot = document.getElementById("gguf-status-dot");
    const statusText = document.getElementById("gguf-status-text");
    const loraCurrentStatus = document.getElementById("lora-current-status");
    const loraSelect = document.getElementById("lora-select");

    if (statusDot) statusDot.className = "status-dot online";
    if (statusText) statusText.textContent = "GGUF Model Server Online";

    if (loraCurrentStatus) {
      if (status.attached && status.active_lora) {
        loraCurrentStatus.textContent = status.active_lora;
        loraCurrentStatus.className = "lora-badge";
      } else {
        loraCurrentStatus.textContent = "No Adapter Attached (Base Model)";
        loraCurrentStatus.className = "lora-badge text-secondary";
      }
    }

    if (loraSelect) {
      const prevVal = loraSelect.value;
      loraSelect.innerHTML = '<option value="" disabled selected>Select LoRA...</option>';
      status.available_loras.forEach(lora => {
        const opt = document.createElement("option");
        opt.value = lora;
        opt.textContent = lora;
        if (lora === status.active_lora) opt.selected = true;
        loraSelect.appendChild(opt);
      });
      if (!status.active_lora && prevVal && status.available_loras.includes(prevVal)) {
        loraSelect.value = prevVal;
      }
    }

  } catch (err) {
    const statusDot = document.getElementById("gguf-status-dot");
    const statusText = document.getElementById("gguf-status-text");
    const loraCurrentStatus = document.getElementById("lora-current-status");

    if (statusDot) statusDot.className = "status-dot offline";
    if (statusText) statusText.textContent = "GGUF Model Server Offline";
    if (loraCurrentStatus) {
      loraCurrentStatus.textContent = "Connection Refused";
      loraCurrentStatus.className = "lora-badge error";
    }
  }
}

/* ==========================================================================
   9. UNIFIED SIDEBAR ACTIONS & SEARCH FILTER
   ========================================================================== */
function initUnifiedActions() {
  // Session Search
  const searchInput = document.getElementById("session-search");
  if (searchInput) {
    searchInput.addEventListener("input", (e) => {
      const query = e.target.value.toLowerCase();
      document.querySelectorAll(".session-item").forEach(item => {
        const name = item.querySelector(".session-name").textContent.toLowerCase();
        item.style.display = name.includes(query) ? "flex" : "none";
      });
    });
  }

  // Copy Session ID
  const btnCopySessionId = document.getElementById("btn-copy-session-id");
  if (btnCopySessionId) {
    btnCopySessionId.addEventListener("click", () => {
      if (!activeSessionId) return;
      navigator.clipboard.writeText(activeSessionId);
    });
  }

  // Rename Session
  const btnRenameSession = document.getElementById("btn-rename-session");
  if (btnRenameSession) {
    btnRenameSession.addEventListener("click", () => {
      if (!activeSessionId) return;
      const currentName = document.getElementById("active-session-title")?.textContent || `Session ${activeSessionId.split('_').pop()}`;
      renameSession(activeSessionId, currentName);
    });
  }

  // Export Session
  const btnExportSession = document.getElementById("btn-export-session");
  if (btnExportSession) {
    btnExportSession.addEventListener("click", async () => {
      if (!activeSessionId) return;
      try {
        const response = await fetch(`${API_BASE}/sessions/active`);
        if (!response.ok) throw new Error("Failed to load active session");
        const sessionDetails = await response.json();

        const dataStr = "data:text/json;charset=utf-8," + encodeURIComponent(JSON.stringify(sessionDetails, null, 2));
        const downloadAnchor = document.createElement('a');
        downloadAnchor.setAttribute("href", dataStr);
        downloadAnchor.setAttribute("download", `session_${activeSessionId}.json`);
        document.body.appendChild(downloadAnchor);
        downloadAnchor.click();
        downloadAnchor.remove();
      } catch (err) {
        alert("Failed to export session: " + err.message);
      }
    });
  }

  // Clear Messages
  const btnClearMessages = document.getElementById("btn-clear-messages");
  if (btnClearMessages) {
    btnClearMessages.addEventListener("click", () => {
      if (confirm("Clear messages from the current view?")) {
        document.getElementById("chat-messages").innerHTML = "";
      }
    });
  }

  // Delete Session (Right Panel)
  const btnDeleteSessionRight = document.getElementById("btn-delete-session-right");
  if (btnDeleteSessionRight) {
    btnDeleteSessionRight.addEventListener("click", async () => {
      if (!activeSessionId) return;
      const currentName = document.getElementById("active-session-title")?.textContent || "the active session";
      await deleteSession(activeSessionId, currentName);
    });
  }

  // Delete All Sessions (Danger Zone)
  const btnDeleteAllSessions = document.getElementById("btn-delete-all-sessions");
  if (btnDeleteAllSessions) {
    btnDeleteAllSessions.addEventListener("click", async () => {
      if (confirm("Are you sure you want to delete ALL sessions? This cannot be undone.")) {
        try {
          const res = await fetch(`${API_BASE}/sessions`);
          if (!res.ok) throw new Error("Could not list sessions");
          const { sessions } = await res.json();
          for (const s of sessions) {
            await fetch(`${API_BASE}/sessions/delete`, {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({ sessionId: s.sessionId })
            });
            localStorage.removeItem(`display_name_${s.sessionId}`);
          }
          await refreshSessionViews();
          await loadActiveSession();
        } catch (err) {
          alert("Error deleting sessions: " + err.message);
        }
      }
    });
  }

  // Keyboard shortcut: Cmd+N / Ctrl+N
  document.addEventListener("keydown", (e) => {
    if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'n') {
      e.preventDefault();
      const newSessionBtn = document.getElementById("btn-new-session");
      if (newSessionBtn && !newSessionBtn.disabled) newSessionBtn.click();
    }
  });

  // Empty Trash
  const btnEmptyTrash = document.getElementById("btn-empty-trash");
  if (btnEmptyTrash) {
    btnEmptyTrash.addEventListener("click", async () => {
      if (confirm("Permanently empty the trash?")) {
        try {
          const response = await fetch(`${API_BASE}/trash/empty`, { method: 'POST' });
          if (!response.ok) throw new Error("Empty trash failed");
          await refreshSessionViews();
        } catch (err) {
          alert("Error emptying trash: " + err.message);
        }
      }
    });
  }
}

/* ==========================================================================
   10. SESSIONS INDEX & TRASH MANAGEMENT
   ========================================================================== */
async function loadSessionsIndex() {
  try {
    const response = await fetch(`${API_BASE}/sessions`);
    if (!response.ok) throw new Error("Failed to load sessions");
    const { sessions } = await response.json();

    const tbody = document.getElementById("sessions-index-tbody");
    if (!tbody) return;
    tbody.innerHTML = "";

    if (sessions.length === 0) {
      tbody.innerHTML = `<tr><td colspan="5" style="text-align: center; color: var(--text-muted); padding:20px;">No active sessions found.</td></tr>`;
      return;
    }

    sessions.forEach(session => {
      const name = getStoredSessionName(session);
      const formattedDate = new Date(session.updatedAt || session.createdAt).toLocaleString();
      const isCurrent = session.sessionId === activeSessionId;

      const tr = document.createElement("tr");
      tr.innerHTML = `
        <td style="font-weight: 600;">${escapeHtml(name)}</td>
        <td style="font-family: var(--font-mono); font-size: 11px; color: var(--text-muted);">${escapeHtml(session.sessionId)}</td>
        <td style="color: var(--text-secondary); font-size: 12px;">${escapeHtml(formattedDate)}</td>
        <td>
          <span class="status-chip" style="display: inline-flex; border: none; padding: 2px 8px; font-size: 10px;">
            <span class="status-indicator-dot" style="background: ${isCurrent ? 'var(--accent-green)' : 'var(--text-muted)'};"></span>
            ${isCurrent ? 'Active' : 'Inactive'}
          </span>
        </td>
        <td>
          <div style="display: flex; gap: 8px;">
            <button class="btn btn-primary-action" onclick="checkoutSession('${session.sessionId}')" style="height: 26px; font-size: 11px; padding: 0 10px; width:auto;">Checkout</button>
            <button class="btn btn-primary-action" onclick="renameSessionFromIndex('${session.sessionId}')" style="height: 26px; font-size: 11px; padding: 0 10px; width:auto;">Rename</button>
            <button class="btn btn-danger" onclick="deleteSessionFromIndex('${session.sessionId}')" style="height: 26px; font-size: 11px; padding: 0 10px;">Delete</button>
          </div>
        </td>
      `;
      tbody.appendChild(tr);
    });
  } catch (err) {
    console.error(err);
  }
}

window.renameSessionFromIndex = async function (sessionId) {
  const row = document.querySelector(`#sessions-index-tbody button[onclick="renameSessionFromIndex('${sessionId}')"]`)?.closest("tr");
  const currentName = row?.querySelector("td")?.textContent || `Session ${sessionId.split('_').pop()}`;
  await renameSession(sessionId, currentName);
};

window.deleteSessionFromIndex = async function (sessionId) {
  const row = document.querySelector(`#sessions-index-tbody button[onclick="deleteSessionFromIndex('${sessionId}')"]`)?.closest("tr");
  const name = row?.querySelector("td")?.textContent || "this session";
  await deleteSession(sessionId, name);
};

async function loadTrash() {
  try {
    const response = await fetch(`${API_BASE}/trash`);
    if (!response.ok) throw new Error("Failed to load trash");
    const { sessions } = await response.json();

    const tbody = document.getElementById("trash-tbody");
    if (!tbody) return;
    tbody.innerHTML = "";

    if (sessions.length === 0) {
      tbody.innerHTML = `<tr><td colspan="4" style="text-align: center; color: var(--text-muted); padding:20px;">Trash is empty.</td></tr>`;
      return;
    }

    sessions.forEach(session => {
      const name = getStoredSessionName(session);
      const formattedDate = session.deletedAt ? new Date(session.deletedAt).toLocaleString() : '—';

      const tr = document.createElement("tr");
      tr.innerHTML = `
        <td style="font-weight: 600;">${escapeHtml(name)}</td>
        <td style="font-family: var(--font-mono); font-size: 11px; color: var(--text-muted);">${escapeHtml(session.sessionId)}</td>
        <td style="color: var(--text-secondary); font-size: 12px;">${escapeHtml(formattedDate)}</td>
        <td>
          <div style="display: flex; gap: 8px;">
            <button class="btn btn-primary-action" onclick="restoreTrashSession('${session.sessionId}')" style="height: 26px; font-size: 11px; padding: 0 10px; width:auto;">Restore</button>
            <button class="btn btn-danger" onclick="deleteTrashSessionPermanently('${session.sessionId}')" style="height: 26px; font-size: 11px; padding: 0 10px;">Purge</button>
          </div>
        </td>
      `;
      tbody.appendChild(tr);
    });
  } catch (err) {
    console.error(err);
  }
}

window.restoreTrashSession = async function (sessionId) {
  try {
    const response = await fetch(`${API_BASE}/trash/restore`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ sessionId })
    });
    if (!response.ok) throw new Error("Restore failed");
    await refreshSessionViews();
  } catch (err) {
    alert("Error: " + err.message);
  }
};

window.deleteTrashSessionPermanently = async function (sessionId) {
  if (confirm("Permanently purge this session record?")) {
    try {
      const response = await fetch(`${API_BASE}/trash/delete`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ sessionId })
      });
      if (!response.ok) throw new Error("Delete failed");
      localStorage.removeItem(`display_name_${sessionId}`);
      await refreshSessionViews();
    } catch (err) {
      alert("Error: " + err.message);
    }
  }
};

function initSidebarToggles() {
  const appContainer = document.getElementById("app-container");
  const btnToggleLeft = document.getElementById("btn-toggle-left-sidebar");
  const btnToggleRight = document.getElementById("btn-toggle-right-sidebar");

  if (!appContainer) return;

  if (localStorage.getItem("left_sidebar_collapsed") === "true") appContainer.classList.add("collapsed-left");
  if (localStorage.getItem("right_sidebar_collapsed") === "true") appContainer.classList.add("collapsed-right");

  if (btnToggleLeft) {
    btnToggleLeft.addEventListener("click", () => {
      appContainer.classList.toggle("collapsed-left");
      localStorage.setItem("left_sidebar_collapsed", appContainer.classList.contains("collapsed-left"));
    });
  }

  if (btnToggleRight) {
    btnToggleRight.addEventListener("click", () => {
      appContainer.classList.toggle("collapsed-right");
      localStorage.setItem("right_sidebar_collapsed", appContainer.classList.contains("collapsed-right"));
    });
  }
}

/* ==========================================================================
   11. NEURAL MODELS & LOCAL TRAINING PAGE
   ========================================================================== */
async function loadTrainModels() {
  const select = document.getElementById("train-model-select");
  if (!select) return;

  try {
    select.innerHTML = '<option value="" disabled selected>Loading models...</option>';
    const response = await fetch(`${API_BASE}/models`);
    if (!response.ok) throw new Error("Failed to load models");
    const { models } = await response.json();

    select.innerHTML = '';
    if (models.length === 0) {
      select.innerHTML = '<option value="" disabled>No base models found in models/ directory</option>';
      return;
    }

    models.forEach(model => {
      const opt = document.createElement("option");
      opt.value = model;
      opt.textContent = model;
      select.appendChild(opt);
    });
  } catch (err) {
    select.innerHTML = '<option value="" disabled>Error loading models</option>';
  }
}

function initLocalTraining() {
  const btnStart = document.getElementById("btn-start-training");
  if (!btnStart) return;

  btnStart.addEventListener("click", async () => {
    const modelId = document.getElementById("train-model-select").value;
    const epochs = parseInt(document.getElementById("train-epochs").value, 10);
    const learningRate = parseFloat(document.getElementById("train-lr").value);
    const batchSize = parseInt(document.getElementById("train-batch-size").value, 10);
    const validationThreshold = parseFloat(document.getElementById("train-validation").value);
    const rank = parseInt(document.getElementById("train-rank").value, 10);
    const alpha = parseInt(document.getElementById("train-alpha").value, 10);

    if (!modelId) {
      alert("Please select a base model first.");
      return;
    }

    btnStart.disabled = true;

    const statusBox = document.getElementById("training-status-box");
    const statusIcon = document.getElementById("training-status-icon");
    const statusLabel = document.getElementById("training-status-label");
    const statusSub = document.getElementById("training-status-sub");
    const progressContainer = document.getElementById("training-progress-container");
    const progressBar = document.getElementById("training-progress-bar");
    const progressEpoch = document.getElementById("training-progress-epoch");
    const progressPercent = document.getElementById("training-progress-percent");
    const progressLoss = document.getElementById("training-progress-loss");
    const progressAccuracy = document.getElementById("training-progress-accuracy");

    statusIcon.textContent = "⚙️";
    statusLabel.textContent = "Preparing sovereign datasets & LoRA layers...";
    progressContainer.classList.remove("hidden");
    progressBar.style.width = "0%";
    progressEpoch.textContent = `Epoch 0 / ${epochs}`;
    progressPercent.textContent = "0%";
    progressLoss.textContent = "—";
    progressAccuracy.textContent = "—";

    try {
      const response = await fetch(`${API_BASE}/train`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ modelId, epochs, learningRate, batchSize, rank, alpha, validationThreshold })
      });

      if (!response.ok) {
        const errObj = await response.json().catch(() => ({}));
        throw new Error(errObj.error || "Training failed to start.");
      }

      const reader = response.body.getReader();
      const decoder = new TextDecoder();
      let buffer = "";

      while (true) {
        const { value, done } = await reader.read();
        if (done) break;

        buffer += decoder.decode(value, { stream: true });
        const lines = buffer.split("\n");
        buffer = lines.pop();

        for (const line of lines) {
          const trimmed = line.trim();
          if (trimmed.startsWith("data: ")) {
            const dataStr = trimmed.slice(5).trim();
            if (!dataStr) continue;
            try {
              const parsed = JSON.parse(dataStr);
              if (parsed.error) throw new Error(parsed.error);

              if (parsed.message) {
                statusSub.textContent = parsed.message;
                continue;
              }

              const epoch = parsed.epoch || 0;
              const total = parsed.totalEpochs || epochs;
              const loss = parsed.loss !== undefined ? parsed.loss : null;
              const accuracy = parsed.accuracy !== undefined ? parsed.accuracy : null;

              progressEpoch.textContent = `Epoch ${epoch} / ${total}`;
              const pct = total > 0 ? Math.round((epoch / total) * 100) : 0;
              progressPercent.textContent = `${pct}%`;
              progressBar.style.width = `${pct}%`;

              if (loss !== null) progressLoss.textContent = loss.toFixed(4);
              if (accuracy !== null) progressAccuracy.textContent = `${(accuracy * 100).toFixed(2)}%`;

              statusLabel.textContent = `Training Epoch ${epoch} of ${total}...`;
            } catch (e) {}
          }
        }
      }

      statusIcon.textContent = "🏆";
      statusLabel.textContent = "Training Completed Successfully!";
      statusSub.textContent = "LoRA adapter generated and saved.";
    } catch (err) {
      statusIcon.textContent = "❌";
      statusLabel.textContent = "Training Session Failed";
      statusSub.textContent = err.message;
    } finally {
      btnStart.disabled = false;
    }
  });
}

// Window namespace for external or generative UI callbacks
window.AegisChat = {
  sendMessage,
  quickPrompt(prompt) {
    const input = document.getElementById("chat-input");
    if (input) {
      input.value = prompt;
      sendMessage();
    }
  }
};
