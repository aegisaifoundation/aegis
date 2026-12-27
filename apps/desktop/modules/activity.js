/**
 * AEGIS Enterprise OS — Agent Live Actions Activity Timeline Engine
 * Module: modules/activity.js
 * 
 * Manages the real-time agent execution timeline, captures actual SSE runtime events,
 * tracks step durations, and presents transparent, clean activity visualization.
 */

(function (window) {
  'use strict';

  function escapeHtml(str) {
    return String(str || '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
  }

  class AgentActivityManager {
    constructor() {
      this.steps = [];
      this.startTime = null;
      this.timerInterval = null;
      this.totalDurationMs = 0;
      this.isExecuting = false;
      this.currentToolStep = null;
    }

    reset() {
      if (this.timerInterval) clearInterval(this.timerInterval);
      this.steps = [];
      this.startTime = null;
      this.totalDurationMs = 0;
      this.isExecuting = false;
      this.currentToolStep = null;
      this.render();
    }

    startExecution(userInput) {
      this.reset();
      this.isExecuting = true;
      this.startTime = Date.now();

      this.addStep({
        id: 'step-req',
        label: 'Received user request',
        detail: userInput ? `"${userInput.length > 50 ? userInput.slice(0, 47) + '...' : userInput}"` : '',
        status: 'completed',
        timestamp: Date.now()
      });

      this.addStep({
        id: 'step-plan',
        label: 'Planning & analyzing request',
        detail: 'Evaluating available capabilities & workspace state',
        status: 'running',
        timestamp: Date.now()
      });

      this.startDurationTimer();
      this.render();
    }

    onThinkingStarted() {
      const planStep = this.steps.find(s => s.id === 'step-plan');
      if (planStep && planStep.status !== 'completed') {
        planStep.status = 'running';
      }
      this.render();
    }

    onThinkingFinished() {
      const planStep = this.steps.find(s => s.id === 'step-plan');
      if (planStep) {
        planStep.status = 'completed';
      }
      this.render();
    }

    onToolStarted(toolName, input) {
      // Complete planning step if not already done
      const planStep = this.steps.find(s => s.id === 'step-plan');
      if (planStep) planStep.status = 'completed';

      let inputSummary = '';
      if (input) {
        if (typeof input === 'object') {
          const action = input.action || '';
          const target = input.path || input.filePath || input.command || input.query || '';
          inputSummary = action ? `${action} ${target ? '(' + target + ')' : ''}` : JSON.stringify(input);
        } else {
          inputSummary = String(input);
        }
      }

      const step = {
        id: `step-tool-${Date.now()}-${this.steps.length}`,
        label: `Executing ${toolName}`,
        detail: inputSummary,
        toolName,
        status: 'running',
        startTime: Date.now(),
        timestamp: Date.now()
      };

      this.steps.push(step);
      this.currentToolStep = step;
      this.render();
    }

    onToolFinished(toolName, output, failed = false) {
      const step = this.currentToolStep || this.steps.slice().reverse().find(s => s.toolName === toolName && s.status === 'running');
      if (step) {
        step.status = failed ? 'failed' : 'completed';
        const dur = Date.now() - (step.startTime || Date.now());
        step.duration = dur;
        if (output) {
          const cleanOutput = String(output).replace(/[\r\n]+/g, ' ').slice(0, 80);
          step.resultSummary = cleanOutput;
        }
      }
      this.currentToolStep = null;
      this.render();
    }

    onRuntimeError(err) {
      this.addStep({
        id: `step-err-${Date.now()}`,
        label: 'Runtime exception encountered',
        detail: String(err),
        status: 'failed',
        timestamp: Date.now()
      });
      this.completeExecution('failed');
    }

    completeExecution(outcome = 'completed') {
      if (!this.isExecuting) return;
      if (this.timerInterval) clearInterval(this.timerInterval);
      this.isExecuting = false;
      this.totalDurationMs = Date.now() - (this.startTime || Date.now());

      // Close each step once, preserving errors and interruptions.
      this.steps.forEach(s => {
        if (s.status === 'running') s.status = outcome === 'completed' ? 'completed' : 'failed';
      });

      this.addStep({
        id: 'step-idle',
        label: 'Ready for next instruction',
        detail: outcome === 'cancelled' ? 'Stop requested' : outcome === 'failed' ? 'Request failed' : 'Turn completed successfully',
        status: 'idle',
        timestamp: Date.now()
      });

      this.render();
    }

    addStep(step) {
      this.steps.push(step);
    }

    startDurationTimer() {
      const timerEl = document.getElementById('activity-duration-timer');
      if (this.timerInterval) clearInterval(this.timerInterval);

      this.timerInterval = setInterval(() => {
        if (!this.isExecuting) {
          clearInterval(this.timerInterval);
          return;
        }
        const elapsed = (Date.now() - this.startTime) / 1000;
        if (timerEl) {
          timerEl.textContent = `${elapsed.toFixed(1)}s`;
        }
      }, 100);
    }

    render() {
      const logContainer = document.getElementById('activity-log');
      const counterEl = document.getElementById('activity-count-badge');
      const statusBullet = document.querySelector('.activity-bullet');

      if (counterEl) {
        const completedCount = this.steps.filter(s => s.status === 'completed').length;
        counterEl.textContent = `${completedCount} action${completedCount === 1 ? '' : 's'}`;
      }

      if (statusBullet) {
        if (this.isExecuting) {
          statusBullet.className = 'activity-bullet busy anim-pulse';
        } else {
          statusBullet.className = 'activity-bullet';
        }
      }

      if (!logContainer) return;
      logContainer.innerHTML = '';

      if (this.steps.length === 0) {
        logContainer.innerHTML = `<div class="activity-empty-state">No agent actions recorded in this turn.</div>`;
        return;
      }

      const timeline = document.createElement('div');
      timeline.className = 'aegis-timeline-list';

      this.steps.forEach(s => {
        const row = document.createElement('div');
        row.className = `timeline-node status-${s.status}`;

        let icon = '';
        if (s.status === 'completed') {
          icon = `<span class="t-ico completed">✓</span>`;
        } else if (s.status === 'running') {
          icon = `<span class="t-ico running"><span class="t-spinner"></span></span>`;
        } else if (s.status === 'failed') {
          icon = `<span class="t-ico failed">✕</span>`;
        } else {
          icon = `<span class="t-ico idle">●</span>`;
        }

        const durBadge = s.duration ? `<span class="t-dur">${s.duration < 1000 ? s.duration + 'ms' : (s.duration / 1000).toFixed(1) + 's'}</span>` : '';

        row.innerHTML = `
          <div class="timeline-left">
            ${icon}
            <div class="timeline-line"></div>
          </div>
          <div class="timeline-right">
            <div class="timeline-header-row">
              <span class="timeline-step-label">${escapeHtml(s.label)}</span>
              ${durBadge}
            </div>
            ${s.detail ? `<div class="timeline-step-detail">${escapeHtml(s.detail)}</div>` : ''}
            ${s.resultSummary ? `<div class="timeline-step-result">${escapeHtml(s.resultSummary)}</div>` : ''}
          </div>
        `;

        timeline.appendChild(row);
      });

      logContainer.appendChild(timeline);

      // Auto scroll timeline to latest
      const body = document.getElementById('activity-body');
      if (body) body.scrollTop = body.scrollHeight;
    }
  }

  // Singleton instance
  window.AegisActivity = new AgentActivityManager();

})(window);
