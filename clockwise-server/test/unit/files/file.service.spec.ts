import { Test, TestingModule } from '@nestjs/testing';
import { FileStorageService } from 'src/files/file.service';
import * as fs from 'node:fs';
import * as fsPromises from 'node:fs/promises';
import type { Mock } from 'vitest';

vi.mock('node:fs', () => ({
  existsSync: vi.fn(),
  readFileSync: vi.fn(),
  writeFileSync: vi.fn(),
  mkdirSync: vi.fn(),
}));

vi.mock('node:fs/promises', () => ({
  writeFile: vi.fn().mockResolvedValue(undefined),
  rename: vi.fn().mockResolvedValue(undefined),
}));

describe('FileStorageService', () => {
  let service: FileStorageService;

  beforeEach(async () => {
    const module: TestingModule = await Test.createTestingModule({
      providers: [FileStorageService],
    }).compile();

    service = module.get<FileStorageService>(FileStorageService);
    vi.clearAllMocks();
  });

  it('should be defined', () => {
    expect(service).toBeDefined();
  });

  describe('readData', () => {
    it('should return empty array if file does not exist', () => {
      (fs.existsSync as Mock).mockReturnValue(false);
      expect(service.readData()).toEqual([]);
    });

    it('should return parsed data if file exists', () => {
      (fs.existsSync as Mock).mockReturnValue(true);
      (fs.readFileSync as Mock).mockReturnValue('[{"id": "1"}]');

      const data = service.readData();
      expect(data).toEqual([{ id: '1' }]);
    });

    it('should use cache on subsequent reads', () => {
      (fs.existsSync as Mock).mockReturnValue(true);
      (fs.readFileSync as Mock).mockReturnValue('[{"id": "1"}]');

      service.readData();
      service.readData();

      expect(fs.readFileSync).toHaveBeenCalledTimes(1);
    });
  });

  describe('writeData', () => {
    it('should write data to file and create directory if missing', () => {
      const data = [{ id: '2' }];
      (fs.existsSync as Mock).mockReturnValue(false); // directory doesn't exist

      service.writeData(data);

      expect(fs.mkdirSync).toHaveBeenCalled();
      expect(fs.writeFileSync).toHaveBeenCalledWith(
        expect.any(String),
        JSON.stringify(data, null, 2),
      );
    });
  });

  describe('writeSessionData', () => {
    it('appends a new launch session without discarding older sessions', async () => {
      const previousSessions = [
        { sessionId: 'old-session', anchorAt: '2025-01-01T10:00:00.000Z', runs: [{ id: 'old-run' }] },
      ];
      (fs.existsSync as Mock).mockReturnValue(true);
      (fs.readFileSync as Mock).mockReturnValue(JSON.stringify(previousSessions));
      const currentSession = {
        sessionId: 'new-session',
        anchorAt: '2025-01-01T10:00:00.000Z',
        runs: [{ id: 'new-run' }],
      };

      await service.writeSessionData(currentSession);

      expect(fsPromises.writeFile).toHaveBeenCalledWith(
        expect.any(String),
        JSON.stringify([...previousSessions, currentSession], null, 2),
        'utf8',
      );
      expect(fsPromises.rename).toHaveBeenCalled();
    });

    it('replaces updates to the current session while retaining earlier sessions', async () => {
      const previousSessions = [
        { sessionId: 'old-session', anchorAt: '2025-01-01T10:00:00.000Z', runs: [{ id: 'old-run' }] },
        { sessionId: 'current-session', anchorAt: '2025-01-01T10:00:00.000Z', runs: [] },
      ];
      (fs.existsSync as Mock).mockReturnValue(true);
      (fs.readFileSync as Mock).mockReturnValue(JSON.stringify(previousSessions));
      const currentSession = {
        sessionId: 'current-session',
        anchorAt: '2025-01-01T10:00:00.000Z',
        runs: [{ id: 'new-run' }],
      };

      await service.writeSessionData(currentSession);

      expect(fsPromises.writeFile).toHaveBeenCalledWith(
        expect.any(String),
        JSON.stringify([previousSessions[0], currentSession], null, 2),
        'utf8',
      );
    });
  });
});
