jest.mock('@nestjs/common', () => ({
  Injectable: () => () => {},
  Logger: class {
    log() {}
    error() {}
    warn() {}
    debug() {}
    verbose() {}
  },
}));

jest.mock('../prisma/prisma.service', () => ({
  PrismaService: class {
    constructor() {}
  },
}));

jest.mock('../audit/audit.service', () => ({
  AuditService: class {
    log() {}
  },
}));

jest.mock('@nestjs/config', () => ({
  ConfigService: class {
    get(key: string, defaultValue?: any) {
      const map: Record<string, any> = {
        NIDA_API_URL: 'https://nida.test/api/v1',
        NIDA_API_KEY: 'test-key',
        NIDA_ENABLED: 'true',
        NIDA_TIMEOUT_MS: '50',
      };
      return map[key] ?? defaultValue;
    }
  },
}));

import { NidaService } from './nida.service';
import { PrismaService } from '../prisma/prisma.service';
import { AuditService } from '../audit/audit.service';
import { ConfigService } from '@nestjs/config';

function mockFetchOnce(response: { ok?: boolean; status?: number; json?: any } | (() => Promise<any>)) {
  const mock = jest.fn().mockImplementation(() => {
    if (typeof response === 'function') return response();
    return {
      ok: response.ok ?? true,
      status: response.status ?? 200,
      json: async () => response.json,
    };
  });
  global.fetch = mock as any;
  return mock;
}

describe('NidaService', () => {
  let service: NidaService;
  let config: ConfigService;
  let prisma: PrismaService;
  let audit: AuditService;

  beforeEach(() => {
    config = new ConfigService();
    prisma = new PrismaService();
    audit = new AuditService();
    service = new NidaService(config, prisma, audit);
    jest.restoreAllMocks();
  });

  describe('verifyNida', () => {
    it('returns VERIFIED/APPROVED when NIDA API confirms the number', async () => {
      mockFetchOnce({ ok: true, status: 200, json: { verified: true, matchScore: 95, fullName: 'Jane Doe' } });

      const result = await service.verifyNida('123456789012345', 'Jane Doe');

      expect(result.status).toBe('VERIFIED');
      expect(result.checkStatus).toBe('APPROVED');
      expect(result.matchScore).toBe(95);
    });

    it('returns FAILED/REJECTED when NIDA API says not verified', async () => {
      mockFetchOnce({ ok: true, status: 200, json: { verified: false, matchScore: 10 } });

      const result = await service.verifyNida('123456789012345', 'Jane Doe');

      expect(result.status).toBe('FAILED');
      expect(result.checkStatus).toBe('REJECTED');
      expect(result.matchScore).toBe(10);
    });

    it('returns NOT_CHECKED when NIDA API times out (infra)', async () => {
      mockFetchOnce(() => {
        return new Promise((_, reject) => {
          setTimeout(() => {
            const err = new Error('The operation was aborted');
            err.name = 'AbortError';
            reject(err);
          }, 5);
        });
      });

      const result = await service.verifyNida('123456789012345', 'Jane Doe');

      expect(result.status).toBe('NOT_CHECKED');
      expect(result.checkStatus).toBe('NOT_SUBMITTED');
    });

    it('returns NOT_CHECKED on network error (infra)', async () => {
      mockFetchOnce(() => Promise.reject(new Error('ECONNREFUSED')));

      const result = await service.verifyNida('123456789012345', 'Jane Doe');

      expect(result.status).toBe('NOT_CHECKED');
      expect(result.checkStatus).toBe('NOT_SUBMITTED');
    });

    it('returns NOT_CHECKED on 401/403 (API key misconfigured)', async () => {
      mockFetchOnce({ ok: false, status: 401 });

      const result = await service.verifyNida('123456789012345', 'Jane Doe');

      expect(result.status).toBe('NOT_CHECKED');
      expect(result.checkStatus).toBe('NOT_SUBMITTED');
    });

    it('returns NOT_CHECKED on 404/405 (endpoint misconfigured)', async () => {
      mockFetchOnce({ ok: false, status: 405 });

      const result = await service.verifyNida('123456789012345', 'Jane Doe');

      expect(result.status).toBe('NOT_CHECKED');
      expect(result.checkStatus).toBe('NOT_SUBMITTED');
    });

    it('returns NOT_CHECKED on 5xx (NIDA server down)', async () => {
      mockFetchOnce({ ok: false, status: 500 });

      const result = await service.verifyNida('123456789012345', 'Jane Doe');

      expect(result.status).toBe('NOT_CHECKED');
      expect(result.checkStatus).toBe('NOT_SUBMITTED');
    });

    it('returns NOT_CHECKED on non-JSON response (proxy issue)', async () => {
      mockFetchOnce({ ok: true, status: 200, json: Promise.reject(new Error('not json')) });

      const result = await service.verifyNida('123456789012345', 'Jane Doe');

      expect(result.status).toBe('NOT_CHECKED');
      expect(result.checkStatus).toBe('NOT_SUBMITTED');
    });

    it('returns FAILED/REJECTED when NIDA API returns error field', async () => {
      mockFetchOnce({ ok: true, status: 200, json: { verified: false, error: 'NIDA number not found' } });

      const result = await service.verifyNida('123456789012345', 'Jane Doe');

      expect(result.status).toBe('FAILED');
      expect(result.checkStatus).toBe('REJECTED');
    });

    it('returns NOT_CHECKED when integration disabled', async () => {
      const disabledConfig = {
        get: (key: string, defaultValue?: any) =>
          key === 'NIDA_ENABLED' ? 'false' : key === 'NIDA_API_URL' ? 'https://nida.test/api/v1' : key === 'NIDA_API_KEY' ? 'test-key' : defaultValue,
      } as unknown as ConfigService;
      const disabled = new NidaService(disabledConfig, prisma, audit);

      const result = await disabled.verifyNida('123456789012345', 'Jane Doe');

      expect(result.status).toBe('NOT_CHECKED');
      expect(result.checkStatus).toBe('NOT_SUBMITTED');
    });

    it('returns NOT_CHECKED when API key not configured', async () => {
      const noKeyConfig = {
        get: (key: string, defaultValue?: any) =>
          key === 'NIDA_ENABLED' ? 'true' : key === 'NIDA_API_URL' ? 'https://nida.test/api/v1' : key === 'NIDA_API_KEY' ? undefined : defaultValue,
      } as unknown as ConfigService;
      const noKey = new NidaService(noKeyConfig, prisma, audit);

      const result = await noKey.verifyNida('123456789012345', 'Jane Doe');

      expect(result.status).toBe('NOT_CHECKED');
      expect(result.checkStatus).toBe('NOT_SUBMITTED');
    });
  });

  describe('recordNidaVerification', () => {
    it('logs NIDA_VERIFIED when successful', async () => {
      mockFetchOnce({ ok: true, status: 200, json: { verified: true } });
      const logSpy = jest.spyOn(audit, 'log');

      await service.recordNidaVerification('user-1', '123456789012345', 'Jane Doe');

      expect(logSpy).toHaveBeenCalledWith('user-1', 'NIDA_VERIFIED', 'NidaVerification', 'user-1', expect.objectContaining({ status: 'VERIFIED' }));
    });

    it('logs NIDA_FAILED when NIDA rejects', async () => {
      mockFetchOnce({ ok: true, status: 200, json: { verified: false } });
      const logSpy = jest.spyOn(audit, 'log');

      await service.recordNidaVerification('user-1', '123456789012345', 'Jane Doe');

      expect(logSpy).toHaveBeenCalledWith('user-1', 'NIDA_FAILED', 'NidaVerification', 'user-1', expect.objectContaining({ status: 'FAILED' }));
    });

    it('logs NIDA_FAILED on infra fallback (NOT_CHECKED) without failing', async () => {
      mockFetchOnce({ ok: false, status: 405 });
      const logSpy = jest.spyOn(audit, 'log');

      const result = await service.recordNidaVerification('user-1', '123456789012345', 'Jane Doe');

      expect(result.status).toBe('NOT_CHECKED');
      expect(logSpy).toHaveBeenCalledWith('user-1', 'NIDA_FAILED', 'NidaVerification', 'user-1', expect.objectContaining({ status: 'NOT_CHECKED' }));
    });
  });
});
