import type { ArgumentsHost, ExceptionFilter } from "@nestjs/common";
import { Catch, HttpException, HttpStatus, Logger } from "@nestjs/common";
import { BaseExceptionFilter } from "@nestjs/core";
import * as Sentry from "@sentry/node";

/**
 * Reports server faults to Sentry. Without this the API had no error capture at
 * all — `Sentry.init` was called but nothing in the request path ever reported,
 * so every 500 existed only in the local log stream.
 *
 * 4xx are the client's problem and stay out of Sentry; anything else (including
 * non-HttpException throws, which Nest would otherwise turn into an opaque 500)
 * is captured with its request context, then handed to Nest's default filter so
 * the HTTP response shape is unchanged.
 */
@Catch()
export class AllExceptionsFilter
  extends BaseExceptionFilter
  implements ExceptionFilter
{
  private readonly logger = new Logger(AllExceptionsFilter.name);

  catch(exception: unknown, host: ArgumentsHost): void {
    const status =
      exception instanceof HttpException ? exception.getStatus() : 500;

    // 503 is deliberate: it's how /health/ready reports "don't route here". The
    // dependency failure itself is reported by whatever path actually failed, so
    // capturing here would just fill Sentry with probe noise during an outage.
    const reportable =
      status >= 500 && status !== HttpStatus.SERVICE_UNAVAILABLE;

    if (reportable) {
      const req = host.switchToHttp().getRequest<{
        method?: string;
        url?: string;
        user?: { sub?: string };
      }>();
      Sentry.captureException(exception, {
        tags: { method: req?.method ?? "?", route: req?.url ?? "?" },
        user: req?.user?.sub ? { id: req.user.sub } : undefined,
      });
      this.logger.error(
        `${req?.method ?? "?"} ${req?.url ?? "?"} failed: ${
          (exception as Error)?.message ?? exception
        }`,
        (exception as Error)?.stack,
      );
    }

    super.catch(exception, host);
  }
}
