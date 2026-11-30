import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { IsOptional, IsString, IsUUID, Length } from 'class-validator';

export class ExchangeRequestDto {
  @ApiProperty({ description: "Firebase ID token from the client app's own Firebase project" })
  @IsString()
  @Length(20, 8192)
  id_token!: string;

  @ApiProperty({ example: 'makhdoum-app', description: 'Key of the registered client app' })
  @IsString()
  @Length(1, 64)
  client_app!: string;
}

export class SignOutDto {
  @ApiProperty({ description: 'Client-made UUID' })
  @IsUUID()
  op_id!: string;

  @ApiPropertyOptional({
    description: "This install's device id (from POST /v1/devices): its pushes stop too",
  })
  @IsOptional()
  @IsUUID()
  device_id?: string;
}

export class RefreshRequestDto {
  @ApiProperty({ example: 'Zr3k8m1v...base64url', description: 'The refresh token of the session' })
  @IsString()
  @Length(20, 200)
  refresh_token!: string;
}

export class SessionTokensDto {
  @ApiProperty({
    description: 'Core access token, valid 15 minutes',
    example: 'eyJhbGciOiJIUzI1NiJ9...',
  })
  access_token!: string;

  @ApiProperty({ description: 'Single-use refresh token; a new one comes with every refresh' })
  refresh_token!: string;

  @ApiProperty({ enum: ['Bearer'], example: 'Bearer' })
  token_type!: 'Bearer';

  @ApiProperty({ description: 'Seconds until the access token expires', example: 900 })
  expires_in!: number;

  @ApiProperty({
    description: 'The signed-in account (for DELETE /v1/profiles/{id}/links/{account})',
  })
  account_id!: string;
}
