// Run the focused payment suite without booting the API or loading its full type graph into ts-jest.
// Production TypeScript remains checked separately with tsc --noEmit.
import { execFileSync } from 'child_process';
import path from 'path';

describe('VNPay sandbox integration contract', () => {
  it('passes the isolated signing, ownership, callback and idempotency checks', () => {
    const result = execFileSync(process.execPath, ['--test', path.resolve(__dirname, '../../scripts/vnpaySandbox.test.cjs')], {
      encoding: 'utf8', timeout: 60000, env: { ...process.env, MODA_TEST_DATABASE: '0' },
    });
    expect(result).toMatch(/# fail 0/);
  }, 65000);
});
