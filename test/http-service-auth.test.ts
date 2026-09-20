import { createServiceRequestHeaders, signServiceRequest, verifyServiceRequest, SERVICE_AUTH_HEADER, signEnvelope } from '../src';

const options = { secret: 'test-service-secret', serviceId: 'platform-api', audience: 'message-queue' };
const request = { method: 'POST', target: '/api/v1/queues/example/messages?batch=1', body: '{"body":"hello"}' };
const verifier = { secret: options.secret, allowedServices: ['platform-api'], audience: options.audience };

test('verifies exact HTTP operation using the existing rotating-secret envelope', () => {
  const header = signServiceRequest(request, options);
  expect(verifyServiceRequest(header, request, { ...verifier, secret: ['new-secret', options.secret] }))
    .toEqual({ ok: true, serviceId: 'platform-api' });
});

test.each([
  { ...request, method: 'DELETE' },
  { ...request, target: '/api/v1/queues/another/messages?batch=1' },
  { ...request, target: '/api/v1/queues/example/messages?batch=2' },
  { ...request, body: '{"body":"changed"}' },
])('rejects changing signed operation %#', changed => {
  expect(verifyServiceRequest(signServiceRequest(request, options), changed, verifier).ok).toBe(false);
});

test('rejects a different service audience, caller, and legacy body-only signature', () => {
  const header = signServiceRequest(request, options);
  expect(verifyServiceRequest(header, request, { ...verifier, audience: 'registry' }).ok).toBe(false);
  expect(verifyServiceRequest(header, request, { ...verifier, allowedServices: ['gateway'] }).ok).toBe(false);
  expect(verifyServiceRequest(signEnvelope(request.body, options), request, verifier).ok).toBe(false);
});

test('expires after 60 seconds and rejects excessive future clock skew', () => {
  const header = signServiceRequest(request, options);
  expect(verifyServiceRequest(header, request, { ...verifier, nowMs: Date.now() + 61_000 }))
    .toEqual({ ok: false, reason: 'stale' });
  expect(verifyServiceRequest(header, request, { ...verifier, nowMs: Date.now() - 11_000 }))
    .toEqual({ ok: false, reason: 'future-skew' });
});

test('client hook signs the transmitted path/query and body on each call', () => {
  const headers = createServiceRequestHeaders(options)({ url: 'http://mq:3000' + request.target,
    method: request.method, body: request.body });
  expect(verifyServiceRequest(headers[SERVICE_AUTH_HEADER], request, verifier).ok).toBe(true);
});

test.each(['http://mq/path#fragment', 'http://user:password@mq/path', 'file:///tmp/file'])('rejects ambiguous URL %s', url => {
  expect(() => createServiceRequestHeaders(options)({ url, method: 'GET', body: '' })).toThrow();
});

test('rejects invalid configuration and non-origin request targets', () => {
  expect(() => createServiceRequestHeaders({ ...options, secret: ' ' })).toThrow();
  expect(() => createServiceRequestHeaders({ ...options, audience: ' ' })).toThrow();
  expect(() => signServiceRequest({ ...request, target: 'http://mq/path' }, options)).toThrow();
});
