import { Global, Module } from '@nestjs/common';
import { LectureController } from './lecture.controller';
import { LectureProcessor } from './lecture.processor';
import { LectureService } from './lecture.service';

@Global()
@Module({
  controllers: [LectureController],
  providers: [LectureService, LectureProcessor],
  exports: [LectureService],
})
export class LectureModule {}
