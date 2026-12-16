import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { BlockSize } from '../core/entities/block-size.entity';
import { LearningModule } from '../core/entities/learning-module.entity';
import { LearningTopic } from '../core/entities/learning-topic.entity';
import { BlockSizesController, PublicBlockSizesController } from './block-sizes.controller';
import { BlockSizesService } from './block-sizes.service';

@Module({
  imports: [TypeOrmModule.forFeature([BlockSize, LearningModule, LearningTopic])],
  controllers: [PublicBlockSizesController, BlockSizesController],
  providers: [BlockSizesService],
})
export class BlockSizesModule {}
