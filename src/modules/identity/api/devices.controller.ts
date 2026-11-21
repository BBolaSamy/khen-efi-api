import {
  Body,
  Controller,
  Delete,
  HttpCode,
  Param,
  ParseUUIDPipe,
  Post,
  Req,
} from '@nestjs/common';
import { ApiBearerAuth, ApiNoContentResponse, ApiOkResponse, ApiTags } from '@nestjs/swagger';
import type { AuthRequest } from '../../../platform/auth/auth-request';
import { RequireScopes } from '../../../platform/auth/decorators';
import { CoreError } from '../../../platform/errors/core-error';
import { DevicesService } from '../application/devices.service';
import { DeviceDto, RegisterDeviceDto } from './devices.dto';

/** Makhdoum app only (scope "devices"): Church Admin's pushes are sent on their side. */
@ApiTags('notifications')
@ApiBearerAuth()
@RequireScopes('devices')
@Controller('v1/devices')
export class DevicesController {
  constructor(private readonly devices: DevicesService) {}

  /** Registers this install's push token for the signed-in account. Same token again: no change. */
  @Post()
  @HttpCode(200)
  @ApiOkResponse({ type: DeviceDto })
  async register(@Req() req: AuthRequest, @Body() body: RegisterDeviceDto): Promise<DeviceDto> {
    const device = await this.devices.register(req.auth!.accountId, body.push_token, body.platform);
    return { id: device.id, platform: device.platform };
  }

  /** On sign-out: this install stops receiving pushes. */
  @Delete(':deviceId')
  @HttpCode(204)
  @ApiNoContentResponse()
  async remove(
    @Req() req: AuthRequest,
    @Param(
      'deviceId',
      new ParseUUIDPipe({ exceptionFactory: () => new CoreError('not_found', 'Unknown device') }),
    )
    deviceId: string,
  ): Promise<void> {
    await this.devices.remove(req.auth!.accountId, deviceId);
  }
}
