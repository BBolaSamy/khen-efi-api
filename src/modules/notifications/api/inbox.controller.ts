import {
  Body,
  Controller,
  Get,
  HttpCode,
  Param,
  ParseUUIDPipe,
  Post,
  Put,
  Query,
  Req,
} from '@nestjs/common';
import { ApiBearerAuth, ApiOkResponse, ApiQuery, ApiTags } from '@nestjs/swagger';
import type { AuthRequest } from '../../../platform/auth/auth-request';
import { RequireScopes } from '../../../platform/auth/decorators';
import { CoreError } from '../../../platform/errors/core-error';
import { INBOX_PAGE, NotificationsService } from '../application/notifications.service';
import {
  InboxItemDto,
  InboxPageDto,
  MarkReadDto,
  PreferencesDto,
  SetPreferencesDto,
  toInboxItemDto,
  toPreferencesDto,
} from './notifications.dto';

const notFound = (what: string) =>
  new ParseUUIDPipe({ exceptionFactory: () => new CoreError('not_found', `Unknown ${what}`) });

@ApiTags('notifications')
@ApiBearerAuth()
@RequireScopes('notebook')
@Controller('v1/profiles/:profileId')
export class InboxController {
  constructor(private readonly notifications: NotificationsService) {}

  /** Every notification of the profile, newest first, even those whose push was lost. */
  @Get('inbox')
  @ApiQuery({ name: 'limit', required: false, example: 50 })
  @ApiQuery({ name: 'cursor', required: false })
  @ApiOkResponse({ type: InboxPageDto })
  async inbox(
    @Param('profileId') profileId: string,
    @Query('limit') limit?: string,
    @Query('cursor') cursor?: string,
  ): Promise<InboxPageDto> {
    const size = Math.min(Math.max(Number(limit ?? INBOX_PAGE) || INBOX_PAGE, 1), 100);
    const page = await this.notifications.page(profileId, size, cursor || null);
    return { items: page.items.map(toInboxItemDto), next_cursor: page.nextCursor };
  }

  @Post('inbox/:itemId/read')
  @HttpCode(200)
  @ApiOkResponse({ type: InboxItemDto })
  async markRead(
    @Param('profileId') profileId: string,
    @Param('itemId', notFound('inbox item')) itemId: string,
    @Body() _body: MarkReadDto,
  ): Promise<InboxItemDto> {
    return toInboxItemDto(await this.notifications.markRead(profileId, itemId));
  }

  /** Each kind on or off, with its time. Unset kinds are on, at their default time. */
  @Get('notification-prefs')
  @ApiOkResponse({ type: PreferencesDto })
  async prefs(@Param('profileId') profileId: string): Promise<PreferencesDto> {
    return toPreferencesDto(await this.notifications.preferences(profileId));
  }

  @Put('notification-prefs')
  @ApiOkResponse({ type: PreferencesDto })
  async setPrefs(
    @Req() req: AuthRequest,
    @Param('profileId') profileId: string,
    @Body() body: SetPreferencesDto,
  ): Promise<PreferencesDto> {
    const prefs = await this.notifications.setPreferences(
      req.coreScope!.tenantId!,
      profileId,
      body.items,
    );
    return toPreferencesDto(prefs);
  }
}
