import * as path from 'path';
import * as v8 from 'v8';
import Mocha from 'mocha';
import { glob } from 'glob';
import { file_watcher_started } from './workspace_fixture';

export function run(): Promise<void> {
    // Create the mocha instance
    const mocha = new Mocha({
        ui: 'tdd',
        color: true,
        timeout: 10000 // Extensions can be slow to load, 10s is safe
    });

    const testsRoot = path.resolve(__dirname, '..');

    return new Promise((c, e) => {
        // Find all files ending in .test.js
        glob('**/**.test.js', { cwd: testsRoot })
            .then(async files => {
                await file_watcher_started();

                // Add files to the mocha instance, in a fixed order: glob returns them in file system order, which
                // differs between glob versions and machines, and a test may depend on the window state of an earlier one
                files.sort().forEach(f => mocha.addFile(path.resolve(testsRoot, f)));

                try {
                    // Run the mocha test
                    mocha.run(failures => {
                        if (process.env.NODE_V8_COVERAGE)
                            v8.takeCoverage();
                        if (failures > 0) {
                            e(new Error(`${failures} tests failed.`));
                        } else {
                            c();
                        }
                    });
                } catch (err) {
                    console.error(err);
                    e(err);
                }
            })
            .catch(err => {
                return e(err);
            });
    });
}