import {
  ArgumentsHost,
  Catch,
  ExceptionFilter,
  HttpException,
  Logger,
} from '@nestjs/common';
import type { Response } from 'express';

@Catch()
export class HttpExceptionFilter implements ExceptionFilter {
  private readonly logger = new Logger(HttpExceptionFilter.name);

  catch(exception: unknown, host: ArgumentsHost) {
    const ctx = host.switchToHttp();
    const response = ctx.getResponse<Response>();

    if (exception instanceof HttpException) {
      const status = exception.getStatus();
      const body = exception.getResponse();

      const payload: Record<string, unknown> =
        body !== null && typeof body === 'object' && !Array.isArray(body)
          ? { ...(body as Record<string, unknown>) }
          : {};

      if (!('message' in payload)) {
        payload.message =
          body !== null && typeof body === 'object' && !Array.isArray(body)
            ? exception.message
            : body;
      }

      return response.status(status).json({
        success: false,
        statusCode: status,
        ...payload,
      });
    }

    this.logger.error(
      'Unhandled exception',
      exception instanceof Error ? exception.stack : String(exception),
    );

    return response.status(500).json({
      success: false,
      statusCode: 500,
      message: 'Internal server error',
    });
  }
}
