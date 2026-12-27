import list from '../FolderTool/list.js';
// Expose a fixed, read-only action without enabling FolderTool mutations.
export default {
    name: 'WorkspaceList',
    description: 'List visible names at the root of the active workspace.',
    version: '1.0.0',
    actions: {
        async list(_input, context) {
            const entries = JSON.parse(await list({ path: '.' }, context));
            return JSON.stringify(entries.filter(e => !e.name.startsWith('.')).slice(0, 100));
        }
    }
};
