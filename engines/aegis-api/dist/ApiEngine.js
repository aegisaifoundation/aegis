export class ApiEngine {
    metadata = {
        id: "aegis-api",
        displayName: "REST API Connector Engine",
        version: "1.0.0",
        kernelApiVersion: "1.0.0",
        dependencies: [],
        priority: 20,
        autoStart: true,
        singleton: true,
        permissions: ["net:listen", "fs:read"]
    };
    context;
    server;
    async initialize(context) {
        this.context = context;
        context.getLogger().info('ApiEngine initialized successfully.', 'api');
    }
    async configure(config) { }
    async start() {
        this.context.getLogger().info('Starting REST API Server...', 'api');
        try {
            const { startApiServer } = await import('./ApiServer.js');
            const kernel = this.context.getService('kernelAPI');
            this.server = await startApiServer({
                getStatus: () => kernel.status,
                requestShutdown: this.context.getService('requestShutdown')
            });
            this.context.getLogger().info('[ApiEngine] REST API Server successfully started.', 'api');
        }
        catch (err) {
            this.context.getLogger().error(`[ApiEngine] Failed to start REST API Server: ${err.message}`, 'api');
            throw err;
        }
    }
    async pause() { }
    async resume() { }
    async health() {
        return {
            status: this.server?.listening ? 'HEALTHY' : 'DEGRADED',
            latencyMs: 0
        };
    }
    async reload() { }
    async shutdown() {
        this.context.getLogger().info('[ApiEngine] Shutting down REST API Server.', 'api');
        const server = this.server;
        if (!server)
            return;
        this.server = undefined;
        await new Promise((resolve, reject) => {
            server.close(error => error ? reject(error) : resolve());
            server.closeIdleConnections();
        });
    }
    async dispose() { }
}
