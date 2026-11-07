/**
 * AEGIS Enterprise OS — Message Rendering & Markdown Engine
 * Module: modules/markdown.js
 * 
 * Provides high-assurance, secure markdown rendering, syntax highlighting,
 * LaTeX equation parsing, tool payload extraction, and streaming token sanitization.
 */

(function (window) {
  'use strict';

  // Sensitive credential patterns to redact
  const REDACT_PATTERNS = [
    /(?:sk-[a-zA-Z0-9_-]{20,})/gi,
    /(?:Bearer\s+[a-zA-Z0-9_\-\.]{20,})/gi,
    /(?:ghp_[a-zA-Z0-9]{30,})/gi,
    /(?:-----BEGIN (?:RSA |EC |OPENSSH )?PRIVATE KEY-----[\s\S]*?-----END (?:RSA |EC |OPENSSH )?PRIVATE KEY-----)/gi,
    /(?:\"(?:apiKey|api_key|token|secret|password|access_token)\"\s*:\s*\"[^\"]+\")/gi
  ];

  function escapeHtml(str) {
    if (str == null) return '';
    return String(str)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#039;');
  }

  function redactSensitive(text) {
    if (!text) return '';
    let result = String(text);
    for (const pat of REDACT_PATTERNS) {
      result = result.replace(pat, '[REDACTED_CREDENTIAL]');
    }
    return result;
  }

  /**
   * Extracts and strips internal tool tags (<tool>...</tool>, <tool_response>, <thought>, <thinking>)
   * so they are NEVER exposed as ordinary conversational text.
   */
  function extractToolPayloads(rawText) {
    if (!rawText) return { cleanText: '', tools: [], thoughts: [] };

    let text = String(rawText);
    const tools = [];
    const thoughts = [];

    // 1. Extract and redact thoughts
    text = text.replace(/<(?:thought|thinking)>([\s\S]*?)<\/(?:thought|thinking)>/gi, (match, thoughtContent) => {
      thoughts.push(thoughtContent.trim());
      return ''; // Strip entirely from conversational text
    });

    // 2. Extract tools: <tool>{"name":"FileTool",...}</tool>
    const toolRegex = /<tool(?:_call)?>([\s\S]*?)<\/tool(?:_response|_call)?>/gi;
    text = text.replace(toolRegex, (match, payloadStr) => {
      const trimmed = payloadStr.trim();
      let parsed = null;
      try {
        parsed = JSON.parse(trimmed);
      } catch (e) {
        // Attempt repair
        try {
          const nameMatch = trimmed.match(/"name"\s*:\s*"([^"]+)"/);
          if (nameMatch) {
            const inputMatch = trimmed.match(/"input"\s*:\s*("(?:[^"\\]|\\.)*"|\{[\s\S]*?\})/);
            parsed = {
              name: nameMatch[1],
              input: inputMatch ? (inputMatch[1].startsWith('{') ? JSON.parse(inputMatch[1]) : inputMatch[1]) : {}
            };
          }
        } catch (e2) {}
      }

      if (parsed && parsed.name) {
        tools.push({
          name: parsed.name,
          input: parsed.input || {},
          raw: trimmed
        });
      }
      return ''; // Strip tool tag from text!
    });

    // 3. Extract any stray observation responses
    text = text.replace(/<observation>([\s\S]*?)<\/observation>/gi, '');

    return {
      cleanText: text.trim(),
      tools,
      thoughts
    };
  }

  /**
   * Real-time stream interceptor: prevents partial `<tool>` or `<thought>` tags
   * from ever flashing onto the user screen while streaming tokens.
   */
  function createStreamFilter() {
    return {
      buffer: '',
      inTag: false,
      tagType: '', // 'tool' or 'thought'
      tagContent: '',
      extractedTools: [],
      
      feed(chunk) {
        this.buffer += chunk;
        let visibleOutput = '';

        while (this.buffer.length > 0) {
          if (!this.inTag) {
            const toolIdx = this.buffer.indexOf('<tool');
            const thoughtIdx = this.buffer.indexOf('<thought');
            const thinkingIdx = this.buffer.indexOf('<thinking');

            let earliestIdx = -1;
            let tagLen = 0;
            let tagKind = '';

            if (toolIdx !== -1) {
              earliestIdx = toolIdx;
              tagLen = 5;
              tagKind = 'tool';
            }
            if (thoughtIdx !== -1 && (earliestIdx === -1 || thoughtIdx < earliestIdx)) {
              earliestIdx = thoughtIdx;
              tagLen = 8;
              tagKind = 'thought';
            }
            if (thinkingIdx !== -1 && (earliestIdx === -1 || thinkingIdx < earliestIdx)) {
              earliestIdx = thinkingIdx;
              tagLen = 9;
              tagKind = 'thought';
            }

            if (earliestIdx === -1) {
              // Check if buffer ends with a partial tag prefix, e.g. "<to" or "<th"
              const potentialStart = this.buffer.lastIndexOf('<');
              if (potentialStart !== -1 && potentialStart > this.buffer.length - 10) {
                // Keep partial tag in buffer for next chunk
                visibleOutput += this.buffer.slice(0, potentialStart);
                this.buffer = this.buffer.slice(potentialStart);
                break;
              } else {
                visibleOutput += this.buffer;
                this.buffer = '';
              }
            } else {
              // Flush text before the tag
              visibleOutput += this.buffer.slice(0, earliestIdx);
              this.buffer = this.buffer.slice(earliestIdx);

              // Check if opening tag is complete
              const closeBracket = this.buffer.indexOf('>');
              if (closeBracket !== -1) {
                this.inTag = true;
                this.tagType = tagKind;
                this.tagContent = '';
                this.buffer = this.buffer.slice(closeBracket + 1);
              } else {
                // Wait for '>' to arrive
                break;
              }
            }
          } else {
            // Inside tag - look for closing tag across combined tagContent + buffer
            const closeTag = this.tagType === 'tool' ? '</tool>' : (this.tagType === 'thought' ? '</thought>' : '</thinking>');
            const full = this.tagContent + this.buffer;
            const closeIdx = full.indexOf(closeTag);
            const closeAltIdx = this.tagType === 'thought' ? full.indexOf('</thinking>') : -1;
            const actualCloseIdx = closeIdx !== -1 ? closeIdx : closeAltIdx;
            const endLen = closeIdx !== -1 ? closeTag.length : (closeAltIdx !== -1 ? 11 : 0);

            if (actualCloseIdx !== -1) {
              const tagPayload = full.slice(0, actualCloseIdx);
              this.buffer = full.slice(actualCloseIdx + endLen);

              if (this.tagType === 'tool') {
                try {
                  const parsed = JSON.parse(tagPayload.trim());
                  this.extractedTools.push({
                    name: parsed.name,
                    input: parsed.input,
                    raw: tagPayload
                  });
                } catch (e) {
                  const nameMatch = tagPayload.match(/"name"\s*:\s*"([^"]+)"/);
                  if (nameMatch) {
                    this.extractedTools.push({
                      name: nameMatch[1],
                      input: {},
                      raw: tagPayload
                    });
                  }
                }
              }

              this.inTag = false;
              this.tagType = '';
              this.tagContent = '';
            } else {
              this.tagContent = full;
              this.buffer = '';
            }
          }
        }

        return visibleOutput;
      },

      flush() {
        let output = '';
        if (!this.inTag) {
          output = this.buffer;
        }
        this.buffer = '';
        return output;
      }
    };
  }

  /**
   * Syntax highlighter for code blocks
   */
  function highlightCode(code, lang) {
    const safeCode = escapeHtml(code);
    lang = (lang || '').toLowerCase().trim();

    if (!lang) return safeCode;

    // JavaScript / TypeScript
    if (['javascript', 'js', 'typescript', 'ts', 'jsx', 'tsx', 'json'].includes(lang)) {
      return safeCode
        .replace(/(\/\*[\s\S]*?\*\/|\/\/[^\n]*)/g, '<span class="tok-comment">$1</span>')
        .replace(/("(?:[^"\\]|\\.)*"|'(?:[^'\\]|\\.)*'|`(?:[^`\\]|\\.)*`)/g, '<span class="tok-string">$1</span>')
        .replace(/\b(const|let|var|function|return|if|else|for|while|import|export|from|default|class|extends|new|async|await|try|catch|finally|throw|typeof|instanceof|interface|type|null|undefined|true|false)\b/g, '<span class="tok-keyword">$1</span>')
        .replace(/\b([A-Z][a-zA-Z0-9_]*)\b/g, '<span class="tok-type">$1</span>')
        .replace(/\b([a-zA-Z_][a-zA-Z0-9_]*)(?=\s*\()/g, '<span class="tok-func">$1</span>')
        .replace(/\b(\d+(?:\.\d+)?)\b/g, '<span class="tok-number">$1</span>');
    }

    // Python
    if (['python', 'py'].includes(lang)) {
      return safeCode
        .replace(/(#[^\n]*)/g, '<span class="tok-comment">$1</span>')
        .replace(/("""[\s\S]*?"""|'''[\s\S]*?'''|"(?:[^"\\]|\\.)*"|'(?:[^'\\]|\\.)*')/g, '<span class="tok-string">$1</span>')
        .replace(/\b(def|class|return|if|elif|else|for|while|in|import|from|as|try|except|finally|raise|with|yield|lambda|pass|break|continue|None|True|False|self|async|await)\b/g, '<span class="tok-keyword">$1</span>')
        .replace(/\b([A-Z][a-zA-Z0-9_]*)\b/g, '<span class="tok-type">$1</span>')
        .replace(/\b([a-zA-Z_][a-zA-Z0-9_]*)(?=\s*\()/g, '<span class="tok-func">$1</span>')
        .replace(/\b(\d+(?:\.\d+)?)\b/g, '<span class="tok-number">$1</span>');
    }

    // Bash / Shell
    if (['bash', 'sh', 'shell', 'zsh', 'powershell', 'ps1'].includes(lang)) {
      return safeCode
        .replace(/(#[^\n]*)/g, '<span class="tok-comment">$1</span>')
        .replace(/("(?:[^"\\]|\\.)*"|'[^']*')/g, '<span class="tok-string">$1</span>')
        .replace(/\b(\$[a-zA-Z0-9_]+|\${[^}]+})/g, '<span class="tok-variable">$1</span>')
        .replace(/\b(cd|ls|mkdir|rm|cp|mv|cat|grep|curl|node|npm|npx|git|python|cmake|echo|export|source)\b/g, '<span class="tok-keyword">$1</span>')
        .replace(/(\s-[a-zA-Z0-9_-]+)/g, '<span class="tok-flag">$1</span>');
    }

    // HTML / XML
    if (['html', 'xml', 'svg'].includes(lang)) {
      return safeCode
        .replace(/(&lt;!--[\s\S]*?--&gt;)/g, '<span class="tok-comment">$1</span>')
        .replace(/(&lt;\/?[a-zA-Z0-9_-]+)/g, '<span class="tok-keyword">$1</span>')
        .replace(/([a-zA-Z0-9_-]+)(?==&quot;|=&#039;)/g, '<span class="tok-attr">$1</span>')
        .replace(/(&quot;[^&]*&quot;|&#039;[^&]*&#039;)/g, '<span class="tok-string">$1</span>')
        .replace(/(&gt;)/g, '<span class="tok-keyword">$1</span>');
    }

    // SQL
    if (['sql'].includes(lang)) {
      return safeCode
        .replace(/(--[^\n]*|\/\*[\s\S]*?\*\/)/g, '<span class="tok-comment">$1</span>')
        .replace(/('(?:[^'\\]|\\.)*')/g, '<span class="tok-string">$1</span>')
        .replace(/\b(SELECT|FROM|WHERE|INSERT|INTO|UPDATE|DELETE|JOIN|LEFT|RIGHT|INNER|OUTER|ON|GROUP BY|ORDER BY|HAVING|LIMIT|AS|DISTINCT|COUNT|SUM|AVG|MAX|MIN|TABLE|CREATE|DROP|ALTER|PRIMARY KEY)\b/gi, '<span class="tok-keyword">$1</span>');
    }

    // C++ / C / Rust
    if (['cpp', 'c', 'c++', 'rust', 'rs'].includes(lang)) {
      return safeCode
        .replace(/(\/\*[\s\S]*?\*\/|\/\/[^\n]*)/g, '<span class="tok-comment">$1</span>')
        .replace(/("(?:[^"\\]|\\.)*"|'[^']*')/g, '<span class="tok-string">$1</span>')
        .replace(/\b(#include|#define|#pragma|int|float|double|char|void|bool|auto|const|struct|class|template|typename|public|private|protected|virtual|override|namespace|using|std|return|if|else|for|while|fn|pub|mut|let|impl)\b/g, '<span class="tok-keyword">$1</span>')
        .replace(/\b([A-Z][a-zA-Z0-9_]*)\b/g, '<span class="tok-type">$1</span>');
    }

    return safeCode;
  }

  /**
   * Format mathematical expressions cleanly using styled math HTML
   */
  function formatMath(expr, isDisplay = false) {
    let clean = expr.trim();
    // Convert common latex symbols to unicode / styled markup
    clean = clean
      .replace(/\\alpha/g, 'α').replace(/\\beta/g, 'β').replace(/\\gamma/g, 'γ')
      .replace(/\\theta/g, 'θ').replace(/\\lambda/g, 'λ').replace(/\\mu/g, 'μ')
      .replace(/\\sigma/g, 'σ').replace(/\\omega/g, 'ω').replace(/\\pi/g, 'π')
      .replace(/\\Delta/g, 'Δ').replace(/\\Sigma/g, 'Σ').replace(/\\Omega/g, 'Ω')
      .replace(/\\infty/g, '∞').replace(/\\partial/g, '∂').replace(/\\nabla/g, '∇')
      .replace(/\\sum/g, '∑').replace(/\\prod/g, '∏').replace(/\\int/g, '∫')
      .replace(/\\approx/g, '≈').replace(/\\neq/g, '≠').replace(/\\le(?:q)?/g, '≤')
      .replace(/\\ge(?:q)?/g, '≥').replace(/\\pm/g, '±').replace(/\\times/g, '×')
      .replace(/\\div/g, '÷').replace(/\\cdot/g, '·').replace(/\\rightarrow/g, '→')
      .replace(/\\to/g, '→').replace(/\\leftarrow/g, '←').replace(/\\in/g, '∈')
      .replace(/\\sqrt\{([^}]+)\}/g, '√($1)')
      .replace(/\\frac\{([^}]+)\}\{([^}]+)\}/g, '<span class="math-frac"><span class="math-num">$1</span><span class="math-den">$2</span></span>')
      .replace(/\^\{([^}]+)\}/g, '<sup>$1</sup>')
      .replace(/\^([a-zA-Z0-9])/g, '<sup>$1</sup>')
      .replace(/_\{([^}]+)\}/g, '<sub>$1</sub>')
      .replace(/_([a-zA-Z0-9])/g, '<sub>$1</sub>')
      .replace(/\\mathbf\{([^}]+)\}/g, '<b>$1</b>')
      .replace(/\\text\{([^}]+)\}/g, '$1');

    if (isDisplay) {
      return `<div class="aegis-math-block"><div class="math-content">${clean}</div></div>`;
    }
    return `<span class="aegis-math-inline">${clean}</span>`;
  }

  /**
   * Main Markdown Renderer
   * Converts markdown text to sanitized, interactive HTML
   */
  function renderMarkdown(rawMarkdown, options = {}) {
    if (!rawMarkdown) return '';

    // 1. Redact credentials & sensitive patterns
    let md = redactSensitive(rawMarkdown);

    // 2. Extract tools or thoughts if present
    const extracted = extractToolPayloads(md);
    md = extracted.cleanText;

    // 3. Stash fenced code blocks and charts so inline replacements don't corrupt them
    const codeBlocks = [];
    md = md.replace(/```([a-zA-Z0-9_-]*)\n([\s\S]*?)```/g, (match, lang, code) => {
      const id = `__AEGIS_CODE_BLOCK_${codeBlocks.length}__`;
      codeBlocks.push({ lang: lang.toLowerCase().trim(), code: code });
      return id;
    });

    // 4. Stash block math $$...$$
    const mathBlocks = [];
    md = md.replace(/\$\$([\s\S]*?)\$\$/g, (match, expr) => {
      const id = `__AEGIS_MATH_BLOCK_${mathBlocks.length}__`;
      mathBlocks.push(expr);
      return id;
    });

    // 5. Stash inline math $...$ (avoiding currency $100)
    md = md.replace(/(^|[^\\])\$([^\$\n]+?)\$/g, (match, prefix, expr) => {
      if (/^\s*\d+(?:\.\d+)?\s*$/.test(expr)) return match; // looks like price $100
      const id = `__AEGIS_MATH_INLINE_${mathBlocks.length}__`;
      mathBlocks.push(expr);
      return prefix + id;
    });

    // 6. Escape remaining HTML to prevent XSS
    md = escapeHtml(md);

    // 7. Parse Tables (GFM)
    md = md.replace(/((?:^\|[^\n]+\|\r?\n)+)/gm, (match) => {
      const lines = match.trim().split(/\r?\n/);
      if (lines.length < 2) return match;

      const headerLine = lines[0];
      const delimLine = lines[1];
      if (!delimLine.includes('---')) return match;

      const headers = headerLine.split('|').slice(1, -1).map(h => h.trim());
      const delims = delimLine.split('|').slice(1, -1).map(d => d.trim());

      const alignments = delims.map(d => {
        if (d.startsWith(':') && d.endsWith(':')) return 'center';
        if (d.endsWith(':')) return 'right';
        return 'left';
      });

      let tableHtml = '<div class="table-container"><div class="table-header-bar"><span class="table-title">Data Table</span><button class="btn-copy-table" title="Copy Table CSV">Copy CSV</button></div><table class="aegis-table"><thead><tr>';
      headers.forEach((h, i) => {
        tableHtml += `<th style="text-align:${alignments[i] || 'left'}">${h}</th>`;
      });
      tableHtml += '</tr></thead><tbody>';

      for (let r = 2; r < lines.length; r++) {
        const row = lines[r].split('|').slice(1, -1).map(c => c.trim());
        if (row.length === 0) continue;
        tableHtml += '<tr>';
        headers.forEach((_, i) => {
          tableHtml += `<td style="text-align:${alignments[i] || 'left'}">${row[i] || ''}</td>`;
        });
        tableHtml += '</tr>';
      }

      tableHtml += '</tbody></table></div>';
      return tableHtml;
    });

    // 8. Blockquotes and GitHub alerts
    md = md.replace(/^(?:&gt;|\>)\s*\[!(NOTE|TIP|IMPORTANT|WARNING|CAUTION|ERROR)\]\s*([\s\S]*?)(?=(?:\n\n|$))/gim, (match, type, content) => {
      const t = type.toLowerCase();
      const icons = {
        note: 'ℹ️',
        tip: '💡',
        important: '📌',
        warning: '⚠️',
        caution: '⚡',
        error: '🛑'
      };
      return `<div class="aegis-callout callout-${t}"><div class="callout-header"><span class="callout-icon">${icons[t] || 'ℹ️'}</span><span class="callout-type">${type}</span></div><div class="callout-body">${content.trim()}</div></div>`;
    });

    md = md.replace(/^(?:&gt;|\>)\s+([^\n]+)/gm, '<blockquote class="aegis-quote">$1</blockquote>');

    // 9. Headings
    md = md.replace(/^######\s+([^\n]+)/gm, '<h6 class="aegis-h6">$1</h6>');
    md = md.replace(/^#####\s+([^\n]+)/gm, '<h5 class="aegis-h5">$1</h5>');
    md = md.replace(/^####\s+([^\n]+)/gm, '<h4 class="aegis-h4">$1</h4>');
    md = md.replace(/^###\s+([^\n]+)/gm, '<h3 class="aegis-h3">$1</h3>');
    md = md.replace(/^##\s+([^\n]+)/gm, '<h2 class="aegis-h2">$1</h2>');
    md = md.replace(/^#\s+([^\n]+)/gm, '<h1 class="aegis-h1">$1</h1>');

    // 10. Horizontal Rules
    md = md.replace(/^(?:---|\*\*\*|___)\s*$/gm, '<hr class="aegis-hr"/>');

    // 11. Task Lists: - [x] or - [ ]
    md = md.replace(/^(\s*)[-*+]\s+\[([ xX])\]\s+([^\n]+)/gm, (match, indent, checked, label) => {
      const isChecked = checked.toLowerCase() === 'x';
      return `${indent}<div class="aegis-task-item"><label class="task-checkbox-label"><input type="checkbox" class="task-checkbox" ${isChecked ? 'checked' : ''} disabled/><span class="task-checkbox-custom"></span><span class="task-text ${isChecked ? 'completed' : ''}">${label}</span></label></div>`;
    });

    // 12. Lists: Unordered & Ordered
    md = md.replace(/^(\s*)[-*+]\s+([^\n]+)/gm, '$1<li class="aegis-li">$2</li>');
    md = md.replace(/^(\s*)\d+\.\s+([^\n]+)/gm, '$1<li class="aegis-oli">$2</li>');

    // Wrap contiguous <li> in <ul> / <ol>
    md = md.replace(/((?:<li class="aegis-li">.*?<\/li>\s*)+)/gs, '<ul class="aegis-ul">$1</ul>');
    md = md.replace(/((?:<li class="aegis-oli">.*?<\/li>\s*)+)/gs, '<ol class="aegis-ol">$1</ol>');

    // 13. Bold, Italic, Strikethrough
    md = md.replace(/\*\*\*([^*]+)\*\*\*/g, '<strong><em>$1</em></strong>');
    md = md.replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>');
    md = md.replace(/\*([^*]+)\*/g, '<em>$1</em>');
    md = md.replace(/~~([^~]+)~~/g, '<del>$1</del>');

    // 14. Inline Code
    md = md.replace(/`([^`\n]+)`/g, '<code class="aegis-inline-code">$1</code>');

    // 15. Links with safe attributes
    md = md.replace(/\[([^\]]+)\]\((https?:\/\/[^\s\)]+)\)/g, '<a href="$2" target="_blank" rel="noopener noreferrer" class="aegis-link">$1 <svg class="ext-ico" width="10" height="10" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6"></path><polyline points="15 3 21 3 21 9"></polyline><line x1="10" y1="14" x2="21" y2="3"></line></svg></a>');

    // 16. Images
    md = md.replace(/!\[([^\]]*)\]\(([^\s\)]+)\)/g, '<div class="aegis-img-box"><img src="$2" alt="$1" class="aegis-img" loading="lazy"/><span class="img-caption">$1</span></div>');

    // 17. Paragraphs
    const paras = md.split(/\n\n+/);
    md = paras.map(p => {
      const trimmed = p.trim();
      if (!trimmed) return '';
      // Don't wrap tags that are already blocks
      if (/^<(?:h[1-6]|ul|ol|div|blockquote|hr|table|pre)/i.test(trimmed)) {
        return trimmed;
      }
      return `<p class="aegis-p">${trimmed.replace(/\n/g, '<br/>')}</p>`;
    }).join('\n');

    // 18. Restore Math Blocks
    mathBlocks.forEach((expr, i) => {
      const blockId = `__AEGIS_MATH_BLOCK_${i}__`;
      const inlineId = `__AEGIS_MATH_INLINE_${i}__`;
      if (md.includes(blockId)) {
        md = md.replace(blockId, formatMath(expr, true));
      }
      if (md.includes(inlineId)) {
        md = md.replace(inlineId, formatMath(expr, false));
      }
    });

    // 19. Restore Code Blocks & Generative UI
    codeBlocks.forEach((b, i) => {
      const id = `__AEGIS_CODE_BLOCK_${i}__`;

      // Check if it's a generative UI component
      if (b.lang === 'chart') {
        const chartId = `aegis-chart-${Date.now()}-${i}`;
        const chartHtml = `<div class="aegis-interactive-block" data-component="chart" data-chart-id="${chartId}"><pre class="chart-raw-data" style="display:none;">${escapeHtml(b.code)}</pre><div id="${chartId}" class="chart-render-target"></div></div>`;
        md = md.replace(id, chartHtml);
        return;
      }

      if (['component', 'ui', 'form'].includes(b.lang)) {
        const compId = `aegis-comp-${Date.now()}-${i}`;
        const compHtml = `<div class="aegis-interactive-block" data-component="${b.lang}" data-comp-id="${compId}"><pre class="comp-raw-data" style="display:none;">${escapeHtml(b.code)}</pre><div id="${compId}" class="comp-render-target"></div></div>`;
        md = md.replace(id, compHtml);
        return;
      }

      const highlighted = highlightCode(b.code, b.lang);
      const displayLang = b.lang ? b.lang.toUpperCase() : 'TEXT';

      const blockHtml = `
        <div class="aegis-code-container">
          <div class="code-header">
            <span class="code-lang-badge">${displayLang}</span>
            <button class="btn-copy-code" title="Copy code" onclick="AegisMarkdown.copyCodeBlock(this)">
              <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
                <rect x="9" y="9" width="13" height="13" rx="2" ry="2"></rect>
                <path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1"></path>
              </svg>
              <span>Copy</span>
            </button>
          </div>
          <pre class="aegis-code-pre"><code class="lang-${b.lang}">${highlighted}</code></pre>
        </div>
      `;
      md = md.replace(id, blockHtml);
    });

    return md;
  }

  function copyCodeBlock(btn) {
    const pre = btn.closest('.aegis-code-container').querySelector('pre code');
    if (!pre) return;
    const text = pre.innerText;
    navigator.clipboard.writeText(text).then(() => {
      const orig = btn.innerHTML;
      btn.innerHTML = `
        <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="#22c55e" stroke-width="2.5">
          <polyline points="20 6 9 17 4 12"></polyline>
        </svg>
        <span style="color:#22c55e;">Copied!</span>
      `;
      setTimeout(() => {
        btn.innerHTML = orig;
      }, 2000);
    });
  }

  // Export module to window
  window.AegisMarkdown = {
    escapeHtml,
    redactSensitive,
    extractToolPayloads,
    createStreamFilter,
    highlightCode,
    formatMath,
    renderMarkdown,
    copyCodeBlock
  };

})(window);
