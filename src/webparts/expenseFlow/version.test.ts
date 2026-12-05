import * as fs from 'fs';
import * as path from 'path';
import { APP_VERSION } from './version';

describe('app version', () => {
  it('matches the solution version in config/package-solution.json', () => {
    const file = path.join(process.cwd(), 'config', 'package-solution.json');
    const solution = JSON.parse(fs.readFileSync(file, 'utf8')) as { solution: { version: string } };
    expect(APP_VERSION).toBe(solution.solution.version);
  });
});
