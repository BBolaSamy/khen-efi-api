import { ApiProperty } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import {
  ArrayMaxSize,
  IsArray,
  IsBoolean,
  IsOptional,
  IsString,
  IsUUID,
  Matches,
  ValidateNested,
} from 'class-validator';
import { KIND_NAMES } from '../domain/kinds';
import type { InboxRecord } from '../domain/inbox';
import type { ItemReminder } from '../domain/item-reminders';
import type { Preference } from '../domain/kinds';

export class InboxItemDto {
  @ApiProperty() id!: string;
  @ApiProperty({ enum: KIND_NAMES, example: 'medal' }) kind!: string;
  @ApiProperty({ example: 'مينا', description: "The profile owner's first name" }) title!: string;
  @ApiProperty({ example: 'مينا، مبروك! كسبت ميدالية جديدة' }) body!: string;
  @ApiProperty({
    type: 'object',
    additionalProperties: { type: 'string' },
    example: { medal_keys: 'streak_7' },
  })
  data!: Record<string, string>;
  @ApiProperty({ example: '2026-11-21T18:00:00.000Z' }) created_at!: string;
  @ApiProperty({ type: String, nullable: true, example: null }) read_at!: string | null;
}

export class InboxPageDto {
  @ApiProperty({ type: [InboxItemDto] }) items!: InboxItemDto[];
  @ApiProperty({ type: String, nullable: true, description: 'Pass as ?cursor= for older items' })
  next_cursor!: string | null;
  @ApiProperty({
    example: 3,
    description: "How many of all the profile's notifications are unread: the bell's counter",
  })
  unread_count!: number;
}

export class MarkReadDto {
  @ApiProperty({ description: 'Client-made UUID' })
  @IsUUID()
  op_id!: string;
}

export class PreferenceDto {
  @ApiProperty({ enum: KIND_NAMES, example: 'tree_reminder' })
  @IsString()
  kind!: string;

  @ApiProperty({ example: true })
  @IsBoolean()
  enabled!: boolean;

  @ApiProperty({
    type: String,
    nullable: true,
    required: false,
    example: '20:00',
    description: 'Cairo time on the hour, for kinds sent at a time',
  })
  @IsOptional()
  @Matches(/^([01]\d|2[0-3]):00$/, { message: 'time must be on the hour, HH:00' })
  time?: string | null;
}

export class PreferencesDto {
  @ApiProperty({ type: [PreferenceDto] }) items!: PreferenceDto[];
}

export class SetPreferencesDto {
  @ApiProperty({ description: 'Client-made UUID' })
  @IsUUID()
  op_id!: string;

  @ApiProperty({ type: [PreferenceDto], description: 'Only the kinds to change' })
  @IsArray()
  @ArrayMaxSize(20)
  @ValidateNested({ each: true })
  @Type(() => PreferenceDto)
  items!: PreferenceDto[];
}

export function toInboxItemDto(item: InboxRecord): InboxItemDto {
  return {
    id: item.id,
    kind: item.kind,
    title: item.title,
    body: item.body,
    data: item.data,
    created_at: item.createdAt.toISOString(),
    read_at: item.readAt?.toISOString() ?? null,
  };
}

export function toPreferencesDto(prefs: Preference[]): PreferencesDto {
  return { items: prefs.map((p) => ({ kind: p.kind, enabled: p.enabled, time: p.time })) };
}

export class ItemReminderDto {
  @ApiProperty({ example: 'prayer_prime', description: "An item of the profile's stage" })
  @IsString()
  key!: string;

  @ApiProperty({ example: true })
  @IsBoolean()
  enabled!: boolean;

  @ApiProperty({
    type: String,
    nullable: true,
    required: false,
    example: '06:00',
    description:
      'Cairo time on the hour. In a change, null goes back to the stage time and an absent time keeps the current one',
  })
  @IsOptional()
  @Matches(/^([01]\d|2[0-3]):00$/, { message: 'time must be on the hour, HH:00' })
  time?: string | null;
}

export class ItemReminderViewDto {
  @ApiProperty({ example: 'prayer_prime' }) key!: string;
  @ApiProperty({ example: true }) enabled!: boolean;
  @ApiProperty({
    type: String,
    nullable: true,
    example: '06:00',
    description: 'When it goes out; null when neither the stage nor the profile set a time',
  })
  time!: string | null;
  @ApiProperty({ type: String, nullable: true, example: '06:00', description: "The stage's time" })
  default_time!: string | null;
}

export class ItemRemindersDto {
  @ApiProperty({ type: [ItemReminderViewDto] }) items!: ItemReminderViewDto[];
}

export class SetItemRemindersDto {
  @ApiProperty({ description: 'Client-made UUID' })
  @IsUUID()
  op_id!: string;

  @ApiProperty({ type: [ItemReminderDto], description: 'Only the items to change' })
  @IsArray()
  @ArrayMaxSize(50)
  @ValidateNested({ each: true })
  @Type(() => ItemReminderDto)
  items!: ItemReminderDto[];
}

export function toItemRemindersDto(items: ItemReminder[]): ItemRemindersDto {
  return {
    items: items.map((i) => ({
      key: i.key,
      enabled: i.enabled,
      time: i.time,
      default_time: i.defaultTime,
    })),
  };
}
