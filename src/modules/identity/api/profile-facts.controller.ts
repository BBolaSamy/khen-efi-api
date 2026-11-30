import {
  Body,
  Controller,
  Delete,
  Get,
  Header,
  HttpCode,
  Param,
  Put,
  Query,
  Req,
  Res,
} from '@nestjs/common';
import {
  ApiBearerAuth,
  ApiBody,
  ApiConsumes,
  ApiNoContentResponse,
  ApiOkResponse,
  ApiProduces,
  ApiProperty,
  ApiPropertyOptional,
  ApiQuery,
  ApiTags,
} from '@nestjs/swagger';
import { IsBoolean, IsOptional, IsString, IsUUID, Length } from 'class-validator';
import type { Response } from 'express';
import type { AuthRequest } from '../../../platform/auth/auth-request';
import { RequireScopes } from '../../../platform/auth/decorators';
import { CoreError } from '../../../platform/errors/core-error';
import { FactsView, ProfileFactsService } from '../application/profile-facts.service';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export class SetFactsDto {
  @ApiProperty({ description: 'Client-made UUID' })
  @IsUUID()
  op_id!: string;

  @ApiPropertyOptional({
    type: Boolean,
    nullable: true,
    example: true,
    description: 'Absent: keep; null: clear',
  })
  @IsOptional()
  @IsBoolean()
  deacon?: boolean | null;

  @ApiPropertyOptional({ type: Boolean, nullable: true, example: false })
  @IsOptional()
  @IsBoolean()
  married?: boolean | null;

  @ApiPropertyOptional({
    type: String,
    nullable: true,
    example: '2020-05-10',
    description: 'Only with married true; a past day',
  })
  @IsOptional()
  @IsString()
  @Length(10, 10)
  marriage_date?: string | null;
}

export class FactsDto {
  @ApiProperty({ type: Boolean, nullable: true, example: true }) deacon!: boolean | null;
  @ApiProperty({ type: Boolean, nullable: true, example: false }) married!: boolean | null;
  @ApiProperty({ type: String, nullable: true, example: null }) marriage_date!: string | null;
  @ApiProperty({
    type: String,
    nullable: true,
    example: '2026-11-30T10:00:00.000Z',
    description: 'When the photo last changed (GET …/photo); null without a photo',
  })
  photo_updated_at!: string | null;
}

export class PhotoSavedDto {
  @ApiProperty({ enum: ['image/jpeg', 'image/png', 'image/webp'] }) content_type!: string;
  @ApiProperty({ example: 48213 }) size!: number;
  @ApiProperty({ example: '2026-11-30T10:00:00.000Z' }) photo_updated_at!: string;
}

function toFactsDto(f: FactsView): FactsDto {
  return {
    deacon: f.deacon,
    married: f.married,
    marriage_date: f.marriageDate,
    photo_updated_at: f.photoUpdatedAt?.toISOString() ?? null,
  };
}

/** «بياناتي»: what the person sets about themselves (design section 7). */
@ApiTags('profiles')
@ApiBearerAuth()
@RequireScopes('profiles')
@Controller('v1/profiles/:profileId')
export class ProfileFactsController {
  constructor(private readonly facts: ProfileFactsService) {}

  @Get('facts')
  @ApiOkResponse({ type: FactsDto })
  async read(@Param('profileId') profileId: string): Promise<FactsDto> {
    return toFactsDto(await this.facts.read(profileId));
  }

  /** Deacon, married, marriage date. Absent fields keep their value; null clears one. */
  @Put('facts')
  @HttpCode(200)
  @ApiOkResponse({ type: FactsDto })
  async set(@Param('profileId') profileId: string, @Body() body: SetFactsDto): Promise<FactsDto> {
    return toFactsDto(
      await this.facts.set(profileId, {
        deacon: body.deacon,
        married: body.married,
        marriage_date: body.marriage_date,
      }),
    );
  }

  /** The photo itself, for the profile's own accounts. 404 without one. */
  @Get('photo')
  @ApiProduces('image/jpeg', 'image/png', 'image/webp')
  @ApiOkResponse({ description: 'The image' })
  @Header('Cache-Control', 'private, max-age=0, must-revalidate')
  async photo(@Param('profileId') profileId: string, @Res() res: Response): Promise<void> {
    const p = await this.facts.photo(profileId);
    res.setHeader('Content-Type', p.contentType);
    res.setHeader('ETag', `"${p.updatedAt.getTime()}"`);
    res.status(200).send(p.bytes);
  }

  /**
   * Replaces the photo: the request body is the image (Content-Type image/jpeg, image/png or
   * image/webp), at most 300 KB; the app shrinks it first. Sending it again changes nothing.
   */
  @Put('photo')
  @HttpCode(200)
  @ApiConsumes('image/jpeg', 'image/png', 'image/webp')
  @ApiBody({ schema: { type: 'string', format: 'binary' } })
  @ApiQuery({ name: 'op_id', description: 'Client-made UUID' })
  @ApiOkResponse({ type: PhotoSavedDto })
  async setPhoto(
    @Req() req: AuthRequest,
    @Param('profileId') profileId: string,
    @Query('op_id') opId?: string,
  ): Promise<PhotoSavedDto> {
    if (!opId || !UUID.test(opId)) {
      throw new CoreError('validation_failed', 'op_id is required', {
        fields: [{ field: 'op_id', problems: ['op_id must be a UUID'] }],
      });
    }
    const saved = await this.facts.setPhoto(
      req.coreScope!.tenantId!,
      profileId,
      req.headers['content-type'] ?? '',
      req.body,
    );
    return {
      content_type: saved.contentType,
      size: saved.size,
      photo_updated_at: saved.updatedAt.toISOString(),
    };
  }

  @Delete('photo')
  @HttpCode(204)
  @ApiNoContentResponse()
  async deletePhoto(@Param('profileId') profileId: string): Promise<void> {
    await this.facts.deletePhoto(profileId);
  }
}
