'use strict';
// Integration test: creates a new, uniquely named local schema; never seeds moda_dev.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { execFileSync } = require('node:child_process');
require('dotenv').config({ path: path.resolve(__dirname, '../.env'), quiet: true });

test('catalog lifecycle on isolated MySQL: creation, upgrades, sales and recovery', { timeout: 180000 }, async t => {
  const url = new URL(process.env.DATABASE_URL);
  assert.equal(url.hostname, '127.0.0.1');
  assert.equal(url.pathname, '/moda_dev');
  const schema = `moda_demo_test_${Date.now()}_${process.pid}`;
  const container = process.env.MODA_DEMO_MYSQL_CONTAINER || 'moda-mysql-dev';
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'moda-catalog-test-'));
  process.env.MODA_DEMO_STATE_DIR = path.join(directory, 'state');
  process.env.MODA_DEMO_ASSETS_DIR = path.join(directory, 'assets');
  const user = decodeURIComponent(url.username);
  assert.match(user, /^[a-zA-Z0-9_]+$/);
  function rootSql(sql) {
    return execFileSync('docker', ['exec', '-i', container, 'sh', '-c',
      'MYSQL_PWD="$(cat "$MYSQL_ROOT_PASSWORD_FILE")" exec mysql --user=root'],
    { input: sql, stdio: ['pipe', 'pipe', 'pipe'], maxBuffer: 16 * 1024 * 1024 });
  }
  const structure = execFileSync('docker', ['exec', container, 'sh', '-c',
    'MYSQL_PWD="$(cat /run/secrets/mysql-app-password)" exec mysqldump --user="$MYSQL_USER" --no-data --skip-triggers --no-tablespaces --set-gtid-purged=OFF moda_dev'],
  { stdio: ['ignore', 'pipe', 'pipe'], maxBuffer: 16 * 1024 * 1024 });
  // All subsequent writes go to this new schema. No application/customer records are copied.
  rootSql(`CREATE DATABASE \`${schema}\`; GRANT ALL ON \`${schema}\`.* TO '${user}'@'%'; USE \`${schema}\`;\n${structure}`);
  url.pathname = `/${schema}`;
  process.env.DATABASE_URL = url.toString();
  const { PrismaClient } = require('@prisma/client');
  const db = new PrismaClient({ log: [] });
  const catalog = require('./seedDemoCatalog.cjs');
  const manifestPath = path.join(process.env.MODA_DEMO_STATE_DIR, 'manifest.json');
  const read = () => JSON.parse(fs.readFileSync(manifestPath));
  const write = value => fs.writeFileSync(manifestPath, JSON.stringify(value));
  const stockSnapshot = async () => ({
    sizes: await db.size.findMany({ orderBy: { id: 'asc' } }),
    stocks: await db.stock.findMany({ orderBy: { id: 'asc' } }),
    orders: await db.transaction.findMany({ include: { transactionDetails: true } }),
  });
  try {
    await t.test('prepare assets independently, then create current version and rerun', async () => {
      catalog.prepareAssets();
      await catalog.apply(db);
      assert.equal(read().revision, catalog.REVISION);
      assert.equal(await db.clothes.count(), 8);
      assert.equal(await db.stock.count(), 240);
      const sizes = await db.size.findMany();
      assert.equal(sizes.reduce((sum, s) => sum + s.quantity, 0), 960);
      assert.deepEqual([...new Set(sizes.map(s => s.quantity))].sort((a, b) => a - b), [0, 20, 24, 36, 40]);
      const before = await stockSnapshot();
      await catalog.apply(db);
      assert.deepEqual(await stockSnapshot(), before);
    });
    await t.test('upgrade all historical revisions without prefix requirements or stock changes', async () => {
      // A separate product must never be deleted by a catalog upgrade.
      const category = await db.category.findFirst();
      const unrelated = await db.clothes.create({ data: { name: 'Unrelated existing product', price: 1, description: 'Preserve me', categoryId: category.id } });
      for (const revision of [undefined, 2, 3, 4]) {
        const m = read(); m.revision = revision; write(m);
        for (const entry of m.products) await db.clothes.update({ where: { id: entry.id }, data: { name: `${revision === 3 ? '[MẪU LOCAL V2] ' : ''}Editable name ${entry.id}` } });
        const before = await stockSnapshot();
        await catalog.upgrade(db);
        assert.equal(read().revision, catalog.REVISION);
        assert.deepEqual(await stockSnapshot(), before);
        assert.ok(await db.clothes.findUnique({ where: { id: unrelated.id } }));
      }
    });
    await t.test('allow public-image-only setup without ignored source folder', () => {
      // Test the actual CLI in a fresh process so source configuration is reloaded.
      execFileSync(process.execPath, [path.join(__dirname, 'seedDemoCatalog.cjs'), '--check'], {
        env: { ...process.env, MODA_DEMO_SOURCE_DIR: path.join(directory, 'missing-source') }, stdio: 'pipe',
      });
    });
    await t.test('rename unused legacy XS without changing any quantities', async () => {
      const m = read(); m.revision = 2; write(m);
      const size = await db.size.findFirst({ where: { label: '2XL' } });
      await db.size.update({ where: { id: size.id }, data: { label: 'XS' } });
      const before = await db.stock.findMany({ orderBy: { id: 'asc' } });
      await catalog.upgrade(db);
      assert.equal((await db.size.findUnique({ where: { id: size.id } })).label, '2XL');
      assert.equal((await db.size.findUnique({ where: { id: size.id } })).quantity, size.quantity);
      assert.deepEqual(await db.stock.findMany({ orderBy: { id: 'asc' } }), before);
    });
    await t.test('a real order and stock decrement survive verification and upgrade', async () => {
      const stock = await db.stock.findFirst({ where: { quantity: { gt: 0 } }, include: { size: true } });
      const userRow = await db.user.create({ data: { name: 'Integration test', email: 'catalog@example.invalid', password: 'not-a-login-credential', phone: 'test', address: 'test' } });
      await db.$transaction(async tx => {
        await tx.transaction.create({ data: { userId: userRow.id, amount: 1, method: 'TEST', transactionDetails: { create: { clothesId: stock.size.clothesId, sizeId: stock.sizeId, quantity: 1, price: 1 } } } });
        await tx.stock.update({ where: { id: stock.id }, data: { quantity: { decrement: 1 } } });
        await tx.size.update({ where: { id: stock.sizeId }, data: { quantity: { decrement: 1 } } });
      });
      await catalog.verify(db, read());
      const m = read(); m.revision = 4; write(m);
      const before = await stockSnapshot();
      await catalog.upgrade(db);
      await catalog.upgrade(db);
      assert.deepEqual(await stockSnapshot(), before);
    });
    await t.test('refuse to relabel an XS size referenced by an order', async () => {
      const detail = await db.transactionDetail.findFirst();
      const size = await db.size.findUnique({ where: { id: detail.sizeId } });
      await db.size.update({ where: { id: size.id }, data: { label: 'XS' } });
      const m = read(); m.revision = 2; write(m);
      const before = await stockSnapshot();
      await assert.rejects(catalog.upgrade(db), /SIZE_IN_USE_REQUIRES_MANUAL_REVIEW/);
      assert.deepEqual(await stockSnapshot(), before);
      await catalog.recover(db);
      await db.size.update({ where: { id: size.id }, data: { label: size.label } });
      await catalog.upgrade(db);
    });
    await t.test('reject inconsistent or negative inventory without changing it', async () => {
      const size = await db.size.findFirst();
      await db.size.update({ where: { id: size.id }, data: { quantity: size.quantity + 1 } });
      await assert.rejects(catalog.verify(db, read()), /TOTAL_STOCK_MISMATCH/);
      await db.size.update({ where: { id: size.id }, data: { quantity: size.quantity } });
      const stock = await db.stock.findFirst();
      await db.stock.update({ where: { id: stock.id }, data: { quantity: -1 } });
      await assert.rejects(catalog.verify(db, read()), /INVALID_STOCK_QUANTITY/);
      await db.stock.update({ where: { id: stock.id }, data: { quantity: stock.quantity } });
    });
    await t.test('failed upgrade rolls back and can recover its previous manifest', async () => {
      const m = read(); m.revision = 4; write(m);
      const category = await db.category.findFirst();
      const entry = m.products[0];
      const current = await db.clothes.findUnique({ where: { id: entry.id } });
      await db.clothes.update({ where: { id: entry.id }, data: { name: 'Temporary editable name' } });
      const conflict = await db.clothes.create({ data: { name: current.name, price: 1, description: 'Conflict', categoryId: category.id } });
      const before = await catalog.fingerprint(db);
      await assert.rejects(catalog.upgrade(db));
      assert.deepEqual(await catalog.fingerprint(db), before);
      await catalog.recover(db);
      assert.equal(read().revision, 4);
      await db.clothes.delete({ where: { id: conflict.id } });
      await catalog.upgrade(db);
    });
    await t.test('recover a committed operation; refuse recovery if DB drifted', async () => {
      const target = read();
      const after = await catalog.fingerprint(db);
      const journal = { batch: target.batch, state: 'pending-commit', target, previous: target, before: {}, after };
      write(journal);
      await catalog.recover(db);
      assert.equal(read().revision, catalog.REVISION);
      write(journal);
      const size = await db.size.findFirst();
      await db.size.update({ where: { id: size.id }, data: { quantity: size.quantity + 1 } });
      await assert.rejects(catalog.recover(db), /MANUAL_REVIEW_REQUIRED/);
      await db.size.update({ where: { id: size.id }, data: { quantity: size.quantity } });
      await catalog.recover(db);
    });
  } finally {
    await db.$disconnect();
    // Only the uniquely named schema created by this test can be removed.
    assert.match(schema, /^moda_demo_test_\d+_\d+$/);
    rootSql(`DROP DATABASE \`${schema}\`; REVOKE ALL PRIVILEGES ON \`${schema}\`.* FROM '${user}'@'%';`);
    fs.rmSync(directory, { recursive: true, force: true });
  }
});
