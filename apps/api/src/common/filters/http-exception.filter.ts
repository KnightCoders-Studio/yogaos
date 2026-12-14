import {
  ExceptionFilter,
  Catch,
  ArgumentsHost,
  HttpException,
  HttpStatus,
} from '@nestjs/common';
import { FastifyReply, FastifyRequest } from 'fastify';
import { getLogger } from '@yogaos/logger';

const logger = getLogger('HttpExceptionFilter');

@Catch()
export class HttpExceptionFilter implements ExceptionFilter {
  catch(exception: unknown, host: ArgumentsHost) {
    const ctx = host.switchToHttp();
    const response = ctx.getResponse<FastifyReply>();
    const request = ctx.getRequest<FastifyRequest>();

    const errorCode = typeof exception === 'object' && exception !== null && 'code' in exception ? (exception as {code?:unknown}).code : undefined;
    const validationError = exception instanceof Error && exception.name === 'ZodError';
    const status =
      exception instanceof HttpException
        ? exception.getStatus()
        : validationError ? HttpStatus.BAD_REQUEST : errorCode === 'P2034' || errorCode === 'P2002' ? HttpStatus.CONFLICT : HttpStatus.INTERNAL_SERVER_ERROR;

    const exceptionResponse =
      exception instanceof HttpException ? exception.getResponse() : null;

    let message = 'Internal server error';
    let details: unknown = undefined;

    if (typeof exceptionResponse === 'string') {
      message = exceptionResponse;
    } else if (typeof exceptionResponse === 'object' && exceptionResponse !== null) {
      const resp = exceptionResponse as Record<string, unknown>;
      message = (resp['message'] as string) || message;
      details = resp['error'] || undefined;
    } else if (exception instanceof Error) {
      message = exception.message;
    }

    if(validationError){message='Invalid request data';details=undefined;}
    if(errorCode==='P2034'||errorCode==='P2002'){message='Conflicting or duplicate change. Refresh and retry.';details=undefined;}
    if (status >= 500) {
      logger.error({ err: exception, path: request.routeOptions?.url || '/unknown' }, 'Unhandled Exception');
      if (process.env.NODE_ENV === 'production') {
        message = 'Internal server error';
        details = undefined;
      }
    }

    response.status(status).send({
      success: false,
      error: {
        code: `HTTP_${status}`,
        message,
        details,
      },
      path: request.routeOptions?.url || '/unknown',
      timestamp: new Date().toISOString(),
    });
  }
}
