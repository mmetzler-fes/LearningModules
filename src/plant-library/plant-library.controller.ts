import { Body, Controller, Delete, Get, Param, Patch, Post, Request, UseGuards } from '@nestjs/common';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { PlantLibraryService } from './plant-library.service';

/** Bibliothek der Anlagen des SPS-Labors: /api/plant-library (Einträge) und /api/plant-library/folders. */
@Controller('plant-library')
@UseGuards(JwtAuthGuard)
export class PlantLibraryController {
  constructor(private readonly library: PlantLibraryService) {}

  @Get()
  list(@Request() req: any) {
    return this.library.list(req.user);
  }

  @Post()
  save(@Request() req: any, @Body() body: any) {
    return this.library.save(req.user, body);
  }

  @Get('folders')
  folders(@Request() req: any) {
    return this.library.listFolders(req.user);
  }

  @Post('folders')
  createFolder(@Request() req: any, @Body() body: any) {
    return this.library.createFolder(req.user, body);
  }

  @Patch('folders/:id')
  updateFolder(@Request() req: any, @Param('id') id: string, @Body() body: any) {
    return this.library.updateFolder(req.user, id, body);
  }

  @Delete('folders/:id')
  removeFolder(@Request() req: any, @Param('id') id: string) {
    return this.library.removeFolder(req.user, id);
  }

  /** { shared?, folderId?, title? } */
  @Patch(':id')
  update(@Request() req: any, @Param('id') id: string, @Body() body: any) {
    return this.library.update(req.user, id, body ?? {});
  }

  @Delete(':id')
  remove(@Request() req: any, @Param('id') id: string) {
    return this.library.remove(req.user, id);
  }
}
