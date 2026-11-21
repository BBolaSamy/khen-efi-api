import { ApiProperty } from '@nestjs/swagger';
import { IsDateString, IsString, IsUUID, Length } from 'class-validator';
import { IsArabicName } from './arabic-name.validator';

export class JoinDto {
  @ApiProperty({ description: 'Client-made UUID; the same op_id returns the first answer' })
  @IsUUID()
  op_id!: string;

  @ApiProperty({ example: 'مينا عادل فهيم', description: "The child's three or four names" })
  @IsString()
  @Length(3, 120)
  @IsArabicName()
  name!: string;

  @ApiProperty({ example: '2015-03-14' })
  @IsDateString({ strict: true })
  @Length(10, 10)
  birth_date!: string;

  @ApiProperty({ example: '01012345678', description: "The child's, the father's or the mother's" })
  @IsString()
  @Length(8, 20)
  phone!: string;
}

export class JoinResultDto {
  @ApiProperty({
    enum: ['linked', 'pending', 'not_found'],
    example: 'linked',
    description:
      'linked: start now (provisional until the servant reviews). pending: waiting for your ' +
      'servant. not_found: talk to your servant.',
  })
  outcome!: 'linked' | 'pending' | 'not_found';

  @ApiProperty({ nullable: true, description: 'Open it with GET /v1/profiles when linked' })
  profile_id!: string | null;

  @ApiProperty({ nullable: true, description: 'The link request, when one was made' })
  request_id!: string | null;
}
