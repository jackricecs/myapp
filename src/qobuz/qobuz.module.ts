import { Module } from '@nestjs/common';
import { BundleService } from './bundle.service';
import { DownloadService } from './download.service';
import { MetadataService } from './metadata.service';
import { QobuzClientService } from './qobuz-client.service';
import { QobuzController } from './qobuz.controller';

@Module({
  controllers: [QobuzController],
  providers: [
    BundleService,
    QobuzClientService,
    MetadataService,
    DownloadService,
  ],
  exports: [QobuzClientService, DownloadService],
})
export class QobuzModule {}
