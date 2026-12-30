import { createHmac, timingSafeEqual } from 'crypto';

/** Whether X-RPGMeet-Signature is the HMAC-SHA256 of the body with the webhook's secret. */
export function isSigned(secret: string, body: Buffer, header: unknown): boolean {
	if (typeof header !== 'string') return false;
	const want = Buffer.from(`sha256=${createHmac('sha256', secret).update(body).digest('hex')}`);
	const got = Buffer.from(header);
	return got.length === want.length && timingSafeEqual(got, want);
}
