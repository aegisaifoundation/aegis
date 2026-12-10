import path from 'path';
export function getIpcPath(workspacePath) {
    if (process.env.AEGIS_IPC_PATH)
        return process.env.AEGIS_IPC_PATH;
    if (process.platform === 'win32') {
        return '\\\\.\\pipe\\aegis_kernel_v1';
    }
    else {
        return path.join(workspacePath, 'runtime', 'aegis_kernel_v1.sock');
    }
}
