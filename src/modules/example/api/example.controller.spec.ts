import { Global, Module } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { Outbox } from '../../../platform/outbox/outbox';
import { ExampleGreeted } from '../events';
import { ExampleModule } from '../example.module';
import { ExampleController } from './example.controller';

const outbox = { on: jest.fn() };

/** Stands in for the global platform providers a module relies on. */
@Global()
@Module({ providers: [{ provide: Outbox, useValue: outbox }], exports: [Outbox] })
class FakePlatformModule {}

describe('ExampleModule', () => {
  it('returns a greeting computed by the domain rule', async () => {
    const moduleRef = await Test.createTestingModule({
      imports: [FakePlatformModule, ExampleModule],
    }).compile();
    await moduleRef.init();
    const controller = moduleRef.get(ExampleController);
    await expect(controller.greeting('مريم')).resolves.toEqual({
      message: 'Peace be with you, مريم',
    });
    await expect(controller.greeting()).resolves.toEqual({ message: 'Peace be with you' });
  });

  it('registers its own outbox handler at start', async () => {
    const moduleRef = await Test.createTestingModule({
      imports: [FakePlatformModule, ExampleModule],
    }).compile();
    await moduleRef.init();
    expect(outbox.on).toHaveBeenCalledWith(
      ExampleGreeted,
      'example.log-greeting',
      expect.any(Function),
    );
  });
});
