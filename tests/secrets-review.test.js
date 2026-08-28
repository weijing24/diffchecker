const assert = require('assert');
const crypto = require('crypto').webcrypto;
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const { TextEncoder } = require('util');

const context = { crypto, TextEncoder };
vm.createContext(context);
vm.runInContext(
  fs.readFileSync(path.join(__dirname, '..', 'secrets-review.js'), 'utf8'),
  context
);

async function run() {
  assert.throws(
    () => context.parseSecretInput('asdasdasd', 'Original'),
    error => error.code === 'SECRET_INPUT_ERROR' && error.message.includes('not valid JSON')
  );

  const reordered = await context.buildSecretReview(
    JSON.stringify({ database: { user: 'app', password: 'old' }, enabled: true }),
    JSON.stringify({ enabled: true, database: { password: 'new-secret', user: 'app' } })
  );
  assert.strictEqual(reordered.stats.changed, 1);
  assert.strictEqual(reordered.stats.unchanged, 2);
  assert.strictEqual(reordered.rows.find(row => row.status === 'changed').path, '$.database.password');
  assert(!reordered.summary.includes('old'));
  assert(!reordered.summary.includes('new-secret'));

  const originalSecret = { AGENT_GW: 'key-a', ANNOUNCEMENT: 'key-b', API_GATEWAY: 'key-c' };
  const modifiedSecret = { ANNOUNCEMENT: 'key-b', API_GATEWAY: 'key-c' };
  const removedKey = await context.buildSecretReview(
    JSON.stringify(originalSecret, null, 2),
    `{\n   "ANNOUNCEMENT": "key-b",\n  "API_GATEWAY": "key-c"\n}`
  );
  assert.strictEqual(removedKey.stats.removed, 1);
  assert.strictEqual(removedKey.stats.added, 0);
  assert.strictEqual(removedKey.stats.changed, 0);
  assert.strictEqual(removedKey.rows.find(row => row.status === 'removed').path, '$.AGENT_GW');

  const awsEnvelope = JSON.stringify({
    ARN: 'arn:aws:secretsmanager:eu-central-1:123456789012:secret:test',
    Name: 'test',
    SecretString: JSON.stringify({ token: 'one' })
  });
  const awsChangedEnvelope = JSON.stringify({
    ARN: 'arn:aws:secretsmanager:eu-central-1:123456789012:secret:test',
    Name: 'test',
    SecretString: JSON.stringify({ token: 'two' })
  });
  const extracted = await context.buildSecretReview(awsEnvelope, awsChangedEnvelope);
  assert.strictEqual(extracted.original.source, 'AWS CLI SecretString');
  assert.strictEqual(extracted.rows.length, 1);
  assert.strictEqual(extracted.rows[0].path, '$.token');

  const duplicate = context.parseSecretInput('{"token":"first","token":"second"}', 'Original');
  assert(duplicate.warnings[0].includes('duplicate keys'));
  assert(duplicate.warnings[0].includes('$.token'));

  const oldPem = '-----BEGIN PUBLIC KEY-----\nAAA\n-----END PUBLIC KEY-----\n';
  const newPem = '-----BEGIN PUBLIC KEY-----\nBBB\n-----END PUBLIC KEY-----\n';
  const pemReview = await context.buildSecretReview(
    JSON.stringify({ key: oldPem }),
    JSON.stringify({ key: newPem })
  );
  assert(pemReview.rows[0].oldDescription.includes('PEM PUBLIC KEY'));
  assert(pemReview.rows[0].oldDescription.includes('SHA-256'));
  assert(!pemReview.summary.includes('AAA'));
  assert(!pemReview.summary.includes('BBB'));

  const fallbackContext = { TextEncoder };
  vm.createContext(fallbackContext);
  vm.runInContext(
    fs.readFileSync(path.join(__dirname, '..', 'secrets-review.js'), 'utf8'),
    fallbackContext
  );
  assert.strictEqual(
    await fallbackContext.sha256Hex('abc'),
    'ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad'
  );
  const fallbackPemReview = await fallbackContext.buildSecretReview(
    JSON.stringify({ key: oldPem }),
    JSON.stringify({ key: newPem })
  );
  assert(fallbackPemReview.rows[0].oldDescription.includes('SHA-256'));

  const typeChange = await context.buildSecretReview('{"port":"443"}', '{"port":443}');
  assert.strictEqual(typeChange.stats.typeChanged, 1);
  assert.strictEqual(typeChange.rows[0].status, 'type-changed');

  const unsafeValue = await context.buildSecretReview(
    '{"token":"configured","optional":"configured"}',
    '{"token":"changeme","optional":null}'
  );
  assert(unsafeValue.warnings.includes('$.token changed to a placeholder value'));
  assert(unsafeValue.warnings.includes('$.optional changed to null'));
  assert(!unsafeValue.summary.includes('changeme'));

  console.log('secrets-review tests passed');
}

run().catch(error => {
  console.error(error);
  process.exitCode = 1;
});
