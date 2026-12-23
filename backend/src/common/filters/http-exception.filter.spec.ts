jest.mock('@nestjs/common', () => {
  class HttpException extends Error {
    constructor(
      readonly response: string | Record<string, unknown>,
      readonly status: number,
    ) {
      super(
        typeof response === 'string'
          ? response
          : String(response?.message ?? 'Http Exception'),
      );
    }
    getStatus() {
      return this.status;
    }
    getResponse() {
      return this.response;
    }
  }

  class BadRequestException extends HttpException {
    constructor(response: string | Record<string, unknown> = 'Bad Request') {
      super(response, 400);
    }
  }

  class NotFoundException extends HttpException {
    constructor(response: string | Record<string, unknown> = 'Not Found') {
      super(response, 404);
    }
  }

  class ForbiddenException extends HttpException {
    constructor(response: string | Record<string, unknown> = 'Forbidden') {
      super(response, 403);
    }
  }

  class Logger {
    error() {}
    log() {}
    warn() {}
  }

  return {
    HttpException,
    BadRequestException,
    NotFoundException,
    ForbiddenException,
    HttpStatus: { BAD_REQUEST: 400, NOT_FOUND: 404, FORBIDDEN: 403 },
    Logger,
    Catch:
      () =>
      (target: unknown) =>
        target,
    Injectable:
      () =>
      (target: unknown) =>
        target,
  };
});

import { HttpExceptionFilter } from './http-exception.filter';
import {
  BadRequestException,
  HttpStatus,
  NotFoundException,
} from '@nestjs/common';

type MockHost = Parameters<HttpExceptionFilter['catch']>[1];

function runFilter(exception: unknown) {
  const payload: { status?: number; body?: Record<string, unknown> } = {};
  const response = {
    status(code: number) {
      payload.status = code;
      return this;
    },
    json(body: Record<string, unknown>) {
      payload.body = body;
      return this;
    },
  };
  const host = {
    switchToHttp: () => ({ getResponse: () => response }),
  } as unknown as MockHost;

  new HttpExceptionFilter().catch(exception, host);
  return payload;
}

describe('HttpExceptionFilter', () => {
  it('wraps Nest HTTP exceptions with success:false and preserves message arrays', () => {
    const result = runFilter(
      new BadRequestException({
        message: ['title must be a string', 'price must be a number'],
        error: 'Bad Request',
      }),
    );

    expect(result.status).toBe(400);
    expect(result.body?.success).toBe(false);
    expect(result.body?.statusCode).toBe(400);
    expect(result.body?.message).toEqual([
      'title must be a string',
      'price must be a number',
    ]);
  });

  it('keeps simple string messages intact', () => {
    const result = runFilter(new NotFoundException('Property not found'));

    expect(result.status).toBe(HttpStatus.NOT_FOUND);
    expect(result.body?.message).toBe('Property not found');
  });

  it('hides internals behind a generic 500 for unknown errors', () => {
    const result = runFilter(new Error('database connection failed at 10.0.0.5'));

    expect(result.status).toBe(500);
    expect(result.body?.message).toBe('Internal server error');
    expect(JSON.stringify(result.body)).not.toContain('10.0.0.5');
  });
});
