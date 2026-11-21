import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { IsOptional, IsString, IsUUID, Matches } from 'class-validator';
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
  @ApiProperty({ enum: ['high', 'medium'], example: 'high' }) tier!: string;
  @ApiProperty({ example: false, description: 'Matched among twins by the first name' })
  twin!: boolean;
  @ApiProperty({
    enum: ['join', 'sibling'],
    example: 'join',
    description: 'sibling: the guardian accepted a sibling suggestion (typed shows the held data)',
  })
  source!: string;
  @ApiProperty({ type: TypedDto, description: 'What the guardian typed' }) typed!: TypedDto;
  @ApiProperty({ type: [HeldDto], description: 'What Church Admin holds; several: choose one' })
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
  };
}

export class InviteDto {
  @ApiProperty({ description: 'Share it as a link or a QR code that opens the join form' })
  token!: string;
  @ApiProperty({ example: '2026-12-21T09:00:00.000Z' }) expires_at!: string;
}
