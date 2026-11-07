/**
 * AEGIS Enterprise OS — Intelligent Tool Visualization & Artifact Engine
 * Module: modules/tools.js
 * 
 * Converts raw tool execution events into structured, interactive cards,
 * manages running/completed/failed states, tracks execution duration,
 * presents file artifacts, and provides an inline file preview modal.
 */

(function (window) {
  'use strict';

  // Tool categories and metadata
  const TOOL_SPECS = {
    FileTool: {
      category: 'FILE OPERATION',
      icon: `<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
        <path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"></path>
        <polyline points="14 2 14 8 20 8"></polyline>
      </svg>`,
      color: '#3b82f6',
      getActionSummary(input) {
        const action = input.action || 'operation';
        const target = input.path || input.filePath || input.filename || '';
        const actionLabels = {
          createFile: 'Creating file',
          readFile: 'Reading file',
          writeFile: 'Writing file',
          append: 'Appending to file',
          deleteFile: 'Deleting file',
          listDirectory: 'Listing directory'
        };
        const verb = actionLabels[action] || action;
        return `${verb} ${target ? '`' + target + '`' : ''}`;
      }
    },
    FolderTool: {
      category: 'DIRECTORY OPERATION',
      icon: `<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
        <path d="M22 19a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h5l2 3h9a2 2 0 0 1 2 2z"></path>
      </svg>`,
      color: '#06b6d4',
      getActionSummary(input) {
        const action = input.action || 'explore';
        const target = input.path || input.folderPath || '';
        return `${action} ${target ? '`' + target + '`' : ''}`;
      }
    },
    TerminalTool: {
      category: 'CODE EXECUTION',
      icon: `<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
        <polyline points="4 17 10 11 4 5"></polyline>
        <line x1="12" y1="19" x2="20" y2="19"></line>
      </svg>`,
      color: '#10b981',
      getActionSummary(input) {
        const cmd = input.command || input.cmd || input.script || 'Executing command';
        const truncated = cmd.length > 50 ? cmd.slice(0, 47) + '...' : cmd;
        return `Executing: \`${truncated}\``;
      }
    },
    SystemTool: {
      category: 'SYSTEM DIAGNOSTICS',
      icon: `<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
        <rect x="2" y="2" width="20" height="8" rx="2" ry="2"></rect>
        <rect x="2" y="14" width="20" height="8" rx="2" ry="2"></rect>
        <line x1="6" y1="6" x2="6.01" y2="6"></line>
        <line x1="6" y1="18" x2="6.01" y2="18"></line>
      </svg>`,
      color: '#8b5cf6',
      getActionSummary(input) {
        const action = input.action || 'telemetry';
        return `System action: ${action}`;
      }
    },
    MemoryTool: {
      category: 'MEMORY SUBSYSTEM',
      icon: `<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
        <ellipse cx="12" cy="5" rx="9" ry="3"></ellipse>
        <path d="M21 12c0 1.66-4 3-9 3s-9-1.34-9-3"></path>
        <path d="M3 5v14c0 1.66 4 3 9 3s9-1.34 9-3V5"></path>
      </svg>`,
      color: '#f59e0b',
      getActionSummary(input) {
        const action = input.action || 'sync';
        return `Updating session memory: ${action}`;
      }
    },
    'memory-read': {
      category: 'MEMORY SUBSYSTEM',
      icon: `<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
        <ellipse cx="12" cy="5" rx="9" ry="3"></ellipse>
        <path d="M21 12c0 1.66-4 3-9 3s-9-1.34-9-3"></path>
        <path d="M3 5v14c0 1.66 4 3 9 3s9-1.34 9-3V5"></path>
      </svg>`,
      color: '#f59e0b',
      getActionSummary() { return 'Reading cognitive session memory'; }
    },
    'memory-write': {
      category: 'MEMORY SUBSYSTEM',
      icon: `<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
        <ellipse cx="12" cy="5" rx="9" ry="3"></ellipse>
        <path d="M21 12c0 1.66-4 3-9 3s-9-1.34-9-3"></path>
        <path d="M3 5v14c0 1.66 4 3 9 3s9-1.34 9-3V5"></path>
      </svg>`,
      color: '#f59e0b',
      getActionSummary() { return 'Saving turn memory & projection snapshot'; }
    },
    'memory-delete': {
      category: 'MEMORY SUBSYSTEM',
      icon: `<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
        <polyline points="3 6 5 6 21 6"></polyline>
        <path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6m3 0V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2"></path>
      </svg>`,
      color: '#ef4444',
      getActionSummary() { return 'Purging session memory block'; }
    },
    PatientDataTool: {
      category: 'HEALTHCARE INTELLIGENCE',
      icon: `<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
        <path d="M22 12h-4l-3 9L9 3l-3 9H2"></path>
      </svg>`,
      color: '#06b6d4',
      getActionSummary(input) {
        const id = input.patientId || input.id || 'record';
        return `Accessing sovereign patient records: ${id}`;
      }
    }
  };

  function getToolSpec(name) {
    if (TOOL_SPECS[name]) return TOOL_SPECS[name];
    // Generic fallback
    return {
      category: 'CAPABILITY EXECUTION',
      icon: `<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
        <path d="M14.7 6.3a1 1 0 0 0 0 1.4l1.6 1.6a1 1 0 0 0 1.4 0l3.77-3.77a6 6 0 0 1-7.94 7.94l-6.91 6.91a2.12 2.12 0 0 1-3-3l6.91-6.91a6 6 0 0 1 7.94-7.94l-3.76 3.76z"></path>
      </svg>`,
      color: '#94a3b8',
      getActionSummary(input) {
        return `Executing ${name}`;
      }
    };
  }

  function getFileIcon(filename) {
    const ext = filename.split('.').pop().toLowerCase();
    const colors = {
      py: '#3b82f6',
      ts: '#3b82f6',
      js: '#f59e0b',
      json: '#eab308',
      pdf: '#ef4444',
      md: '#06b6d4',
      txt: '#94a3b8',
      html: '#f97316',
      css: '#8b5cf6',
      cpp: '#ec4899',
      h: '#ec4899',
      csv: '#10b981'
    };
    const c = colors[ext] || '#94a3b8';
    return `<div class="file-artifact-icon-badge" style="color:${c}; background:${c}15; border-color:${c}35;">
      <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
        <path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"></path>
        <polyline points="14 2 14 8 20 8"></polyline>
      </svg>
      <span class="file-ext-chip">${ext.toUpperCase().slice(0, 4)}</span>
    </div>`;
  }

  function formatDuration(ms) {
    if (!ms || ms < 0) return '';
    if (ms < 1000) return `${ms}ms`;
    return `${(ms / 1000).toFixed(1)}s`;
  }

  /**
   * Creates or updates a structured Tool Activity Card
   */
  function createToolActivityCard(toolName, input = {}, status = 'running') {
    const spec = getToolSpec(toolName);
    const id = `tool-card-${Date.now()}-${Math.floor(Math.random() * 1000)}`;

    const card = document.createElement('div');
    card.id = id;
    card.className = `aegis-tool-card status-${status}`;
    card.setAttribute('data-tool-name', toolName);

    const startTime = Date.now();
    card.startTime = startTime;

    const summaryText = spec.getActionSummary(input);

    card.innerHTML = `
      <div class="tool-card-main">
        <div class="tool-card-status-dot"></div>
        <div class="tool-card-icon" style="color: ${spec.color};">
          ${spec.icon}
        </div>
        <div class="tool-card-content">
          <div class="tool-card-header-row">
            <span class="tool-card-category">${spec.category}</span>
            <span class="tool-card-name">${escapeHtml(toolName)}</span>
          </div>
          <div class="tool-card-summary">${AegisMarkdown.renderMarkdown(summaryText)}</div>
        </div>
        <div class="tool-card-status-badge">
          <span class="status-spinner-small"></span>
          <span class="status-label">${status === 'running' ? 'Running' : (status === 'completed' ? 'Completed' : 'Failed')}</span>
          <span class="duration-counter"></span>
        </div>
        <button class="btn-toggle-tool-details" title="Toggle technical details">
          <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
            <polyline points="6 9 12 15 18 9"></polyline>
          </svg>
        </button>
      </div>

      <!-- Expandable Technical Details (Sanitized) -->
      <div class="tool-card-drawer" style="display: none;">
        <div class="tool-drawer-section">
          <div class="drawer-sec-label">INPUT PARAMETERS</div>
          <pre class="drawer-code-box"><code>${escapeHtml(JSON.stringify(input, null, 2))}</code></pre>
        </div>
        <div class="tool-drawer-section output-section" style="display: none;">
          <div class="drawer-sec-label">OUTPUT OBSERVATION</div>
          <pre class="drawer-code-box output-code"><code></code></pre>
        </div>
      </div>
    `;

    // Hook drawer toggle
    const btnToggle = card.querySelector('.btn-toggle-tool-details');
    const drawer = card.querySelector('.tool-card-drawer');
    btnToggle.addEventListener('click', () => {
      const isVisible = drawer.style.display !== 'none';
      drawer.style.display = isVisible ? 'none' : 'block';
      btnToggle.classList.toggle('open', !isVisible);
    });

    // Start live duration counter
    const durationEl = card.querySelector('.duration-counter');
    const timerInterval = setInterval(() => {
      if (card.classList.contains('status-completed') || card.classList.contains('status-failed')) {
        clearInterval(timerInterval);
        return;
      }
      const elapsed = Date.now() - startTime;
      durationEl.textContent = `· ${(elapsed / 1000).toFixed(1)}s`;
    }, 200);
    card.timerInterval = timerInterval;

    return card;
  }

  /**
   * Updates an existing Tool Activity Card upon completion or error
   */
  function updateToolActivityCard(card, output, isError = false) {
    if (!card) return;

    if (card.timerInterval) {
      clearInterval(card.timerInterval);
    }

    const elapsed = Date.now() - (card.startTime || Date.now());
    const durationText = formatDuration(elapsed);

    card.classList.remove('status-running');
    card.classList.add(isError ? 'status-failed' : 'status-completed');

    const statusLabel = card.querySelector('.status-label');
    const durationCounter = card.querySelector('.duration-counter');
    const spinner = card.querySelector('.status-spinner-small');

    if (spinner) spinner.style.display = 'none';
    if (statusLabel) {
      statusLabel.textContent = isError ? 'Failed' : 'Completed';
    }
    if (durationCounter) {
      durationCounter.textContent = durationText ? `· ${durationText}` : '';
    }

    // Update drawer output
    const outputSec = card.querySelector('.output-section');
    const outputCode = card.querySelector('.output-code code');
    if (outputSec && outputCode) {
      outputSec.style.display = 'block';
      outputCode.textContent = AegisMarkdown.redactSensitive(typeof output === 'object' ? JSON.stringify(output, null, 2) : String(output || 'Success'));
    }

    // Inspect if output indicates file creation (e.g. FileTool creating 12345.txt)
    const toolName = card.getAttribute('data-tool-name');
    if (!isError && (toolName === 'FileTool' || toolName === 'FolderTool')) {
      detectAndAttachArtifact(card, output);
    }
  }

  /**
   * Automatically creates and attaches a rich File Artifact Card
   * if a file was created or modified by a tool
   */
  function detectAndAttachArtifact(card, output) {
    const text = typeof output === 'string' ? output : JSON.stringify(output);
    const match = text.match(/(?:File created successfully:\s*|created\s+file:\s*|File created:\s*)([^\r\n]+)/i);

    let filePath = '';
    if (match && match[1]) {
      filePath = match[1].trim();
    } else {
      // Check input drawer
      const inputCode = card.querySelector('.drawer-code-box code');
      if (inputCode) {
        try {
          const parsed = JSON.parse(inputCode.textContent);
          if (parsed.action === 'createFile' && (parsed.path || parsed.filePath || parsed.filename)) {
            filePath = parsed.path || parsed.filePath || parsed.filename;
          }
        } catch (e) {}
      }
    }

    if (!filePath) return;

    const filename = filePath.split(/[/\\]/).pop();
    const artifactCard = createFileArtifactCard(filename, filePath);
    if (card.parentNode) {
      card.parentNode.insertBefore(artifactCard, card.nextSibling);
    }
    return artifactCard;
  }

  /**
   * Creates an interactive File Artifact Card
   */
  function createFileArtifactCard(filename, filePath, content = '') {
    const card = document.createElement('div');
    card.className = 'aegis-artifact-card';

    const ext = filename.split('.').pop().toLowerCase();
    const iconHtml = getFileIcon(filename);

    card.innerHTML = `
      <div class="artifact-card-left">
        ${iconHtml}
        <div class="artifact-card-info">
          <div class="artifact-name-row">
            <span class="artifact-filename">${escapeHtml(filename)}</span>
            <span class="artifact-badge">Generated Artifact</span>
          </div>
          <div class="artifact-path" title="${escapeHtml(filePath)}">${escapeHtml(filePath)}</div>
        </div>
      </div>
      <div class="artifact-card-actions">
        <button class="btn-artifact-action btn-preview-artifact" title="Preview file content">
          <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
            <path d="M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8z"></path>
            <circle cx="12" cy="12" r="3"></circle>
          </svg>
          <span>Preview</span>
        </button>
        <button class="btn-artifact-action btn-copy-artifact-path" title="Copy Path">
          <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
            <rect x="9" y="9" width="13" height="13" rx="2" ry="2"></rect>
            <path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1"></path>
          </svg>
          <span>Copy Path</span>
        </button>
        <button class="btn-artifact-action btn-download-artifact" title="Download File">
          <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
            <path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"></path>
            <polyline points="7 10 12 15 17 10"></polyline>
            <line x1="12" y1="15" x2="12" y2="3"></line>
          </svg>
          <span>Download</span>
        </button>
      </div>
    `;

    // Copy Path
    const btnCopyPath = card.querySelector('.btn-copy-artifact-path');
    btnCopyPath.addEventListener('click', () => {
      navigator.clipboard.writeText(filePath).then(() => {
        btnCopyPath.classList.add('copied');
        btnCopyPath.querySelector('span').textContent = 'Copied!';
        setTimeout(() => {
          btnCopyPath.classList.remove('copied');
          btnCopyPath.querySelector('span').textContent = 'Copy Path';
        }, 1500);
      });
    });

    // Preview
    const btnPreview = card.querySelector('.btn-preview-artifact');
    btnPreview.addEventListener('click', () => {
      openFilePreviewModal(filename, filePath, content);
    });

    // Download
    const btnDownload = card.querySelector('.btn-download-artifact');
    btnDownload.addEventListener('click', () => {
      downloadFile(filename, content || `File: ${filePath}\nGenerated by AEGIS Intelligent Infrastructure.`);
    });

    return card;
  }

  function downloadFile(filename, content) {
    const blob = new Blob([content], { type: 'text/plain;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  /**
   * File Preview Lightbox Modal
   */
  function openFilePreviewModal(filename, filePath, content = '') {
    let modal = document.getElementById('aegis-preview-modal');
    if (!modal) {
      modal = document.createElement('div');
      modal.id = 'aegis-preview-modal';
      modal.className = 'aegis-modal-backdrop';
      modal.innerHTML = `
        <div class="aegis-modal-window">
          <div class="modal-header">
            <div class="modal-title-group">
              <span class="modal-file-icon">📄</span>
              <span class="modal-filename"></span>
            </div>
            <button class="btn-close-modal" title="Close Preview">
              <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5">
                <line x1="18" y1="6" x2="6" y2="18"></line>
                <line x1="6" y1="6" x2="18" y2="18"></line>
              </svg>
            </button>
          </div>
          <div class="modal-body">
            <div class="preview-meta-bar">
              <span class="preview-path-text"></span>
            </div>
            <pre class="preview-code-box"><code class="preview-code-content"></code></pre>
          </div>
        </div>
      `;
      document.body.appendChild(modal);

      modal.querySelector('.btn-close-modal').addEventListener('click', () => {
        modal.classList.remove('active');
      });
      modal.addEventListener('click', (e) => {
        if (e.target === modal) modal.classList.remove('active');
      });
    }

    modal.querySelector('.modal-filename').textContent = filename;
    modal.querySelector('.preview-path-text').textContent = filePath;

    const codeEl = modal.querySelector('.preview-code-content');
    const ext = filename.split('.').pop().toLowerCase();

    const displayContent = content || `// Artifact: ${filename}\n// Path: ${filePath}\n// Status: Verified in sovereign workspace.\n\nFile created and ready for inspection in workspace.`;
    codeEl.innerHTML = AegisMarkdown.highlightCode(displayContent, ext);

    modal.classList.add('active');
  }

  function escapeHtml(str) {
    return String(str || '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
  }

  // Export module to window
  window.AegisTools = {
    getToolSpec,
    createToolActivityCard,
    updateToolActivityCard,
    createFileArtifactCard,
    openFilePreviewModal
  };

})(window);
