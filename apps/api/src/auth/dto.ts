import {
  IsEmail,
  IsHexColor,
  IsOptional,
  IsString,
  Matches,
  MaxLength,
  MinLength,
} from "class-validator";
import { Transform } from "class-transformer";

const USERNAME_PATTERN = /^[\p{L}\p{N} _.-]+$/u;
const USERNAME_MESSAGE =
  "Username may only contain letters, numbers, spaces, _ . -";

export class GuestDto {
  @IsString()
  @MinLength(2)
  @MaxLength(24)
  @Matches(USERNAME_PATTERN, { message: USERNAME_MESSAGE })
  username: string;
}

export class RegisterDto {
  @IsEmail({}, { message: "Enter a valid email address" })
  @MaxLength(200)
  @Transform(({ value }) =>
    typeof value === "string" ? value.trim().toLowerCase() : value,
  )
  email: string;

  @IsString()
  @MinLength(2)
  @MaxLength(24)
  @Matches(USERNAME_PATTERN, { message: USERNAME_MESSAGE })
  username: string;

  // bcrypt only reads the first 72 bytes, so refusing longer input beats
  // accepting a password whose tail is silently ignored.
  @IsString()
  @MinLength(8, { message: "Use at least 8 characters" })
  @MaxLength(72)
  password: string;
}

export class LoginDto {
  @IsEmail({}, { message: "Enter a valid email address" })
  @Transform(({ value }) =>
    typeof value === "string" ? value.trim().toLowerCase() : value,
  )
  email: string;

  @IsString()
  @MinLength(1)
  @MaxLength(72)
  password: string;
}

export class RefreshDto {
  @IsString()
  @MinLength(10)
  refreshToken: string;
}

export class UpdateProfileDto {
  @IsOptional()
  @IsString()
  @MinLength(2)
  @MaxLength(24)
  @Matches(USERNAME_PATTERN, { message: USERNAME_MESSAGE })
  username?: string;

  @IsOptional()
  @IsHexColor()
  color?: string;
}

export class ChangePasswordDto {
  @IsString()
  @MinLength(1)
  @MaxLength(72)
  currentPassword: string;

  @IsString()
  @MinLength(8, { message: "Use at least 8 characters" })
  @MaxLength(72)
  newPassword: string;
}
