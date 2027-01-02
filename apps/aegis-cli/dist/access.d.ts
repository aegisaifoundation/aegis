export type Capability = 'view' | 'chat' | 'memory' | 'tasks' | 'workflows' | 'devices' | 'packages' | 'updates' | 'administration';
export type Role = 'admin' | 'operator' | 'organizer' | 'client';
export declare function device(root: string): any;
export declare function account(root: string): {
    capabilities: Capability[];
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
    capabilities: Capability[];
    device: any;
    website: boolean;
    expires?: undefined;
} | {
    managed: boolean;
    subject: any;
    role: "admin";
    capabilities: Capability[];
    device: any;
    website?: undefined;
    expires?: undefined;
} | {
    managed: boolean;
    subject: string;
    role: string;
    capabilities: Capability[];
    device: any;
    website?: undefined;
    expires?: undefined;
} | {
    managed: boolean;
    subject: any;
    role: Role;
    capabilities: Capability[];
    expires: any;
    device: any;
    website?: undefined;
};
export declare function requireAccess(root: string, capability: Capability): void;
export declare function initializeOwner(root: string, name: string): {
    publicKey: string | NonSharedBuffer;
    capabilities: Capability[];
    device: any;
    website: boolean;
    uid: string;
    subject: string;
    role: "admin" | "operator" | "organizer" | "client";
    expires: number;
    managed: boolean;
} | {
    publicKey: string | NonSharedBuffer;
    managed: boolean;
    subject: string;
    role: string;
    capabilities: Capability[];
    device: any;
    website: boolean;
    expires?: undefined;
} | {
    publicKey: string | NonSharedBuffer;
    managed: boolean;
    subject: any;
    role: "admin";
    capabilities: Capability[];
    device: any;
    website?: undefined;
    expires?: undefined;
} | {
    publicKey: string | NonSharedBuffer;
    managed: boolean;
    subject: string;
    role: string;
    capabilities: Capability[];
    device: any;
    website?: undefined;
    expires?: undefined;
} | {
    publicKey: string | NonSharedBuffer;
    managed: boolean;
    subject: any;
    role: Role;
    capabilities: Capability[];
    expires: any;
    device: any;
    website?: undefined;
};
export declare function publicIssuer(root: string): string;
export declare function issueApproval(root: string, subject: string, role: Role, target: string, days: number): {
    payload: string;
    signature: string;
};
export declare function trustIssuer(root: string, pem: string): {
    trusted: boolean;
    fingerprint: string;
};
export declare function importApproval(root: string, token: unknown): {
    capabilities: Capability[];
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
    capabilities: Capability[];
    device: any;
    website: boolean;
    expires?: undefined;
} | {
    managed: boolean;
    subject: any;
    role: "admin";
    capabilities: Capability[];
    device: any;
    website?: undefined;
    expires?: undefined;
} | {
    managed: boolean;
    subject: string;
    role: string;
    capabilities: Capability[];
    device: any;
    website?: undefined;
    expires?: undefined;
} | {
    managed: boolean;
    subject: any;
    role: Role;
    capabilities: Capability[];
    expires: any;
    device: any;
    website?: undefined;
};
export declare function cliCapability(route: string, args: string[]): Capability;
