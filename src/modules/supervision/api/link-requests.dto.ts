import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { IsBoolean, IsOptional, IsString, IsUUID, Matches } from 'class-validator';
import type { LinkRequestView } from '../../identity';

export class DecisionDto {
  @ApiProperty({ description: 'Client-made UUID' })
  @IsUUID()
  op_id!: string;
}

export class ApproveDto extends DecisionDto {
  @ApiPropertyOptional({
    example: '5512',
    description: 'Which person, when the request proposes several',
  })
  @IsOptional()
  @IsString()
  @Matches(/^[A-Za-z0-9_.:-]{1,128}$/)
  person_ref?: string;

  @ApiPropertyOptional({
    example: false,
    deprecated: true,
    description:
      'Deprecated: a profile written from the class link opens at once (owner, 27 November ' +
      '2026), so nothing waits to become a new profile. true answers 422',
  })
  @IsOptional()
  @IsBoolean()
  new_profile?: boolean;
}

/** What the person wrote from the class link (source written, S-080). */
export class WrittenDto {
  @ApiProperty({ enum: ['male', 'female'], example: 'female' }) gender!: string;
  @ApiProperty({ example: 8, description: 'School year 1-18' }) study_year!: number;
  @ApiProperty({ example: '+201012345678', description: "The person's own mobile" })
  phone!: string;
  @ApiProperty({ type: String, nullable: true, example: '+201112223344' })
  father_phone!: string | null;
  @ApiProperty({ type: String, nullable: true, example: null }) mother_phone!: string | null;
  @ApiProperty({ description: 'The class the link was for' }) cohort_id!: string;
}

export class TypedDto {
  @ApiProperty({ example: 'مينا عادل فهيم' }) name!: string;
  @ApiProperty({ example: '2015-03-14' }) birth_date!: string;
}

export class HeldDto {
  @ApiProperty({ example: '5512', nullable: true }) person_ref!: string | null;
  @ApiProperty({ example: 'مينا عادل فهيم' }) name!: string;
  @ApiProperty({ example: '2015-03-14', nullable: true }) birth_date!: string | null;
  @ApiProperty({
    enum: ['self', 'father', 'mother'],
    nullable: true,
    example: 'father',
    description: 'Whose number in Church Admin the typed phone is; null: none',
  })
  phone_matches!: string | null;
}

export class LinkRequestDto {
  @ApiProperty() id!: string;
  @ApiProperty({
    enum: ['provisional', 'pending', 'approved', 'rejected'],
    example: 'provisional',
    description: 'provisional: linked already, to confirm. pending: waits for you',
  })
  state!: string;
  @ApiProperty({
    enum: ['high', 'medium', 'weak'],
    example: 'high',
    description: 'How well the suggested person matches; weak: no one suggested',
  })
  tier!: string;
  @ApiProperty({ example: false, description: 'Matched among twins by the first name' })
  twin!: boolean;
  @ApiProperty({
    enum: ['join', 'sibling', 'written'],
    example: 'join',
    description:
      'sibling: the guardian accepted a sibling suggestion (typed shows the held data). ' +
      'written: a profile the person wrote from the class link (opened at once)',
  })
  source!: string;
  @ApiProperty({ type: WrittenDto, nullable: true, description: 'source written only' })
  written!: WrittenDto | null;
  @ApiProperty({ type: TypedDto, description: 'What the guardian typed' }) typed!: TypedDto;
  @ApiProperty({
    type: [HeldDto],
    description:
      'What Church Admin holds, only the people the caller follows (the priest: every ' +
      'candidate); several: choose one',
  })
  held!: HeldDto[];
  @ApiProperty() created_at!: string;
}

export class LinkRequestListDto {
  @ApiProperty({ type: [LinkRequestDto] }) items!: LinkRequestDto[];
  @ApiProperty({ nullable: true, example: null }) next_cursor!: string | null;
}

export class ApproveAllDto {
  @ApiProperty({ example: 3, description: 'How many provisional high-tier links were confirmed' })
  approved!: number;
}

export function toLinkRequestDto(v: LinkRequestView): LinkRequestDto {
  return {
    id: v.id,
    state: v.state,
    tier: v.tier,
    twin: v.twin,
    source: v.source,
    typed: { name: v.typedName, birth_date: v.typedBirthDate },
    held: v.held.map((h) => ({
      person_ref: h.personRef,
      name: h.name,
      birth_date: h.birthDate,
      phone_matches: h.phoneMatches,
    })),
    created_at: v.createdAt.toISOString(),
    written: v.written && {
      gender: v.written.gender,
      study_year: v.written.studyYear,
      phone: v.written.phone,
      father_phone: v.written.fatherPhone,
      mother_phone: v.written.motherPhone,
      cohort_id: v.written.cohortId,
    },
  };
}

export class InviteDto {
  @ApiProperty({ description: 'Share it as a link or a QR code that opens the join form' })
  token!: string;
  @ApiProperty({ example: '2026-12-21T09:00:00.000Z' }) expires_at!: string;
}
