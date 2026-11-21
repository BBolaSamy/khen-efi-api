import { ApiProperty } from '@nestjs/swagger';
import { ERROR_CODES, ErrorCode } from './error-codes';

export class ErrorDetailDto {
  @ApiProperty({ enum: ERROR_CODES, enumName: 'ErrorCode', example: 'validation_failed' })
  code!: ErrorCode;

  @ApiProperty({ example: 'A field is invalid' })
  message!: string;

  @ApiProperty({
    type: 'object',
    additionalProperties: true,
    example: { fields: [{ field: 'op_id', problems: ['op_id must be a UUID'] }] },
  })
  details!: Record<string, unknown>;
}

/** The one error shape of the API. */
export class ErrorBodyDto {
  @ApiProperty({ type: ErrorDetailDto })
  error!: ErrorDetailDto;

  @ApiProperty({ example: 'req_01JD7Z8Q4M9V6T2N0R5K3H1C8B' })
  request_id!: string;
}
