import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'node:url';
import { spawnSync } from 'child_process';
import { SecurityVerifier } from './SecurityVerifier.js';

export class CacheManager {
  private cacheDir: string;

  constructor(workspacePath: string) {
    this.cacheDir = path.join(workspacePath, 'package-manager/cache');
    fs.mkdirSync(this.cacheDir, { recursive: true });
  }

  public getCacheDir(): string {
    return this.cacheDir;
  }

  public getCachedPackage(packageId: string, version: string, expectedHash?: string): string | null {
    const cachedFile = path.join(this.cacheDir, `${packageId}-${version}.aeg`);
    if (fs.existsSync(cachedFile)) {
      if (expectedHash) {
        const isValid = SecurityVerifier.verifyFileChecksum(cachedFile, expectedHash);
        if (!isValid) {
          console.warn(`[CacheManager] Cache invalid for ${packageId}-${version}: checksum mismatch. Deleting.`);
          fs.rmSync(cachedFile, { force: true });
          return null;
        }
      }
      return cachedFile;
    }
    return null;
  }

  public addPackageToCache(packageId: string, version: string, tempFilePath: string): string {
    const destPath = path.join(this.cacheDir, `${packageId}-${version}.aeg`);
    if (tempFilePath !== destPath) {
      fs.copyFileSync(tempFilePath, destPath);
    }
    return destPath;
  }

  public extractPackage(archivePath: string, destDir: string): void {
    fs.mkdirSync(destDir, { recursive: true });

    const isZip = archivePath.endsWith('.aeg') || archivePath.endsWith('.zip');
    if (!isZip) {
      // If it is already a directory, copy recursively (fallback for folder-based installation)
      if (fs.statSync(archivePath).isDirectory()) {
        fs.cpSync(archivePath, destDir, { recursive: true });
        return;
      }
      throw new Error(`Unsupported package archive format: ${path.basename(archivePath)}`);
    }

    console.log(`[CacheManager] Extracting package archive ${path.basename(archivePath)}...`);
    const python = process.env.AEGIS_PYTHON || (process.platform === 'win32' ? 'python' : 'python3');
    const extractor = fileURLToPath(new URL('../../extract.py', import.meta.url));
    const result = spawnSync(python, ['-I', '-B', extractor, path.resolve(archivePath), path.resolve(destDir)],
      { windowsHide: true, encoding: 'utf8' });
    if (result.error) throw result.error;
    if (result.status !== 0) {
      const errorMsg = result.stderr?.toString() || 'Unknown extraction error';
      throw new Error(`Failed to extract package archive: ${errorMsg}`);
    }
    
    console.log(`[CacheManager] Extraction completed successfully.`);
  }

  public clean(): void {
    if (fs.existsSync(this.cacheDir)) {
      fs.rmSync(this.cacheDir, { recursive: true, force: true });
      fs.mkdirSync(this.cacheDir, { recursive: true });
      console.log('[CacheManager] Package cache cleared.');
    }
  }
}
