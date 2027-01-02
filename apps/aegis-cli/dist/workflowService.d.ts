export declare function serviceStatus(root: string): {
    projects: any;
    active: boolean;
    startup: boolean;
    lastCheck: any;
    results: any;
};
export declare function serviceProject(root: string, project: string, enabled: boolean): {
    projects: any;
    active: boolean;
    startup: boolean;
    lastCheck: any;
    results: any;
};
export declare function configureStartup(root: string, enabled: boolean): {
    projects: any;
    active: boolean;
    startup: boolean;
    lastCheck: any;
    results: any;
};
export declare function launchService(root: string): {
    projects: any;
    active: boolean;
    startup: boolean;
    lastCheck: any;
    results: any;
} | {
    starting: boolean;
};
export declare function stopService(root: string): {
    stopping: boolean;
    detail: string;
};
export declare function runService(root: string, signal?: AbortSignal, interval?: number): Promise<void>;
