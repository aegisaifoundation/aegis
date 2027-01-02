type SiteRole = 'admin' | 'operator' | 'organizer' | 'client';
export declare function websiteSummary(root: string): {
    uid: string;
    subject: string;
    role: SiteRole;
    expires: number;
} | null;
export declare function websiteLogin(root: string, email: string, password: string, request?: typeof fetch): Promise<{
    uid: string;
    subject: string;
    role: SiteRole;
    expires: number;
} | null>;
export declare function websiteRefresh(root: string, request?: typeof fetch): Promise<{
    uid: string;
    subject: string;
    role: SiteRole;
    expires: number;
} | null>;
export declare function websiteLogout(root: string): {
    signedOut: boolean;
};
export {};
