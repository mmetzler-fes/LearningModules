import { Body, Controller, Get, HttpCode, Param, Post, Request, UseGuards } from '@nestjs/common';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { BlockSizesService } from './block-sizes.service';

/** Höhen nachladender Bausteine – ohne Anmeldung (Schüler am Link): nur Zahlen, kein Inhalt. */
@Controller('public/block-sizes')
export class PublicBlockSizesController {
  constructor(private readonly sizes: BlockSizesService) {}

  @Get(':moduleId')
  get(@Param('moduleId') moduleId: string) {
    return this.sizes.get(moduleId);
  }

  @Post(':moduleId')
  @HttpCode(200)
  put(@Param('moduleId') moduleId: string, @Body() body: { sizes?: unknown }) {
    return this.sizes.put(moduleId, body?.sizes);
  }
}

/** Angemeldet: Die Messung der Lehrkraft des Dokuments ersetzt eine frühere. */
@Controller('block-sizes')
@UseGuards(JwtAuthGuard)
export class BlockSizesController {
  constructor(private readonly sizes: BlockSizesService) {}

  @Post(':moduleId')
  @HttpCode(200)
  put(@Request() req: any, @Param('moduleId') moduleId: string, @Body() body: { sizes?: unknown }) {
    return this.sizes.put(moduleId, body?.sizes, req.user.userId);
  }
}
