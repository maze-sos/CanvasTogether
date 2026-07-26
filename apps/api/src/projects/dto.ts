import { IsEmail, IsIn, IsString, MaxLength, MinLength } from "class-validator";
import { Transform } from "class-transformer";

export class CreateProjectDto {
  @IsString()
  @MinLength(1)
  @MaxLength(60)
  name: string;
}

export class RenameProjectDto {
  @IsString()
  @MinLength(1)
  @MaxLength(60)
  name: string;
}

export class CreateFileDto {
  @IsString()
  @MinLength(1)
  @MaxLength(60)
  name: string;
}

export class RenameFileDto {
  @IsString()
  @MinLength(1)
  @MaxLength(60)
  name: string;
}

export class AddMemberDto {
  @IsEmail()
  @Transform(({ value }) =>
    typeof value === "string" ? value.trim().toLowerCase() : value,
  )
  email: string;

  // "owner" is deliberately not assignable: ownership transfer is a separate
  // action with different consequences, not a dropdown value.
  @IsIn(["editor", "viewer"])
  role: "editor" | "viewer";
}

export class UpdateMemberDto {
  @IsIn(["editor", "viewer"])
  role: "editor" | "viewer";
}

export class CreateShareLinkDto {
  @IsIn(["view", "edit"])
  permission: "view" | "edit";
}

export class AdoptFileDto {
  @IsString()
  @MinLength(1)
  projectId: string;
}
