import { Public } from '../../../platform/auth/decorators';
import { Controller, Get, Query } from '@nestjs/common';
import { ApiExcludeController } from '@nestjs/swagger';
import { ExampleService } from '../application/example.service';
import { GreetingDto } from './example.dto';

/**
 * Template only. Kept outside /v1 and out of the contract so it can be removed freely.
 * A controller holds no logic and never calls a repository.
 */
@Public()
@ApiExcludeController()
@Controller('_example')
export class ExampleController {
  constructor(private readonly example: ExampleService) {}

  @Get('greeting')
  async greeting(@Query('name') name?: string): Promise<GreetingDto> {
    return { message: await this.example.greet(name) };
  }
}
