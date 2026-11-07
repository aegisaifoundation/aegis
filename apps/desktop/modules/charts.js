/**
 * AEGIS Enterprise OS — Interactive Charting Engine
 * Module: modules/charts.js
 * 
 * Provides pure SVG lightweight interactive charts (Bar, Line, Area, Pie, Donut, Scatter)
 * with hover tooltips, responsive resizing, theme-aware palettes, and data export.
 */

(function (window) {
  'use strict';

  const THEME_COLORS = [
    '#3b82f6', // AEGIS blue
    '#22c55e', // Emerald green
    '#f59e0b', // Amber
    '#8b5cf6', // Violet
    '#06b6d4', // Cyan
    '#ec4899', // Pink
    '#f97316', // Orange
    '#64748b'  // Slate
  ];

  function getTooltipEl() {
    let tooltip = document.getElementById('aegis-chart-tooltip');
    if (!tooltip) {
      tooltip = document.createElement('div');
      tooltip.id = 'aegis-chart-tooltip';
      tooltip.className = 'aegis-chart-tooltip';
      document.body.appendChild(tooltip);
    }
    return tooltip;
  }

  function showTooltip(e, content) {
    const tooltip = getTooltipEl();
    tooltip.innerHTML = content;
    tooltip.style.display = 'block';
    const x = e.clientX + 12;
    const y = e.clientY - 10;
    tooltip.style.left = `${x}px`;
    tooltip.style.top = `${y}px`;
  }

  function hideTooltip() {
    const tooltip = getTooltipEl();
    tooltip.style.display = 'none';
  }

  /**
   * Safe JSON parse helper for chart definitions
   */
  function parseChartData(raw) {
    if (typeof raw === 'object' && raw !== null) return raw;
    try {
      return JSON.parse(raw);
    } catch (e) {
      // Basic repair
      return null;
    }
  }

  /**
   * Main render function that inspects chart configuration and builds the SVG chart
   */
  function renderChart(containerEl, config) {
    if (!containerEl) return;
    const data = parseChartData(config);
    if (!data) {
      containerEl.innerHTML = `<div class="chart-error">Invalid chart data specification</div>`;
      return;
    }

    const type = (data.type || 'bar').toLowerCase();
    const title = data.title || 'Chart';
    const description = data.description || '';

    // Wrapper structure
    containerEl.className = 'aegis-chart-card';
    containerEl.innerHTML = `
      <div class="chart-card-header">
        <div class="chart-card-title-group">
          <div class="chart-card-icon">
            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
              <line x1="18" y1="20" x2="18" y2="10"></line>
              <line x1="12" y1="20" x2="12" y2="4"></line>
              <line x1="6" y1="20" x2="6" y2="14"></line>
            </svg>
          </div>
          <div>
            <h4 class="chart-card-title">${data.title ? escapeHtml(data.title) : 'Analytics Chart'}</h4>
            ${description ? `<p class="chart-card-desc">${escapeHtml(description)}</p>` : ''}
          </div>
        </div>
        <div class="chart-card-actions">
          <button class="btn-chart-action btn-copy-chart-data" title="Copy Raw Data">
            <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
              <rect x="9" y="9" width="13" height="13" rx="2" ry="2"></rect>
              <path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1"></path>
            </svg>
            <span>Copy</span>
          </button>
        </div>
      </div>
      <div class="chart-viewport-box">
        <div class="chart-svg-wrap"></div>
      </div>
      <div class="chart-legend-box"></div>
    `;

    const svgWrap = containerEl.querySelector('.chart-svg-wrap');
    const legendBox = containerEl.querySelector('.chart-legend-box');

    // Hook copy button
    const btnCopy = containerEl.querySelector('.btn-copy-chart-data');
    btnCopy.addEventListener('click', () => {
      navigator.clipboard.writeText(JSON.stringify(data, null, 2)).then(() => {
        btnCopy.classList.add('copied');
        btnCopy.querySelector('span').textContent = 'Copied!';
        setTimeout(() => {
          btnCopy.classList.remove('copied');
          btnCopy.querySelector('span').textContent = 'Copy';
        }, 1500);
      });
    });

    const draw = () => {
      const width = svgWrap.clientWidth || 580;
      const height = Math.max(260, Math.min(360, width * 0.45));

      if (type === 'bar') {
        renderBarChart(svgWrap, legendBox, data, width, height);
      } else if (type === 'line') {
        renderLineChart(svgWrap, legendBox, data, width, height, false);
      } else if (type === 'area') {
        renderLineChart(svgWrap, legendBox, data, width, height, true);
      } else if (type === 'pie' || type === 'donut') {
        renderPieChart(svgWrap, legendBox, data, width, height, type === 'donut');
      } else if (type === 'scatter') {
        renderScatterChart(svgWrap, legendBox, data, width, height);
      } else {
        renderBarChart(svgWrap, legendBox, data, width, height);
      }
    };

    draw();

    // Responsive redraw
    if (window.ResizeObserver) {
      const ro = new ResizeObserver(() => {
        draw();
      });
      ro.observe(containerEl);
    }
  }

  function escapeHtml(str) {
    return String(str || '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
  }

  /* =========================================================================
     BAR CHART
     ========================================================================= */
  function renderBarChart(container, legendEl, data, width, height) {
    const margin = { top: 20, right: 20, bottom: 40, left: 50 };
    const chartW = width - margin.left - margin.right;
    const chartH = height - margin.top - margin.bottom;

    const labels = data.labels || [];
    const datasets = data.datasets || (data.values ? [{ label: data.title || 'Value', data: data.values }] : []);
    if (labels.length === 0 || datasets.length === 0) {
      container.innerHTML = '<div class="chart-empty">No data to display</div>';
      return;
    }

    // Determine max value
    let maxVal = 0;
    datasets.forEach(ds => {
      ds.data.forEach(v => {
        if (v > maxVal) maxVal = v;
      });
    });
    if (maxVal === 0) maxVal = 10;
    maxVal = Math.ceil(maxVal * 1.15); // Add headroom

    // Build SVG
    let svg = `<svg width="100%" height="${height}" viewBox="0 0 ${width} ${height}" class="aegis-chart-svg">`;

    // Grid lines & Y-axis labels
    const ticks = 4;
    for (let i = 0; i <= ticks; i++) {
      const yVal = Math.round((maxVal / ticks) * i);
      const yPos = margin.top + chartH - (chartH / ticks) * i;
      svg += `
        <line x1="${margin.left}" y1="${yPos}" x2="${width - margin.right}" y2="${yPos}" stroke="#232730" stroke-width="1" stroke-dasharray="3,3" />
        <text x="${margin.left - 10}" y="${yPos + 4}" fill="#717a8c" font-size="11" text-anchor="end">${yVal}</text>
      `;
    }

    // Bars
    const groupW = chartW / labels.length;
    const numSeries = datasets.length;
    const barPadding = 0.2;
    const barW = Math.max(6, (groupW * (1 - barPadding)) / numSeries);

    labels.forEach((label, gIdx) => {
      const groupX = margin.left + gIdx * groupW + (groupW * barPadding) / 2;

      datasets.forEach((ds, sIdx) => {
        const val = ds.data[gIdx] || 0;
        const barH = (val / maxVal) * chartH;
        const x = groupX + sIdx * barW;
        const y = margin.top + chartH - barH;
        const color = ds.color || THEME_COLORS[sIdx % THEME_COLORS.length];

        svg += `
          <rect class="chart-bar" x="${x}" y="${y}" width="${barW - 2}" height="${barH}" rx="3" fill="${color}"
            data-label="${escapeHtml(label)}" data-series="${escapeHtml(ds.label || '')}" data-val="${val}">
          </rect>
        `;
      });

      // X-axis label
      const labelX = groupX + (barW * numSeries) / 2;
      const labelY = height - margin.bottom + 20;
      svg += `<text x="${labelX}" y="${labelY}" fill="#94a3b8" font-size="11" text-anchor="middle">${escapeHtml(label)}</text>`;
    });

    svg += '</svg>';
    container.innerHTML = svg;

    // Attach tooltips
    container.querySelectorAll('.chart-bar').forEach(bar => {
      bar.addEventListener('mousemove', (e) => {
        const label = bar.getAttribute('data-label');
        const series = bar.getAttribute('data-series');
        const val = bar.getAttribute('data-val');
        showTooltip(e, `
          <div class="tt-header">${label}</div>
          <div class="tt-row">
            <span class="tt-dot" style="background:${bar.getAttribute('fill')}"></span>
            <span class="tt-label">${series ? series + ':' : ''}</span>
            <span class="tt-val">${val}</span>
          </div>
        `);
      });
      bar.addEventListener('mouseleave', hideTooltip);
    });

    // Render legend
    renderLegend(legendEl, datasets);
  }

  /* =========================================================================
     LINE / AREA CHART
     ========================================================================= */
  function renderLineChart(container, legendEl, data, width, height, isArea = false) {
    const margin = { top: 20, right: 20, bottom: 40, left: 50 };
    const chartW = width - margin.left - margin.right;
    const chartH = height - margin.top - margin.bottom;

    const labels = data.labels || [];
    const datasets = data.datasets || (data.values ? [{ label: data.title || 'Value', data: data.values }] : []);
    if (labels.length === 0 || datasets.length === 0) {
      container.innerHTML = '<div class="chart-empty">No data to display</div>';
      return;
    }

    let maxVal = 0;
    datasets.forEach(ds => {
      ds.data.forEach(v => {
        if (v > maxVal) maxVal = v;
      });
    });
    if (maxVal === 0) maxVal = 10;
    maxVal = Math.ceil(maxVal * 1.15);

    let svg = `<svg width="100%" height="${height}" viewBox="0 0 ${width} ${height}" class="aegis-chart-svg">`;

    // Defs for area gradients
    svg += '<defs>';
    datasets.forEach((ds, sIdx) => {
      const color = ds.color || THEME_COLORS[sIdx % THEME_COLORS.length];
      svg += `
        <linearGradient id="grad-${sIdx}" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stop-color="${color}" stop-opacity="0.35"/>
          <stop offset="100%" stop-color="${color}" stop-opacity="0.02"/>
        </linearGradient>
      `;
    });
    svg += '</defs>';

    // Grid lines
    const ticks = 4;
    for (let i = 0; i <= ticks; i++) {
      const yVal = Math.round((maxVal / ticks) * i);
      const yPos = margin.top + chartH - (chartH / ticks) * i;
      svg += `
        <line x1="${margin.left}" y1="${yPos}" x2="${width - margin.right}" y2="${yPos}" stroke="#232730" stroke-width="1" stroke-dasharray="3,3" />
        <text x="${margin.left - 10}" y="${yPos + 4}" fill="#717a8c" font-size="11" text-anchor="end">${yVal}</text>
      `;
    }

    // Points and paths
    const stepX = chartW / Math.max(1, labels.length - 1);

    datasets.forEach((ds, sIdx) => {
      const color = ds.color || THEME_COLORS[sIdx % THEME_COLORS.length];
      const pts = ds.data.map((val, idx) => {
        const x = margin.left + idx * stepX;
        const y = margin.top + chartH - (val / maxVal) * chartH;
        return { x, y, val, label: labels[idx] };
      });

      // Line path
      const pathStr = pts.reduce((acc, pt, i) => `${acc} ${i === 0 ? 'M' : 'L'} ${pt.x} ${pt.y}`, '');

      // Area path
      if (isArea) {
        const areaStr = `${pathStr} L ${pts[pts.length - 1].x} ${margin.top + chartH} L ${pts[0].x} ${margin.top + chartH} Z`;
        svg += `<path d="${areaStr}" fill="url(#grad-${sIdx})" />`;
      }

      svg += `<path d="${pathStr}" fill="none" stroke="${color}" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round" />`;

      // Circles for data points
      pts.forEach(pt => {
        svg += `
          <circle class="chart-point" cx="${pt.x}" cy="${pt.y}" r="4" fill="${color}" stroke="#0f1115" stroke-width="2"
            data-label="${escapeHtml(pt.label)}" data-series="${escapeHtml(ds.label || '')}" data-val="${pt.val}">
          </circle>
        `;
      });
    });

    // X-axis labels
    labels.forEach((label, idx) => {
      const x = margin.left + idx * stepX;
      const y = height - margin.bottom + 20;
      svg += `<text x="${x}" y="${y}" fill="#94a3b8" font-size="11" text-anchor="middle">${escapeHtml(label)}</text>`;
    });

    svg += '</svg>';
    container.innerHTML = svg;

    // Attach tooltips
    container.querySelectorAll('.chart-point').forEach(pt => {
      pt.addEventListener('mousemove', (e) => {
        const label = pt.getAttribute('data-label');
        const series = pt.getAttribute('data-series');
        const val = pt.getAttribute('data-val');
        showTooltip(e, `
          <div class="tt-header">${label}</div>
          <div class="tt-row">
            <span class="tt-dot" style="background:${pt.getAttribute('fill')}"></span>
            <span class="tt-label">${series ? series + ':' : ''}</span>
            <span class="tt-val">${val}</span>
          </div>
        `);
      });
      pt.addEventListener('mouseleave', hideTooltip);
    });

    renderLegend(legendEl, datasets);
  }

  /* =========================================================================
     PIE / DONUT CHART
     ========================================================================= */
  function renderPieChart(container, legendEl, data, width, height, isDonut = false) {
    const labels = data.labels || [];
    const values = data.values || (data.datasets && data.datasets[0] ? data.datasets[0].data : []);
    if (labels.length === 0 || values.length === 0) {
      container.innerHTML = '<div class="chart-empty">No data to display</div>';
      return;
    }

    const total = values.reduce((sum, v) => sum + v, 0);
    if (total === 0) return;

    const centerX = width / 2;
    const centerY = height / 2;
    const radius = Math.min(centerX, centerY) - 24;
    const innerRadius = isDonut ? radius * 0.6 : 0;

    let svg = `<svg width="100%" height="${height}" viewBox="0 0 ${width} ${height}" class="aegis-chart-svg">`;

    let startAngle = -Math.PI / 2;

    values.forEach((val, i) => {
      const sliceAngle = (val / total) * 2 * Math.PI;
      const endAngle = startAngle + sliceAngle;
      const color = THEME_COLORS[i % THEME_COLORS.length];
      const pct = ((val / total) * 100).toFixed(1);

      const x1 = centerX + radius * Math.cos(startAngle);
      const y1 = centerY + radius * Math.sin(startAngle);
      const x2 = centerX + radius * Math.cos(endAngle);
      const y2 = centerY + radius * Math.sin(endAngle);

      const largeArc = sliceAngle > Math.PI ? 1 : 0;

      let d = '';
      if (isDonut) {
        const ix1 = centerX + innerRadius * Math.cos(endAngle);
        const iy1 = centerY + innerRadius * Math.sin(endAngle);
        const ix2 = centerX + innerRadius * Math.cos(startAngle);
        const iy2 = centerY + innerRadius * Math.sin(startAngle);
        d = `M ${x1} ${y1} A ${radius} ${radius} 0 ${largeArc} 1 ${x2} ${y2} L ${ix1} ${iy1} A ${innerRadius} ${innerRadius} 0 ${largeArc} 0 ${ix2} ${iy2} Z`;
      } else {
        d = `M ${centerX} ${centerY} L ${x1} ${y1} A ${radius} ${radius} 0 ${largeArc} 1 ${x2} ${y2} Z`;
      }

      svg += `
        <path class="chart-slice" d="${d}" fill="${color}" stroke="#0f1115" stroke-width="2"
          data-label="${escapeHtml(labels[i])}" data-val="${val}" data-pct="${pct}%">
        </path>
      `;

      startAngle = endAngle;
    });

    if (isDonut) {
      svg += `
        <circle cx="${centerX}" cy="${centerY}" r="${innerRadius - 2}" fill="#111317" />
        <text x="${centerX}" y="${centerY - 4}" fill="#717a8c" font-size="11" font-weight="600" text-anchor="middle">TOTAL</text>
        <text x="${centerX}" y="${centerY + 16}" fill="#f1f5f9" font-size="16" font-weight="700" text-anchor="middle">${total}</text>
      `;
    }

    svg += '</svg>';
    container.innerHTML = svg;

    // Attach tooltips
    container.querySelectorAll('.chart-slice').forEach(slice => {
      slice.addEventListener('mousemove', (e) => {
        const label = slice.getAttribute('data-label');
        const val = slice.getAttribute('data-val');
        const pct = slice.getAttribute('data-pct');
        showTooltip(e, `
          <div class="tt-header">${label}</div>
          <div class="tt-row">
            <span class="tt-dot" style="background:${slice.getAttribute('fill')}"></span>
            <span class="tt-val">${val} (${pct})</span>
          </div>
        `);
      });
      slice.addEventListener('mouseleave', hideTooltip);
    });

    // Pie Legend
    const legendItems = labels.map((l, i) => ({
      label: `${l} (${((values[i] / total) * 100).toFixed(0)}%)`,
      color: THEME_COLORS[i % THEME_COLORS.length]
    }));
    renderLegend(legendEl, legendItems);
  }

  /* =========================================================================
     SCATTER PLOT
     ========================================================================= */
  function renderScatterChart(container, legendEl, data, width, height) {
    const margin = { top: 20, right: 20, bottom: 40, left: 50 };
    const chartW = width - margin.left - margin.right;
    const chartH = height - margin.top - margin.bottom;

    const points = data.points || [];
    if (points.length === 0) {
      container.innerHTML = '<div class="chart-empty">No scatter points to display</div>';
      return;
    }

    let maxX = 0, maxY = 0;
    points.forEach(p => {
      if (p.x > maxX) maxX = p.x;
      if (p.y > maxY) maxY = p.y;
    });
    if (maxX === 0) maxX = 10;
    if (maxY === 0) maxY = 10;
    maxX = Math.ceil(maxX * 1.15);
    maxY = Math.ceil(maxY * 1.15);

    let svg = `<svg width="100%" height="${height}" viewBox="0 0 ${width} ${height}" class="aegis-chart-svg">`;

    // Grid lines
    for (let i = 0; i <= 4; i++) {
      const yVal = Math.round((maxY / 4) * i);
      const yPos = margin.top + chartH - (chartH / 4) * i;
      svg += `
        <line x1="${margin.left}" y1="${yPos}" x2="${width - margin.right}" y2="${yPos}" stroke="#232730" stroke-width="1" stroke-dasharray="3,3" />
        <text x="${margin.left - 10}" y="${yPos + 4}" fill="#717a8c" font-size="11" text-anchor="end">${yVal}</text>
      `;
    }

    // Points
    const color = THEME_COLORS[0];
    points.forEach(pt => {
      const cx = margin.left + (pt.x / maxX) * chartW;
      const cy = margin.top + chartH - (pt.y / maxY) * chartH;
      svg += `
        <circle class="chart-scatter-dot" cx="${cx}" cy="${cy}" r="5" fill="${color}" fill-opacity="0.8" stroke="#ffffff" stroke-width="1.5"
          data-label="${escapeHtml(pt.label || '')}" data-x="${pt.x}" data-y="${pt.y}">
        </circle>
      `;
    });

    svg += '</svg>';
    container.innerHTML = svg;

    container.querySelectorAll('.chart-scatter-dot').forEach(dot => {
      dot.addEventListener('mousemove', (e) => {
        const label = dot.getAttribute('data-label');
        const x = dot.getAttribute('data-x');
        const y = dot.getAttribute('data-y');
        showTooltip(e, `
          ${label ? `<div class="tt-header">${label}</div>` : ''}
          <div class="tt-row">
            <span class="tt-label">X: ${x}, Y: ${y}</span>
          </div>
        `);
      });
      dot.addEventListener('mouseleave', hideTooltip);
    });
  }

  function renderLegend(legendEl, items) {
    if (!legendEl) return;
    legendEl.innerHTML = '';
    items.forEach(it => {
      const span = document.createElement('div');
      span.className = 'chart-legend-item';
      span.innerHTML = `
        <span class="legend-color-chip" style="background:${it.color}"></span>
        <span class="legend-label">${escapeHtml(it.label || '')}</span>
      `;
      legendEl.appendChild(span);
    });
  }

  // Export module to window
  window.AegisCharts = {
    renderChart,
    renderBarChart,
    renderLineChart,
    renderPieChart,
    renderScatterChart
  };

})(window);
