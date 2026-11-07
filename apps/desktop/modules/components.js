/**
 * AEGIS Enterprise OS — Interactive Generative UI Components Engine
 * Module: modules/components.js
 * 
 * Provides interactive cards, forms, selection controls (dropdowns, radios, checkboxes,
 * segmented controls, date/time pickers), progress indicators, sortable tables,
 * and dynamic follow-up suggestion chips.
 */

(function (window) {
  'use strict';

  function escapeHtml(str) {
    return String(str || '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
  }

  /**
   * Dispatches an interaction payload back into the conversational loop
   */
  function submitUserInteraction(summaryText, payload) {
    const input = document.getElementById('chat-input');
    if (!input) return;

    const formatted = typeof payload === 'string' ? payload : (summaryText || JSON.stringify(payload));
    input.value = formatted;
    input.focus();

    // Auto-trigger send
    if (typeof window.AegisChat?.sendMessage === 'function') {
      window.AegisChat.sendMessage();
    } else {
      const sendBtn = document.getElementById('btn-send');
      if (sendBtn) sendBtn.click();
    }
  }

  /**
   * Main router for interactive blocks
   */
  function renderInteractiveComponent(containerEl, type, rawData) {
    if (!containerEl) return;
    let config = null;
    try {
      config = typeof rawData === 'object' ? rawData : JSON.parse(rawData);
    } catch (e) {
      containerEl.innerHTML = `<div class="comp-error">Invalid component configuration</div>`;
      return;
    }

    const compType = (type || config.component || config.type || 'card').toLowerCase();

    if (compType === 'form') {
      renderInteractiveForm(containerEl, config);
    } else if (compType === 'selection' || compType === 'select') {
      renderSelectionControl(containerEl, config);
    } else if (compType === 'progress' || compType === 'timeline') {
      renderProgressIndicator(containerEl, config);
    } else if (compType === 'table') {
      renderInteractiveTable(containerEl, config);
    } else {
      renderStructuredCard(containerEl, config);
    }
  }

  /* =========================================================================
     1. INTERACTIVE FORMS
     ========================================================================= */
  function renderInteractiveForm(container, config) {
    const title = config.title || 'Input Required';
    const description = config.description || '';
    const fields = config.fields || [];
    const submitLabel = config.submitLabel || 'Submit to AEGIS';

    container.className = 'aegis-interactive-card form-card';
    container.innerHTML = `
      <div class="interactive-card-header">
        <div class="interactive-icon form-icon">
          <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
            <path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"></path>
            <polyline points="14 2 14 8 20 8"></polyline>
            <line x1="16" y1="13" x2="8" y2="13"></line>
            <line x1="16" y1="17" x2="8" y2="17"></line>
            <polyline points="10 9 9 9 8 9"></polyline>
          </svg>
        </div>
        <div>
          <h4 class="interactive-title">${escapeHtml(title)}</h4>
          ${description ? `<p class="interactive-desc">${escapeHtml(description)}</p>` : ''}
        </div>
      </div>
      <form class="interactive-form-body">
        <div class="form-fields-stack"></div>
        <div class="form-actions-row">
          <button type="submit" class="btn-primary-form">
            <span>${escapeHtml(submitLabel)}</span>
            <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5">
              <line x1="5" y1="12" x2="19" y2="12"></line>
              <polyline points="12 5 19 12 12 19"></polyline>
            </svg>
          </button>
        </div>
      </form>
    `;

    const fieldsStack = container.querySelector('.form-fields-stack');
    fields.forEach(f => {
      const fieldId = `field-${f.name || Math.random().toString(36).substring(7)}`;
      const fieldRow = document.createElement('div');
      fieldRow.className = 'form-field-group';

      let inputHtml = '';
      const fType = (f.type || 'text').toLowerCase();

      if (fType === 'select') {
        const optionsHtml = (f.options || []).map(opt => {
          const val = typeof opt === 'object' ? opt.value : opt;
          const label = typeof opt === 'object' ? opt.label : opt;
          return `<option value="${escapeHtml(val)}">${escapeHtml(label)}</option>`;
        }).join('');
        inputHtml = `<select id="${fieldId}" name="${escapeHtml(f.name)}" class="form-input form-select" ${f.required ? 'required' : ''}>${optionsHtml}</select>`;
      } else if (fType === 'textarea') {
        inputHtml = `<textarea id="${fieldId}" name="${escapeHtml(f.name)}" class="form-input form-textarea" rows="3" placeholder="${escapeHtml(f.placeholder || '')}" ${f.required ? 'required' : ''}></textarea>`;
      } else if (fType === 'checkbox') {
        inputHtml = `
          <label class="form-checkbox-label">
            <input type="checkbox" id="${fieldId}" name="${escapeHtml(f.name)}" class="form-checkbox" ${f.checked ? 'checked' : ''}/>
            <span class="custom-chk"></span>
            <span class="chk-label">${escapeHtml(f.label || '')}</span>
          </label>
        `;
      } else {
        inputHtml = `<input type="${fType}" id="${fieldId}" name="${escapeHtml(f.name)}" class="form-input" placeholder="${escapeHtml(f.placeholder || '')}" value="${escapeHtml(f.value || '')}" ${f.required ? 'required' : ''}/>`;
      }

      if (fType !== 'checkbox') {
        fieldRow.innerHTML = `
          <label for="${fieldId}" class="form-label">${escapeHtml(f.label || f.name)} ${f.required ? '<span class="req-star">*</span>' : ''}</label>
          ${inputHtml}
          ${f.help ? `<span class="form-help-text">${escapeHtml(f.help)}</span>` : ''}
        `;
      } else {
        fieldRow.innerHTML = inputHtml;
      }

      fieldsStack.appendChild(fieldRow);
    });

    // Form submit
    const form = container.querySelector('.interactive-form-body');
    form.addEventListener('submit', (e) => {
      e.preventDefault();
      const formData = new FormData(form);
      const payload = {};
      fields.forEach(f => {
        if (f.type === 'checkbox') {
          payload[f.name] = form.querySelector(`[name="${f.name}"]`).checked;
        } else {
          payload[f.name] = formData.get(f.name);
        }
      });

      // Submit back into chat
      const summary = `Submitted Form [${title}]: ${JSON.stringify(payload)}`;
      submitUserInteraction(summary, payload);

      // Disable form to show completed
      container.classList.add('submitted');
      container.querySelector('.btn-primary-form').disabled = true;
      container.querySelector('.btn-primary-form').innerHTML = '<span>✓ Submitted</span>';
    });
  }

  /* =========================================================================
     2. SELECTION CONTROLS (Dropdowns, Radios, Segmented, Checkboxes)
     ========================================================================= */
  function renderSelectionControl(container, config) {
    const title = config.title || 'Choose an Option';
    const mode = (config.mode || 'segmented').toLowerCase(); // segmented, radio, checkbox, dropdown
    const options = config.options || [];

    container.className = 'aegis-interactive-card selection-card';
    container.innerHTML = `
      <div class="selection-card-header">
        <h4 class="selection-title">${escapeHtml(title)}</h4>
        <span class="selection-hint">${mode === 'checkbox' ? 'Multi-select' : 'Single-select'}</span>
      </div>
      <div class="selection-controls-body mode-${mode}"></div>
      <div class="selection-confirm-row">
        <button class="btn-confirm-selection" disabled>
          <span>Select an option</span>
        </button>
      </div>
    `;

    const body = container.querySelector('.selection-controls-body');
    const btnConfirm = container.querySelector('.btn-confirm-selection');
    let selectedValues = [];

    if (mode === 'segmented') {
      const segGroup = document.createElement('div');
      segGroup.className = 'segmented-control-group';

      options.forEach((opt, idx) => {
        const val = typeof opt === 'object' ? opt.value : opt;
        const label = typeof opt === 'object' ? opt.label : opt;
        const btn = document.createElement('button');
        btn.className = 'seg-btn';
        btn.textContent = label;
        btn.addEventListener('click', () => {
          segGroup.querySelectorAll('.seg-btn').forEach(b => b.classList.remove('active'));
          btn.classList.add('active');
          selectedValues = [val];
          btnConfirm.disabled = false;
          btnConfirm.innerHTML = `<span>Submit: <b>${escapeHtml(label)}</b></span>`;
        });
        segGroup.appendChild(btn);
      });
      body.appendChild(segGroup);
    } else if (mode === 'radio' || mode === 'checkbox') {
      const list = document.createElement('div');
      list.className = 'choice-list-group';

      options.forEach((opt, idx) => {
        const val = typeof opt === 'object' ? opt.value : opt;
        const label = typeof opt === 'object' ? opt.label : opt;
        const desc = typeof opt === 'object' ? opt.description : '';

        const item = document.createElement('div');
        item.className = 'choice-item';
        item.innerHTML = `
          <div class="choice-indicator ${mode}"></div>
          <div class="choice-content">
            <span class="choice-title">${escapeHtml(label)}</span>
            ${desc ? `<span class="choice-desc">${escapeHtml(desc)}</span>` : ''}
          </div>
        `;

        item.addEventListener('click', () => {
          if (mode === 'radio') {
            list.querySelectorAll('.choice-item').forEach(it => it.classList.remove('active'));
            item.classList.add('active');
            selectedValues = [val];
            btnConfirm.disabled = false;
            btnConfirm.innerHTML = `<span>Confirm Selection: <b>${escapeHtml(label)}</b></span>`;
          } else {
            item.classList.toggle('active');
            if (item.classList.contains('active')) {
              selectedValues.push(val);
            } else {
              selectedValues = selectedValues.filter(v => v !== val);
            }
            btnConfirm.disabled = selectedValues.length === 0;
            btnConfirm.innerHTML = `<span>Confirm (${selectedValues.length} selected)</span>`;
          }
        });

        list.appendChild(item);
      });
      body.appendChild(list);
    } else if (mode === 'dropdown') {
      const select = document.createElement('select');
      select.className = 'form-input form-select';
      select.innerHTML = '<option value="" disabled selected>-- Select an option --</option>';
      options.forEach(opt => {
        const val = typeof opt === 'object' ? opt.value : opt;
        const label = typeof opt === 'object' ? opt.label : opt;
        select.innerHTML += `<option value="${escapeHtml(val)}">${escapeHtml(label)}</option>`;
      });
      select.addEventListener('change', () => {
        selectedValues = [select.value];
        btnConfirm.disabled = !select.value;
        btnConfirm.innerHTML = `<span>Confirm: <b>${escapeHtml(select.options[select.selectedIndex].text)}</b></span>`;
      });
      body.appendChild(select);
    }

    btnConfirm.addEventListener('click', () => {
      const summary = `Selected [${title}]: ${selectedValues.join(', ')}`;
      submitUserInteraction(summary, selectedValues.length === 1 ? selectedValues[0] : selectedValues);
      btnConfirm.disabled = true;
      btnConfirm.innerHTML = '<span>✓ Confirmed</span>';
    });
  }

  /* =========================================================================
     3. PROGRESS INDICATORS & TIMELINES
     ========================================================================= */
  function renderProgressIndicator(container, config) {
    const title = config.title || 'Task Progress';
    const percent = Math.min(100, Math.max(0, config.percent !== undefined ? config.percent : (config.value || 0)));
    const statusText = config.status || `${percent}% completed`;
    const steps = config.steps || [];

    container.className = 'aegis-interactive-card progress-card';
    let stepsHtml = '';

    if (steps.length > 0) {
      stepsHtml = '<div class="progress-timeline-steps">';
      steps.forEach((s, idx) => {
        const isDone = s.completed || s.status === 'completed';
        const isCurrent = s.active || s.status === 'running';
        stepsHtml += `
          <div class="timeline-step-item ${isDone ? 'done' : (isCurrent ? 'current' : 'pending')}">
            <div class="step-indicator">
              ${isDone ? '✓' : idx + 1}
            </div>
            <div class="step-info">
              <span class="step-title">${escapeHtml(s.title || s.label || s)}</span>
              ${s.description ? `<span class="step-sub">${escapeHtml(s.description)}</span>` : ''}
            </div>
          </div>
        `;
      });
      stepsHtml += '</div>';
    }

    container.innerHTML = `
      <div class="progress-card-header">
        <div>
          <h4 class="progress-title">${escapeHtml(title)}</h4>
          <span class="progress-sub">${escapeHtml(statusText)}</span>
        </div>
        <div class="progress-percent-badge">${percent}%</div>
      </div>
      <div class="progress-bar-track">
        <div class="progress-bar-fill" style="width: ${percent}%;"></div>
      </div>
      ${stepsHtml}
    `;
  }

  /* =========================================================================
     4. INTERACTIVE TABLES (Sort, Filter, Export)
     ========================================================================= */
  function renderInteractiveTable(container, config) {
    const title = config.title || 'Dataset Table';
    const columns = config.columns || [];
    let rows = config.rows || config.data || [];

    container.className = 'aegis-interactive-card table-card';
    container.innerHTML = `
      <div class="table-card-header">
        <div>
          <h4 class="interactive-title">${escapeHtml(title)}</h4>
          <span class="table-count-label">${rows.length} rows</span>
        </div>
        <div class="table-tools-row">
          <input type="text" class="table-filter-input" placeholder="Filter rows..."/>
          <button class="btn-export-csv" title="Download CSV">
            <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
              <path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"></path>
              <polyline points="7 10 12 15 17 10"></polyline>
              <line x1="12" y1="15" x2="12" y2="3"></line>
            </svg>
            <span>CSV</span>
          </button>
        </div>
      </div>
      <div class="interactive-table-scroll">
        <table class="aegis-table sortable-table">
          <thead>
            <tr>
              ${columns.map((col, idx) => `
                <th data-col-idx="${idx}" class="sortable-th">
                  <span>${escapeHtml(typeof col === 'object' ? col.label || col.name : col)}</span>
                  <span class="sort-ico">↕</span>
                </th>
              `).join('')}
            </tr>
          </thead>
          <tbody></tbody>
        </table>
      </div>
    `;

    const tbody = container.querySelector('tbody');
    const filterInput = container.querySelector('.table-filter-input');
    const btnCsv = container.querySelector('.btn-export-csv');

    let currentSortCol = null;
    let currentSortAsc = true;

    function renderRows(filtered) {
      tbody.innerHTML = '';
      if (filtered.length === 0) {
        tbody.innerHTML = `<tr><td colspan="${columns.length}" style="text-align:center; color:#717a8c; padding:20px;">No matching rows</td></tr>`;
        return;
      }
      filtered.forEach(r => {
        const tr = document.createElement('tr');
        columns.forEach(col => {
          const key = typeof col === 'object' ? col.name : col;
          const val = Array.isArray(r) ? r[columns.indexOf(col)] : (r[key] !== undefined ? r[key] : '');
          tr.innerHTML += `<td>${escapeHtml(val)}</td>`;
        });
        tbody.appendChild(tr);
      });
    }

    renderRows(rows);

    // Filter
    filterInput.addEventListener('input', (e) => {
      const q = e.target.value.toLowerCase();
      const filtered = rows.filter(r => {
        const text = Object.values(r).join(' ').toLowerCase();
        return text.includes(q);
      });
      renderRows(filtered);
    });

    // Sort
    container.querySelectorAll('.sortable-th').forEach(th => {
      th.addEventListener('click', () => {
        const idx = parseInt(th.getAttribute('data-col-idx'), 10);
        if (currentSortCol === idx) {
          currentSortAsc = !currentSortAsc;
        } else {
          currentSortCol = idx;
          currentSortAsc = true;
        }

        container.querySelectorAll('.sortable-th .sort-ico').forEach(ico => ico.textContent = '↕');
        th.querySelector('.sort-ico').textContent = currentSortAsc ? '↑' : '↓';

        const key = typeof columns[idx] === 'object' ? columns[idx].name : columns[idx];
        rows.sort((a, b) => {
          const valA = Array.isArray(a) ? a[idx] : a[key];
          const valB = Array.isArray(b) ? b[idx] : b[key];
          if (valA < valB) return currentSortAsc ? -1 : 1;
          if (valA > valB) return currentSortAsc ? 1 : -1;
          return 0;
        });

        renderRows(rows);
      });
    });

    // CSV Download
    btnCsv.addEventListener('click', () => {
      const colHeaders = columns.map(c => typeof c === 'object' ? c.label || c.name : c);
      let csv = colHeaders.join(',') + '\n';
      rows.forEach(r => {
        const line = columns.map(c => {
          const key = typeof c === 'object' ? c.name : c;
          const val = Array.isArray(r) ? r[columns.indexOf(c)] : r[key];
          return `"${String(val || '').replace(/"/g, '""')}"`;
        }).join(',');
        csv += line + '\n';
      });

      const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `${title.toLowerCase().replace(/\s+/g, '_')}.csv`;
      a.click();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
    });
  }

  /* =========================================================================
     5. STRUCTURED CARDS (Project, Task, Source, Agent)
     ========================================================================= */
  function renderStructuredCard(container, config) {
    const title = config.title || 'Enterprise Card';
    const subtitle = config.subtitle || config.category || '';
    const description = config.description || '';
    const attributes = config.attributes || config.meta || {};
    const actions = config.actions || [];

    container.className = 'aegis-interactive-card generic-card';
    let attrHtml = '';
    const keys = Object.keys(attributes);
    if (keys.length > 0) {
      attrHtml = '<div class="card-attrs-grid">';
      keys.forEach(k => {
        attrHtml += `
          <div class="card-attr-item">
            <span class="attr-key">${escapeHtml(k)}</span>
            <span class="attr-val">${escapeHtml(attributes[k])}</span>
          </div>
        `;
      });
      attrHtml += '</div>';
    }

    let actionsHtml = '';
    if (actions.length > 0) {
      actionsHtml = '<div class="card-actions-bar">';
      actions.forEach(act => {
        const actLabel = typeof act === 'object' ? act.label : act;
        const actVal = typeof act === 'object' ? act.action || act.value : act;
        actionsHtml += `<button class="btn-card-action" data-action="${escapeHtml(actVal)}">${escapeHtml(actLabel)}</button>`;
      });
      actionsHtml += '</div>';
    }

    container.innerHTML = `
      <div class="interactive-card-header">
        <div>
          ${subtitle ? `<span class="card-sub-badge">${escapeHtml(subtitle)}</span>` : ''}
          <h4 class="interactive-title">${escapeHtml(title)}</h4>
        </div>
      </div>
      ${description ? `<p class="interactive-desc">${escapeHtml(description)}</p>` : ''}
      ${attrHtml}
      ${actionsHtml}
    `;

    // Hook actions
    container.querySelectorAll('.btn-card-action').forEach(btn => {
      btn.addEventListener('click', () => {
        const action = btn.getAttribute('data-action');
        submitUserInteraction(`Action: ${btn.textContent.trim()}`, action);
      });
    });
  }

  /* =========================================================================
     6. DYNAMIC FOLLOW-UP SUGGESTIONS
     ========================================================================= */
  function renderFollowUpSuggestions(container, suggestions = []) {
    if (!container) return;
    container.innerHTML = '';
    if (!suggestions || suggestions.length === 0) return;

    const wrap = document.createElement('div');
    wrap.className = 'aegis-followup-suggestions-wrap';

    suggestions.forEach(s => {
      const chip = document.createElement('button');
      chip.className = 'followup-chip';
      chip.innerHTML = `
        <svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
          <circle cx="12" cy="12" r="10"></circle>
          <polyline points="12 16 16 12 12 8"></polyline>
          <line x1="8" y1="12" x2="16" y2="12"></line>
        </svg>
        <span>${escapeHtml(s)}</span>
      `;
      chip.addEventListener('click', () => {
        const input = document.getElementById('chat-input');
        if (input) {
          input.value = s;
          input.focus();
          const sendBtn = document.getElementById('btn-send');
          if (sendBtn) sendBtn.click();
        }
      });
      wrap.appendChild(chip);
    });

    container.appendChild(wrap);
  }

  // Export module to window
  window.AegisComponents = {
    renderInteractiveComponent,
    renderInteractiveForm,
    renderSelectionControl,
    renderProgressIndicator,
    renderInteractiveTable,
    renderStructuredCard,
    renderFollowUpSuggestions,
    submitUserInteraction
  };

})(window);
