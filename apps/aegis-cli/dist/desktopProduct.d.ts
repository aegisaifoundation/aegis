export declare function desktopAccount(root: string): {
    capabilities: import("./access.js").Capability[];
    device: any;
    website: boolean;
    uid: string;
    subject: string;
    role: "admin" | "operator" | "organizer" | "client";
    expires: number;
    managed: boolean;
} | {
    managed: boolean;
    subject: string;
    role: string;
    capabilities: import("./access.js").Capability[];
    device: any;
    website: boolean;
    expires?: undefined;
} | {
    managed: boolean;
    subject: any;
    role: "admin";
    capabilities: import("./access.js").Capability[];
    device: any;
    website?: undefined;
    expires?: undefined;
} | {
    managed: boolean;
    subject: string;
    role: string;
    capabilities: import("./access.js").Capability[];
    device: any;
    website?: undefined;
    expires?: undefined;
} | {
    managed: boolean;
    subject: any;
    role: import("./access.js").Role;
    capabilities: import("./access.js").Capability[];
    expires: any;
    device: any;
    website?: undefined;
} | {
    managed: boolean;
    role: string;
    subject: any;
    capabilities: string[];
};
export declare function guardDesktop(workspace: string, r: any): void;
export declare function desktopProduct(repo: string, workspace: string, call: (x: any) => Promise<string>, x: any): Promise<any>;
