import { Bootloader } from './boot/Bootloader.js';
let stopping = false;
function requestShutdown(reason, exitCode = 0) {
    if (exitCode !== 0 || process.exitCode === undefined)
        process.exitCode = exitCode;
    if (stopping)
        return;
    stopping = true;
    console.log(`[Daemon] Shutting down (${reason}).`);
    // Keep a deadline for startup or shutdown hooks that never settle.
    const deadline = setTimeout(() => {
        console.error('[Daemon] Shutdown timed out.');
        process.exit(1);
    }, 10000);
    void startup.then(kernel => kernel.shutdown()).catch(error => {
        process.exitCode = 1;
        console.error('[Daemon] Shutdown failed:', error);
    }).finally(() => {
        // Let completed writes drain, but still enforce the deadline if a handle leaks.
        deadline.unref();
    });
}
process.on('SIGINT', () => requestShutdown('SIGINT'));
process.on('SIGTERM', () => requestShutdown('SIGTERM'));
process.on('uncaughtException', error => {
    console.error('[Daemon] Uncaught exception:', error);
    requestShutdown('uncaught exception', 1);
});
process.on('unhandledRejection', error => {
    console.error('[Daemon] Unhandled rejection:', error);
    requestShutdown('unhandled rejection', 1);
});
console.log('[Daemon] Initializing Aegis Runtime Daemon...');
const startup = Bootloader.boot(() => requestShutdown('IPC command'));
void startup.then(kernel => {
    if (kernel.status !== 'ACTIVE') {
        requestShutdown(`startup ended in ${kernel.status}`, 1);
    }
    else if (!stopping) {
        console.log('[Daemon] Aegis Runtime Daemon is fully initialized and active.');
    }
}).catch(error => {
    console.error('[Daemon] Fatal error during startup:', error);
    requestShutdown('startup failure', 1);
});
