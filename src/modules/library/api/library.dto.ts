import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import {
  ArrayMaxSize,
  IsArray,
  IsBoolean,
  IsInt,
  IsOptional,
  IsString,
  IsUUID,
  Max,
  MaxLength,
  Min,
  MinLength,
} from 'class-validator';
import type { AdminBook, ShelfBook } from '../application/library.service';

/** The priest adds a book: a Google Drive link and its details. The Core keeps no file. */
export class AddBookDto {
  @ApiProperty({ description: 'Client-made UUID; repeating it adds nothing more' })
  @IsUUID()
  op_id!: string;

  @ApiProperty({ example: 'بستان الرهبان', maxLength: 200 })
  @IsString()
  @MinLength(1)
  @MaxLength(200)
  title!: string;

  @ApiPropertyOptional({ type: String, nullable: true, example: 'آباء البرية', maxLength: 200 })
  @IsOptional()
  @IsString()
  @MaxLength(200)
  author?: string | null;

  @ApiPropertyOptional({ type: String, nullable: true, example: 'سير القديسين', maxLength: 100 })
  @IsOptional()
  @IsString()
  @MaxLength(100)
  category?: string | null;

  @ApiPropertyOptional({ type: Number, nullable: true, example: 240, minimum: 1, maximum: 10000 })
  @IsOptional()
  @IsInt()
  @Min(1)
  @Max(10000)
  pages?: number | null;

  @ApiPropertyOptional({
    type: String,
    nullable: true,
    example: 'اقرأوا فصل كل يوم',
    maxLength: 500,
    description: "The priest's note to the readers",
  })
  @IsOptional()
  @IsString()
  @MaxLength(500)
  note?: string | null;

  @ApiProperty({
    example: 'https://drive.google.com/file/d/1AbCdEfGhIjKlMnOpQrStUvWxYz/view?usp=sharing',
    description:
      'A link to one Google Drive file (drive.google.com/file/d/…, open?id=, uc?id=, or ' +
      'docs.google.com/…/d/…), over https. Its sharing must let the readers open it.',
  })
  @IsString()
  @MaxLength(500)
  drive_url!: string;

  @ApiPropertyOptional({
    type: [String],
    example: ['prep', 'secondary'],
    description: 'Empty or absent: the whole church. Otherwise the stages that see it',
  })
  @IsOptional()
  @IsArray()
  @ArrayMaxSize(10)
  @IsString({ each: true })
  stages?: string[];

  @ApiPropertyOptional({
    example: true,
    description: 'Push «كتاب جديد في المكتبة» to its readers (default false)',
  })
  @IsOptional()
  @IsBoolean()
  notify?: boolean;

  @ApiPropertyOptional({
    type: String,
    nullable: true,
    example: 'كتاب جميل للصوم، اقروه سوا',
    maxLength: 200,
    description:
      'What the push says, as the priest writes it (after the reader’s first name). ' +
      'Absent: «في كتاب جديد في المكتبة»',
  })
  @IsOptional()
  @IsString()
  @MaxLength(200)
  notify_text?: string | null;
}

export class ReadBookDto {
  @ApiProperty({ description: 'Client-made UUID; repeating it changes nothing' })
  @IsUUID()
  op_id!: string;

  @ApiPropertyOptional({
    type: Number,
    nullable: true,
    example: 42,
    description: 'The page reached; absent keeps it, null clears it',
  })
  @IsOptional()
  @IsInt()
  @Min(1)
  @Max(10000)
  page?: number | null;

  @ApiPropertyOptional({ example: true, description: 'Absent keeps it' })
  @IsOptional()
  @IsBoolean()
  finished?: boolean;
}

class BookFieldsDto {
  @ApiProperty() id!: string;
  @ApiProperty({ example: 'بستان الرهبان' }) title!: string;
  @ApiProperty({ type: String, nullable: true, example: 'آباء البرية' }) author!: string | null;
  @ApiProperty({ type: String, nullable: true, example: 'سير القديسين' }) category!: string | null;
  @ApiProperty({ type: Number, nullable: true, example: 240 }) pages!: number | null;
  @ApiProperty({ type: String, nullable: true, example: 'اقرأوا فصل كل يوم' }) note!: string | null;
  @ApiProperty({ example: 'https://drive.google.com/file/d/1AbCdEfGhIjKlMnOpQrStUvWxYz/view' })
  drive_url!: string;
  @ApiProperty({ example: '1AbCdEfGhIjKlMnOpQrStUvWxYz' }) drive_file_id!: string;
  @ApiProperty({ type: [String], example: [], description: 'Empty: the whole church' })
  stages!: string[];
  @ApiProperty({ example: '2026-11-27T10:00:00.000Z' }) added_at!: string;
}

/** A book of the profile's shelf, with its own reading. */
export class ShelfBookDto extends BookFieldsDto {
  @ApiProperty({ example: true, description: '«جديد»: added in the last 7 days, not opened yet' })
  fresh!: boolean;
  @ApiProperty({ example: false }) opened!: boolean;
  @ApiProperty({ example: false }) finished!: boolean;
  @ApiProperty({ type: Number, nullable: true, example: null }) page!: number | null;
  @ApiProperty({ type: String, nullable: true, example: null }) opened_at!: string | null;
  @ApiProperty({ type: String, nullable: true, example: null }) finished_at!: string | null;
}

export class ShelfDto {
  @ApiProperty({ type: [ShelfBookDto], description: 'Newest first' }) items!: ShelfBookDto[];
}

/** A book as Church Admin lists it: counts only, never who read it. */
export class AdminBookDto extends BookFieldsDto {
  @ApiProperty({ example: 12, description: 'Profiles that opened it' }) opened_count!: number;
  @ApiProperty({ example: 3, description: 'Profiles that finished it' }) finished_count!: number;
  @ApiProperty({
    type: String,
    nullable: true,
    example: 'كتاب جميل للصوم، اقروه سوا',
    description: 'What its push said; null: the generic text',
  })
  notify_text!: string | null;
}

export class AdminBooksDto {
  @ApiProperty({ type: [AdminBookDto], description: 'Newest first' }) items!: AdminBookDto[];
}

function fields(b: AdminBook | ShelfBook): BookFieldsDto {
  return {
    id: b.id,
    title: b.title,
    author: b.author,
    category: b.category,
    pages: b.pages,
    note: b.note,
    drive_url: b.driveUrl,
    drive_file_id: b.driveFileId,
    stages: b.stages,
    added_at: b.createdAt.toISOString(),
  };
}

export function toShelfBookDto(b: ShelfBook): ShelfBookDto {
  return {
    ...fields(b),
    fresh: b.fresh,
    opened: b.opened,
    finished: b.finished,
    page: b.page,
    opened_at: b.openedAt?.toISOString() ?? null,
    finished_at: b.finishedAt?.toISOString() ?? null,
  };
}

export function toAdminBookDto(b: AdminBook): AdminBookDto {
  return {
    ...fields(b),
    opened_count: b.openedCount,
    finished_count: b.finishedCount,
    notify_text: b.notifyText,
  };
}
