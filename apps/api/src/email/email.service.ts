import { Injectable, Logger } from "@nestjs/common";

export interface MailMessage {
  to: string;
  subject: string;
  body: string;
}

/**
 * Outbound email seam.
 *
 * Nothing needs email yet — registration is email + password with no
 * verification step. This exists so that adding OTP or password reset later is
 * a new provider class plus the endpoints that call it, rather than a refactor
 * of everything that would need to start taking a mailer dependency.
 *
 * Swap in a Resend-backed implementation by binding this token in AuthModule.
 */
@Injectable()
export abstract class EmailService {
  abstract send(message: MailMessage): Promise<void>;
}

/** Development default: records the message instead of delivering it. */
@Injectable()
export class LoggingEmailService extends EmailService {
  private readonly logger = new Logger(EmailService.name);

  async send(message: MailMessage): Promise<void> {
    this.logger.log(
      `[email not configured] to=${message.to} subject="${message.subject}"\n${message.body}`,
    );
  }
}
