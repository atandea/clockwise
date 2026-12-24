import { Test, TestingModule } from '@nestjs/testing';
import { TimerService } from 'src/timers/timer.service';
import { FileStorageService } from 'src/files/file.service';
import { SettingsService } from 'src/settings.service';
import { Timer } from 'src/timers/timer';
import { firstValueFrom, skip } from 'rxjs';

describe('TimerService', () => {
  let service: TimerService;
  let fileStorageService: FileStorageService;

  const mockFileStorageService = {
    readData: vi.fn().mockReturnValue([]),
    writeData: vi.fn(),
    readSessionData: vi.fn().mockReturnValue(null),
    writeSessionData: vi.fn().mockResolvedValue(undefined),
  };
  const mockSettingsService = {
    getSettings: vi.fn().mockReturnValue({}),
  };

  beforeEach(async () => {
    vi.useFakeTimers();
    const module: TestingModule = await Test.createTestingModule({
      providers: [
        TimerService,
        { provide: FileStorageService, useValue: mockFileStorageService },
        { provide: SettingsService, useValue: mockSettingsService },
      ],
    }).compile();

    service = module.get<TimerService>(TimerService);
    fileStorageService = module.get<FileStorageService>(FileStorageService);
    vi.clearAllMocks();
    mockSettingsService.getSettings.mockReturnValue({});
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('should be defined', () => {
    expect(service).toBeDefined();
  });

  describe('createTimer', () => {
    it('should create an ephemeral timer', () => {
      const timer: Timer = {
        name: 'Test Timer',
        duration: 10,
        unit: 'seconds',
      } as Timer;

      const created = service.createTimer(timer, true);
      expect(created.id).toBeDefined();
      expect(service.getTimerById(created.id)).toEqual(created);
      expect(fileStorageService.writeData).not.toHaveBeenCalled();
    });

    it('should create a persistent timer', () => {
      const timer: Timer = {
        name: 'Persistent Timer',
        duration: 5,
        unit: 'minutes',
      } as Timer;

      mockFileStorageService.readData.mockReturnValue([]);

      const created = service.createTimer(timer, false);
      expect(created.id).toBeDefined();
      expect(fileStorageService.writeData).toHaveBeenCalled();
    });
  });

  describe('startTimer', () => {
    it('should start a timer and emit events', () => {
      const timer: Timer = {
        id: 'test-id',
        name: 'Event Timer',
        duration: 2,
        unit: 'seconds',
      } as Timer;

      const events: any[] = [];
      service.subscribeToStream()!.subscribe((e) => events.push(e));

      service.startTimer(timer);

      // Get initial events (idle state from BehaviorSubject + initial event from startTimer)
      expect(events.length).toBe(2);
      expect(events[0].status).toBe('idle');
      expect(events[1].status).toBe('running');
      expect(events[1].remainingSeconds).toBe(2);

      // Advance 1s - interval emits first value
      vi.advanceTimersByTime(1000);
      expect(events.length).toBe(3);
      expect(events[2].remainingSeconds).toBe(1);

      // Advance another 1s
      vi.advanceTimersByTime(1000);
      expect(events.length).toBe(4);
      expect(events[3].remainingSeconds).toBe(0);
      expect(events[3].status).toBe('overtime');
    });

    it('starts count-up timers at zero and enters overtime at allocation', () => {
      mockSettingsService.getSettings.mockReturnValue({ timer_mode: 'countup' });
      const timer: Timer = {
        id: 'countup-id',
        name: 'Count-up Timer',
        duration: 2,
        unit: 'seconds',
      } as Timer;
      const events: any[] = [];
      service.subscribeToStream()!.subscribe((event) => events.push(event));

      service.startTimer(timer);
      expect(events.at(-1)).toMatchObject({
        status: 'running',
        mode: 'countup',
        elapsedSeconds: 0,
      });

      vi.advanceTimersByTime(1000);
      expect(events.at(-1)).toMatchObject({
        status: 'running',
        mode: 'countup',
        elapsedSeconds: 1,
        progressPercent: 50,
      });

      vi.advanceTimersByTime(1000);
      expect(events.at(-1)).toMatchObject({
        status: 'overtime',
        elapsedSeconds: 2,
        remainingSeconds: 0,
        progressPercent: 100,
      });

      vi.advanceTimersByTime(1000);
      expect(events.at(-1)).toMatchObject({
        status: 'overtime',
        elapsedSeconds: 3,
        remainingSeconds: 1,
        message: 'Count-up Timer: 1s overtime',
      });
    });

    it('switches modes during a timer without changing elapsed time', () => {
      const timer: Timer = {
        id: 'switch-id',
        name: 'Switch Timer',
        duration: 10,
        unit: 'seconds',
      } as Timer;
      const events: any[] = [];
      service.subscribeToStream()!.subscribe((event) => events.push(event));

      service.startTimer(timer);
      vi.advanceTimersByTime(3000);
      expect(events.at(-1).elapsedSeconds).toBe(3);

      service.setTimerMode('countup');
      expect(events.at(-1)).toMatchObject({
        mode: 'countup',
        elapsedSeconds: 3,
        remainingSeconds: 3,
      });

      service.setTimerMode('countdown');
      expect(events.at(-1)).toMatchObject({
        mode: 'countdown',
        elapsedSeconds: 3,
        remainingSeconds: 7,
      });
    });

    it('should enter overtime when timer reaches 0', () => {
      const timer: Timer = {
        id: 'test-id',
        name: 'Overtime Timer',
        duration: 1,
        unit: 'seconds',
      } as Timer;

      const events: any[] = [];
      service.subscribeToStream()!.subscribe((e) => events.push(e));

      service.startTimer(timer);

      // t=0 (initial)
      // t=1000: returns 1, decrements to 0
      vi.advanceTimersByTime(1000);

      // t=2000: remaining is 0, status becomes overtime
      vi.advanceTimersByTime(1000);

      expect(events[events.length - 1].status).toBe('overtime');
    });
  });

  describe('Timer control', () => {
    it('should stop the active timer', () => {
      const timer: Timer = {
        id: 't1',
        name: 'Timer',
        duration: 10,
        unit: 'seconds',
      } as Timer;
      service.startTimer(timer);

      const events: any[] = [];
      service.subscribeToStream()!.subscribe((e) => events.push(e));

      service.stopActiveTimer();
      expect(events[events.length - 1].status).toBe('stopped');
    });

    it('should pause and resume the active timer', () => {
      const timer: Timer = {
        id: 't1',
        name: 'Timer',
        duration: 10,
        unit: 'seconds',
      } as Timer;
      service.startTimer(timer);

      const events: any[] = [];
      service.subscribeToStream()!.subscribe((e) => events.push(e));

      service.pauseActiveTimer();
      expect(events[events.length - 1].status).toBe('paused');

      service.resumeActiveTimer();
      vi.advanceTimersByTime(1000);
      expect(events[events.length - 1].status).toBe('running');
    });

    it('should not pause if not running', () => {
      service.pauseActiveTimer();
      // Should not throw or emit paused event if no active timer
    });

    it('should not resume if not paused', () => {
      service.resumeActiveTimer();
      // Should not throw or emit running event if no active timer
    });
  });

  describe('session timeline', () => {
    it('anchors the session when the service initializes', () => {
      vi.setSystemTime(new Date('2025-01-01T10:00:14.000Z'));
      const initializedService = new TimerService(
        fileStorageService,
        mockSettingsService as unknown as SettingsService,
      );

      expect(initializedService.getSessionTimeline()).toMatchObject({
        sessionId: expect.any(String),
        anchorAt: '2025-01-01T10:00:00.000Z',
        runs: [],
      });

      let streamedSession: ReturnType<TimerService['getSessionTimeline']> | undefined;
      initializedService.subscribeToSessionStream().subscribe((session) => {
        streamedSession = session;
      });
      expect(streamedSession?.anchorAt).toBe('2025-01-01T10:00:00.000Z');

      vi.setSystemTime(new Date('2025-01-01T10:02:14.000Z'));
      initializedService.startTimer({
        id: 'later',
        name: 'Later timer',
        duration: 10,
        unit: 'seconds',
      } as Timer);

      expect(initializedService.getSessionTimeline().anchorAt).toBe(
        '2025-01-01T10:00:00.000Z',
      );
    });

    it('rejects invalid durations without replacing the current run', () => {
      service.startTimer({
        id: 'valid',
        name: 'Valid timer',
        duration: 10,
        unit: 'seconds',
      } as Timer);

      for (const duration of [0, -1, Number.NaN, Number.POSITIVE_INFINITY]) {
        expect(() =>
          service.startTimer({
            id: `invalid-${duration}`,
            name: 'Invalid timer',
            duration,
            unit: 'seconds',
          } as Timer),
        ).toThrow('Timer duration must be a positive finite number');
      }

      expect(service.getSessionTimeline().runs).toHaveLength(1);
      expect(service.getSessionTimeline().runs[0].endedAt).toBeUndefined();
    });

    it('records running intervals, pause gaps, overtime, replacement, and an aligned anchor', () => {
      vi.setSystemTime(new Date('2025-01-01T10:00:14.000Z'));
      service = new TimerService(
        fileStorageService,
        mockSettingsService as unknown as SettingsService,
      );
      service.startTimer({
        id: 'first',
        name: 'First timer',
        duration: 10,
        unit: 'seconds',
      } as Timer);

      vi.advanceTimersByTime(3000);
      service.pauseActiveTimer();
      const pausedTimeline = service.getSessionTimeline();
      expect(pausedTimeline.anchorAt).toBe('2025-01-01T10:00:00.000Z');
      expect(pausedTimeline.runs[0].intervals[0]).toMatchObject({
        startedAt: '2025-01-01T10:00:14.000Z',
        endedAt: '2025-01-01T10:00:17.000Z',
        elapsedSecondsAtStart: 0,
      });

      vi.advanceTimersByTime(5000);
      service.resumeActiveTimer();
      vi.advanceTimersByTime(1000);
      service.startTimer({
        id: 'second',
        name: 'Second timer',
        duration: 10,
        unit: 'seconds',
      } as Timer);

      const timeline = service.getSessionTimeline();
      expect(timeline.runs).toHaveLength(2);
      expect(timeline.runs[0].endedAt).toBe('2025-01-01T10:00:23.000Z');
      expect(timeline.runs[0].intervals[1]).toMatchObject({
        startedAt: '2025-01-01T10:00:22.000Z',
        endedAt: '2025-01-01T10:00:23.000Z',
        elapsedSecondsAtStart: 3,
      });
      expect(timeline.runs[1]).toMatchObject({
        timerId: 'second',
        startedAt: '2025-01-01T10:00:23.000Z',
        intervals: [{ startedAt: '2025-01-01T10:00:23.000Z' }],
      });
    });

    it('rounds exact half-minute ties to the earlier boundary', () => {
      for (const [timestamp, expected] of [
        ['2025-01-01T10:00:15.000Z', '2025-01-01T10:00:00.000Z'],
        ['2025-01-01T10:00:45.000Z', '2025-01-01T10:00:30.000Z'],
      ]) {
        vi.setSystemTime(new Date(timestamp));
        const tieService = new TimerService(
          fileStorageService,
          mockSettingsService as unknown as SettingsService,
        );
        tieService.startTimer({
          id: `tie-${timestamp}`,
          name: 'Tie timer',
          duration: 1,
          unit: 'seconds',
        } as Timer);

        expect(tieService.getSessionTimeline().anchorAt).toBe(expected);
      }
    });
  });

  describe('deleteTimer', () => {
    it('should delete an ephemeral timer', () => {
      const timer = service.createTimer(
        { name: 'Eph', duration: 5, unit: 'seconds' } as Timer,
        true,
      );
      expect(service.getTimerById(timer.id)).toBeDefined();
      service.deleteTimer(timer.id);
      expect(service.getTimerById(timer.id)).toBeUndefined();
    });

    it('should delete a persistent timer', () => {
      mockFileStorageService.readData.mockReturnValue([
        { id: 'p1', name: 'Persist' },
      ]);
      service.deleteTimer('p1');
      expect(fileStorageService.writeData).toHaveBeenCalled();
    });
  });

  describe('getTimerInfo', () => {
    it('should return timer info', () => {
      const timer = service.createTimer(
        { name: 'Info', duration: 5, unit: 'seconds' } as Timer,
        true,
      );
      expect(service.getTimerInfo(timer.id)).toEqual(timer);
    });
  });

  describe('conversions and formatting', () => {
    it('should convert units to seconds correctly', () => {
      // Internal method test via public methods
      const timers = [
        { name: 'H', duration: 1, unit: 'hours' },
        { name: 'M', duration: 1, unit: 'minutes' },
        { name: 'S', duration: 1, unit: 'seconds' },
        { name: 'D', duration: 1, unit: 'invalid' as any },
      ];
      mockFileStorageService.readData.mockReturnValue(timers);
      const sorted = service.getTimers();
      expect(sorted[0].name).toBe('S');
      expect(sorted[1].name).toBe('D'); // invalid defaults to raw duration (1)
      expect(sorted[2].name).toBe('M'); // 60
      expect(sorted[3].name).toBe('H'); // 3600
    });

    it('should format time correctly for different units', () => {
      const timerH: Timer = {
        id: 'h',
        name: 'H',
        duration: 1,
        unit: 'hours',
      } as Timer;
      const timerM: Timer = {
        id: 'm',
        name: 'M',
        duration: 1,
        unit: 'minutes',
      } as Timer;

      let lastEvent: any;
      service.subscribeToStream()!.subscribe((e) => (lastEvent = e));

      service.startTimer(timerH);
      vi.advanceTimersByTime(1000);
      expect(lastEvent.message).toContain('00:59:59');

      service.startTimer(timerM);
      vi.advanceTimersByTime(1000);
      expect(lastEvent.message).toContain('00:59');
    });

    it('should handle stopped or null instance in countdown$', () => {
      // Start a timer to get the subscription running
      const timer: Timer = {
        id: 't',
        name: 'T',
        duration: 10,
        unit: 'seconds',
      } as Timer;
      service.startTimer(timer);

      let lastEvent: any;
      service.subscribeToStream()!.subscribe((e) => (lastEvent = e));

      // Manually stop it in a way that triggers the branch
      service.stopActiveTimer();
      vi.advanceTimersByTime(1000);
      expect(lastEvent.status).toBe('stopped');
    });
  });

  describe('session persistence', () => {
    it('persists sessions asynchronously when timers start and stop', async () => {
      service.startTimer({
        id: 'persist-start',
        name: 'Persist start',
        duration: 10,
        unit: 'seconds',
      } as Timer);

      await service.waitForSessionPersistence();
      expect(mockFileStorageService.writeSessionData).toHaveBeenCalledWith(
        expect.objectContaining({
          runs: expect.arrayContaining([
            expect.objectContaining({ timerId: 'persist-start' }),
          ]),
        }),
      );

      service.stopActiveTimer();
      await service.waitForSessionPersistence();

      const lastWrite = mockFileStorageService.writeSessionData.mock.calls.at(-1)?.[0];
      expect(lastWrite.runs[0].endedAt).toBeDefined();
    });

    it('starts a fresh session instead of restoring the previous launch timeline', async () => {
      vi.setSystemTime(new Date('2025-01-02T10:00:00.000Z'));
      mockFileStorageService.readSessionData.mockReturnValueOnce({
        anchorAt: '2025-01-01T10:00:00.000Z',
        runs: [{
          id: 'restored-run',
          timerId: 'restored',
          name: 'Restored timer',
          durationSeconds: 60,
          startedAt: '2025-01-01T10:00:10.000Z',
          intervals: [{
            startedAt: '2025-01-01T10:00:10.000Z',
            elapsedSecondsAtStart: 0,
          }],
        }],
      });

      const restoredService = new TimerService(
        fileStorageService,
        mockSettingsService as unknown as SettingsService,
      );

      expect(restoredService.getSessionTimeline()).toMatchObject({
        sessionId: expect.any(String),
        anchorAt: '2025-01-02T10:00:00.000Z',
        runs: [],
      });
      await restoredService.waitForSessionPersistence();
      expect(mockFileStorageService.writeSessionData).toHaveBeenCalledWith(
        expect.objectContaining({
          sessionId: restoredService.getSessionTimeline().sessionId,
          anchorAt: '2025-01-02T10:00:00.000Z',
          runs: [],
        }),
      );
      restoredService.startTimer({
        id: 'after-restore',
        name: 'After restore',
        duration: 30,
        unit: 'seconds',
      } as Timer);
      expect(restoredService.getSessionTimeline().runs).toHaveLength(1);
      expect(restoredService.getSessionTimeline().runs[0].timerId).toBe('after-restore');
      await restoredService.onModuleDestroy();
      expect(mockFileStorageService.writeSessionData).toHaveBeenCalledWith(
        expect.objectContaining({
          anchorAt: '2025-01-02T10:00:00.000Z',
          runs: expect.arrayContaining([
            expect.objectContaining({ timerId: 'after-restore' }),
          ]),
        }),
      );
    });
  });
});
