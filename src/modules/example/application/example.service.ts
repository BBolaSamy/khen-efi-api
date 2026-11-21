import { Injectable } from '@nestjs/common';
import { greeting } from '../domain/greeting';
import { ExampleRepository } from '../infra/example.repository';

/** The one service a module exports. Opens transactions and applies domain rules. */
@Injectable()
export class ExampleService {
  constructor(private readonly repository: ExampleRepository) {}

  async greet(name?: string): Promise<string> {
    return greeting(name ?? (await this.repository.defaultName()));
  }
}
