// test/config/load-config.test.ts

import { loadConfig, ConfigValidationError } from '../../src/config/load-config';

const noopLogger = { info: jest.fn(), warn: jest.fn(), error: jest.fn() };

describe('loadConfig', () => {
  it('returns typed config for valid env vars', async () => {
    const result = await loadConfig(
      {
        port: { env: 'PORT', type: 'number', required: true },
        name: { env: 'APP_NAME', type: 'string', required: true },
        debug: { env: 'DEBUG', type: 'boolean', default: false },
      },
      { env: { PORT: '3000', APP_NAME: 'test-app' } },
    );

    expect(result.port).toBe(3000);
    expect(result.name).toBe('test-app');
    expect(result.debug).toBe(false);
  });

  it('throws ConfigValidationError collecting all errors', async () => {
    await expect(
      loadConfig(
        {
          a: { env: 'MISSING_A', type: 'string', required: true },
          b: { env: 'MISSING_B', type: 'number', required: true },
        },
        { env: {} },
      ),
    ).rejects.toThrow(ConfigValidationError);

    try {
      await loadConfig(
        {
          a: { env: 'MISSING_A', type: 'string', required: true },
          b: { env: 'MISSING_B', type: 'number', required: true },
        },
        { env: {} },
      );
    } catch (err) {
      expect(err instanceof ConfigValidationError).toBe(true);
      expect((err as ConfigValidationError).errors).toHaveLength(2);
    }
  });

  it('uses default when env var is absent', async () => {
    const result = await loadConfig(
      { retries: { env: 'RETRIES', type: 'number', default: 3 } },
      { env: {} },
    );
    expect(result.retries).toBe(3);
  });

  it('runs validate callback and collects error', async () => {
    await expect(
      loadConfig(
        {
          port: {
            env: 'PORT',
            type: 'number',
            required: true,
            validate: (v: unknown) => ((v as number) < 1024 ? 'port must be >= 1024' : undefined),
          },
        },
        { env: { PORT: '80' } },
      ),
    ).rejects.toThrow('port must be >= 1024');
  });

  it('parses JSON fields', async () => {
    const result = await loadConfig(
      { tags: { env: 'TAGS', type: 'json' } },
      { env: { TAGS: '["a","b"]' } },
    );
    expect(result.tags).toEqual(['a', 'b']);
  });

  it('throws for bad JSON', async () => {
    await expect(
      loadConfig(
        { tags: { env: 'TAGS', type: 'json', required: true } },
        { env: { TAGS: 'not-json{' } },
      ),
    ).rejects.toThrow(ConfigValidationError);
  });

  it('gates prod-required field via requiredEnvVar', async () => {
    // Not required in dev (no NODE_ENV=production, no explicit flag).
    const result = await loadConfig(
      {
        secret: {
          env: 'SOME_SECRET',
          type: 'string',
          requiredEnvVar: 'SOME_SECRET_REQUIRED',
          default: 'dev-fallback',
        },
      },
      {
        env: { NODE_ENV: 'development' },
        logger: noopLogger,
      },
    );
    expect(result.secret).toBe('dev-fallback');
  });
});
