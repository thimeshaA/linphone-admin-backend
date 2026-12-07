require('dotenv').config({ quiet: true });
const mysql = require('mysql2/promise');

// ADMIN_DB_SSL controls TLS on the admin DB connection.
//
// "true" (or unset/empty - the default): connect over TLS with
// verifyIdentity, which checks that the server certificate actually belongs
// to ADMIN_DB_HOST, not just that it's signed by a CA mysql2/Node trusts.
// rejectUnauthorized is mysql2's default (true), so an untrusted or
// self-signed certificate is rejected as well. Use this for any admin DB
// reached over a real network.
//
// "false": no TLS. Only for the admin-db container on the private Podman
// network (deploy/quadlet/admin-db.container), which publishes no port and
// has no certificate.
//
// Any other value throws at startup: a typo like "flase" should fail loudly
// rather than quietly pick one of the two behaviours.
function adminSslOption(value) {
  const v = (value ?? '').trim().toLowerCase();
  if (v === '' || v === 'true') return { verifyIdentity: true };
  if (v === 'false') return undefined;
  throw new Error(`Invalid ADMIN_DB_SSL value "${value}" - expected "true" or "false"`);
}

const flexisipPool = mysql.createPool({
  host: process.env.FLEXISIP_DB_HOST,
  port: process.env.FLEXISIP_DB_PORT,
  user: process.env.FLEXISIP_DB_USER,
  password: process.env.FLEXISIP_DB_PASSWORD,
  database: process.env.FLEXISIP_DB_NAME,
  waitForConnections: true,
  connectionLimit: 10,
});

const adminPool = mysql.createPool({
  host: process.env.ADMIN_DB_HOST,
  port: process.env.ADMIN_DB_PORT,
  user: process.env.ADMIN_DB_USER,
  password: process.env.ADMIN_DB_PASSWORD,
  database: process.env.ADMIN_DB_NAME,
  waitForConnections: true,
  connectionLimit: 10,
  // wallets/wallet_ledger/settings store DECIMAL columns (balance_usd,
  // amount_usd, renewal_cost_usd) - without this, mysql2 returns them as
  // strings, which would silently break arithmetic like balance comparisons
  // and the owed-accounts calculation.
  decimalNumbers: true,
  ssl: adminSslOption(process.env.ADMIN_DB_SSL),
});

module.exports = { flexisipPool, adminPool, adminSslOption };
