import { Module } from "@nestjs/common";
import { UploadsModule } from "../uploads/uploads.module";
import { HealthController } from "./health.controller";

@Module({
  imports: [UploadsModule],
  controllers: [HealthController],
})
export class HealthModule {}
