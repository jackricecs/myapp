import {
  Body,
  Controller,
  Get,
  Param,
  Post,
  Query,
  Sse,
  ValidationPipe,
} from '@nestjs/common';
import { map, Observable } from 'rxjs';
import { DownloadService } from './download.service';
import { QobuzClientService } from './qobuz-client.service';
import { MetadataService } from './metadata.service';
import { SearchDto } from './dto/search.dto';
import { PreviewDto, StartDownloadDto } from './dto/start-download.dto';
import {
  qualityLabel,
  QUALITY_FALLBACK_ORDER,
  QobuzQuality,
} from './qobuz.constants';

interface MessageEvent {
  data: string | object;
}

@Controller('api')
export class QobuzController {
  constructor(
    private readonly client: QobuzClientService,
    private readonly downloads: DownloadService,
    private readonly metadata: MetadataService,
  ) {}

  @Get('status')
  status() {
    return {
      ...this.client.getStatus(),
      defaultQuality: this.downloads.getDefaultQuality(),
      downloadDir: this.downloads.getDownloadDir(),
      ffmpeg: this.metadata.hasFfmpeg(),
      qualities: QUALITY_FALLBACK_ORDER.map((q) => ({
        id: q,
        label: qualityLabel(q),
      })),
    };
  }

  @Get('search')
  async search(@Query(new ValidationPipe({ transform: true })) dto: SearchDto) {
    const data = await this.client.search(dto.query, dto.type, dto.limit);
    return data?.[`${dto.type}s`] ?? data;
  }

  @Post('preview')
  async preview(
    @Body(new ValidationPipe({ whitelist: true })) dto: PreviewDto,
  ) {
    const plan = await this.downloads.preview(dto.reference);
    return {
      type: plan.type,
      title: plan.title,
      folder: plan.folder,
      trackCount: plan.tracks.length,
      tracks: plan.tracks.map((t) => ({
        id: t.id,
        title: t.title,
        version: t.version,
        trackNumber: t.track_number,
        duration: t.duration,
      })),
    };
  }

  @Post('downloads')
  async start(
    @Body(new ValidationPipe({ whitelist: true, transform: true }))
    dto: StartDownloadDto,
  ) {
    return this.downloads.startDownload(dto.reference, dto.quality);
  }

  @Get('downloads')
  list() {
    return this.downloads.listJobs();
  }

  @Get('downloads/:id')
  getOne(@Param('id') id: string) {
    return this.downloads.getJob(id);
  }

  /** Server-sent stream of live job updates (all jobs). */
  @Sse('events')
  events(): Observable<MessageEvent> {
    return this.downloads.stream.pipe(map((job) => ({ data: job })));
  }

  /** Quality reference for clients. */
  @Get('qualities')
  qualities() {
    return QUALITY_FALLBACK_ORDER.map((q: QobuzQuality) => ({
      id: q,
      label: qualityLabel(q),
    }));
  }
}
