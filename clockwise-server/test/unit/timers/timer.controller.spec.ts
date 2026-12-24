import { Test, TestingModule } from '@nestjs/testing';
import { TimerController } from 'src/timers/timer.controller';
import { TimerService } from 'src/timers/timer.service';
import { SecurityService } from 'src/security.service';
import { SecurityGuard } from 'src/security.guard';
import { AppThrottlerGuard } from 'src/throttler.guard';

describe('TimerController', () => {
  let controller: TimerController;
  let service: TimerService;

  const mockTimerService = {
    getTimers: vi.fn().mockReturnValue([]),
    getSessionTimeline: vi.fn().mockReturnValue({ sessionId: 'session-1', anchorAt: null, runs: [] }),
    createTimer: vi.fn(),
    stopActiveTimer: vi.fn(),
    getTimerById: vi.fn(),
    startTimer: vi.fn(),
    deleteTimer: vi.fn(),
    subscribeToStream: vi.fn(),
    subscribeToSessionStream: vi.fn(),
    pauseActiveTimer: vi.fn(),
    resumeActiveTimer: vi.fn(),
  };

  const mockSecurityService = {
    isLocal: vi.fn().mockReturnValue(true),
    isPinEnabled: vi.fn().mockReturnValue(false),
  };

  beforeEach(async () => {
    const module: TestingModule = await Test.createTestingModule({
      controllers: [TimerController],
      providers: [
        { provide: TimerService, useValue: mockTimerService },
        { provide: SecurityService, useValue: mockSecurityService },
      ],
    })
      .overrideGuard(AppThrottlerGuard)
      .useValue({ canActivate: () => true })
      .overrideGuard(SecurityGuard)
      .useValue({ canActivate: () => true })
      .compile();

    controller = module.get<TimerController>(TimerController);
    service = module.get<TimerService>(TimerService);
    vi.clearAllMocks();
  });

  it('should be defined', () => {
    expect(controller).toBeDefined();
  });

  describe('getTimers', () => {
    it('should call timerService.getTimers', () => {
      controller.getTimers();
      expect(service.getTimers).toHaveBeenCalled();
    });
  });

  describe('getSessionTimeline', () => {
    it('returns the session snapshot from the service', () => {
      const session = { sessionId: 'session-1', anchorAt: null, runs: [] };
      mockTimerService.getSessionTimeline.mockReturnValue(session);

      expect(controller.getSessionTimeline()).toBe(session);
      expect(service.getSessionTimeline).toHaveBeenCalled();
    });
  });

  describe('createTimer', () => {
    it('should call timerService.createTimer with body and temporary flag', () => {
      const body = {
        name: 'Test',
        duration: 10,
        unit: 'seconds',
        temporary: true,
      };
      controller.createTimer(body);
      expect(service.createTimer).toHaveBeenCalledWith(
        { name: 'Test', duration: 10, unit: 'seconds' },
        true,
      );
    });
  });

  describe('startTimer', () => {
    it('should throw error if timer not found', () => {
      mockTimerService.getTimerById.mockReturnValue(null);
      expect(() => controller.startTimer('invalid')).toThrow('Timer not found');
    });

    it('should call startTimer if timer exists', () => {
      const timer = { id: '1', name: 'T1' };
      mockTimerService.getTimerById.mockReturnValue(timer);
      controller.startTimer('1');
      expect(service.startTimer).toHaveBeenCalledWith(timer);
    });
  });

  describe('stopTimer', () => {
    it('should call timerService.stopActiveTimer', () => {
      controller.stopTimer();
      expect(service.stopActiveTimer).toHaveBeenCalled();
    });
  });

  describe('pauseTimer', () => {
    it('should call timerService.pauseActiveTimer', () => {
      controller.pauseTimer();
      expect(service.pauseActiveTimer).toHaveBeenCalled();
    });
  });

  describe('resumeTimer', () => {
    it('should call timerService.resumeActiveTimer', () => {
      controller.resumeTimer();
      expect(service.resumeActiveTimer).toHaveBeenCalled();
    });
  });

  describe('deleteTimer', () => {
    it('should call timerService.deleteTimer', () => {
      controller.deleteTimer('1');
      expect(service.deleteTimer).toHaveBeenCalledWith('1');
    });
  });

  describe('subscribeToStream', () => {
    it('should call timerService.subscribeToStream', () => {
      mockTimerService.subscribeToStream.mockReturnValue({
        pipe: vi.fn().mockReturnValue({}),
      });
      controller.subscribeToStream();
      expect(service.subscribeToStream).toHaveBeenCalled();
    });
  });

  describe('subscribeToSessionStream', () => {
    it('subscribes to session updates', () => {
      mockTimerService.subscribeToSessionStream.mockReturnValue({
        pipe: vi.fn().mockReturnValue({}),
      });

      controller.subscribeToSessionStream();

      expect(service.subscribeToSessionStream).toHaveBeenCalled();
    });
  });
});
