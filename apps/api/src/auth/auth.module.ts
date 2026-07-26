import { Global, Module } from "@nestjs/common";
import { EmailService, LoggingEmailService } from "../email/email.service";
import { AuthController } from "./auth.controller";
import { AuthService } from "./auth.service";

@Global()
@Module({
  controllers: [AuthController],
  providers: [
    AuthService,
    // Swap this binding for a Resend-backed provider to enable OTP/reset mail;
    // nothing else has to change.
    { provide: EmailService, useClass: LoggingEmailService },
  ],
  exports: [AuthService, EmailService],
})
export class AuthModule {}
