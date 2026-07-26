import { Module } from "@nestjs/common";
import { FilesController } from "./files.controller";
import { ProjectsController } from "./projects.controller";
import { ProjectsService } from "./projects.service";

@Module({
  controllers: [ProjectsController, FilesController],
  providers: [ProjectsService],
})
export class ProjectsModule {}
