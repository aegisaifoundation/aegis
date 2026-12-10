import type { Server } from 'node:http';
import { IEngine, IEngineMetadata, IRuntimeContext_v1, EngineHealthReport, IKernelAPI_v1 } from '@aegis/sdk';

export class ApiEngine implements IEngine {
  readonly metadata: IEngineMetadata = {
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

  private context!: IRuntimeContext_v1;
  private server?: Server;

  async initialize(context: IRuntimeContext_v1): Promise<void> {
    this.context = context;
    context.getLogger().info('ApiEngine initialized successfully.', 'api');
  }

  async configure(config: Record<string, any>): Promise<void> {}
  
  async start(): Promise<void> {
    this.context.getLogger().info('Starting REST API Server...', 'api');
    try {
      const { startApiServer } = await import('./ApiServer.js');
      const kernel = this.context.getService<IKernelAPI_v1>('kernelAPI');
      this.server = await startApiServer({
        getStatus: () => kernel.status,
        requestShutdown: this.context.getService<() => void>('requestShutdown')
      });
      this.context.getLogger().info('[ApiEngine] REST API Server successfully started.', 'api');
    } catch (err: any) {
      this.context.getLogger().error(`[ApiEngine] Failed to start REST API Server: ${err.message}`, 'api');
      throw err;
    }
  }
  
  async pause(): Promise<void> {}
  
  async resume(): Promise<void> {}
  
  async health(): Promise<EngineHealthReport> {
    return { 
      status: this.server?.listening ? 'HEALTHY' : 'DEGRADED',
      latencyMs: 0 
    };
  }
  
  async reload(): Promise<void> {}
  
  async shutdown(): Promise<void> {
    this.context.getLogger().info('[ApiEngine] Shutting down REST API Server.', 'api');
    const server = this.server;
    if (!server) return;
    this.server = undefined;
    await new Promise<void>((resolve, reject) => {
      server.close(error => error ? reject(error) : resolve());
      server.closeIdleConnections();
    });
  }
  
  async dispose(): Promise<void> {}
}
