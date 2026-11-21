import { Controller, Get, Headers, HttpStatus, Param, ParseUUIDPipe, Res } from '@nestjs/common';
import {
  ApiBearerAuth,
  ApiHeader,
  ApiNotModifiedResponse,
  ApiOkResponse,
  ApiTags,
} from '@nestjs/swagger';
import type { Response } from 'express';
import { CoreError } from '../../../platform/errors/core-error';
import { ProgramsService } from '../application/programs.service';
import { ProgramDto, toProgramDto } from './programs.dto';

@ApiTags('programs')
@ApiBearerAuth()
@Controller('v1/programs')
export class ProgramsController {
  constructor(private readonly programs: ProgramsService) {}

  /** The program's current version. Versions never change, so the ETag is the version id. */
  @Get(':programId')
  @ApiOkResponse({ type: ProgramDto, headers: { ETag: { description: 'Version tag' } } })
  @ApiNotModifiedResponse({ description: 'The cached version is still current' })
  @ApiHeader({ name: 'If-None-Match', required: false })
  async get(
    @Param(
      'programId',
      new ParseUUIDPipe({ exceptionFactory: () => new CoreError('not_found', 'Unknown program') }),
    )
    programId: string,
    @Headers('if-none-match') ifNoneMatch: string | undefined,
    @Res({ passthrough: true }) res: Response,
  ): Promise<ProgramDto | undefined> {
    const version = await this.programs.latestVersion(programId);
    const etag = `"pv-${version.id}"`;
    res.setHeader('ETag', etag);
    res.setHeader('Cache-Control', 'private, no-cache');
    if (ifNoneMatch?.split(',').some((t) => t.trim() === etag)) {
      res.status(HttpStatus.NOT_MODIFIED);
      return undefined;
    }
    return toProgramDto(version);
  }
}
