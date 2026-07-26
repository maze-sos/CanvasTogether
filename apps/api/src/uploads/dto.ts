import {
  IsIn,
  IsInt,
  IsOptional,
  IsPositive,
  IsString,
  MaxLength,
  MinLength,
} from "class-validator";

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

  /** Present when the caller reached the file through a share link. */
  @IsOptional()
  @IsString()
  @MaxLength(64)
  shareToken?: string;
}

export class UploadCompleteDto {
  @IsString()
  @MinLength(1)
  @MaxLength(200)
  key: string;
}
