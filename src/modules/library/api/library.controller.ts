import { Body, Controller, Delete, Get, HttpCode, Param, Post, Req } from '@nestjs/common';
import {
  ApiBearerAuth,
  ApiNoContentResponse,
  ApiOkResponse,
  ApiOperation,
  ApiTags,
} from '@nestjs/swagger';
import type { AuthRequest } from '../../../platform/auth/auth-request';
import { FeatureKey, RequireScopes } from '../../../platform/auth/decorators';
import { NoTransaction } from '../../../platform/database/transaction.interceptor';
import { LibraryService } from '../application/library.service';
import {
  AddBookDto,
  AdminBookDto,
  AdminBooksDto,
  ReadBookDto,
  ShelfBookDto,
  ShelfDto,
  toAdminBookDto,
  toShelfBookDto,
} from './library.dto';

/** Church Admin's library: the priest adds and removes books; every servant sees the counts. */
@ApiTags('library')
@ApiBearerAuth()
@RequireScopes('supervision')
@NoTransaction()
@Controller('v1/library/books')
export class LibraryAdminController {
  constructor(private readonly library: LibraryService) {}

  @Get()
  @ApiOperation({
    summary: 'Every book with its counts, for a servant or the priest',
    description:
      'A library that is off (feature library) everywhere the servant serves, or in the whole ' +
      'church for the priest, is 403 feature_disabled: it is not shown to the servants either.',
  })
  @ApiOkResponse({ type: AdminBooksDto })
  async list(@Req() req: AuthRequest): Promise<AdminBooksDto> {
    return { items: (await this.library.adminList(req.auth!.accountId)).map(toAdminBookDto) };
  }

  @Post()
  @HttpCode(200)
  @ApiOperation({
    summary: 'The priest adds a book (a Google Drive link)',
    description:
      'The priest only (403 for a servant). The Core keeps the link and the details, never ' +
      'the file. 422 for a link that is not one Drive file, or an unknown stage.',
  })
  @ApiOkResponse({ type: AdminBookDto })
  async add(@Req() req: AuthRequest, @Body() body: AddBookDto): Promise<AdminBookDto> {
    const book = await this.library.add(req.auth!.accountId, {
      opId: body.op_id,
      title: body.title,
      author: body.author,
      category: body.category,
      pages: body.pages,
      note: body.note,
      driveUrl: body.drive_url,
      stages: body.stages,
      notify: body.notify,
      notifyText: body.notify_text,
    });
    return toAdminBookDto(book);
  }

  /** The priest removes a book: it leaves every shelf. Removing it again changes nothing. */
  @Delete(':bookId')
  @HttpCode(204)
  @ApiNoContentResponse()
  async remove(@Req() req: AuthRequest, @Param('bookId') bookId: string): Promise<void> {
    await this.library.remove(req.auth!.accountId, bookId);
  }
}

/** The app's library: the books for the profile's stage, with its own reading. */
@ApiTags('library')
@ApiBearerAuth()
@RequireScopes('profiles')
@FeatureKey('library')
@Controller('v1/profiles/:profileId/library')
export class ShelfController {
  constructor(private readonly library: LibraryService) {}

  @Get()
  @ApiOkResponse({ type: ShelfDto })
  async shelf(@Param('profileId') profileId: string): Promise<ShelfDto> {
    return { items: (await this.library.shelf(profileId)).map(toShelfBookDto) };
  }

  @Post(':bookId/reading')
  @HttpCode(200)
  @ApiOperation({
    summary: 'Opened, reached a page, or finished a book',
    description:
      'The first call marks the book opened. page and finished change only when sent. ' +
      '404 for a book that is not on this profile’s shelf.',
  })
  @ApiOkResponse({ type: ShelfBookDto })
  async read(
    @Req() req: AuthRequest,
    @Param('profileId') profileId: string,
    @Param('bookId') bookId: string,
    @Body() body: ReadBookDto,
  ): Promise<ShelfBookDto> {
    const book = await this.library.read(req.coreScope!.tenantId!, profileId, bookId, {
      opId: body.op_id,
      page: body.page,
      finished: body.finished,
    });
    return toShelfBookDto(book);
  }
}
