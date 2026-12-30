export class CoreRequestError extends Error {
    status;
    constructor(status, message) {
        super(message);
        this.status = status;
    }
}
export class CoreClient {
    base;
    token;
    constructor({ port = 3005, token } = {}) {
        if (!Number.isInteger(port) || port < 1 || port > 65535)
            throw new RangeError('Invalid Core port');
        this.base = 'http://127.0.0.1:' + port + '/api/v1';
        this.token = token;
    }
    async request(route, body, signal) {
        const headers = new Headers();
        if (this.token)
            headers.set('Authorization', 'Bearer ' + this.token);
        if (body)
            headers.set('Content-Type', 'application/json');
        const response = await fetch(this.base + route, {
            headers, signal, redirect: 'error', credentials: 'omit',
            method: body ? 'POST' : 'GET', body: body ? JSON.stringify(body) : undefined
        });
        if (!response.ok) {
            const error = await response.json().catch(() => null);
            throw new CoreRequestError(response.status, error?.error || error?.status || response.statusText);
        }
        return response;
    }
    async json(route, body) {
        const r = await this.request(route, body, AbortSignal.timeout(15000));
        return r.json();
    }
    runtime = {
        status: () => this.json('/health'),
        describe: () => this.json('/info')
    };
    models = { list: () => this.json('/models') };
    providers = { list: () => this.json('/providers') };
    memory = {
        getSessions: () => this.json('/sessions'),
        active: () => this.json('/sessions/active'),
        checkout: (sessionId) => this.json('/sessions/checkout', { sessionId })
    };
    capabilities = {
        list: () => this.json('/capabilities'),
        activate: (type, name) => this.json('/capabilities/add', { type, name }),
        deactivate: (type, name) => this.json('/capabilities/remove', { type, name })
    };
    agent = { sendMessage: (message, options = {}) => this.chat(message, options) };
    async *chat(message, { signal, ...params }) {
        const response = await this.request('/chat', { ...params, message }, signal);
        if (!response.body || !response.headers.get('content-type')?.startsWith('text/event-stream'))
            throw new CoreRequestError(502, 'Expected a chat stream');
        const reader = response.body.getReader();
        const decoder = new TextDecoder();
        let pending = '';
        try {
            for (;;) {
                const { value, done } = await reader.read();
                pending = (pending + decoder.decode(value, { stream: !done })).replace(/\r\n/g, '\n');
                let end;
                while ((end = pending.indexOf('\n\n')) >= 0) {
                    const lines = pending.slice(0, end).split('\n');
                    pending = pending.slice(end + 2);
                    const event = lines.find(l => l.startsWith('event:'))?.slice(6).trim();
                    const text = lines.filter(l => l.startsWith('data:')).map(l => l.slice(5)).join('\n');
                    if (event && text) {
                        yield { event, data: JSON.parse(text) };
                        if (event === 'execution_completed' || event === 'runtime_error')
                            return;
                    }
                }
                if (done)
                    throw new CoreRequestError(502, 'Chat stream interrupted');
            }
        }
        finally {
            await reader.cancel().catch(() => { });
            reader.releaseLock();
        }
    }
}
