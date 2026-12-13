import test from 'node:test';
import assert from 'node:assert/strict';
import { isPrivateIp, assertSafeUrl, guardedLookup } from '../../src/modules/crawler/ssrf.js';

test('private and reserved IPv4 ranges are blocked', () => {
  for (const ip of [
    '127.0.0.1',
    '10.1.2.3',
    '172.16.5.5',
    '192.168.1.1',
    '169.254.169.254',
    '100.64.0.1',
    '0.0.0.0',
    '224.0.0.1',
    '255.255.255.255',
  ]) {
    assert.equal(isPrivateIp(ip), true, `${ip} must be blocked`);
  }
  assert.equal(isPrivateIp('93.184.216.34'), false);
  assert.equal(isPrivateIp('8.8.8.8'), false);
});

test('private and reserved IPv6 ranges are blocked', () => {
  for (const ip of ['::1', '::', 'fc00::1', 'fd12:3456::1', 'fe80::1', 'ff02::1', '::ffff:127.0.0.1', '::ffff:10.0.0.1', '2001:db8::1']) {
    assert.equal(isPrivateIp(ip), true, `${ip} must be blocked`);
  }
  assert.equal(isPrivateIp('2606:4700:4700::1111'), false);
});

test('assertSafeUrl rejects loopback, metadata and unsupported schemes', async () => {
  const lookup = async () => [{ address: '93.184.216.34', family: 4 }];
  await assert.rejects(() => assertSafeUrl('http://127.0.0.1/'), /blocked|not allowed/i);
  await assert.rejects(() => assertSafeUrl('http://localhost/'), /not allowed/i);
  await assert.rejects(() => assertSafeUrl('http://169.254.169.254/latest/meta-data'), /not allowed/i);
  await assert.rejects(() => assertSafeUrl('file:///etc/passwd'), /http/i);
  await assert.rejects(() => assertSafeUrl('javascript:alert(1)'), /http/i);
  await assert.rejects(() => assertSafeUrl('', { lookup }), /http/i);
  await assert.rejects(() => assertSafeUrl('https://example.com:22/', { lookup }), /port/i);
  await assert.rejects(() => assertSafeUrl('https://user:pass@example.com/', { lookup }), /credentials/i);
});

test('a host that resolves to a private address is rejected', async () => {
  const lookup = async () => [
    { address: '93.184.216.34', family: 4 },
    { address: '10.0.0.5', family: 4 },
  ];
  await assert.rejects(() => assertSafeUrl('https://example.com/', { lookup }), /blocked address/i);
});

test('guardedLookup answers with the callback API', async () => {
  const lookup = (hostname, options, callback) => {
    callback(null, [{ address: '93.184.216.34', family: 4 }]);
  };
  const result = await new Promise((resolve, reject) => {
    guardedLookup(lookup)('example.com', { all: true }, (error, addresses) =>
      error ? reject(error) : resolve(addresses),
    );
  });
  assert.deepEqual(result, [{ address: '93.184.216.34', family: 4 }]);
});

test('guardedLookup blocks a host that resolves to a private address', async () => {
  const lookup = (hostname, options, callback) => {
    callback(null, [{ address: '127.0.0.1', family: 4 }]);
  };
  await assert.rejects(
    () =>
      new Promise((resolve, reject) => {
        guardedLookup(lookup)('example.com', { all: true }, (error, addresses) =>
          error ? reject(error) : resolve(addresses),
        );
      }),
    /blocked address/i,
  );
});

test('a public host with public addresses is allowed', async () => {
  const lookup = async () => [{ address: '93.184.216.34', family: 4 }];
  const { url, addresses } = await assertSafeUrl('https://example.com/path', { lookup });
  assert.equal(url.hostname, 'example.com');
  assert.deepEqual(addresses, ['93.184.216.34']);
});
