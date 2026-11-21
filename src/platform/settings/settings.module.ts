import { Global, Module } from '@nestjs/common';
import { ChurchSettings } from './church-settings';

@Global()
@Module({ providers: [ChurchSettings], exports: [ChurchSettings] })
export class SettingsModule {}
