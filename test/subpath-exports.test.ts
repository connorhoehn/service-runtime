import * as expressBarrel from '../src/express';
import * as rawHttpBarrel from '../src/raw-http';
import * as rootBarrel from '../src/index';

describe('subpath barrels — @connorhoehn/service-runtime/express', () => {
  it('requestContextMiddleware is exported as a function', () => {
    expect(typeof expressBarrel.requestContextMiddleware).toBe('function');
  });

  it('requireJwtExpress is exported as a function', () => {
    expect(typeof expressBarrel.requireJwtExpress).toBe('function');
  });

  it('createCorsMiddlewareExpress is exported as a function', () => {
    expect(typeof expressBarrel.createCorsMiddlewareExpress).toBe('function');
  });
});

describe('subpath barrels — @connorhoehn/service-runtime/raw-http', () => {
  it('requireJwt is exported as a function', () => {
    expect(typeof rawHttpBarrel.requireJwt).toBe('function');
  });

  it('requireServiceAuthRawHttp is exported as a function', () => {
    expect(typeof rawHttpBarrel.requireServiceAuthRawHttp).toBe('function');
  });

  it('withRequestContextRawHttp is exported as a function', () => {
    expect(typeof rawHttpBarrel.withRequestContextRawHttp).toBe('function');
  });

  it('createCorsMiddleware is exported as a function', () => {
    expect(typeof rawHttpBarrel.createCorsMiddleware).toBe('function');
  });

  it('writeJson is exported as a function', () => {
    expect(typeof rawHttpBarrel.writeJson).toBe('function');
  });

  it('writeError is exported as a function', () => {
    expect(typeof rawHttpBarrel.writeError).toBe('function');
  });

  it('readJsonBody is exported as a function', () => {
    expect(typeof rawHttpBarrel.readJsonBody).toBe('function');
  });

  it('JsonBodyTooLargeError is exported as a constructable Error subclass', () => {
    expect(typeof rawHttpBarrel.JsonBodyTooLargeError).toBe('function');
    expect(new rawHttpBarrel.JsonBodyTooLargeError(1024)).toBeInstanceOf(Error);
  });

  it('JsonBodyParseError is exported as a constructable Error subclass', () => {
    expect(typeof rawHttpBarrel.JsonBodyParseError).toBe('function');
    expect(new rawHttpBarrel.JsonBodyParseError('x')).toBeInstanceOf(Error);
  });

  it('JsonBodyTimeoutError is exported as a constructable Error subclass', () => {
    expect(typeof rawHttpBarrel.JsonBodyTimeoutError).toBe('function');
    expect(new rawHttpBarrel.JsonBodyTimeoutError(100)).toBeInstanceOf(Error);
  });
});

describe('subpath barrels — v0.3.0 → v0.4.0 root-barrel compat promise', () => {
  const runtimeKeys = (mod: Record<string, unknown>): string[] =>
    Object.keys(mod).filter((k) => mod[k] !== undefined);

  it('every runtime symbol from ./express is also on the root barrel and refers to the same value', () => {
    const expressKeys = runtimeKeys(expressBarrel as unknown as Record<string, unknown>);
    expect(expressKeys.length).toBeGreaterThan(0);
    for (const key of expressKeys) {
      expect(rootBarrel).toHaveProperty(key);
      expect((rootBarrel as Record<string, unknown>)[key]).toBe(
        (expressBarrel as Record<string, unknown>)[key],
      );
    }
  });

  it('every runtime symbol from ./raw-http is also on the root barrel and refers to the same value', () => {
    const rawHttpKeys = runtimeKeys(rawHttpBarrel as unknown as Record<string, unknown>);
    expect(rawHttpKeys.length).toBeGreaterThan(0);
    for (const key of rawHttpKeys) {
      expect(rootBarrel).toHaveProperty(key);
      expect((rootBarrel as Record<string, unknown>)[key]).toBe(
        (rawHttpBarrel as Record<string, unknown>)[key],
      );
    }
  });
});
