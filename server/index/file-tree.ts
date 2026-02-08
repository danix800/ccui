/**
 * File Tree Module
 *
 * Utilities for getting file tree and permissions.
 */

import fs from 'fs';
import path from 'path';
import { promises as fsPromises } from 'fs';

interface FileTreeItem {
    name: string;
    path: string;
    type: 'directory' | 'file';
    size: number;
    modified: string | null;
    permissions: string;
    permissionsRwx: string;
    children?: FileTreeItem[];
}

/**
 * Helper function to convert permissions to rwx format
 */
export function permToRwx(perm: number): string {
    const r = perm & 4 ? 'r' : '-';
    const w = perm & 2 ? 'w' : '-';
    const x = perm & 1 ? 'x' : '-';
    return r + w + x;
}

/**
 * Get file tree for a directory
 */
export async function getFileTree(
    dirPath: string,
    maxDepth: number = 3,
    currentDepth: number = 0,
    showHidden: boolean = true
): Promise<FileTreeItem[]> {
    const items: FileTreeItem[] = [];

    try {
        const entries = await fsPromises.readdir(dirPath, { withFileTypes: true });

        for (const entry of entries) {
            // Skip heavy build directories and VCS directories
            if (entry.name === 'node_modules' ||
                entry.name === 'dist' ||
                entry.name === 'build' ||
                entry.name === '.git' ||
                entry.name === '.svn' ||
                entry.name === '.hg') continue;

            const itemPath = path.join(dirPath, entry.name);
            const item: FileTreeItem = {
                name: entry.name,
                path: itemPath,
                type: entry.isDirectory() ? 'directory' : 'file',
                size: 0,
                modified: null,
                permissions: '000',
                permissionsRwx: '---------'
            };

            // Get file stats for additional metadata
            try {
                const stats = await fsPromises.stat(itemPath);
                item.size = stats.size;
                item.modified = stats.mtime.toISOString();

                // Convert permissions to rwx format
                const mode = stats.mode;
                const ownerPerm = (mode >> 6) & 7;
                const groupPerm = (mode >> 3) & 7;
                const otherPerm = mode & 7;
                item.permissions = ((mode >> 6) & 7).toString() + ((mode >> 3) & 7).toString() + (mode & 7).toString();
                item.permissionsRwx = permToRwx(ownerPerm) + permToRwx(groupPerm) + permToRwx(otherPerm);
            } catch (statError) {
                // If stat fails, provide default values (already set above)
            }

            if (entry.isDirectory() && currentDepth < maxDepth) {
                // Recursively get subdirectories but limit depth
                try {
                    // Check if we can access the directory before trying to read it
                    await fsPromises.access(item.path, fs.constants.R_OK);
                    item.children = await getFileTree(item.path, maxDepth, currentDepth + 1, showHidden);
                } catch (e) {
                    // Silently skip directories we can't access (permission denied, etc.)
                    item.children = [];
                }
            }

            items.push(item);
        }
    } catch (error: any) {
        // Only log non-permission errors to avoid spam
        if (error.code !== 'EACCES' && error.code !== 'EPERM') {
            console.error('Error reading directory:', error);
        }
    }

    return items.sort((a, b) => {
        if (a.type !== b.type) {
            return a.type === 'directory' ? -1 : 1;
        }
        return a.name.localeCompare(b.name);
    });
}