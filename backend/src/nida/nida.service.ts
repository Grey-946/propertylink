import { Injectable, Logger, InternalServerErrorException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { IdentityCheckStatus, VerificationStatus } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import { AuditService } from '../audit/audit.service';

interface NidaVerifyResponse {
  verified: boolean;
  matchScore?: number;
  nidaNumber: string;
  fullName?: string;
  dateOfBirth?: string;
  gender?: string;
  error?: string;
}

export interface NidaVerificationResult {
  status: IdentityCheckStatus;
  checkStatus: VerificationStatus;
  matchScore?: number;
  details?: Record<string, unknown>;
}

@Injectable()
export class NidaService {
  private readonly logger = new Logger('NidaService');

  private readonly apiUrl: string | undefined;
  private readonly apiKey: string | undefined;
  private readonly enabled: boolean;
  private readonly timeoutMs: number;

  constructor(
    private readonly config: ConfigService,
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
  ) {
    this.apiUrl = this.config.get('NIDA_API_URL');
    this.apiKey = this.config.get('NIDA_API_KEY');
    this.enabled = this.config.get('NIDA_ENABLED', 'true') === 'true';
    this.timeoutMs = Number(this.config.get('NIDA_TIMEOUT_MS', '10000'));
  }

  async verifyNida(
    nidaNumber: string,
    fullName: string,
    dateOfBirth?: string,
  ): Promise<NidaVerificationResult> {
    if (!this.enabled || !this.apiUrl || !this.apiKey) {
      this.logger.warn(
        'NIDA integration is disabled or not configured; leaving identity check NOT_CHECKED for manual review',
      );
      return {
        status: IdentityCheckStatus.NOT_CHECKED,
        checkStatus: VerificationStatus.NOT_SUBMITTED,
      };
    }

    let response: Response;
    try {
      const controller = new AbortController();
      const timeoutId = setTimeout(() => controller.abort(), this.timeoutMs);

      response = await fetch(`${this.apiUrl}/verify`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${this.apiKey}`,
        },
        body: JSON.stringify({
          nidaNumber,
          fullName,
          dateOfBirth,
        }),
        signal: controller.signal,
      });

      clearTimeout(timeoutId);
    } catch (error) {
      const err = error as Error;
      if (err.name === 'AbortError') {
        this.logger.error(`NIDA API request timed out after ${this.timeoutMs}ms`);
      } else {
        this.logger.error(`NIDA API request failed: ${(error as Error).message}`);
      }
      return {
        status: IdentityCheckStatus.NOT_CHECKED,
        checkStatus: VerificationStatus.NOT_SUBMITTED,
      };
    }

    if (!response.ok) {
      // Distinguish infrastructure/config problems (don't reject the user)
      // from a genuine NIDA rejection of the number.
      // - 401/403: NIDA API auth issue (misconfigured key) -> NOT_CHECKED
      // - 404/405: endpoint not found (misconfigured URL) -> NOT_CHECKED
      // - 5xx: NIDA server issue -> NOT_CHECKED
      // - other 4xx: NIDA rejected the number -> FAILED/REJECTED
      const infraStatuses = [401, 403, 404, 405];
      if (response.status >= 500 || infraStatuses.includes(response.status)) {
        this.logger.error(
          `NIDA API returned ${response.status} (infrastructure/config issue); leaving check NOT_CHECKED for manual review`,
        );
        return {
          status: IdentityCheckStatus.NOT_CHECKED,
          checkStatus: VerificationStatus.NOT_SUBMITTED,
          details: { httpStatus: response.status },
        };
      }
      this.logger.error(`NIDA API returned ${response.status}`);
      return {
        status: IdentityCheckStatus.FAILED,
        checkStatus: VerificationStatus.REJECTED,
        details: { httpStatus: response.status },
      };
    }

    let data: NidaVerifyResponse;
    try {
      data = await response.json();
    } catch (error) {
      // Non-JSON response (e.g. HTML error page) indicates a proxy/endpoint
      // problem, not a legitimate NIDA rejection -> NOT_CHECKED.
      this.logger.error(`NIDA API returned invalid JSON: ${(error as Error).message}`);
      return {
        status: IdentityCheckStatus.NOT_CHECKED,
        checkStatus: VerificationStatus.NOT_SUBMITTED,
        details: { parseError: true },
      };
    }

    if (data.error) {
      this.logger.error(`NIDA API returned error: ${data.error}`);
      return {
        status: IdentityCheckStatus.FAILED,
        checkStatus: VerificationStatus.REJECTED,
        details: { nidaError: data.error },
      };
    }

    if (data.verified) {
      return {
        status: IdentityCheckStatus.VERIFIED,
        checkStatus: VerificationStatus.APPROVED,
        matchScore: data.matchScore,
        details: {
          nidaNumber: data.nidaNumber,
          fullName: data.fullName,
          dateOfBirth: data.dateOfBirth,
          gender: data.gender,
        },
      };
    }

    return {
      status: IdentityCheckStatus.FAILED,
      checkStatus: VerificationStatus.REJECTED,
      matchScore: data.matchScore,
      details: {
        nidaNumber: data.nidaNumber,
        reason: 'NIDA verification returned not verified',
      },
    };
  }

  async recordNidaVerification(
    userId: string,
    nidaNumber: string,
    fullName: string,
    dateOfBirth?: string,
  ): Promise<NidaVerificationResult> {
    const result = await this.verifyNida(nidaNumber, fullName, dateOfBirth);

    await this.audit.log(
      userId,
      result.status === IdentityCheckStatus.VERIFIED
        ? 'NIDA_VERIFIED'
        : 'NIDA_FAILED',
      'NidaVerification',
      userId,
      {
        nidaNumber,
        status: result.status,
        matchScore: result.matchScore,
      },
    );

    return result;
  }
}
