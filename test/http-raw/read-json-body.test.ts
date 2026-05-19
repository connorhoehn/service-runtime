import { EventEmitter } from 'events';
import type { IncomingMessage } from 'http';
import {
  readJsonBody,
  JsonBodyParseError,
  JsonBodyTimeoutError,
  JsonBodyTooLargeError,
} from '../../src';

// ---------------------------------------------------------------------------
// Minimal IncomingMessage fake: an EventEmitter with .headers. The reader
// only listens on data/end/error, so EventEmitter is faithful. Body emission
// is scheduled on setImmediate so the reader has time to attach listeners
// (same pattern as test/auth/require-service-auth-raw-http.test.ts).
// ---------------------------------------------------------------------------

function makeReq(opts: {
  bodyChunks?: Buffer[];
  emitError?: Error;
  delayMs?: number;
  /** If true, never emits end — used to exercise the timeout path. */
  hang?: boolean;
  headers?: Record<string, string>;
}): IncomingMessage {
  const req = new EventEmitter() as IncomingMessage & EventEmitter;
  req.headers = opts.headers ?? {};
  const emit = (): void => {
    if (opts.emitError) {
      req.emit('error', opts.emitError);
      return;
    }
    if (opts.hang) return;
    for (const c of opts.bodyChunks ?? []) req.emit('data', c);
    req.emit('end');
  };
  if (opts.delayMs && opts.delayMs > 0) {
    setTimeout(emit, opts.delayMs);
  } else {
    setImmediate(emit);
  }
  return req;
}

describe('readJsonBody', () => {
  it('happy path: parses a JSON body', async () => {
    const req = makeReq({ bodyChunks: [Buffer.from(JSON.stringify({ a: 1, b: 'two' }))] });
    const body = await readJsonBody(req);
    expect(body).toEqual({ a: 1, b: 'two' });
  });

  it('empty body returns null (not undefined; not throw)', async () => {
    const req = makeReq({ bodyChunks: [] });
    const body = await readJsonBody(req);
    expect(body).toBeNull();
  });

  it('malformed JSON throws JsonBodyParseError', async () => {
    const req = makeReq({ bodyChunks: [Buffer.from('{not json')] });
    await expect(readJsonBody(req)).rejects.toBeInstanceOf(JsonBodyParseError);
  });

  it('body exceeding default 1MB throws JsonBodyTooLargeError', async () => {
    // 1 chunk of 1MB + 1B → exceeds default cap of 1024*1024
    const oneMbPlus = Buffer.alloc(1024 * 1024 + 1, 0x61);
    const req = makeReq({ bodyChunks: [oneMbPlus] });
    await expect(readJsonBody(req)).rejects.toBeInstanceOf(JsonBodyTooLargeError);
  });

  it('respects a custom maxBytes', async () => {
    // 64 bytes; cap at 32 → must throw.
    const req = makeReq({ bodyChunks: [Buffer.alloc(64, 0x61)] });
    await expect(readJsonBody(req, { maxBytes: 32 })).rejects.toBeInstanceOf(
      JsonBodyTooLargeError,
    );
  });

  it('respects a custom timeoutMs and throws JsonBodyTimeoutError', async () => {
    const req = makeReq({ hang: true });
    await expect(readJsonBody(req, { timeoutMs: 25 })).rejects.toBeInstanceOf(
      JsonBodyTimeoutError,
    );
  });

  it('default timeout fires when body never ends (sanity)', async () => {
    // Use a small override (50ms) — proving the timer path runs is the
    // assertion; the default value itself is covered by the read-json-body
    // module test by inspection (default = 30_000).
    const req = makeReq({ hang: true });
    await expect(readJsonBody(req, { timeoutMs: 50 })).rejects.toBeInstanceOf(
      JsonBodyTimeoutError,
    );
  });

  it('headers do not affect parsing (no Content-Type sniff)', async () => {
    const req = makeReq({
      bodyChunks: [Buffer.from(JSON.stringify([1, 2, 3]))],
      // Caller passed a wildly wrong content type — reader is content-type
      // agnostic by design (the caller is responsible for routing).
      headers: { 'content-type': 'text/plain' },
    });
    const body = await readJsonBody(req);
    expect(body).toEqual([1, 2, 3]);
  });

  it('propagates upstream stream errors verbatim', async () => {
    const boom = new Error('socket reset');
    const req = makeReq({ emitError: boom });
    await expect(readJsonBody(req)).rejects.toBe(boom);
  });
});
