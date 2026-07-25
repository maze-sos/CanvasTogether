import { IsString, Matches, MaxLength, MinLength } from "class-validator";

export class GuestDto {
  @IsString()
  @MinLength(2)
  @MaxLength(24)
  @Matches(/^[\p{L}\p{N} _.-]+$/u, {
    message: "Username may only contain letters, numbers, spaces, _ . -",
  })
  username: string;
}

export class RefreshDto {
  @IsString()
  @MinLength(10)
  refreshToken: string;
}
