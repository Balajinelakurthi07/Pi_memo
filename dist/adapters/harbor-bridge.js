import * as fs from 'node:fs/promises';
import * as path from 'node:path';
/**
 * Save a snapshot of the agent's context (messages, memory) to .pi-memo/snapshot.json
 */
export async function saveSnapshot(context, workspaceDir) {
    const memoDir = path.join(workspaceDir, '.pi-memo');
    await fs.mkdir(memoDir, { recursive: true });
    const outPath = path.join(memoDir, 'snapshot.json');
    await fs.writeFile(outPath, JSON.stringify(context, null, 2), 'utf-8');
}
/**
 * Load a previously saved snapshot. Returns null if none exists.
 */
export async function loadSnapshot(workspaceDir) {
    try {
        const memoDir = path.join(workspaceDir, '.pi-memo');
        const inPath = path.join(memoDir, 'snapshot.json');
        const data = await fs.readFile(inPath, 'utf-8');
        return JSON.parse(data);
    }
    catch {
        return null;
    }
}
//# sourceMappingURL=harbor-bridge.js.map