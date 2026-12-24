import { Injectable } from '@nestjs/common';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { rename, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';

@Injectable()
export class FileStorageService {
  private readonly filePath: string;
  private readonly sessionFilePath: string;

  constructor() {
    this.filePath = process.env.APP_DATA_FILE || './data/data.json';
    this.sessionFilePath = join(dirname(this.filePath), 'sessions.json');
  }

  private cache: any[] | null = null;

  public readData(): any[] {
    if (this.cache && Array.isArray(this.cache)) return this.cache;
    if (!existsSync(this.filePath)) return [];
    try {
      const content = readFileSync(this.filePath, 'utf8');
      const parsed = JSON.parse(content);
      this.cache = Array.isArray(parsed) ? parsed : [];
      return this.cache;
    } catch (e) {
      console.error(e);
      return [];
    }
  }

  public writeData(data: any[]): void {
    this.cache = data;
    const dir = dirname(this.filePath);
    if (!existsSync(dir)) {
      mkdirSync(dir, { recursive: true });
    }
    writeFileSync(this.filePath, JSON.stringify(data, null, 2));
  }

  public readSessionData(): unknown | null {
    if (!existsSync(this.sessionFilePath)) return null;
    try {
      return JSON.parse(readFileSync(this.sessionFilePath, 'utf8'));
    } catch (e) {
      console.error('Failed to read persisted session timeline:', e);
      return null;
    }
  }

  public async writeSessionData(data: unknown): Promise<void> {
    const dir = dirname(this.sessionFilePath);
    if (!existsSync(dir)) {
      mkdirSync(dir, { recursive: true });
    }

    const previous = this.readSessionData();
    const sessions = Array.isArray(previous)
      ? [...previous]
      : previous && typeof previous === 'object'
        ? [previous]
        : [];
    const sessionId =
      data && typeof data === 'object' && 'anchorAt' in data
        ? (data as { sessionId?: unknown }).sessionId
        : undefined;
    const anchorAt = data && typeof data === 'object' && 'anchorAt' in data
      ? (data as { anchorAt?: unknown }).anchorAt
      : undefined;
    let existingIndex = -1;
    if (typeof sessionId === 'string') {
      existingIndex = sessions.findLastIndex(
        (session) =>
          session &&
          typeof session === 'object' &&
          'sessionId' in session &&
          (session as { sessionId?: unknown }).sessionId === sessionId,
      );
    } else {
      existingIndex = sessions.findLastIndex(
        (session) =>
          session &&
          typeof session === 'object' &&
          !('sessionId' in session) &&
          'anchorAt' in session &&
          (session as { anchorAt?: unknown }).anchorAt === anchorAt,
      );
    }
    if (existingIndex >= 0) {
      sessions[existingIndex] = data;
    } else {
      sessions.push(data);
    }

    const temporaryPath = `${this.sessionFilePath}.tmp`;
    await writeFile(temporaryPath, JSON.stringify(sessions, null, 2), 'utf8');
    await rename(temporaryPath, this.sessionFilePath);
  }

  public getSessionData(): unknown[] {
    const session = this.readSessionData();
    if (Array.isArray(session)) return session;
    return session ? [session] : [];
  }

  public async saveSessionData(data: unknown): Promise<void> {
    await this.writeSessionData(data);
  }
}
