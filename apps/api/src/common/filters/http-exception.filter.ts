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

type ValidationIssue = { path?: PropertyKey[]; message?: string };

/** "emergencyContactPhone" / ["lineItems", 0, "unitPrice"] -> "Emergency contact phone" / "Line item 1 unit price". */
export function fieldLabel(path: PropertyKey[] = []): string {
  const words = path
    .map((part) => (typeof part === 'number' ? String(part + 1) : String(part)))
    .join(' ')
    .replace(/([a-z0-9])([A-Z])/g, '$1 $2')
    .replace(/Items\b/g, 'item')
    .replace(/[_.]+/g, ' ')
    .trim()
    .toLowerCase();
  return words ? words.charAt(0).toUpperCase() + words.slice(1) : '';
}

/** Turns zod issues into a readable message plus per-field details the UI can show. */
export function describeValidationIssues(issues: ValidationIssue[] = []) {
  const fields = issues.slice(0, 20).map((issue) => ({
    field: (issue.path ?? []).map(String).join('.'),
    message: issue.message || 'Invalid value',
  }));
  const first = issues[0];
  const label = fieldLabel(first?.path);
  const text = first?.message || 'Invalid value';
  // Our own schema messages are full sentences; only zod's generic ones need the field name in front.
  const generic = /^(invalid|too (small|big)|expected|required|unrecognized)/i.test(text);
  const message = !first ? 'Invalid request data' : label && generic ? `${label}: ${text}` : text;
  return { message: issues.length > 1 ? `${message} (and ${issues.length - 1} more)` : message, fields };
}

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

    if(validationError){const described=describeValidationIssues((exception as unknown as {issues?:ValidationIssue[]}).issues);message=described.message;details=described.fields;}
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
