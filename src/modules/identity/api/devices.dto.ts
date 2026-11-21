import { ApiProperty } from '@nestjs/swagger';
import { IsIn, IsString, IsUUID, Length } from 'class-validator';

export class RegisterDeviceDto {
  @ApiProperty({ description: 'Client-made UUID' })
  @IsUUID()
  op_id!: string;

  @ApiProperty({ description: 'The FCM registration token of this install' })
  @IsString()
  @Length(20, 4096)
  push_token!: string;

  @ApiProperty({ enum: ['android', 'ios'], example: 'android' })
  @IsIn(['android', 'ios'])
  platform!: 'android' | 'ios';
}

export class DeviceDto {
  @ApiProperty({ description: 'Keep it: DELETE /v1/devices/{id} on sign-out' }) id!: string;
  @ApiProperty({ enum: ['android', 'ios'], example: 'android' }) platform!: string;
}
