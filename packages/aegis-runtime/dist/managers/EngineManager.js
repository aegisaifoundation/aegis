import { RegistryLoader } from '../registry/RegistryLoader.js';
import { AsyncLocalStorage } from 'node:async_hooks';
// Legacy services register callbacks during engine initialization/start. Tie those
// registrations to the calling engine so a hot reload cannot leave stale listeners.
// Windows short paths and workspace junctions can load two copies of the module
// in one process. Share the registration scope across those copies.
const scopeKey = Symbol.for('aegis.engineRegistrationScope.v1');
const globals = globalThis;
const scope = globals[scopeKey] ??= new AsyncLocalStorage();
export function onEngineStop(dispose) { scope.getStore()?.add(dispose); }
export class EngineManager {
    scopes = new Map();
    release(id) {
        this.network?.remove(id);
        for (const dispose of this.scopes.get(id) ?? [])
            dispose();
        this.scopes.delete(id);
    }
    startScoped(engine) {
        return scope.run(this.scopes.get(engine.metadata.id), () => engine.start());
    }
    network;
    setCommunication(network) { this.network = network; }
    async initializeEngine(engine, context) {
        const id = engine.metadata.id;
        this.release(id);
        const disposers = new Set();
        this.scopes.set(id, disposers);
        const scoped = this.network ? { ...context, communication: this.network.channel(id) } : context;
        try {
            await scope.run(disposers, () => engine.initialize(scoped));
        }
        catch (error) {
            this.release(id);
            throw error;
        }
    }
    engines = new Map();
    initializedEngines = new Set();
    startedEngines = [];
    context = null;
    unsubscribeRegistry;
    register(engine) {
        if (this.engines.has(engine.metadata.id)) {
            throw new Error(`Engine with ID ${engine.metadata.id} is already registered.`);
        }
        this.engines.set(engine.metadata.id, engine);
    }
    get(id) {
        return this.engines.get(id);
    }
    isStarted(id) {
        return this.startedEngines.includes(id);
    }
    list() {
        return Array.from(this.engines.values());
    }
    async discoverAndLoad(context) {
        this.context = context;
        // 1. Subscribe to events on EventBus
        if (!this.unsubscribeRegistry) {
            const bus = context.getEventBus();
            if (bus) {
                const reload = async (payload) => {
                    console.log('[EngineManager] Registry change detected via EventBus payload:', payload);
                    try {
                        await this.reload();
                    }
                    catch (err) {
                        console.error('[EngineManager] Auto-reload failed on RuntimeRegistryUpdated event:', err.message);
                    }
                };
                bus.on('RuntimeRegistryUpdated', reload);
                this.unsubscribeRegistry = () => bus.off('RuntimeRegistryUpdated', reload);
            }
        }
        // 2. Load registry engines via RegistryLoader
        const validatedEngines = await RegistryLoader.loadRegistry(context);
        for (const engine of validatedEngines) {
            try {
                const inst = new engine.classRef();
                this.register(inst);
                console.log(`[EngineManager] Registered discovered engine: ${engine.entry.id}`);
            }
            catch (err) {
                console.error(`[EngineManager] Failed to instantiate engine ${engine.entry.id}:`, err.message || err);
            }
        }
    }
    // --- Granular Lifecycle Control Methods ---
    async reload() {
        if (!this.context) {
            throw new Error('EngineManager has not been initialized with a runtime context yet.');
        }
        console.log('[EngineManager] Hot-reloading all registered engines...');
        await this.shutdownAll();
        this.engines.clear();
        this.startedEngines = [];
        await this.discoverAndLoad(this.context);
        await this.initializeAll(this.context);
        await this.startAll();
        console.log('[EngineManager] Hot-reload complete.');
    }
    async reloadEngine(engineId) {
        if (!this.context) {
            throw new Error('EngineManager has not been initialized with a runtime context yet.');
        }
        console.log(`[EngineManager] Reloading single engine: ${engineId}`);
        // Stop and unregister if already loaded
        await this.stopEngine(engineId);
        // Load registry to find new entry
        const validatedEngines = await RegistryLoader.loadRegistry(this.context);
        const target = validatedEngines.find(e => e.entry.id.toLowerCase() === engineId.toLowerCase());
        if (!target) {
            throw new Error(`Engine "${engineId}" not found in validated registry entries.`);
        }
        const inst = new target.classRef();
        this.register(inst);
        this.initializedEngines.add(inst.metadata.id);
        await this.initializeEngine(inst, this.context);
        if (inst.metadata.autoStart) {
            await this.startScoped(inst);
            this.startedEngines.push(inst.metadata.id);
        }
        console.log(`[EngineManager] Engine "${engineId}" successfully reloaded.`);
    }
    async startEngine(engineId) {
        if (!this.context) {
            throw new Error('EngineManager has not been initialized with a runtime context.');
        }
        let engine = this.engines.get(engineId);
        if (!engine) {
            const entry = (await RegistryLoader.loadRegistry(this.context)).find(e => e.entry.id === engineId);
            if (!entry)
                throw new Error(`Engine "${engineId}" is not registered.`);
            engine = new entry.classRef();
            this.register(engine);
        }
        if (this.startedEngines.includes(engineId)) {
            console.log(`[EngineManager] Engine "${engineId}" is already running.`);
            return;
        }
        console.log(`[EngineManager] Starting engine "${engineId}"...`);
        this.initializedEngines.add(engineId);
        await this.initializeEngine(engine, this.context);
        await this.startScoped(engine);
        this.startedEngines.push(engineId);
    }
    async stopEngine(engineId) {
        const engine = this.engines.get(engineId);
        if (!engine) {
            console.log(`[EngineManager] Engine "${engineId}" is not currently registered.`);
            return;
        }
        console.log(`[EngineManager] Stopping engine "${engineId}"...`);
        this.release(engineId);
        try {
            await engine.shutdown();
        }
        catch (e) {
            console.error(`[EngineManager] Error shutting down engine ${engineId}:`, e.message || e);
        }
        this.startedEngines = this.startedEngines.filter(id => id !== engineId);
        this.initializedEngines.delete(engineId);
        this.engines.delete(engineId);
    }
    // --- Lifecycle Executions ---
    getLoadOrder() {
        const visited = new Set();
        const temp = new Set();
        const order = [];
        const visit = (id) => {
            if (temp.has(id)) {
                throw new Error(`ENGN-4002: Circular dependency detected involving engine ${id}`);
            }
            if (!visited.has(id)) {
                temp.add(id);
                const engine = this.engines.get(id);
                if (engine && engine.metadata.dependencies) {
                    for (const depId of engine.metadata.dependencies) {
                        if (!this.engines.has(depId)) {
                            throw new Error(`ENGN-4001: Missing engine dependency: ${depId} required by ${id}`);
                        }
                        visit(depId);
                    }
                }
                temp.delete(id);
                visited.add(id);
                order.push(id);
            }
        };
        for (const id of this.engines.keys()) {
            visit(id);
        }
        return order;
    }
    async initializeAll(context) {
        const order = this.getLoadOrder();
        for (const id of order) {
            const engine = this.engines.get(id);
            try {
                console.log(`[EngineManager] Initializing engine: ${engine.metadata.displayName}...`);
                this.initializedEngines.add(id);
                await this.initializeEngine(engine, context);
            }
            catch (err) {
                throw new Error(`ENGN-4003: Failed to initialize engine ${id}: ${err.message || err}`);
            }
        }
    }
    async startAll() {
        const order = this.getLoadOrder();
        for (const id of order) {
            const engine = this.engines.get(id);
            if (engine.metadata.autoStart && !this.startedEngines.includes(id)) {
                try {
                    console.log(`[EngineManager] Starting engine: ${engine.metadata.displayName}...`);
                    await this.startScoped(engine);
                    this.startedEngines.push(id);
                }
                catch (err) {
                    throw new Error(`ENGN-4004: Failed to start engine ${id}: ${err.message || err}`);
                }
            }
        }
    }
    async shutdownAll() {
        const order = [...this.initializedEngines].reverse();
        const errors = [];
        for (const id of order) {
            this.release(id);
            const engine = this.engines.get(id);
            if (engine) {
                try {
                    console.log(`[EngineManager] Shutting down engine: ${engine.metadata.displayName}...`);
                    await engine.shutdown();
                }
                catch (err) {
                    console.error(`[EngineManager] Error shutting down engine ${id}:`, err);
                    errors.push(err);
                }
            }
        }
        this.startedEngines = [];
        this.initializedEngines.clear();
        if (errors.length)
            throw new AggregateError(errors, 'Engine shutdown failed');
    }
    async shutdown() {
        this.unsubscribeRegistry?.();
        this.unsubscribeRegistry = undefined;
        try {
            await this.shutdownAll();
        }
        finally {
            this.engines.clear();
            this.network = undefined;
            this.context = null;
        }
    }
}
export const engineManager = new EngineManager();
