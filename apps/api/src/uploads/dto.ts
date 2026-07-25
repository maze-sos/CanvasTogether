import { IsIn, IsInt, IsPositive, IsString, MinLength } from "class-validator";

export class PresignDto {
  @IsString()
  @MinLength(1)
  roomSlug: string;

  @IsIn(["image", "audio"])
  kind: "image" | "audio";

  @IsString()
  @MinLength(1)
  mime: string;

  @IsInt()
  @IsPositive()
  size: number;
}
