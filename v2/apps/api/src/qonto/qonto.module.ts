import { Module } from '@nestjs/common';
import { QontoClient } from './qonto.client';
import { QontoController } from './qonto.controller';
import { QontoProcessor } from './qonto.processor';
import { QontoService } from './qonto.service';

@Module({
  controllers: [QontoController],
  providers: [QontoClient, QontoService, QontoProcessor],
  exports: [QontoService],
})
export class QontoModule {}
