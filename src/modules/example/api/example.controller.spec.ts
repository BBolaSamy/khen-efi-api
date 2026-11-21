import { Test } from '@nestjs/testing';
import { ExampleModule } from '../example.module';
import { ExampleController } from './example.controller';

describe('ExampleController', () => {
  it('returns a greeting computed by the domain rule', async () => {
    const moduleRef = await Test.createTestingModule({ imports: [ExampleModule] }).compile();
    const controller = moduleRef.get(ExampleController);
    await expect(controller.greeting('مريم')).resolves.toEqual({
      message: 'Peace be with you, مريم',
    });
    await expect(controller.greeting()).resolves.toEqual({ message: 'Peace be with you' });
  });
});
