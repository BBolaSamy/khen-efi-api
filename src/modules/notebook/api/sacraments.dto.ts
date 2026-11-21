import { ApiProperty } from '@nestjs/swagger';
import { IsIn, IsString, IsUUID } from 'class-validator';
import type { SacramentView } from '../application/sacraments.service';

/** Dates only: no other field is accepted, so no text about a confession reaches the server. */
export class RecordSacramentDto {
  @ApiProperty({ description: 'Client-made UUID; repeating it records nothing more' })
  @IsUUID()
  op_id!: string;

  @ApiProperty({ enum: ['confession', 'communion'], example: 'communion' })
  @IsIn(['confession', 'communion'])
  kind!: 'confession' | 'communion';

  @ApiProperty({
    example: '2026-11-15',
    description: 'YYYY-MM-DD in Cairo. Communion: the last 90 days. Confession: today.',
  })
  @IsString()
  date!: string;
}

export class SacramentDto {
  @ApiProperty({ enum: ['confession', 'communion'], example: 'communion' }) kind!: string;
  @ApiProperty({ example: '2026-11-15' }) date!: string;
  @ApiProperty({ enum: ['self', 'church_admin'], example: 'self' }) source!: string;
  @ApiProperty({ type: String, nullable: true, example: '2026-10-30' })
  last_confession!: string | null;
  @ApiProperty({ type: String, nullable: true, example: '2026-11-15' })
  last_communion!: string | null;
}

export function toSacramentDto(view: SacramentView): SacramentDto {
  return {
    kind: view.kind,
    date: view.date,
    source: view.source,
    last_confession: view.lastConfession,
    last_communion: view.lastCommunion,
  };
}
