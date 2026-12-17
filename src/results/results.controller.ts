import { Controller, Get, Post, Delete, Param, Query, Body, UseGuards, Request } from '@nestjs/common';
import { ResultsService } from './results.service';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';

@Controller('results')
@UseGuards(JwtAuthGuard)
export class ResultsController {
  constructor(private readonly resultsService: ResultsService) {}

  /** Get all results visible to the authenticated teacher/admin */
  @Get()
  async findAll(@Request() req: any) {
    return this.resultsService.findAll(req.user);
  }

  /** Eigene Ergebnisse als wieder einlesbare Datei; `?years=SJ23-24,SJ24-25` beschränkt. */
  @Get('export')
  async exportResults(@Request() req: any, @Query('years') years?: string) {
    return this.resultsService.exportResults(req.user, years ? years.split(',').map((y) => y.trim()).filter(Boolean) : undefined);
  }

  /** Ergebnis-Datei einlesen. */
  @Post('import')
  async importResults(@Request() req: any, @Body() body: any) {
    return this.resultsService.importResults(req.user, body);
  }

  /** Klassenergebnisse: Klasse, Schülerliste und die Ergebnisse ihrer Klassenlinks. */
  @Get('class/:classId')
  async forClass(@Param('classId') classId: string, @Request() req: any) {
    return this.resultsService.forClass(classId, req.user);
  }

  /** Punkte der Lehrkraft für eine Antwort (Klassenarbeit): { moduleId, earned (null = offen), comment } */
  @Post(':id/grade')
  async grade(@Param('id') id: string, @Body() body: any, @Request() req: any) {
    return this.resultsService.grade(id, req.user, body);
  }

  /** Aufgaben des Blatts zu den Antworten einer Klassenarbeit: Nummer, Titel und Text. */
  @Get(':id/tasks')
  async tasks(@Param('id') id: string, @Request() req: any) {
    return this.resultsService.tasks(id, req.user);
  }

  /** SQL-Labor einer Abgabe: Vorgabe mit Musterlösung, damit die Lehrkraft Abgabe und Lösung vergleichen kann. */
  @Get(':id/lab/:blockId')
  async labPreset(@Param('id') id: string, @Param('blockId') blockId: string, @Request() req: any) {
    return this.resultsService.labPreset(id, req.user, blockId);
  }

  /** Delete a single result */
  @Delete(':id')
  async deleteOne(@Param('id') id: string, @Request() req: any) {
    return this.resultsService.deleteOne(id, req.user);
  }

  /** Delete all results visible to the authenticated teacher/admin */
  @Delete()
  async deleteAll(@Request() req: any) {
    return this.resultsService.deleteAll(req.user);
  }
}
