import { Global, Module } from '@nestjs/common';
import { ScheduleModule } from '@nestjs/schedule';
import { DailyCheckJob } from './daily-check.job';
import { JobRunner } from './job-runner';

@Global()
@Module({
  imports: [ScheduleModule.forRoot()],
  providers: [JobRunner, DailyCheckJob],
  exports: [JobRunner],
})
export class JobsModule {}
