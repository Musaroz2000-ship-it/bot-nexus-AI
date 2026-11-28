import { ZipArchive } from 'archiver';
import { createWriteStream } from 'node:fs';
import { readdir, stat } from 'node:fs/promises';
import path from 'node:path';
export async function zipDirectory(sourceDir, outputFile) {
    await stat(sourceDir);
    const entries = await readdir(sourceDir, { withFileTypes: true });
    const output = createWriteStream(outputFile);
    const archive = new ZipArchive({ zlib: { level: 9 } });
    const closed = new Promise((resolve, reject) => {
        output.on('close', () => resolve(archive.pointer()));
        output.on('error', (error) => reject(error));
        archive.on('error', (error) => reject(error));
        archive.on('warning', (error) => {
            if (error.code !== 'ENOENT')
                reject(error);
        });
    });
    archive.pipe(output);
    for (const entry of entries) {
        if (entry.name === 'node_modules' || entry.name === '.git')
            continue;
        const full = path.join(sourceDir, entry.name);
        if (entry.isDirectory()) {
            archive.directory(full, entry.name);
        }
        else {
            archive.file(full, { name: entry.name });
        }
    }
    await archive.finalize();
    return closed;
}
//# sourceMappingURL=zip-tools.js.map