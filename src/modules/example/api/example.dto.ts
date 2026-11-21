import { ApiProperty } from '@nestjs/swagger';

export class GreetingDto {
  @ApiProperty({ example: 'Peace be with you, مينا' })
  message!: string;
}
