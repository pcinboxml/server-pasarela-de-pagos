export declare function getProveedoresApiBase(): string;
export declare function canDelegateTechSmartToProveedores(authUserId?: number | null): boolean;
export declare function buildProveedoresServiceAuthHeader(userId: number): string;
export declare function postTechSmartToProveedores<T>(path: string, body: Record<string, unknown>, authUserId: number): Promise<T>;
//# sourceMappingURL=techsmart-proveedores.client.d.ts.map