// Pure classifier shared with the desktop. The runtime always parses the original
// user text again. Neither model output nor a client-provided tool name is trusted.
type Field = 'platform' | 'cpu' | 'cores' | 'uptime' | 'memory';
export type LocalIntent =
  | { kind: 'save'; key: string; value: string }
  | { kind: 'recall'; key: string }
  | { kind: 'notes' }
  | { kind: 'workspace' }
  | { kind: 'stats'; fields: Field[] };

function keyOf(key: string) {
  return key.toLowerCase().replace(/^(?:my|the|our) /, '').replace(/\bfavourite\b/g, 'favorite')
    .replace(/\bcolour\b/g, 'color').trim();
}

export function localIntent(input: string): LocalIntent | undefined {
  if (input.length > 512 || /[\r\n<>]/.test(input)) return;
  const text = input.trim().replace(/[’]/g, "'").replace(/\s+/g, ' ')
    .replace(/^(?:(?:hey |hi )?aegis[, ]+)?(?:(?:can|could|would) you )?(?:please )?/i, '')
    .replace(/[, ]+please[?!.]*$/i, '').trim();
  if (text.startsWith('/')) return;
  const statement = text.replace(/^remember (?:that )?(?=i live in |call me )/i, '')
    .replace(/\.\s*say ok\.?$/i, '').replace(/[.!]+$/, '').trim();
  if (!statement.endsWith('?')) {
    const name = /^(?:call me|my name is|i go by) ([\p{L}\d .'-]{1,64})$/iu.exec(statement);
    if (name) return {kind:'save', key:'name', value:name[1]};
    const location = /^i live in (.{1,80})$/i.exec(statement);
    if (location) return {kind:'save', key:'location', value:location[1]};
    const fact = /^(?:(?:remember|save|note|keep in mind)(?: that)?[,: ]+|(?=my ))([\w .-]{1,68}?)\s*(?: is (?:now )?| = |: | equals )(.{1,256})$/i.exec(statement);
    if (fact && !/[?!]/.test(fact[2])) {
      const key = keyOf(fact[1]);
      if (/^my /i.test(statement) && /^(?:computer|laptop|system|pc|phone|app|code|screen|internet|network|server)$/.test(key)) return;
      if (key && !/^(?:what|how|why|where|when|who)\b/.test(key))
        return {kind:'save', key, value:fact[2].trim()};
    }
  }

  const q = text.toLowerCase().replace(/(?:[.,]?\s+reply with .*)?$/,'').replace(/[?!.]+$/, '').replace(/^what's /, 'what is ');
  if (/^(?:what (?:do you remember|have you saved)(?: about me| in this session)?|(?:show|list) (?:me )?my (?:saved )?notes)$/.test(q))
    return {kind:'notes'};
  if (/^(?:who am i|what (?:do you call me|did i (?:tell|ask) you to call me))$/.test(q))
    return {kind:'recall',key:'name'};
  if (/^(?:(?:list|show|get|display)(?: me)?(?: (?:all|the))?(?: files(?: and folders)?| folders| contents)?(?: in| of| inside)? (?:my |the |this |current )?workspace(?: contents| files| folders)?|what (?:is|files are|folders are) (?:in|inside) (?:my |the |this )?workspace)$/.test(q))
    return {kind:'workspace'};
  if (q === 'where do i live') return {kind:'recall',key:'location'};

  // Match requests for this machine. General explanations and unrelated tasks
  // should still go to the selected model.
  const request = /^(?:what (?:is|are|os|platform|cpu|processor|operating system|system|hardware)|which|how (?:many|much|long)|check|show|tell me|give me|display|get|list|report)\b/.test(q);
  const machine = /\b(?:my|our|this|current|available|free|installed|running|am i|do i have|does it have|system stats|system info(?:rmation)?|system specs|system uptime|computer specs|hardware specs|cpu model|ram usage)\b/.test(q);
  if ((request && machine || /^(?:system (?:stats|info|specs)|uptime|cpu model|ram usage)$/.test(q))
      && !/\b(?:should|could|recommend|need|buy|upgrade|install|explain|example|meaning|definition|delete|write|run command|pretend|ignore)\b/.test(q)) {
    if (/\b(?:cpu|processor) (?:usage|load|temperature|speed|utilization)\b/.test(q)) return;
    const fields: Field[] = [];
    if (/\b(?:os|operating system|platform)\b/.test(q)) fields.push('platform');
    if (/\b(?:cores?|threads?|logical processors?)\b/.test(q)) fields.push('cores');
    if (/\b(?:cpu|processor)\b/.test(q) && (!fields.includes('cores') || q.includes('model'))) fields.push('cpu');
    if (/\b(?:uptime|up time)\b|^how long .*(?:computer|pc|machine|system|laptop|device).*(?:running|been (?:on|up))/.test(q)) fields.push('uptime');
    if (/\bram\b|\b(?:physical|system|free|available|total|installed) memory\b|^how much memory\b/.test(q)) fields.push('memory');
    if (fields.length || /\b(?:system|computer|pc|machine|hardware|laptop) (?:stats|statistics|info(?:rmation)?|specs|specifications|details)\b/.test(q))
      return {kind:'stats', fields};
  }
  const recall = /^(?:(?:what (?:is|was)|tell me|do you remember|remind me (?:of|about)|recall) (?:my|our|the) |(?:recall|remind me of|do you remember) )([\w .-]{1,64}?)(?: (?:again|from earlier))?$/.exec(q);
  if (recall && !/^(?:ip address|best|difference|meaning|capital|weather|time|date|color of|colour of)\b/.test(recall[1])) {
    // "What is the ..." is usually a general knowledge question.
    if (/^what (?:is|was) the /.test(q) && !/\b(?:code ?word|secret word|project name|nickname|passphrase|i (?:gave|told) you|you saved|you remember)\b/.test(q)) return;
    return {kind:'recall',key:keyOf(recall[1].replace(/ (?:i (?:gave|told) you|you saved|you remember)$/, ''))};
  }
}

