import { Module } from '@nestjs/common';
import { QontoCles } from './qonto.cles';
import { QontoClient } from './qonto.client';
import { QontoController } from './qonto.controller';
import { QontoProcessor } from './qonto.processor';
import { QontoService } from './qonto.service';

@Module({
  controllers: [QontoController],
  providers: [QontoClient, QontoCles, QontoService, QontoProcessor],
  exports: [QontoService],
})
export class QontoModule {}
