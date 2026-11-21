import { ApiProperty } from '@nestjs/swagger';
import { IsString, IsUUID, Length } from 'class-validator';

export class ClaimCodeRequestDto {
  @ApiProperty({ description: 'Client-made UUID' })
  @IsUUID()
  op_id!: string;
}

export class ClaimCodeDto {
  @ApiProperty({ example: 'ABCD-EF23', description: 'Show it; it works once, for 10 minutes' })
  code!: string;
  @ApiProperty({ example: '2026-11-21T09:10:00.000Z' }) expires_at!: string;
}

export class ClaimDto {
  @ApiProperty({ description: 'Client-made UUID; the same op_id returns the first answer' })
  @IsUUID()
  op_id!: string;

  @ApiProperty({ example: 'ABCD-EF23', description: 'As typed: the dash and case do not matter' })
  @IsString()
  @Length(4, 20)
  code!: string;
}

export class ClaimedDto {
  @ApiProperty({ description: 'Now in GET /v1/profiles with the role self' })
  profile_id!: string;
  @ApiProperty({ enum: ['self'], example: 'self' }) role!: 'self';
}
