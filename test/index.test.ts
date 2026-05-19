import {
  SERVICE_AUTH_HEADER,
  CORRELATION_ID_HEADER,
  signEnvelope,
  verifyEnvelope,
  createLogger,
  makeHealthHandler,
  SIGNATURE_HEADER,
  generateWebhookSecret,
  computeSignature,
  computeSignatureHex,
  verifySignature,
  requireServiceAuthRawHttp,
} from '../src/index';

describe('index re-exports — package entry-point smoke test', () => {
  it('SERVICE_AUTH_HEADER is exported', () => {
    expect(typeof SERVICE_AUTH_HEADER).toBe('string');
    expect(SERVICE_AUTH_HEADER.length).toBeGreaterThan(0);
  });

  it('CORRELATION_ID_HEADER is exported', () => {
    expect(typeof CORRELATION_ID_HEADER).toBe('string');
    expect(CORRELATION_ID_HEADER.length).toBeGreaterThan(0);
  });

  it('signEnvelope is exported', () => { expect(typeof signEnvelope).toBe('function'); });
  it('verifyEnvelope is exported', () => { expect(typeof verifyEnvelope).toBe('function'); });
  it('createLogger is exported', () => { expect(typeof createLogger).toBe('function'); });
  it('makeHealthHandler is exported', () => { expect(typeof makeHealthHandler).toBe('function'); });

  it('SIGNATURE_HEADER is exported', () => {
    expect(typeof SIGNATURE_HEADER).toBe('string');
    expect(SIGNATURE_HEADER.length).toBeGreaterThan(0);
  });

  it('generateWebhookSecret is exported', () => { expect(typeof generateWebhookSecret).toBe('function'); });
  it('computeSignature is exported', () => { expect(typeof computeSignature).toBe('function'); });
  it('computeSignatureHex is exported', () => { expect(typeof computeSignatureHex).toBe('function'); });
  it('verifySignature is exported', () => { expect(typeof verifySignature).toBe('function'); });
  it('requireServiceAuthRawHttp is exported', () => { expect(typeof requireServiceAuthRawHttp).toBe('function'); });
});
