export declare function readJson(file: string, fallback?: any): any;
export declare function atomic(file: string, value: unknown): void;
export declare function boundedFile(file: string, limit?: number): NonSharedBuffer;
export declare function locked<T>(file: string, run: () => Promise<T>): Promise<T>;
