export declare function localServices(cli: string, workspace: string, config: string): {
    devices: {
        list: () => Promise<{
            id: string;
            name: string | null;
            connected: boolean;
        }[]>;
    };
    packages: {
        list: () => Promise<{
            id: string;
            name: string;
            version: string;
            type: string;
        }[]>;
        install: (archive: string) => Promise<string>;
        update: (id: string) => Promise<string>;
        verify: (id: string) => Promise<string>;
        remove: (id: string) => Promise<string>;
    };
    training: {
        list: () => Promise<string>;
        start: (sessionId: string) => Promise<string>;
    };
};
