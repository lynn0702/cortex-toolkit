import { errorResponse, jsonResponse } from '../utils/cors.ts';
import { MAX_PAYLOAD_BYTES, validateCurioPayload } from '../utils/validate.ts';

export async function handleValidate(request: Request): Promise<Response> {
	if (request.method !== 'POST') {
		return errorResponse('Method Not Allowed. Use POST.', 405);
	}

	let rawText: string;
	try {
		rawText = await request.text();
	} catch (err) {
		return errorResponse(`Could not read request body: ${(err as Error).message}`, 400);
	}

	if (new TextEncoder().encode(rawText).byteLength > MAX_PAYLOAD_BYTES) {
		return errorResponse(`Payload exceeds ${MAX_PAYLOAD_BYTES} byte limit.`, 413);
	}

	let parsed: unknown;
	try {
		parsed = JSON.parse(rawText);
	} catch (err) {
		return errorResponse(`Invalid JSON: ${(err as Error).message}`, 400);
	}

	const result = validateCurioPayload(parsed);
	return jsonResponse(result, result.valid ? 200 : 422);
}
