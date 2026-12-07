// ADMIN_DB_SSL (config/db.js): TLS stays on unless explicitly set to "false",
// and unrecognised values fail at startup instead of guessing.

// Loads config/db.js fresh, with dotenv and mysql2 mocked so no real .env is
// read and no real pool is created. Returns the module and the options each
// pool was created with: [flexisip, admin].
function loadDbConfig(env) {
  const originalEnv = process.env;
  process.env = { ...originalEnv, ...env };
  const createPool = jest.fn(() => ({}));
  let mod;
  try {
    jest.isolateModules(() => {
      jest.doMock('dotenv', () => ({ config: jest.fn() }));
      jest.doMock('mysql2/promise', () => ({ createPool }));
      mod = require('../config/db');
    });
  } finally {
    process.env = originalEnv;
  }
  return { mod, poolOptions: createPool.mock.calls.map(([opts]) => opts) };
}

describe('adminSslOption', () => {
  const { adminSslOption } = loadDbConfig({ ADMIN_DB_SSL: 'true' }).mod;

  test.each([undefined, '', '  ', 'true', 'TRUE', ' true '])(
    'enables TLS with identity verification for %p',
    (value) => {
      expect(adminSslOption(value)).toEqual({ verifyIdentity: true });
    }
  );

  test.each(['false', 'FALSE', ' false '])('disables TLS for %p', (value) => {
    expect(adminSslOption(value)).toBeUndefined();
  });

  test.each(['flase', '0', '1', 'no', 'off'])('rejects unrecognised value %p', (value) => {
    expect(() => adminSslOption(value)).toThrow(/Invalid ADMIN_DB_SSL/);
  });
});

describe('admin pool ssl option', () => {
  const loadPoolOptions = (env) => loadDbConfig(env).poolOptions;

  test('uses TLS with verifyIdentity when ADMIN_DB_SSL is unset', () => {
    const [, admin] = loadPoolOptions({ ADMIN_DB_SSL: undefined });
    expect(admin.ssl).toEqual({ verifyIdentity: true });
  });

  test('uses TLS with verifyIdentity when ADMIN_DB_SSL is "true"', () => {
    const [, admin] = loadPoolOptions({ ADMIN_DB_SSL: 'true' });
    expect(admin.ssl).toEqual({ verifyIdentity: true });
  });

  test('connects without TLS when ADMIN_DB_SSL is "false"', () => {
    const [flexisip, admin] = loadPoolOptions({ ADMIN_DB_SSL: 'false' });
    expect(admin.ssl).toBeUndefined();
    // The flexisip pool is unaffected by ADMIN_DB_SSL.
    expect(flexisip.ssl).toBeUndefined();
  });

  test('fails to load on an unrecognised ADMIN_DB_SSL value', () => {
    expect(() => loadPoolOptions({ ADMIN_DB_SSL: 'flase' })).toThrow(/Invalid ADMIN_DB_SSL/);
  });
});
