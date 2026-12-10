export interface KVNamespaceLike {
	get(key: string, type?: 'text' | 'json'): Promise<unknown>;
	put(
		key: string,
		value: string,
		options?: { expirationTtl?: number; metadata?: Record<string, unknown> },
	): Promise<void>;
}

export interface Env {
	CURIO_SHARE_KV?: KVNamespaceLike;
	APP_ORIGIN?: string;
	API_ORIGIN?: string;
}

export interface ExecutionContextLike {
	waitUntil(promise: Promise<unknown>): void;
	passThroughOnException(): void;
}

export interface SharePayloadRequest {
	payload?: unknown;
	title?: string;
	kind?: 'template' | 'character' | 'bundle';
	ttlSeconds?: number;
}

export interface SharePayloadResponse {
	shareId: string;
	shareUrl: string;
	previewUrl: string;
	statelessHashUrl: string;
	expiresAt: number;
	storedInKv: boolean;
}

export interface ValidationSummary {
	title: string;
	subtitle: string;
	genre: string;
	setCount: number;
	setNames: string[];
	primaryColor: string;
	secondaryColor: string;
	accentColor: string;
}

export interface ValidationResult {
	valid: boolean;
	kind: 'template' | 'character' | 'bundle' | 'unknown';
	errors: string[];
	warnings: string[];
	summary: ValidationSummary | null;
}
