#!/usr/bin/env node
'use strict';

// Local fixtures only. Versioned metadata upgrades preserve live stock and business records.
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const { execFileSync, spawnSync } = require('node:child_process');
require('dotenv').config({ path: path.resolve(__dirname, '../.env'), quiet: true });
const { PrismaClient } = require('@prisma/client');

const ROOT = path.resolve(__dirname, '../..');
const REVISION = 5;
const SOURCE_DIR = path.resolve(process.env.MODA_DEMO_SOURCE_DIR || path.join(ROOT, 'clothes'));
const BATCH = 'moda-demo-catalog-v2';
const BACKUP_DIR = path.resolve(process.env.MODA_DEMO_STATE_DIR || path.join(require('node:os').homedir(), 'moda-backups/demo-catalog-v2'));
const MANIFEST = path.join(BACKUP_DIR, 'manifest.json');
const ASSETS = path.resolve(process.env.MODA_DEMO_ASSETS_DIR || path.join(ROOT, 'FE/public/demo-catalog-v2'));
const SIZES = ['S', 'M', 'L', 'XL', '2XL'];
const PRODUCTS = [
  ['00006_00.jpg', 'Black long-sleeve top', 'Long sleeves', 220000],
  ['00008_00.jpg', 'Red sports top', 'Long sleeves', 290000],
  ['00013_00.jpg', 'Pink crew-neck T-shirt', 'T-shirts', 190000],
  ['00017_00.jpg', 'Burgundy cropped T-shirt', 'T-shirts', 180000],
  ['00034_00.jpg', 'Peach sleeveless shirt', 'Sleeveless tops', 250000],
  ['00035_00.jpg', 'Navy graphic long-sleeve top', 'Long sleeves', 260000],
  ['00055_00.jpg', 'Purple raglan T-shirt', 'T-shirts', 210000],
  ['00057_00.jpg', 'Black graphic T-shirt', 'T-shirts', 200000],
].map(([file, title, category, price]) => ({
  file, name: title, category, price,
  url: `/demo-catalog-v2/${file}`,
  description: ({
    '00006_00.jpg': 'A black long-sleeve top with a simple silhouette for easy everyday styling.',
    '00008_00.jpg': 'A bright red sports-inspired top with long sleeves and contrasting details.',
    '00013_00.jpg': 'A pink crew-neck T-shirt with a clean, casual look.',
    '00017_00.jpg': 'A burgundy cropped T-shirt for relaxed everyday outfits.',
    '00034_00.jpg': 'A peach sleeveless shirt with a light, easy-to-layer silhouette.',
    '00035_00.jpg': 'A navy long-sleeve top with a graphic front for a casual look.',
    '00055_00.jpg': 'A purple raglan T-shirt with contrasting sleeves.',
    '00057_00.jpg': 'A black graphic T-shirt that pairs easily with everyday basics.',
  })[file],
  material: ({
    '00006_00.jpg': 'Likely cotton-blend jersey with a smooth, lightly stretchy finish. Estimated from photo.',
    '00008_00.jpg': 'Likely polyester-blend sports knit with ribbed neck and cuffs. Estimated from photo.',
    '00013_00.jpg': 'Likely soft cotton jersey with a matte finish. Estimated from photo.',
    '00017_00.jpg': 'Likely lightweight cotton-blend slub jersey with a textured finish. Estimated from photo.',
    '00034_00.jpg': 'Likely lightweight viscose or cotton-blend woven fabric with a soft drape. Estimated from photo.',
    '00035_00.jpg': 'Likely cotton jersey with a smooth surface and printed graphic. Estimated from photo.',
    '00055_00.jpg': 'Likely cotton-blend jersey with contrasting sleeves. Estimated from photo.',
    '00057_00.jpg': 'Likely midweight cotton jersey with a printed front. Estimated from photo.',
  })[file],
}));
const BRANCHES = [
  ['ONLINE-WH', 'Online warehouse'],
  ['DEMO-STORE-01', 'Demo store 01'],
  ...[2, 3, 4, 5].map(n => [`DEMO-STORE-0${n}`, `Demo store 0${n}`]),
];
const PROTECTED_MODELS = [
  'user', 'cart', 'cartItem', 'transaction', 'transactionDetail', 'inventory',
  'shipping', 'coupon', 'refund', 'comment', 'branch', 'stock', 'clothes',
  'category', 'image', 'size', 'feature',
];

function assert(condition, code) { if (!condition) throw new Error(code); }
function hash(bytes) { return crypto.createHash('sha256').update(bytes).digest('hex'); }
function stockQuantity(productIndex, sizeIndex, branchIndex) {
  // Each product totals 120, with different sold-out sizes and branch availability.
  const total = [0, 20, 36, 40, 24][(sizeIndex + productIndex) % 5];
  const weights = [3, 2, 0, 2, 1, 2];
  const rotated = weights.map((_, b) => weights[(b + productIndex + sizeIndex) % weights.length]);
  const quantities = rotated.map(weight => Math.floor(total * weight / 10));
  let remainder = total - quantities.reduce((a, b) => a + b, 0);
  for (let b = 0; remainder > 0; b = (b + 1) % quantities.length) {
    if (rotated[b] > 0) { quantities[b]++; remainder--; }
  }
  return quantities[branchIndex];
}
function writeManifest(value) {
  const temporary = `${MANIFEST}.next`;
  fs.mkdirSync(BACKUP_DIR, { recursive: true, mode: 0o700 });
  // A prior interrupted write never replaces the last complete manifest.
  const fd = fs.openSync(temporary, 'w', 0o600);
  try { fs.writeFileSync(fd, `${JSON.stringify(value, null, 2)}\n`); fs.fsyncSync(fd); }
  finally { fs.closeSync(fd); }
  fs.renameSync(temporary, MANIFEST);
}
function lockOperation() {
  fs.mkdirSync(BACKUP_DIR, { recursive: true, mode: 0o700 });
  const filename = path.join(BACKUP_DIR, 'operation.lock');
  const owner = { pid: process.pid, host: require('node:os').hostname(), token: crypto.randomUUID() };
  try { fs.writeFileSync(filename, JSON.stringify(owner), { flag: 'wx', mode: 0o600 }); }
  catch (error) {
    if (error.code === 'EEXIST') throw new Error('OPERATION_LOCK_REQUIRES_MANUAL_REVIEW');
    throw error;
  }
  return () => {
    if (JSON.parse(fs.readFileSync(filename, 'utf8')).token === owner.token) fs.unlinkSync(filename);
  };
}
function readManifest() {
  if (!fs.existsSync(MANIFEST)) return null;
  const manifest = JSON.parse(fs.readFileSync(MANIFEST, 'utf8'));
  assert(manifest.batch === BATCH, 'UNEXPECTED_BATCH');
  assert(!manifest.revision || manifest.revision <= REVISION, 'NEWER_SCRIPT_REQUIRED');
  return manifest;
}
function checkSources({ requirePublic = false } = {}) {
  for (const product of PRODUCTS) {
    const source = path.join(SOURCE_DIR, product.file);
    const destination = path.join(ASSETS, product.file);
    assert(fs.existsSync(source) || fs.existsSync(destination), 'SOURCE_OR_PUBLIC_IMAGE_REQUIRED');
    const bytes = fs.readFileSync(fs.existsSync(source) ? source : destination);
    assert(bytes[0] === 0xff && bytes[1] === 0xd8, 'SOURCE_IS_NOT_JPEG');
    product.sha256 = hash(bytes);
    if (fs.existsSync(destination)) assert(hash(fs.readFileSync(destination)) === product.sha256, 'LOCAL_ASSET_CONFLICT');
    if (requirePublic) assert(fs.existsSync(destination), 'RUN_PREPARE_ASSETS_FIRST');
  }
}
function prepareAssets() {
  checkSources();
  fs.mkdirSync(ASSETS, { recursive: true });
  for (const product of PRODUCTS) {
    const destination = path.join(ASSETS, product.file);
    if (!fs.existsSync(destination)) fs.copyFileSync(path.join(SOURCE_DIR, product.file), destination, fs.constants.COPYFILE_EXCL);
  }
  console.log('ASSETS_READY: no database records written');
}
function databaseIdentity() {
  const url = new URL(process.env.DATABASE_URL);
  const name = url.pathname.slice(1);
  assert(url.protocol === 'mysql:' && ['127.0.0.1', 'localhost'].includes(url.hostname)
    && (name === 'moda_dev' || /^moda_demo_test_[a-z0-9_]+$/.test(name)), 'ONLY_LOCAL_DEMO_DATABASE_ALLOWED');
  return { name, host: url.hostname, port: url.port || '3306', user: decodeURIComponent(url.username) };
}
async function preflight(db) {
  const identity = databaseIdentity();
  if (process.env.MODA_DEMO_EXPECTED_BRANCH) {
    const branch = execFileSync('git', ['branch', '--show-current'], { cwd: ROOT, encoding: 'utf8' }).trim();
    assert(branch === process.env.MODA_DEMO_EXPECTED_BRANCH, 'UNEXPECTED_GIT_BRANCH');
  }
  await db.$queryRawUnsafe('SELECT 1');
  const columns = await db.$queryRaw`SELECT COLUMN_NAME AS columnName, CHARACTER_MAXIMUM_LENGTH AS maxLength FROM information_schema.COLUMNS WHERE TABLE_SCHEMA=${identity.name} AND TABLE_NAME='Image' AND COLUMN_NAME IN ('name','url')`;
  assert(columns.length === 2, 'IMAGE_COLUMNS_UNAVAILABLE');
  for (const column of columns) assert(PRODUCTS.every(p => (column.columnName === 'name' ? `${BATCH}-${p.file}` : p.url).length <= Number(column.maxLength)), 'IMAGE_COLUMN_TOO_SHORT');
}
async function captureExisting(db) {
  const records = {};
  for (const model of PROTECTED_MODELS) records[model] = await db[model].findMany({ orderBy: { id: 'asc' } });
  return records;
}
async function checkExisting(db, before) {
  for (const model of Object.keys(before)) {
    if (!before[model].length) continue;
    const after = await db[model].findMany({ where: { id: { in: before[model].map(row => row.id) } }, orderBy: { id: 'asc' } });
    assert(hash(JSON.stringify(after)) === hash(JSON.stringify(before[model])), 'PREEXISTING_RECORD_CHANGED');
  }
}
function backup() {
  const identity = databaseIdentity();
  const directory = path.join(BACKUP_DIR, `backup-${Date.now()}-${crypto.randomUUID()}`);
  fs.mkdirSync(directory, { recursive: true, mode: 0o700 });
  const filename = path.join(directory, 'before-seed.sql');
  const fd = fs.openSync(filename, 'wx', 0o600);
  let result;
  try {
    result = spawnSync('docker', ['exec', process.env.MODA_DEMO_MYSQL_CONTAINER || 'moda-mysql-dev', 'sh', '-c',
      'MYSQL_PWD="$(cat /run/secrets/mysql-app-password)" exec mysqldump --host=127.0.0.1 --user="$1" --single-transaction --no-tablespaces --skip-lock-tables --set-gtid-purged=OFF "$2"',
      'demo-backup', identity.user, identity.name], { stdio: ['ignore', fd, 'pipe'], timeout: 60000 });
    fs.fsyncSync(fd);
  } finally { fs.closeSync(fd); }
  assert(!result.error && result.status === 0, 'BACKUP_FAILED_PARTIAL_FILE_RETAINED');
  const bytes = fs.readFileSync(filename);
  assert(bytes.includes(Buffer.from('CREATE TABLE')) && bytes.includes(Buffer.from('Dump completed')), 'BACKUP_INCOMPLETE');
  const sha256 = hash(bytes);
  fs.writeFileSync(path.join(directory, 'SHA256SUMS'), `${sha256}  before-seed.sql\n`, { flag: 'wx', mode: 0o600 });
  return { file: filename, bytes: bytes.length, sha256 };
}
function validateManifest(manifest) {
  assert(manifest?.batch === BATCH && manifest.products?.length === PRODUCTS.length
    && manifest.branches?.length === BRANCHES.length, 'MANIFEST_COUNT_MISMATCH');
  assert(new Set(manifest.products.map(p => p.id)).size === PRODUCTS.length, 'DUPLICATE_PRODUCT_ID');
  assert(new Set(manifest.products.map(p => p.file)).size === PRODUCTS.length, 'DUPLICATE_PRODUCT_KEY');
  for (const p of PRODUCTS) assert(manifest.products.some(entry => entry.file === p.file), 'PRODUCT_KEY_MISSING');
  assert(new Set(manifest.branches.map(b => b.id)).size === BRANCHES.length, 'DUPLICATE_BRANCH_ID');
}
async function ownedProduct(db, manifest, expected) {
  const entry = manifest.products.find(p => p.file === expected.file);
  const product = await db.clothes.findUnique({ where: { id: entry.id }, include: {
    category: true, mainImg: true, sizes: { include: { stocks: true } },
  } });
  // Mutable display names are never used to decide which records belong to this batch.
  assert(product?.mainImg?.url === expected.url && product.mainImg.name === `${BATCH}-${expected.file}`,
    'BATCH_OWNERSHIP_MISMATCH');
  assert(!entry.sha256 || entry.sha256 === expected.sha256, 'SOURCE_HASH_CHANGED');
  return product;
}
function verifyStocks(product, manifest) {
  assert(product.sizes.length === SIZES.length, 'SIZE_COUNT_MISMATCH');
  for (const label of SIZES) {
    const size = product.sizes.find(row => row.label === label ||
      (label === '2XL' && row.label === 'XS' && manifest.pendingSizeIds?.includes(row.id)));
    assert(size && size.stocks.length === BRANCHES.length, 'STOCK_COUNT_MISMATCH');
    assert(new Set(size.stocks.map(s => s.branchId)).size === BRANCHES.length &&
      manifest.branches.every(b => size.stocks.some(s => s.branchId === b.id)), 'STOCK_BRANCH_MISMATCH');
    assert(Number.isSafeInteger(size.quantity) && size.quantity >= 0 &&
      size.stocks.every(s => Number.isSafeInteger(s.quantity) && s.quantity >= 0), 'INVALID_STOCK_QUANTITY');
    assert(size.quantity === size.stocks.reduce((sum, s) => sum + s.quantity, 0), 'TOTAL_STOCK_MISMATCH');
  }
}
async function verify(db, manifest, { metadata = false } = {}) {
  validateManifest(manifest);
  assert(manifest.state === 'applied', 'RUN_RECOVER_TO_RECONCILE_MANIFEST');
  for (const [code] of BRANCHES) {
    const entry = manifest.branches.find(b => b.code === code);
    assert(entry, 'BRANCH_KEY_MISSING');
    const branch = await db.branch.findUnique({ where: { id: entry.id } });
    assert(branch?.code === code && branch.isActive, 'BRANCH_MISMATCH');
  }
  for (const expected of PRODUCTS) {
    const product = await ownedProduct(db, manifest, expected);
    verifyStocks(product, manifest);
    if (metadata) assert(product.name === expected.name && product.price === expected.price
      && product.description === expected.description && product.material === expected.material
      && product.category.name === expected.category, 'PRODUCT_METADATA_MISMATCH');
  }
  console.log('VERIFIED: product identities; nonnegative stock; size totals equal branch totals; no template stock reset');
}
// Fingerprints contain hashes only. They allow an interrupted DB commit to be reconciled
// without assuming whether the commit succeeded and without replaying stock changes.
async function fingerprint(db) {
  const rows = await captureExisting(db);
  return Object.fromEntries(Object.entries(rows).map(([model, values]) => [model, hash(JSON.stringify(values))]));
}
async function commitVersion(db, previous, target, work) {
  const backupInfo = backup();
  const before = await fingerprint(db);
  const journal = { batch: BATCH, state: 'prepared', previous, target, before, backup: backupInfo };
  writeManifest(journal);
  try {
    await db.$transaction(async tx => {
      await work(tx);
      await verify(tx, target, { metadata: true });
      journal.after = await fingerprint(tx);
      journal.state = 'pending-commit';
      writeManifest(journal);
    }, { maxWait: 10000, timeout: 60000, isolationLevel: 'Serializable' });
    writeManifest({ ...target, backup: backupInfo, updatedAt: new Date().toISOString() });
  } catch (error) {
    // Leave journal intact; --recover compares DB fingerprints before touching the manifest.
    throw error;
  }
}
async function recover(db) {
  const journal = readManifest();
  assert(journal && ['prepared', 'pending-commit'].includes(journal.state), 'NO_PENDING_OPERATION');
  const actual = await fingerprint(db);
  if (journal.after && hash(JSON.stringify(actual)) === hash(JSON.stringify(journal.after))) {
    await verify(db, journal.target, { metadata: true });
    writeManifest({ ...journal.target, backup: journal.backup, recoveredAt: new Date().toISOString() });
    console.log('RECOVERED_COMMITTED_OPERATION: database unchanged');
  } else if (journal.before && hash(JSON.stringify(actual)) === hash(JSON.stringify(journal.before))) {
    if (journal.previous) writeManifest(journal.previous);
    else fs.unlinkSync(MANIFEST);
    console.log('RECOVERED_ROLLED_BACK_OPERATION: database unchanged; retry explicit operation if needed');
  } else assert(false, 'DATABASE_CHANGED_SINCE_INTERRUPTION_MANUAL_REVIEW_REQUIRED');
}
async function apply(db) {
  const existing = readManifest();
  if (existing) {
    await verify(db, existing);
    console.log('EXISTING_BATCH_UNCHANGED: use --upgrade only for an older revision');
    return;
  }
  // Detect lost manifests by immutable image keys, not by user-facing product names.
  assert(await db.image.count({ where: { url: { in: PRODUCTS.map(p => p.url) } } }) === 0, 'EXISTING_BATCH_WITHOUT_MANIFEST_REVIEW_REQUIRED');
  const before = await captureExisting(db);
  const target = { batch: BATCH, state: 'applied', revision: REVISION, products: [], branches: [], categories: [], images: [], pendingSizeIds: [] };
  await commitVersion(db, null, target, async tx => {
    const categories = new Map();
    for (const name of new Set(PRODUCTS.map(p => p.category))) {
      const category = await tx.category.upsert({ where: { name }, create: { name }, update: {} });
      categories.set(name, category.id); target.categories.push(category.id);
    }
    for (const [code, name] of BRANCHES) {
      const existing = await tx.branch.findUnique({ where: { code } });
      assert(!existing || existing.isActive, 'INACTIVE_BRANCH_REQUIRES_REVIEW');
      const branch = existing || await tx.branch.create({ data: { code, name, address: 'Local demo address; not a real pickup location', phone: 'N/A', isActive: true } });
      target.branches.push({ id: branch.id, code, createdByBatch: !existing });
    }
    for (let i = 0; i < PRODUCTS.length; i++) {
      const p = PRODUCTS[i];
      assert(await tx.clothes.count({ where: { name: p.name } }) === 0, 'PRODUCT_NAME_CONFLICT');
      const image = await tx.image.create({ data: { name: `${BATCH}-${p.file}`, url: p.url } }); target.images.push(image.id);
      const product = await tx.clothes.create({ data: {
        name: p.name, price: p.price, description: p.description, material: p.material,
        information: 'S/M/L/XL/2XL are demonstration sizes; actual measurements not verified. Color variants are not implemented in this fixture.',
        categoryId: categories.get(p.category), mainImgId: image.id,
        features: { create: [{ value: 'Local sample data' }] },
      } });
      target.products.push({ id: product.id, file: p.file, sha256: p.sha256 });
      for (let s = 0; s < SIZES.length; s++) {
        const quantities = BRANCHES.map((_, b) => stockQuantity(i, s, b));
        const size = await tx.size.create({ data: { clothesId: product.id, label: SIZES[s], quantity: quantities.reduce((a, b) => a + b, 0) } });
        await tx.stock.createMany({ data: target.branches.map((branch, b) => ({ branchId: branch.id, sizeId: size.id, quantity: quantities[b] })) });
      }
    }
    await checkExisting(tx, before);
  });
  console.log('APPLIED_LATEST_REVISION: preexisting records preserved; no cloud writes');
}
async function upgrade(db) {
  const manifest = readManifest();
  assert(manifest, 'MANIFEST_NOT_FOUND');
  validateManifest(manifest);
  assert(manifest.state === 'applied', 'RUN_RECOVER_TO_RECONCILE_MANIFEST');
  if (manifest.revision === REVISION) { await verify(db, manifest); console.log('ALREADY_CURRENT: no writes'); return; }
  // One versioned route from every supported historical version; no name-prefix stages.
  const before = await captureExisting(db);
  const immutable = Object.fromEntries(Object.entries(before).filter(([model]) => !['clothes', 'size'].includes(model)));
  const target = { ...manifest, revision: REVISION, pendingSizeIds: [] };
  await commitVersion(db, manifest, target, async tx => {
    for (const expected of PRODUCTS) {
      const product = await ownedProduct(tx, manifest, expected);
      assert(product.sizes.length === SIZES.length, 'SIZE_COUNT_MISMATCH');
      for (const size of product.sizes) {
        // Older batches can have XS instead of 2XL. Never relabel a size already in use.
        if (size.label === 'XS') {
          for (const [model, field] of [['cartItem', 'sizeId'], ['transactionDetail', 'sizeId'], ['inventory', 'sizeId'], ['c2CListing', 'sizeId']]) {
            assert(await tx[model].count({ where: { [field]: size.id } }) === 0, 'SIZE_IN_USE_REQUIRES_MANUAL_REVIEW');
          }
          assert(!product.sizes.some(s => s.label === '2XL'), 'DUPLICATE_TARGET_SIZE');
          await tx.size.update({ where: { id: size.id }, data: { label: '2XL' } });
        }
      }
      // Stock quantities and totals are deliberately untouched, even when orders exist.
      const category = await tx.category.upsert({ where: { name: expected.category }, create: { name: expected.category }, update: {} });
      await tx.clothes.update({ where: { id: product.id }, data: {
        name: expected.name, description: expected.description, material: expected.material, categoryId: category.id,
      } });
    }
    // Existing branches and categories may be shared: do not rename their records globally.
    await checkExisting(tx, immutable);
    for (const oldSize of before.size) {
      const current = await tx.size.findUnique({ where: { id: oldSize.id } });
      assert(current.quantity === oldSize.quantity, 'STOCK_TOTAL_CHANGED');
    }
  });
  console.log('UPGRADED: names and metadata synchronized; stock, orders and other products preserved');
}
async function main() {
  const mode = process.argv[2];
  if (mode === '--help') {
    console.log(`Local catalog revision ${REVISION}
--prepare-assets  Copy only missing public images; never access the database.
--check / --verify  Read-only: identities, image hashes and current stock consistency.
--apply           Create the latest catalog only when no manifest/batch exists.
--upgrade         Upgrade older metadata; preserve stock, orders and other products.
--recover         Reconcile an interrupted operation; never rewrite the database.
--update / --revise / --english  Compatibility aliases for --upgrade.

Stop API activity before apply/upgrade/recover. Keep the state directory and SQL backups.
After a forced stop, review operation.lock and confirm its process has ended before removing it.
No command resets existing stock or deletes old products. Older XS sizes in use require review.
Optional paths: MODA_DEMO_SOURCE_DIR, MODA_DEMO_ASSETS_DIR, MODA_DEMO_STATE_DIR.
Optional guards: MODA_DEMO_EXPECTED_BRANCH; container: MODA_DEMO_MYSQL_CONTAINER.
Only local moda_dev or isolated moda_demo_test_* databases are allowed.
Backups use Docker and /run/secrets/mysql-app-password in the MySQL container.
Future catalog changes must increment REVISION and retain lifecycle integration tests.`);
    return;
  }
  assert(process.argv.length === 3 && ['--check', '--apply', '--verify', '--upgrade', '--update', '--revise', '--english', '--prepare-assets', '--recover'].includes(mode), 'USE_CHECK_APPLY_VERIFY_UPGRADE_PREPARE_ASSETS_OR_RECOVER');
  if (mode === '--prepare-assets') { prepareAssets(); return; }
  checkSources({ requirePublic: true });
  const db = new PrismaClient({ log: [] });
  let unlock;
  try {
    await preflight(db);
    if (!['--check', '--verify'].includes(mode)) unlock = lockOperation();
    if (mode === '--recover') await recover(db);
    else if (['--upgrade', '--update', '--revise', '--english'].includes(mode)) await upgrade(db);
    else if (mode === '--apply') await apply(db);
    else {
      const manifest = readManifest();
      if (manifest) await db.$transaction(tx => verify(tx, manifest), { isolationLevel: 'RepeatableRead', timeout: 30000 });
      else {
        assert(mode === '--check', 'MANIFEST_NOT_FOUND');
        assert(await db.image.count({ where: { url: { in: PRODUCTS.map(p => p.url) } } }) === 0,
          'EXISTING_BATCH_WITHOUT_MANIFEST_REVIEW_REQUIRED');
        console.log('CATALOG_NOT_INITIALIZED');
      }
      console.log('CHECK_PASSED: no files or database records written');
    }
  } finally { try { await db.$disconnect(); } finally { if (unlock) unlock(); } }
}
if (require.main === module) {
  process.umask(0o077);
  main().catch(error => {
    console.error(`FAILED: ${/^[A-Z][A-Z0-9_]+$/.test(error.message || '') ? error.message : 'DETAILS_SUPPRESSED'}; code=${error.code || 'none'}`);
    process.exitCode = 1;
  });
}
module.exports = { stockQuantity, verifyStocks, validateManifest, checkSources, prepareAssets, verify, upgrade, apply, recover, fingerprint, REVISION, PRODUCTS, BRANCHES };
