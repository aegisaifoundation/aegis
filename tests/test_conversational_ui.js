/**
 * AEGIS Enterprise OS — Conversational UI Test Suite
 * Tests Markdown rendering, tool payload extraction, streaming filter,
 * chart rendering, interactive components, and activity timeline.
 */

import fs from 'fs';
import path from 'path';
import assert from 'assert';
import vm from 'vm';

console.log('===========================================================');
console.log('   AEGIS Conversational UI & Rendering Engine Test Suite   ');
console.log('===========================================================');

// Create mock window and DOM environment
const mockElements = new Map();
class MockElement {
  constructor(tag = 'div') {
    this.tagName = tag.toUpperCase();
    this.className = '';
    this.id = '';
    this.attributes = new Map();
    this.children = [];
    this.parentNode = null;
    this.innerHTML = '';
    this.textContent = '';
    this.style = {};
    this.classList = {
      classes: new Set(),
      add: (c) => this.classList.classes.add(c),
      remove: (c) => this.classList.classes.delete(c),
      contains: (c) => this.classList.classes.has(c),
      toggle: (c, force) => {
        if (force !== undefined) {
          if (force) this.classList.classes.add(c);
          else this.classList.classes.delete(c);
        } else {
          if (this.classList.classes.has(c)) this.classList.classes.delete(c);
          else this.classList.classes.add(c);
        }
      }
    };
  }

  setAttribute(k, v) { this.attributes.set(k, String(v)); }
  getAttribute(k) { return this.attributes.get(k) || null; }
  removeAttribute(k) { this.attributes.delete(k); }

  appendChild(child) {
    child.parentNode = this;
    this.children.push(child);
    return child;
  }

  insertBefore(newNode, refNode) {
    const idx = this.children.indexOf(refNode);
    if (idx !== -1) this.children.splice(idx, 0, newNode);
    else this.children.push(newNode);
    newNode.parentNode = this;
    return newNode;
  }

  querySelector(sel) {
    if (sel.startsWith('.')) {
      const cls = sel.slice(1);
      if (this.classList.contains(cls)) return this;
      for (const c of this.children) {
        if (c.querySelector) {
          const res = c.querySelector(sel);
          if (res) return res;
        }
      }
    }
    return new MockElement('div');
  }

  querySelectorAll(sel) {
    const results = [];
    if (sel.startsWith('.')) {
      const cls = sel.slice(1);
      if (this.classList.contains(cls)) results.push(this);
    }
    for (const c of this.children) {
      if (c.querySelectorAll) {
        results.push(...c.querySelectorAll(sel));
      }
    }
    return results;
  }

  addEventListener() {}
}

const mockWindow = {
  document: {
    createElement(tag) { return new MockElement(tag); },
    getElementById(id) {
      if (!mockElements.has(id)) {
        const el = new MockElement('div');
        el.id = id;
        mockElements.set(id, el);
      }
      return mockElements.get(id);
    },
    querySelector(sel) {
      return new MockElement('div');
    },
    querySelectorAll(sel) {
      return [];
    },
    body: new MockElement('body'),
    addEventListener() {}
  },
  navigator: {
    clipboard: {
      writeText: async () => true
    }
  },
  setTimeout,
  setInterval,
  clearInterval,
  Date,
  Math,
  JSON,
  String,
  RegExp
};
mockWindow.window = mockWindow;

// Context for VM execution
const context = vm.createContext(mockWindow);

function loadModule(relativePath) {
  const code = fs.readFileSync(path.resolve(import.meta.dirname, '..', relativePath), 'utf-8');
  vm.runInContext(code, context);
}

// 1. Load Modules
console.log('\n[1] Loading UI Modules...');
loadModule('apps/desktop/modules/markdown.js');
loadModule('apps/desktop/modules/charts.js');
loadModule('apps/desktop/modules/tools.js');
loadModule('apps/desktop/modules/components.js');
loadModule('apps/desktop/modules/activity.js');

assert(mockWindow.AegisMarkdown, 'AegisMarkdown module loaded');
assert(mockWindow.AegisCharts, 'AegisCharts module loaded');
assert(mockWindow.AegisTools, 'AegisTools module loaded');
assert(mockWindow.AegisComponents, 'AegisComponents module loaded');
assert(mockWindow.AegisActivity, 'AegisActivity module loaded');
console.log('✔ All 5 UI modules loaded successfully.');

// 2. Test Tool Payload Extraction & Stripping (Part 1 & Part 4)
console.log('\n[2] Testing Tool Extraction & Redaction...');
const rawAssistantMsg = `I will now create the requested clinical report.
<tool>{"name":"FileTool","input":{"action":"createFile","path":"12345.txt","content":"Patient clinical summary"}}</tool>
The file has been created successfully.`;

const extracted = mockWindow.AegisMarkdown.extractToolPayloads(rawAssistantMsg);
assert.strictEqual(extracted.tools.length, 1, 'Extracted exactly 1 tool call');
assert.strictEqual(extracted.tools[0].name, 'FileTool', 'Tool name is FileTool');
assert.strictEqual(extracted.tools[0].input.path, '12345.txt', 'Input path matches 12345.txt');
assert(!extracted.cleanText.includes('<tool>'), 'Raw <tool> tag was stripped completely');
assert(!extracted.cleanText.includes('FileTool'), 'Raw JSON tool payload was stripped from conversational text');
assert(extracted.cleanText.includes('I will now create the requested clinical report.'), 'Text before tool preserved');
assert(extracted.cleanText.includes('The file has been created successfully.'), 'Text after tool preserved');
console.log('✔ Raw tool payload completely hidden from conversational text.');

// 3. Test Thought Tag Redaction (Part 12 Security)
console.log('\n[3] Testing Chain-of-Thought Redaction (Zero Leakage)...');
const rawMsgWithThought = `Here is the solution.
<thought>Internal reasoning: need to call FileTool to access patient 12345</thought>
Execution completed.`;

const thoughtExtracted = mockWindow.AegisMarkdown.extractToolPayloads(rawMsgWithThought);
assert.strictEqual(thoughtExtracted.thoughts.length, 1, 'Extracted 1 thought');
assert(!thoughtExtracted.cleanText.includes('<thought>'), '<thought> tag stripped');
assert(!thoughtExtracted.cleanText.includes('Internal reasoning'), 'Internal thought text stripped');
console.log('✔ Private chain-of-thought redacted with zero leakage.');

// 4. Test Real-Time Streaming Buffer Filter
console.log('\n[4] Testing Real-Time Streaming Filter...');
const filter = mockWindow.AegisMarkdown.createStreamFilter();

// Simulate partial chunk arrivals
let visibleAccumulated = '';
visibleAccumulated += filter.feed('Here is ');
visibleAccumulated += filter.feed('the response. <to');
visibleAccumulated += filter.feed('ol>{"name":"FileTool","input":{"path":"demo.py"}}</t');
visibleAccumulated += filter.feed('ool> Done!');
visibleAccumulated += filter.flush();

assert(!visibleAccumulated.includes('<tool>'), 'Stream filter did not output <tool>');
assert(!visibleAccumulated.includes('FileTool'), 'Stream filter buffered and stripped raw tool JSON');
assert(visibleAccumulated.includes('Here is the response.'), 'Stream output contains text before tool');
assert(visibleAccumulated.includes('Done!'), 'Stream output contains text after tool');
assert.strictEqual(filter.extractedTools.length, 1, 'Filter extracted the streamed tool call');
assert.strictEqual(filter.extractedTools[0].name, 'FileTool', 'Extracted tool is FileTool');
console.log('✔ Streaming filter successfully intercepts and buffers partial tags.');

// 5. Test Rich Markdown Rendering
console.log('\n[5] Testing Markdown Rendering (Tables, Code, Lists, Callouts, Math)...');
const markdownInput = `# AEGIS System Overview

> [!NOTE]
> Sovereign compute node active.

Here is a table of metrics:

| Metric | Value | Status |
| :--- | :---: | ---: |
| Memory | 256MB | OK |
| Latency | 4ms | Optimal |

Code sample:
\`\`\`python
def execute_aegis():
    return "Sovereign AI"
\`\`\`

Mathematical formula: $$E = mc^2$$ and inline $\\alpha + \\beta = \\gamma$.

Tasks:
- [x] Boot kernel
- [ ] Swarm consensus
`;

const renderedHtml = mockWindow.AegisMarkdown.renderMarkdown(markdownInput);
assert(renderedHtml.includes('aegis-h1'), 'Rendered H1');
assert(renderedHtml.includes('aegis-callout callout-note'), 'Rendered GitHub Note callout');
assert(renderedHtml.includes('table-container') && renderedHtml.includes('aegis-table'), 'Rendered GFM Table');
assert(renderedHtml.includes('aegis-code-container'), 'Rendered Code block container');
assert(renderedHtml.includes('tok-keyword'), 'Applied syntax highlighting');
assert(renderedHtml.includes('aegis-math-block'), 'Rendered block math equation');
assert(renderedHtml.includes('aegis-task-item'), 'Rendered interactive task items');
console.log('✔ All Markdown components rendered with rich semantic styling.');

// 6. Test Tool Activity Card Creation (Part 4)
console.log('\n[6] Testing Tool Activity Cards & File Artifacts...');
const fileToolCard = mockWindow.AegisTools.createToolActivityCard('FileTool', {
  action: 'createFile',
  path: '12345.txt'
}, 'running');

assert(fileToolCard.innerHTML.includes('FILE OPERATION'), 'Category labeled FILE OPERATION');
assert(fileToolCard.innerHTML.includes('Creating file'), 'Action summary matches Creating file');
assert(fileToolCard.innerHTML.includes('12345.txt'), 'Target matches 12345.txt');

// Update to completed
mockWindow.AegisTools.updateToolActivityCard(fileToolCard, 'File created successfully: c:\\aegis\\workspace\\12345.txt');
assert(fileToolCard.classList.contains('status-completed'), 'Status transitioned to completed');

// Create Artifact Card
const artifactCard = mockWindow.AegisTools.createFileArtifactCard('12345.txt', 'c:\\aegis\\workspace\\12345.txt');
assert(artifactCard.innerHTML.includes('12345.txt'), 'Artifact card has filename');
assert(artifactCard.innerHTML.includes('Generated Artifact'), 'Artifact card has badge');
assert(artifactCard.innerHTML.includes('Preview'), 'Artifact card has Preview action');
assert(artifactCard.innerHTML.includes('Download'), 'Artifact card has Download action');
console.log('✔ Tool Activity Card & File Artifact Card generated accurately.');

// 7. Test Agent Live Actions Timeline (Part 7)
console.log('\n[7] Testing Agent Live Actions Activity Timeline...');
const activity = mockWindow.AegisActivity;
activity.startExecution('Create an analysis script');
assert.strictEqual(activity.steps.length, 2, 'Execution initialized with 2 steps (request + plan)');
assert.strictEqual(activity.steps[0].status, 'completed', 'User request step completed');
assert.strictEqual(activity.steps[1].status, 'running', 'Planning step running');

activity.onToolStarted('FileTool', { action: 'createFile', path: 'script.py' });
assert.strictEqual(activity.steps[1].status, 'completed', 'Planning finished on tool start');
assert.strictEqual(activity.steps[2].status, 'running', 'Tool execution step running');

activity.onToolFinished('FileTool', 'File created successfully');
assert.strictEqual(activity.steps[2].status, 'completed', 'Tool execution marked completed');

activity.completeExecution();
assert.strictEqual(activity.steps[activity.steps.length - 1].label, 'Ready for next instruction', 'Idle step placed');
console.log('✔ Activity Timeline state machine executes flawlessly.');

// 8. Test Generative UI: Charts, Forms, and Interactive Controls
console.log('\n[8] Testing Generative UI: Charts, Forms, Selection Controls...');
const chartTarget = new MockElement('div');
mockWindow.AegisCharts.renderChart(chartTarget, JSON.stringify({
  type: 'bar',
  title: 'Inference Latency (ms)',
  labels: ['GGUF', 'Ollama', 'Remote API'],
  values: [42, 128, 380]
}));
assert(chartTarget.className.includes('aegis-chart-card'), 'Rendered chart card structure');
assert(chartTarget.innerHTML.includes('Inference Latency'), 'Chart title injected');

const formTarget = new MockElement('div');
mockWindow.AegisComponents.renderInteractiveForm(formTarget, {
  title: 'Project Setup Form',
  fields: [
    { name: 'projectName', label: 'Project Name', type: 'text', required: true },
    { name: 'framework', label: 'Framework', type: 'select', options: ['PyTorch', 'TensorFlow', 'ONNX'] }
  ]
});
assert(formTarget.innerHTML.includes('Project Setup Form'), 'Rendered interactive form');
assert(formTarget.className.includes('form-card'), 'Rendered form card class');

const selectTarget = new MockElement('div');
mockWindow.AegisComponents.renderSelectionControl(selectTarget, {
  title: 'Model Quantization',
  mode: 'segmented',
  options: ['Q4_K_M', 'Q5_K_M', 'Q8_0']
});
assert(selectTarget.innerHTML.includes('Model Quantization'), 'Rendered selection control');
assert(selectTarget.className.includes('selection-card'), 'Rendered selection card class');

console.log('✔ Generative UI Chart & Component engines executed successfully.');

console.log('\n===========================================================');
console.log('       ALL 7 CONVERSATIONAL UI TEST SUITES PASSED!         ');
console.log('===========================================================');
